import React, { useEffect, useMemo, useState } from 'react';
import {
  Package,
  Search,
  RefreshCw,
  Send,
  Save,
  ExternalLink,
  CheckCircle2,
  FileText,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import apiClient from '../api/client';

const STATUS_BADGE = {
  submitted: 'bg-slate-100 text-slate-700',
  under_review: 'bg-indigo-100 text-indigo-700',
  quoted: 'bg-blue-100 text-blue-700',
  revision_requested: 'bg-amber-100 text-amber-800',
  accepted: 'bg-emerald-100 text-emerald-700',
  converted: 'bg-emerald-100 text-emerald-800',
  rejected: 'bg-red-100 text-red-700',
};

const EMPTY_FORM = {
  bottle_water_cost: '0',
  sticker_material_cost: '0',
  printing_cost: '0',
  packaging_cost: '0',
  labour_production_cost: '0',
  transport_delivery_cost: '0',
  setup_design_cost: '0',
  wastage_allowance_cost: '0',
  other_charges: '0',
  calculation_type: 'MARGIN',
  target_percentage: '20',
  gst_rate: '18',
  is_gst_inclusive: false,
  include_breakdown_to_customer: false,
  quotation_validity_days: '15',
  delivery_estimate_days: '7',
  payment_terms: '50% advance, balance on dispatch',
  admin_notes: '',
  customer_notes: 'Quotation valid per custom branding specifications.',
};

export default function CustomPackRequests() {
  const navigate = useNavigate();
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingDraftId, setEditingDraftId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');

  const loadRequests = async () => {
    setLoading(true);
    setError('');
    try {
      const params = {};
      if (statusFilter) params.status = statusFilter;
      if (search.trim()) params.q = search.trim();
      const res = await apiClient.get('/api/orders/custom-requests/', { params });
      const list = res.data?.requests || [];
      setRequests(list);
      if (selected) {
        const refreshed = list.find((r) => r.id === selected.id);
        if (refreshed) selectRequest(refreshed);
      }
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to load custom pack requests.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRequests();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  const selectRequest = (req) => {
    setSelected(req);
    const aq = req?.active_quotation;
    if (aq) {
      setEditingDraftId(aq.status === 'DRAFT' ? aq.id : null);
      setForm({
        bottle_water_cost: String(aq.bottle_water_cost ?? '0'),
        sticker_material_cost: String(aq.sticker_material_cost ?? '0'),
        printing_cost: String(aq.printing_cost ?? '0'),
        packaging_cost: String(aq.packaging_cost ?? '0'),
        labour_production_cost: String(aq.labour_production_cost ?? '0'),
        transport_delivery_cost: String(aq.transport_delivery_cost ?? '0'),
        setup_design_cost: String(aq.setup_design_cost ?? '0'),
        wastage_allowance_cost: String(aq.wastage_allowance_cost ?? '0'),
        other_charges: String(aq.other_charges ?? '0'),
        calculation_type: aq.calculation_type || 'MARGIN',
        target_percentage: String(aq.target_percentage ?? '20'),
        gst_rate: String(aq.gst_rate ?? '18'),
        is_gst_inclusive: Boolean(aq.is_gst_inclusive),
        include_breakdown_to_customer: Boolean(aq.include_breakdown_to_customer),
        quotation_validity_days: String(aq.quotation_validity_days ?? '15'),
        delivery_estimate_days: String(aq.delivery_estimate_days ?? '7'),
        payment_terms: aq.payment_terms || '50% advance, balance on dispatch',
        admin_notes: aq.admin_notes || '',
        customer_notes: aq.customer_notes || 'Quotation valid per custom branding specifications.',
      });
    } else {
      setEditingDraftId(null);
      setForm(EMPTY_FORM);
    }
  };

  const preview = useMemo(() => {
    const n = (v) => parseFloat(v) || 0;
    const totalCost =
      n(form.bottle_water_cost) +
      n(form.sticker_material_cost) +
      n(form.printing_cost) +
      n(form.packaging_cost) +
      n(form.labour_production_cost) +
      n(form.transport_delivery_cost) +
      n(form.setup_design_cost) +
      n(form.wastage_allowance_cost);
    const pct = n(form.target_percentage);
    const sellingBefore =
      form.calculation_type === 'MARGIN'
        ? pct >= 100
          ? 0
          : totalCost / (1 - pct / 100)
        : totalCost * (1 + pct / 100);
    const preGst = sellingBefore + n(form.other_charges);
    const gstRate = n(form.gst_rate);
    let taxable = preGst;
    let gstAmount = 0;
    let finalTotal = preGst;
    if (form.is_gst_inclusive && gstRate > 0) {
      taxable = preGst / (1 + gstRate / 100);
      gstAmount = preGst - taxable;
      finalTotal = preGst;
    } else {
      gstAmount = (preGst * gstRate) / 100;
      finalTotal = taxable + gstAmount;
    }
    const qty = selected?.quantity || 1;
    const peti = selected?.peti_quantity || 0;
    const upb = selected?.units_per_peti || 24;
    const unitPrice = qty > 0 ? finalTotal / qty : 0;
    const petiPrice = peti > 0 ? finalTotal / peti : unitPrice * upb;
    return { totalCost, taxable, gstAmount, finalTotal, unitPrice, petiPrice };
  }, [form, selected]);

  const handleMarkUnderReview = async () => {
    if (!selected) return;
    try {
      await apiClient.patch(`/api/orders/custom-requests/${selected.id}/`, {
        status: 'under_review',
      });
      setToast('Marked as Under Review.');
      await loadRequests();
    } catch (err) {
      setError(err?.response?.data?.message || 'Could not update status.');
    }
  };

  const handleSaveQuotation = async (action) => {
    if (!selected || saving) return;
    setSaving(true);
    setError('');
    try {
      const payload = {
        ...form,
        ...(editingDraftId ? { quotation_id: editingDraftId } : {}),
        quotation_validity_days: parseInt(form.quotation_validity_days, 10) || 15,
        delivery_estimate_days: parseInt(form.delivery_estimate_days, 10) || 7,
        action,
      };
      const res = await apiClient.post(
        `/api/orders/custom-requests/${selected.id}/quotations/`,
        payload
      );
      setToast(res.data?.message || 'Quotation updated.');
      await loadRequests();
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to save quotation.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-4 md:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Package className="w-6 h-6 text-indigo-600" />
            Custom Pack Requests & Quotations
          </h1>
          <p className="text-sm text-slate-500">
            Review customer custom branding requests, calculate internal costs & GST, and send official quotations.
          </p>
        </div>
        <button
          onClick={loadRequests}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm font-semibold hover:bg-slate-50"
        >
          <RefreshCw className="w-4 h-4" />
          Refresh
        </button>
      </div>

      {toast && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-medium flex items-center justify-between">
          <span>{toast}</span>
          <button onClick={() => setToast('')}><X className="w-4 h-4" /></button>
        </div>
      )}
      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm font-medium">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadRequests()}
            placeholder="Search brand, customer, size, city..."
            className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
        >
          <option value="">All Statuses</option>
          <option value="submitted">Submitted</option>
          <option value="under_review">Under Review</option>
          <option value="quoted">Quoted</option>
          <option value="revision_requested">Revision Requested</option>
          <option value="converted">Converted to Order</option>
          <option value="rejected">Rejected</option>
        </select>
        <button
          onClick={loadRequests}
          className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-semibold hover:bg-indigo-700"
        >
          Search
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 font-semibold text-sm text-slate-700">
            Requests ({requests.length})
          </div>
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading...</div>
          ) : requests.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No custom pack requests found.</div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[70vh] overflow-y-auto">
              {requests.map((r) => (
                <button
                  key={r.id}
                  onClick={() => selectRequest(r)}
                  className={`w-full text-left p-4 hover:bg-slate-50 transition ${
                    selected?.id === r.id ? 'bg-indigo-50/70' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-bold text-slate-900 text-sm">
                      #{r.id} • {r.client_name}
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold uppercase ${
                        STATUS_BADGE[r.status] || 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {r.status}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 mt-1">
                    {r.customer_name} ({r.customer_phone || '-'}) • {r.delivery_city}
                  </div>
                  <div className="text-xs font-semibold text-sky-700 mt-1">
                    {r.bottle_size} •{' '}
                    {r.peti_quantity > 0
                      ? `${r.peti_quantity} Peti (${r.quantity} units)`
                      : `${r.quantity} units`}
                  </div>
                  {r.active_quotation && (
                    <div className="text-xs text-indigo-700 font-bold mt-1">
                      Quote v{r.active_quotation.version} ({r.active_quotation.status}): ₹
                      {Number(r.active_quotation.final_quotation_total || 0).toFixed(2)}
                    </div>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5 space-y-5">
          {!selected ? (
            <div className="py-16 text-center text-slate-400 text-sm">
              Select a Custom Pack Request from the left to inspect requirements and build a quotation.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    #{selected.id} — {selected.client_name}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Customer: {selected.customer_name} ({selected.customer_phone || '-'}) •{' '}
                    {selected.delivery_address}, {selected.delivery_city}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {selected.status === 'submitted' && (
                    <button
                      onClick={handleMarkUnderReview}
                      className="px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-bold hover:bg-indigo-100"
                    >
                      Mark Under Review
                    </button>
                  )}
                  {selected.converted_order_id && (
                    <button
                      onClick={() => navigate('/orders')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Order {selected.converted_order_code || `#${selected.converted_order_id}`}
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-xs bg-slate-50 p-3 rounded-lg">
                <div><span className="text-slate-500">Size:</span> <strong>{selected.bottle_size}</strong></div>
                <div><span className="text-slate-500">Bottle Type:</span> <strong>{selected.bottle_type}</strong></div>
                <div><span className="text-slate-500">Packaging:</span> <strong>{selected.packaging_type}</strong></div>
                <div><span className="text-slate-500">Quantity:</span> <strong>{selected.peti_quantity} Peti ({selected.quantity} units)</strong></div>
                <div><span className="text-slate-500">Label:</span> <strong>{selected.label_requirement || '-'}</strong></div>
                <div><span className="text-slate-500">Printing:</span> <strong>{selected.printing_requirement || '-'}</strong></div>
                {selected.additional_notes && (
                  <div className="col-span-full"><span className="text-slate-500">Notes:</span> <strong>{selected.additional_notes}</strong></div>
                )}
                {selected.artwork_url && (
                  <div className="col-span-full">
                    <a href={selected.artwork_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-indigo-600 font-bold hover:underline">
                      <ExternalLink className="w-3.5 h-3.5" /> View Uploaded Artwork
                    </a>
                  </div>
                )}
              </div>

              {selected.status !== 'converted' && (
                <div className="space-y-4">
                  <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                    <FileText className="w-4 h-4 text-indigo-600" />
                    Quotation Cost & Pricing Builder
                  </h3>

                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-xs">
                    {[
                      ['bottle_water_cost', 'Bottle & Water (₹)'],
                      ['sticker_material_cost', 'Sticker Material (₹)'],
                      ['printing_cost', 'Printing Cost (₹)'],
                      ['packaging_cost', 'Packaging / Carton (₹)'],
                      ['labour_production_cost', 'Labour & Prod (₹)'],
                      ['transport_delivery_cost', 'Transport / Freight (₹)'],
                      ['setup_design_cost', 'Setup / Design (₹)'],
                      ['wastage_allowance_cost', 'Wastage Allowance (₹)'],
                      ['other_charges', 'Other Charges (₹)'],
                    ].map(([key, label]) => (
                      <label key={key} className="block">
                        <span className="text-slate-600 font-semibold">{label}</span>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={form[key]}
                          onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                          className="mt-1 w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm"
                        />
                      </label>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                    <label className="block">
                      <span className="text-slate-600 font-semibold">Mode</span>
                      <select
                        value={form.calculation_type}
                        onChange={(e) => setForm((f) => ({ ...f, calculation_type: e.target.value }))}
                        className="mt-1 w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm bg-white"
                      >
                        <option value="MARGIN">Margin %</option>
                        <option value="MARKUP">Markup %</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-slate-600 font-semibold">Target %</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={form.target_percentage}
                        onChange={(e) => setForm((f) => ({ ...f, target_percentage: e.target.value }))}
                        className="mt-1 w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600 font-semibold">GST %</span>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.01"
                        value={form.gst_rate}
                        onChange={(e) => setForm((f) => ({ ...f, gst_rate: e.target.value }))}
                        className="mt-1 w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600 font-semibold">Validity (Days)</span>
                      <input
                        type="number"
                        min="1"
                        value={form.quotation_validity_days}
                        onChange={(e) => setForm((f) => ({ ...f, quotation_validity_days: e.target.value }))}
                        className="mt-1 w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <label className="block">
                      <span className="text-slate-600 font-semibold">Payment Terms</span>
                      <input
                        type="text"
                        value={form.payment_terms}
                        onChange={(e) => setForm((f) => ({ ...f, payment_terms: e.target.value }))}
                        className="mt-1 w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600 font-semibold">Delivery Estimate (Days)</span>
                      <input
                        type="number"
                        min="1"
                        value={form.delivery_estimate_days}
                        onChange={(e) => setForm((f) => ({ ...f, delivery_estimate_days: e.target.value }))}
                        className="mt-1 w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600 font-semibold">Customer Notes / Terms</span>
                      <textarea
                        rows={2}
                        value={form.customer_notes}
                        onChange={(e) => setForm((f) => ({ ...f, customer_notes: e.target.value }))}
                        className="mt-1 w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600 font-semibold">Internal Admin Notes (Hidden)</span>
                      <textarea
                        rows={2}
                        value={form.admin_notes}
                        onChange={(e) => setForm((f) => ({ ...f, admin_notes: e.target.value }))}
                        className="mt-1 w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap gap-6 text-xs font-semibold text-slate-700">
                    <label className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={form.is_gst_inclusive}
                        onChange={(e) => setForm((f) => ({ ...f, is_gst_inclusive: e.target.checked }))}
                      />
                      GST Inclusive Pricing
                    </label>
                    <label className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={form.include_breakdown_to_customer}
                        onChange={(e) => setForm((f) => ({ ...f, include_breakdown_to_customer: e.target.checked }))}
                      />
                      Include Cost Breakdown to Customer
                    </label>
                  </div>

                  <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4 grid grid-cols-2 md:grid-cols-3 gap-3 text-xs">
                    <div><span className="text-slate-600">Internal Cost:</span><div className="font-bold text-slate-900 text-sm">₹{preview.totalCost.toFixed(2)}</div></div>
                    <div><span className="text-slate-600">Subtotal (Pre-GST):</span><div className="font-bold text-slate-900 text-sm">₹{preview.taxable.toFixed(2)}</div></div>
                    <div><span className="text-slate-600">GST ({form.gst_rate}%):</span><div className="font-bold text-slate-900 text-sm">₹{preview.gstAmount.toFixed(2)}</div></div>
                    <div><span className="text-indigo-700 font-bold">Customer Final Total:</span><div className="font-black text-indigo-700 text-base">₹{preview.finalTotal.toFixed(2)}</div></div>
                    <div><span className="text-slate-600">Rate / Peti:</span><div className="font-bold text-slate-900 text-sm">₹{preview.petiPrice.toFixed(2)}</div></div>
                    <div><span className="text-slate-600">Rate / Unit:</span><div className="font-bold text-slate-900 text-sm">₹{preview.unitPrice.toFixed(2)}</div></div>
                  </div>

                  <div className="flex flex-wrap gap-3">
                    <button
                      disabled={saving}
                      onClick={() => handleSaveQuotation('SAVE_DRAFT')}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white text-sm font-semibold hover:bg-slate-50"
                    >
                      <Save className="w-4 h-4" />
                      Save Draft
                    </button>
                    <button
                      disabled={saving}
                      onClick={() => handleSaveQuotation('SEND_TO_CUSTOMER')}
                      className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700"
                    >
                      <Send className="w-4 h-4" />
                      {saving ? 'Sending...' : 'Send Quotation to Customer'}
                    </button>
                  </div>
                </div>
              )}

              {(selected.quotations || []).length > 0 && (
                <div className="border-t border-slate-100 pt-4">
                  <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">Quotation Version History</h4>
                  <div className="space-y-2">
                    {selected.quotations.map((q) => (
                      <div key={q.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs flex flex-wrap justify-between gap-2">
                        <div>
                          <strong>v{q.version}</strong> • <span className="font-semibold">{q.status}</span> • Valid until {q.valid_until || '-'}
                          {q.revision_reason && <div className="text-amber-700 mt-0.5">Customer note: {q.revision_reason}</div>}
                        </div>
                        <div className="font-bold text-indigo-700">₹{Number(q.final_quotation_total || 0).toFixed(2)}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
