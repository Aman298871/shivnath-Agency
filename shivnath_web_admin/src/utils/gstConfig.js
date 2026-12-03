import apiClient from '../api/client';

let cachedGstConfig = null;
let inflightPromise = null;

export function invalidateGstConfigCache() {
  cachedGstConfig = null;
  inflightPromise = null;
}

export async function fetchActiveGstConfig(forceRefresh = false) {
  if (!forceRefresh && cachedGstConfig) return cachedGstConfig;
  if (!forceRefresh && inflightPromise) return inflightPromise;

  inflightPromise = apiClient
    .get('/api/billing/company-profile/')
    .then((res) => {
      const data = res.data?.profile || res.data?.company_profile || res.data || {};
      const gstEnabled = data.gst_enabled !== undefined ? Boolean(data.gst_enabled) : true;
      const rawRate = data.default_gst_rate ?? (Number(data.cgst_rate || 0) + Number(data.sgst_rate || 0));
      const gstRate = gstEnabled ? Number(rawRate ?? 18) : 0;
      const cfg = {
        ...data,
        gst_enabled: gstEnabled,
        default_gst_rate: Number(rawRate ?? 18),
        effective_gst_rate: gstRate,
        cgst_rate: Number(data.cgst_rate ?? gstRate / 2),
        sgst_rate: Number(data.sgst_rate ?? gstRate / 2),
        igst_rate: Number(data.igst_rate ?? gstRate),
        is_price_inclusive_gst: Boolean(data.is_price_inclusive_gst),
        is_delivery_taxable: Boolean(data.is_delivery_taxable),
        round_off_enabled: Boolean(data.round_off_enabled),
        state_name: (data.state_name || 'Chhattisgarh').trim(),
        state_code: (data.state_code || '22').trim(),
      };
      cachedGstConfig = cfg;
      inflightPromise = null;
      return cfg;
    })
    .catch(() => {
      inflightPromise = null;
      return {
        gst_enabled: true,
        default_gst_rate: 18,
        effective_gst_rate: 18,
        cgst_rate: 9,
        sgst_rate: 9,
        igst_rate: 18,
        is_price_inclusive_gst: true,
        is_delivery_taxable: false,
        round_off_enabled: false,
        state_name: 'Chhattisgarh',
        state_code: '22',
      };
    });

  return inflightPromise;
}

export function computeGstPreview({
  baseAmount = 0,
  discountAmount = 0,
  additionalCharges = 0,
  gstConfig = null,
  placeOfSupply = '',
  buyerGstin = '',
  applyGst = true,
}) {
  const round2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
  const gross = Math.max(0, Number(baseAmount || 0));
  const disc = Math.max(0, Number(discountAmount || 0));
  const charges = Math.max(0, Number(additionalCharges || 0));
  const netPreTax = Math.max(0, gross - disc + charges);

  const enabled = applyGst && (gstConfig ? gstConfig.gst_enabled !== false : true);
  const rate = enabled ? Number(gstConfig?.effective_gst_rate ?? gstConfig?.default_gst_rate ?? 0) : 0;

  const compState = (gstConfig?.state_name || 'Chhattisgarh').trim().toLowerCase();
  const compCode = (gstConfig?.state_code || '').trim();
  const buyState = (placeOfSupply || '').trim().toLowerCase();
  const buyCode = (buyerGstin || '').trim().length >= 2 ? buyerGstin.trim().slice(0, 2) : '';

  let isIntra = true;
  if (buyCode && compCode) {
    isIntra = buyCode === compCode;
  } else if (buyState && compState) {
    isIntra = buyState === compState;
  }

  let taxableAmount = round2(netPreTax);
  let totalTax = 0;
  if (enabled && rate > 0 && netPreTax > 0) {
    if (gstConfig?.is_price_inclusive_gst) {
      taxableAmount = round2(netPreTax / (1 + rate / 100));
      totalTax = round2(netPreTax - taxableAmount);
    } else {
      totalTax = round2((taxableAmount * rate) / 100);
    }
  }

  const cgstRate = isIntra ? round2(rate / 2) : 0;
  const sgstRate = isIntra ? round2(rate - cgstRate) : 0;
  const igstRate = isIntra ? 0 : round2(rate);
  const cgstAmount = isIntra ? round2(totalTax / 2) : 0;
  const sgstAmount = isIntra ? round2(totalTax - cgstAmount) : 0;
  const igstAmount = isIntra ? 0 : totalTax;

  const rawTotal = round2(taxableAmount + totalTax);
  let roundOffAmount = 0;
  let finalAmount = rawTotal;
  if (gstConfig?.round_off_enabled) {
    finalAmount = Math.round(rawTotal);
    roundOffAmount = round2(finalAmount - rawTotal);
  }

  return {
    baseAmount: round2(gross),
    discountAmount: round2(disc),
    additionalCharges: round2(charges),
    taxableAmount,
    gstRate: rate,
    cgstRate,
    sgstRate,
    igstRate,
    cgstAmount,
    sgstAmount,
    igstAmount,
    totalTax,
    roundOffAmount,
    finalAmount,
    isIntraState: isIntra,
  };
}
