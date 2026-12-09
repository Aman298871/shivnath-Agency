import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  Factory,
  Package,
  Layers,
  Plus,
  RefreshCw,
  AlertCircle,
  Truck,
  Check,
  ArrowUpRight,
  Warehouse,
  Sliders,
  Activity,
  History,
  CheckCheck,
  Edit3,
} from 'lucide-react';
import apiClient from '../api/client';
import Modal from '../components/common/Modal';
import StatusBadge from '../components/common/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useRealTime } from '../context/RealTimeContext';
import { fetchActiveGstConfig } from '../utils/gstConfig';

export default function PlantStock() {
  const { hasPermission } = useAuth();
  const { subscribe } = useRealTime();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const handledReqDeepLinkRef = useRef('');
  const initialTab = searchParams.get('tab') || 'batches';
  const [activeTab, setActiveTab] = useState(
    ['batches', 'requests', 'raw_materials', 'central_stock'].includes(initialTab) ? initialTab : 'batches'
  );

  // Data States
  const [batches, setBatches] = useState([]);
  const [stockRequests, setStockRequests] = useState([]);
  const [reqUrgentFilter, setReqUrgentFilter] = useState('ALL');
  const [rawMaterials, setRawMaterials] = useState([]);
  const [products, setProducts] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [actionMsg, setActionMsg] = useState('');

  // New Batch Modal State + BOM Preview
  const [isBatchModalOpen, setIsBatchModalOpen] = useState(false);
  const [batchNumber, setBatchNumber] = useState('');
  const [batchProductId, setBatchProductId] = useState('');
  const [batchQuantity, setBatchQuantity] = useState(500);
  const [batchExpiryDays, setBatchExpiryDays] = useState(180);
  const [batchBomPreview, setBatchBomPreview] = useState(null);
  const [isSubmittingBatch, setIsSubmittingBatch] = useState(false);
  const [batchError, setBatchError] = useState('');
  const [activeGstRate, setActiveGstRate] = useState(18);
  const [gstEnabled, setGstEnabled] = useState(true);

  const [isCustomBatch, setIsCustomBatch] = useState(false);
  const [customClientName, setCustomClientName] = useState('');
  const [customClientContact, setCustomClientContact] = useState('');
  const [customLinkedOrder, setCustomLinkedOrder] = useState('');
  const [customBottleSpec, setCustomBottleSpec] = useState('');
  const [customCapSpec, setCustomCapSpec] = useState('');
  const [customLabelReq, setCustomLabelReq] = useState('');
  const [customPrintingReq, setCustomPrintingReq] = useState('');
  const [customPackagingReq, setCustomPackagingReq] = useState('');
  const [customBrandingNotes, setCustomBrandingNotes] = useState('');
  const [customSpecialInstr, setCustomSpecialInstr] = useState('');
  const [customWorkflowStatus, setCustomWorkflowStatus] = useState('PRODUCTION_COMPLETED');
  const [customComponents, setCustomComponents] = useState([
    { component_name: 'Bottle', quantity_per_unit: '1', unit_price: '8.00', remarks: '' },
    { component_name: 'Cap', quantity_per_unit: '1', unit_price: '2.00', remarks: '' },
    { component_name: 'Sticker / Label', quantity_per_unit: '1', unit_price: '3.00', remarks: '' },
    { component_name: 'Printing / Branding', quantity_per_unit: '1', unit_price: '2.00', remarks: '' },
    { component_name: 'Liquid / Raw Material', quantity_per_unit: '1', unit_price: '12.00', remarks: '' },
    { component_name: 'Packaging', quantity_per_unit: '1', unit_price: '2.00', remarks: '' },
  ]);
  const [customPerUnitCharge, setCustomPerUnitCharge] = useState('0');
  const [customBatchCharge, setCustomBatchCharge] = useState('0');
  const [customDiscountAmt, setCustomDiscountAmt] = useState('0');
  const [customMarginType, setCustomMarginType] = useState('PERCENT');
  const [customMarginValue, setCustomMarginValue] = useState('15');
  const [customApplyGst, setCustomApplyGst] = useState(true);
  const [customAmountReceived, setCustomAmountReceived] = useState('0');
  const [customClientEmail, setCustomClientEmail] = useState('');
  const [customPackageName, setCustomPackageName] = useState('');
  const [customBottleSize, setCustomBottleSize] = useState('');
  const [customCartonType, setCustomCartonType] = useState('');
  const [customUnitsPerBox, setCustomUnitsPerBox] = useState('24');
  const [customTotalBoxes, setCustomTotalBoxes] = useState('');
  const [customUseBoxPackaging, setCustomUseBoxPackaging] = useState(true);
  const [customPricingBasis, setCustomPricingBasis] = useState('PER_UNIT'); // 'PER_UNIT' | 'PER_BOX'
  const [customEnteredPrice, setCustomEnteredPrice] = useState('');
  const [customRequiredDeliveryDate, setCustomRequiredDeliveryDate] = useState('');
  const [quotationCreatingId, setQuotationCreatingId] = useState(null);

  // Near Expiry & Expired Stock State
  const [nearExpiryData, setNearExpiryData] = useState({ counts: {}, batches: [] });
  const [nearExpiryFilter, setNearExpiryFilter] = useState('at_risk');
  const [nearExpirySearch, setNearExpirySearch] = useState('');
  const [nearExpiryLocation, setNearExpiryLocation] = useState('');
  const [clearanceBatch, setClearanceBatch] = useState(null);
  const [clearanceAction, setClearanceAction] = useState('DISCOUNT_CLEARANCE');
  const [clearanceReason, setClearanceReason] = useState('');
  const [clearanceQty, setClearanceQty] = useState('');
  const [clearanceDiscountPct, setClearanceDiscountPct] = useState('20');
  const [clearanceSaving, setClearanceSaving] = useState(false);

  // Simple Stock In / Out (Product Aaya / Gaya) Modal State
  const [isMovementOpen, setIsMovementOpen] = useState(false);
  const [movType, setMovType] = useState('STOCK_IN');
  const [movEntityType, setMovEntityType] = useState('PRODUCT');
  const [movEntityId, setMovEntityId] = useState('');
  const [movUnitMode, setMovUnitMode] = useState('PETI');
  const [movQty, setMovQty] = useState('1');
  const [movReason, setMovReason] = useState('Customer order');
  const [movSupplier, setMovSupplier] = useState('');
  const [movRef, setMovRef] = useState('');
  const [movNotes, setMovNotes] = useState('');
  const [movSaving, setMovSaving] = useState(false);

  const [costingBatch, setCostingBatch] = useState(null);
  const [costingSaving, setCostingSaving] = useState(false);

  const [statusModalReq, setStatusModalReq] = useState(null);
  const [targetOrderStatus, setTargetOrderStatus] = useState('UNDER_REVIEW');
  const [statusNotes, setStatusNotes] = useState('');
  const [statusUpdating, setStatusUpdating] = useState(false);

  // Batch Collection / Dispatch Modal State
  const [selectedBatchForCollection, setSelectedBatchForCollection] = useState(null);
  const [collectionQty, setCollectionQty] = useState('');
  const [collectionClient, setCollectionClient] = useState('');
  const [collectionNotes, setCollectionNotes] = useState('');
  const [collectionPayStatus, setCollectionPayStatus] = useState('PAID');
  const [collectionPayMethod, setCollectionPayMethod] = useState('CASH');
  const [isCollecting, setIsCollecting] = useState(false);
  const [collectionError, setCollectionError] = useState('');

  // Batch Adjustment & History Modals
  const [adjustBatchModal, setAdjustBatchModal] = useState(null);
  const [batchAdjType, setBatchAdjType] = useState('ADD');
  const [batchAdjQty, setBatchAdjQty] = useState('');
  const [batchAdjReason, setBatchAdjReason] = useState('');
  const [batchHistoryModal, setBatchHistoryModal] = useState(null);
  const [batchHistoryList, setBatchHistoryList] = useState([]);

  // Stock Request Dispatch & Live Tracker Modals
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [dispatchNotes, setDispatchNotes] = useState('');
  const [isDispatching, setIsDispatching] = useState(false);
  const [dispatchError, setDispatchError] = useState('');

  const [trackerModalReq, setTrackerModalReq] = useState(null);
  const [trackerData, setTrackerData] = useState(null);
  const [trackerLoading, setTrackerLoading] = useState(false);
  const [isFulfillingAll, setIsFulfillingAll] = useState(false);
  const [isFulfillingSingle, setIsFulfillingSingle] = useState(false);

  // Product Stock Adjustment State
  const [selectedAdjustProduct, setSelectedAdjustProduct] = useState(null);
  const [adjustStockQty, setAdjustStockQty] = useState('');
  const [adjustStockReason, setAdjustStockReason] = useState('Manual Stock Audit Correction');
  const [isSubmittingAdjust, setIsSubmittingAdjust] = useState(false);
  const [adjustStockError, setAdjustStockError] = useState('');

  // New / Edit Raw Material Modal State
  const [isRawModalOpen, setIsRawModalOpen] = useState(false);
  const [editingRawMaterial, setEditingRawMaterial] = useState(null);
  const [rawName, setRawName] = useState('');
  const [rawCategory, setRawCategory] = useState('preform');
  const [rawSku, setRawSku] = useState('');
  const [rawQuantity, setRawQuantity] = useState(1000);
  const [rawUnit, setRawUnit] = useState('pcs');
  const [rawMinLevel, setRawMinLevel] = useState(500);
  const [rawCost, setRawCost] = useState('1.50');
  const [isSubmittingRaw, setIsSubmittingRaw] = useState(false);
  const [rawError, setRawError] = useState('');

  const switchTab = (tab) => {
    setActiveTab(tab);
    setSearchParams(tab === 'batches' ? {} : { tab });
  };

  useEffect(() => {
    const t = searchParams.get('tab');
    if (t && ['batches', 'requests', 'raw_materials', 'central_stock', 'near_expiry'].includes(t) && t !== activeTab) {
      setActiveTab(t);
    }
  }, [searchParams, activeTab]);

  const fetchNearExpiry = useCallback(async (cat = nearExpiryFilter, q = nearExpirySearch, loc = nearExpiryLocation) => {
    try {
      const params = new URLSearchParams();
      if (cat) params.set('category', cat);
      if (q) params.set('search', q);
      if (loc) params.set('location', loc);
      const res = await apiClient.get(`/api/inventory/near-expiry-stock/?${params.toString()}`);
      setNearExpiryData({
        counts: res.data?.counts || {},
        batches: res.data?.batches || [],
      });
    } catch {
      // non-fatal
    }
  }, [nearExpiryFilter, nearExpirySearch, nearExpiryLocation]);

  const fetchPlantData = useCallback(async () => {
    try {
      setIsLoading(true);
      const [batchesRes, reqRes, rawRes, prodsRes] = await Promise.all([
        apiClient.get('/api/inventory/production-batches/').catch(() => ({ data: [] })),
        apiClient.get('/api/inventory/dealer-stock-requests/').catch(() => ({ data: [] })),
        apiClient.get('/api/inventory/raw-materials/').catch(() => ({ data: [] })),
        apiClient.get('/api/products/?all=true').catch(() => ({ data: [] })),
      ]);
      fetchNearExpiry();

      setBatches(batchesRes.data?.batches || batchesRes.data?.results || (Array.isArray(batchesRes.data) ? batchesRes.data : []));
      setStockRequests(reqRes.data?.requests || reqRes.data?.results || (Array.isArray(reqRes.data) ? reqRes.data : []));
      setRawMaterials(rawRes.data?.raw_materials || rawRes.data?.results || (Array.isArray(rawRes.data) ? rawRes.data : []));

      const pList = prodsRes.data?.products || prodsRes.data?.results || (Array.isArray(prodsRes.data) ? prodsRes.data : []);
      setProducts(pList);
      if (pList.length > 0 && !batchProductId) {
        setBatchProductId(pList[0].id.toString());
      }
    } catch (err) {
      console.warn('Plant Stock fetch error:', err);
    } finally {
      setIsLoading(false);
    }
  }, [batchProductId]);

  useEffect(() => {
    fetchPlantData();
    const unsubs = [
      subscribe?.('stock_request.created', fetchPlantData),
      subscribe?.('stock_request.updated', fetchPlantData),
      subscribe?.('inventory.adjusted', fetchPlantData),
    ];
    return () => unsubs.forEach((u) => typeof u === 'function' && u());
  }, [fetchPlantData, subscribe]);

  // Auto-open Live Tracker modal when routed via notification (?requestId=<id>)
  useEffect(() => {
    const reqId = searchParams.get('requestId');
    if (!reqId || handledReqDeepLinkRef.current === reqId) return;
    const found = stockRequests.find((r) => String(r.id) === String(reqId));
    if (found) {
      handledReqDeepLinkRef.current = reqId;
      setActiveTab('requests');
      openLiveTracker(found);
      const next = new URLSearchParams(searchParams);
      next.delete('requestId');
      setSearchParams(next, { replace: true });
    } else if (!isLoading) {
      handledReqDeepLinkRef.current = reqId;
      setActiveTab('requests');
      openLiveTracker({ id: Number(reqId) || reqId, request_number: `SR-#${reqId}` });
      const next = new URLSearchParams(searchParams);
      next.delete('requestId');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, stockRequests, isLoading, setSearchParams]);

  // Fetch BOM validation preview when Produce Batch modal opens or SKU changes
  useEffect(() => {
    if (!isBatchModalOpen || !batchProductId) return;
    let active = true;
    apiClient
      .get(`/api/products/${batchProductId}/bom/`)
      .then((res) => {
        if (active) setBatchBomPreview(res.data?.bom || res.data || null);
      })
      .catch(() => {
        if (active) setBatchBomPreview(null);
      });
    return () => {
      active = false;
    };
  }, [isBatchModalOpen, batchProductId]);

  const openNewBatchModal = (presetProductId = null, presetQty = null) => {
    setBatchError('');
    setBatchNumber(`SHV-${Date.now().toString().slice(-6)}`);
    if (presetProductId) {
      setBatchProductId(String(presetProductId));
    } else if (!batchProductId && products.length > 0) {
      setBatchProductId(String(products[0].id));
    }
    if (presetQty) setBatchQuantity(presetQty);
    fetchActiveGstConfig(true).then((cfg) => {
      setActiveGstRate(Number(cfg?.effective_gst_rate ?? cfg?.default_gst_rate ?? 0));
      setGstEnabled(Boolean(cfg?.gst_enabled !== false));
      setCustomApplyGst(Boolean(cfg?.gst_enabled !== false));
    });
    setBatchError('');
    setIsBatchModalOpen(true);
  };

  const computeLiveCustomPricing = (qtyUnits, comps, perUnitChg, batchChg, mType, mVal, applyGstFlag, gstPct, receivedAmt, basisOverride, enteredOverride, boxEnabledOverride) => {
    const useBox = boxEnabledOverride !== undefined ? boxEnabledOverride : customUseBoxPackaging;
    const basis = (basisOverride || customPricingBasis || 'PER_UNIT').toUpperCase();
    const isPerBox = basis === 'PER_BOX';
    const upb = useBox ? Math.max(1, parseInt(customUnitsPerBox || 24, 10)) : 1;
    const boxes = useBox ? Math.max(0, parseInt(customTotalBoxes || 0, 10)) : 0;
    const totalBottles = Math.max(0, parseInt(qtyUnits || 0, 10));
    const completePeti = useBox ? Math.floor(totalBottles / upb) : 0;
    const looseBottles = useBox ? (totalBottles % upb) : totalBottles;
    const petiQty = useBox ? (boxes > 0 ? boxes : (completePeti + (looseBottles > 0 ? looseBottles / upb : 0))) : 0;
    const denomQty = isPerBox ? Math.max(1, petiQty) : totalBottles;

    const compSum = comps.reduce((s, c) => {
      if (!String(c.component_name || '').trim()) return s;
      return s + (parseFloat(c.quantity_per_unit || 0) * parseFloat(c.unit_price || 0));
    }, 0);
    const costPerBottle = isPerBox ? (compSum / upb) : compSum;
    const costPerPeti = isPerBox ? compSum : (compSum * upb);
    const batchProdCost = isPerBox ? (costPerPeti * petiQty) : (costPerBottle * totalBottles);

    const puCharge = parseFloat(perUnitChg || 0);
    const bCharge = parseFloat(batchChg || 0);
    const effBasisCost = compSum + puCharge + (denomQty > 0 ? bCharge / denomQty : 0);

    const enteredVal = enteredOverride !== undefined ? enteredOverride : customEnteredPrice;
    const hasEntered = enteredVal !== '' && enteredVal !== null && !Number.isNaN(parseFloat(enteredVal)) && parseFloat(enteredVal) >= 0;

    let sellingPerBasis = 0;
    let totalOrderAmt = 0;
    if (hasEntered) {
      sellingPerBasis = Math.round(parseFloat(enteredVal) * 100) / 100;
      const basicTotal = Math.round((sellingPerBasis * (isPerBox ? petiQty : totalBottles)) * 100) / 100;
      const extraTotal = Math.round(((puCharge * (isPerBox ? petiQty : totalBottles)) + bCharge) * 100) / 100;
      totalOrderAmt = Math.round((basicTotal + extraTotal) * 100) / 100;
    } else {
      const mv = parseFloat(mVal || 0);
      if (mType === 'PERCENT') {
        sellingPerBasis = effBasisCost * (1 + (mv / 100));
      } else if (mType === 'FLAT_PER_UNIT') {
        sellingPerBasis = effBasisCost + mv;
      } else {
        sellingPerBasis = effBasisCost;
      }
      sellingPerBasis = Math.round(sellingPerBasis * 100) / 100;
      totalOrderAmt = Math.round((sellingPerBasis * (isPerBox ? petiQty : totalBottles)) * 100) / 100;
    }

    const sellingPerUnit = isPerBox ? Math.round((sellingPerBasis / upb) * 100) / 100 : sellingPerBasis;
    const sellingPerPeti = isPerBox ? sellingPerBasis : Math.round((sellingPerBasis * upb) * 100) / 100;
    const disc = Math.max(0, parseFloat(customDiscountAmt || 0));
    const taxableAmt = Math.max(0, Math.round((totalOrderAmt - disc) * 100) / 100);
    const effGst = applyGstFlag && gstEnabled ? Number(gstPct || 0) : 0;
    const gstAmt = Math.round((taxableAmt * effGst / 100) * 100) / 100;
    const finalAmt = Math.round((taxableAmt + gstAmt) * 100) / 100;
    const recAmt = parseFloat(receivedAmt || 0);
    return {
      basis,
      isPerBox,
      useBox,
      hasEntered,
      enteredRate: hasEntered ? sellingPerBasis : null,
      qty: totalBottles,
      petiQty,
      completePeti,
      looseBottles,
      upb,
      unitCompCost: Math.round(costPerBottle * 100) / 100,
      costPerPeti: Math.round(costPerPeti * 100) / 100,
      batchProdCost: Math.round(batchProdCost * 100) / 100,
      sellingPerUnit,
      sellingPerPeti,
      totalOrderAmt,
      disc,
      taxableAmt,
      effGst,
      gstAmt,
      finalAmt,
      balanceDue: Math.max(0, Math.round((finalAmt - recAmt) * 100) / 100),
    };
  };

  const handleCreateBatch = async (e) => {
    e.preventDefault();
    const parsedProdId = parseInt(batchProductId, 10);
    if (!parsedProdId || Number.isNaN(parsedProdId)) {
      setBatchError('Please select a Finished Product SKU (or verify the backend server is running).');
      return;
    }
    setIsSubmittingBatch(true);
    setBatchError('');
    try {
      const mfgDate = new Date().toISOString().split('T')[0];
      const expDate = new Date(Date.now() + Number(batchExpiryDays || 180) * 86400000).toISOString().split('T')[0];
      const payload = {
        batch_number: batchNumber.trim(),
        product: parsedProdId,
        quantity_manufactured: parseInt(batchQuantity, 10),
        manufacturing_date: mfgDate,
        manufacture_date: mfgDate,
        expiry_date: expDate,
      };
      if (isCustomBatch) {
        payload.is_custom_batch = true;
        payload.client_name = customClientName.trim();
        payload.client_contact = customClientContact.trim();
        payload.client_email = customClientEmail.trim();
        payload.package_name = customPackageName.trim();
        payload.bottle_size = customBottleSize.trim();
        payload.carton_type = customCartonType.trim();
        const parsedUpb = customUseBoxPackaging ? (parseInt(customUnitsPerBox || 0, 10) || 0) : 1;
        const parsedBoxes = customUseBoxPackaging ? (parseInt(customTotalBoxes || 0, 10) || 0) : 0;
        if (customPricingBasis === 'PER_BOX' && (!customUseBoxPackaging || parsedBoxes <= 0 || parsedUpb <= 0)) {
          setBatchError('Per Box / Peti pricing requires Total Boxes > 0 and Units per Box > 0.');
          setIsSubmittingBatch(false);
          return;
        }
        if (customEnteredPrice !== '' && parseFloat(customEnteredPrice) < 0) {
          setBatchError('Entered price cannot be negative.');
          setIsSubmittingBatch(false);
          return;
        }
        payload.units_per_box = parsedUpb;
        payload.total_boxes = parsedBoxes;
        payload.pricing_basis = customPricingBasis;
        payload.costing_unit = customPricingBasis === 'PER_BOX' ? 'PETI' : 'UNIT';
        if (customEnteredPrice !== '' && !Number.isNaN(parseFloat(customEnteredPrice))) {
          payload.entered_price = parseFloat(customEnteredPrice);
        }
        if (customRequiredDeliveryDate) payload.required_delivery_date = customRequiredDeliveryDate;
        if (customLinkedOrder.trim()) payload.linked_order = customLinkedOrder.trim();
        payload.bottle_specification = customBottleSpec.trim();
        payload.cap_specification = customCapSpec.trim();
        payload.label_requirement = customLabelReq.trim();
        payload.printing_requirement = customPrintingReq.trim();
        payload.packaging_requirement = customPackagingReq.trim();
        payload.branding_requirement = customBrandingNotes.trim();
        payload.special_instructions = customSpecialInstr.trim();
        payload.custom_workflow_status = customWorkflowStatus;
        payload.discount_amount = parseFloat(customDiscountAmt || 0);
        payload.component_costs = customComponents
          .filter((c) => c.component_name.trim())
          .map((c) => ({
            component_name: c.component_name.trim(),
            quantity_per_unit: parseFloat(c.quantity_per_unit || 1),
            unit_price: parseFloat(c.unit_price || 0),
            remarks: c.remarks || '',
          }));
        payload.per_unit_additional_charges = parseFloat(customPerUnitCharge || 0);
        payload.additional_charges = parseFloat(customBatchCharge || 0);
        payload.margin_type = customMarginType;
        payload.margin_value = parseFloat(customMarginValue || 0);
        payload.apply_gst = customApplyGst;
        payload.amount_received = parseFloat(customAmountReceived || 0);
      }
      await apiClient.post('/api/inventory/production-batches/', payload);
      setIsBatchModalOpen(false);
      setIsCustomBatch(false);
      setCustomClientName('');
      setActionMsg('Production batch recorded & raw materials / custom costing saved.');
      fetchPlantData();
      if (trackerModalReq) openLiveTracker(trackerModalReq);
    } catch (err) {
      setBatchError(err.response?.data?.message || err.response?.data?.error || err.message || 'Failed to record batch');
    } finally {
      setIsSubmittingBatch(false);
    }
  };

  const openCostingModal = (batch) => {
    fetchActiveGstConfig(true).then((cfg) => {
      setActiveGstRate(Number(cfg?.effective_gst_rate ?? cfg?.default_gst_rate ?? 0));
      setGstEnabled(Boolean(cfg?.gst_enabled !== false));
    });
    setCostingBatch(batch);
    setCustomClientName(batch.client_name || '');
    setCustomClientContact(batch.client_contact || '');
    setCustomClientEmail(batch.client_email || '');
    setCustomPackageName(batch.package_name || '');
    setCustomBottleSize(batch.bottle_size || '');
    setCustomCartonType(batch.carton_type || '');
    setCustomUnitsPerBox(String(batch.units_per_box ?? 24));
    setCustomTotalBoxes(String(batch.total_boxes ?? ''));
    setCustomUseBoxPackaging((batch.total_boxes ?? 0) > 0 || (batch.units_per_box ?? 1) > 1);
    setCustomPricingBasis(batch.pricing_basis || (batch.costing_unit === 'PETI' ? 'PER_BOX' : 'PER_UNIT'));
    setCustomEnteredPrice(batch.entered_price !== null && batch.entered_price !== undefined ? String(batch.entered_price) : '');
    setCustomRequiredDeliveryDate(batch.required_delivery_date || '');
    setCustomLinkedOrder(batch.linked_order_code || (batch.linked_order ? String(batch.linked_order) : ''));
    setCustomBottleSpec(batch.bottle_specification || '');
    setCustomCapSpec(batch.cap_specification || '');
    setCustomLabelReq(batch.label_requirement || '');
    setCustomPrintingReq(batch.printing_requirement || '');
    setCustomPackagingReq(batch.packaging_requirement || '');
    setCustomBrandingNotes(batch.branding_requirement || '');
    setCustomSpecialInstr(batch.special_instructions || '');
    setCustomWorkflowStatus(batch.custom_workflow_status || 'PRODUCTION_COMPLETED');
    setCustomDiscountAmt(String(batch.discount_amount ?? 0));
    setCustomComponents(
      batch.component_costs && batch.component_costs.length > 0
        ? batch.component_costs.map((c) => ({
          component_name: c.component_name || '',
          quantity_per_unit: String(c.quantity_per_unit ?? 1),
          unit_price: String(c.unit_price ?? 0),
          remarks: c.remarks || '',
        }))
        : [{ component_name: 'Bottling + Packaging', quantity_per_unit: '1', unit_price: String(batch.unit_production_cost || 0), remarks: '' }]
    );
    setCustomPerUnitCharge(String(batch.per_unit_additional_charges ?? 0));
    setCustomBatchCharge(String(batch.additional_charges ?? 0));
    setCustomMarginType(batch.margin_type || 'NONE');
    setCustomMarginValue(String(batch.margin_value ?? 0));
    setCustomApplyGst(Number(batch.gst_rate ?? 0) > 0);
    setCustomAmountReceived(String(batch.amount_received ?? 0));
  };

  const handleGenerateQuotation = async (batch) => {
    setQuotationCreatingId(batch.id);
    try {
      const res = await apiClient.post(`/api/inventory/production-batches/${batch.id}/create-quotation/`);
      setActionMsg(res.data?.message || `Quotation ${res.data?.quotation_number || ''} linked to batch ${batch.batch_number}.`);
      fetchPlantData();
    } catch (err) {
      alert(err.response?.data?.error || err.message || 'Failed to generate quotation.');
    } finally {
      setQuotationCreatingId(null);
    }
  };

  const handleStockMovementSubmit = async (e) => {
    e.preventDefault();
    const activeProducts = products.filter((p) => (p.status || 'Active').toLowerCase() === 'active');
    const itemsList = movEntityType === 'PRODUCT' ? activeProducts : rawMaterials.filter((r) => r.is_active !== false);
    const targetId = movEntityId || (itemsList[0]?.id ? String(itemsList[0].id) : '');
    if (!targetId || !movQty) {
      alert('Please select a valid product/material and quantity.');
      return;
    }
    setMovSaving(true);
    try {
      const res = await apiClient.post('/api/inventory/stock-movement/', {
        movement_type: movType,
        entity_type: movEntityType,
        entity_id: parseInt(targetId, 10),
        unit_mode: movUnitMode,
        quantity: parseFloat(movQty),
        reason: movType === 'STOCK_OUT' ? movReason : 'Stock Received',
        supplier_name: movSupplier.trim(),
        reference: movRef.trim(),
        notes: movNotes.trim(),
      });
      setActionMsg(res.data?.message || 'Stock movement saved.');
      setIsMovementOpen(false);
      setMovQty('1');
      setMovNotes('');
      setActiveTab(movEntityType === 'RAW_MATERIAL' ? 'raw_materials' : 'central_stock');
      await fetchPlantData();
    } catch (err) {
      alert(err.response?.data?.error || err.message || 'Stock movement failed.');
    } finally {
      setMovSaving(false);
    }
  };

  const handleClearanceSubmit = async (e) => {
    e.preventDefault();
    if (!clearanceBatch) return;
    setClearanceSaving(true);
    try {
      const res = await apiClient.post(`/api/inventory/near-expiry-stock/${clearanceBatch.id}/clearance/`, {
        action: clearanceAction,
        reason: clearanceReason.trim(),
        quantity: clearanceAction === 'DISCOUNT_CLEARANCE' ? undefined : parseInt(clearanceQty || clearanceBatch.quantity_remaining, 10),
        discount_percent: clearanceAction === 'DISCOUNT_CLEARANCE' ? parseFloat(clearanceDiscountPct || 0) : 0,
      });
      setActionMsg(res.data?.message || 'Stock clearance recorded.');
      setClearanceBatch(null);
      setClearanceReason('');
      fetchPlantData();
    } catch (err) {
      alert(err.response?.data?.error || err.message || 'Failed to record clearance.');
    } finally {
      setClearanceSaving(false);
    }
  };

  const handleSaveBatchCosting = async (e) => {
    e.preventDefault();
    if (!costingBatch) return;
    setCostingSaving(true);
    try {
      const res = await apiClient.patch(`/api/inventory/production-batches/${costingBatch.id}/custom-pricing/`, {
        client_name: customClientName.trim(),
        client_contact: customClientContact.trim(),
        bottle_specification: customBottleSpec.trim(),
        cap_specification: customCapSpec.trim(),
        label_requirement: customLabelReq.trim(),
        printing_requirement: customPrintingReq.trim(),
        packaging_requirement: customPackagingReq.trim(),
        branding_requirement: customBrandingNotes.trim(),
        special_instructions: customSpecialInstr.trim(),
        custom_workflow_status: customWorkflowStatus,
        pricing_basis: customPricingBasis,
        costing_unit: customPricingBasis === 'PER_BOX' ? 'PETI' : 'UNIT',
        entered_price: customEnteredPrice !== '' && !Number.isNaN(parseFloat(customEnteredPrice)) ? parseFloat(customEnteredPrice) : null,
        units_per_box: customUseBoxPackaging ? (parseInt(customUnitsPerBox || 24, 10) || 24) : 1,
        total_boxes: customUseBoxPackaging ? (parseInt(customTotalBoxes || 0, 10) || 0) : 0,
        discount_amount: parseFloat(customDiscountAmt || 0),
        component_costs: customComponents
          .filter((c) => c.component_name.trim())
          .map((c) => ({
            component_name: c.component_name.trim(),
            quantity_per_unit: parseFloat(c.quantity_per_unit || 1),
            unit_price: parseFloat(c.unit_price || 0),
            remarks: c.remarks || '',
          })),
        per_unit_additional_charges: parseFloat(customPerUnitCharge || 0),
        additional_charges: parseFloat(customBatchCharge || 0),
        margin_type: customMarginType,
        margin_value: parseFloat(customMarginValue || 0),
        apply_gst: customApplyGst,
        amount_received: parseFloat(customAmountReceived || 0),
      });
      setActionMsg(res.data?.message || 'Batch custom costing updated.');
      setCostingBatch(null);
      fetchPlantData();
    } catch (err) {
      alert(err.response?.data?.message || err.response?.data?.error || 'Failed to update batch costing');
    } finally {
      setCostingSaving(false);
    }
  };

  const handleUpdateOrderStatus = async (e) => {
    e.preventDefault();
    if (!statusModalReq) return;
    setStatusUpdating(true);
    try {
      const res = await apiClient.patch(`/api/inventory/dealer-stock-requests/${statusModalReq.id}/status/`, {
        status: targetOrderStatus,
        notes: statusNotes.trim(),
      });
      setActionMsg(res.data?.message || 'Dealer order status updated.');
      setStatusModalReq(null);
      setStatusNotes('');
      fetchPlantData();
    } catch (err) {
      alert(err.response?.data?.message || err.response?.data?.error || 'Status transition failed');
    } finally {
      setStatusUpdating(false);
    }
  };

  const handleRecordCollection = async (e) => {
    e.preventDefault();
    if (!selectedBatchForCollection || !collectionQty) return;
    setIsCollecting(true);
    setCollectionError('');
    try {
      await apiClient.post(`/api/inventory/production-batches/${selectedBatchForCollection.id}/collection/`, {
        quantity_collected: parseInt(collectionQty, 10),
        client_name: collectionClient.trim() || 'Central Plant Client / Dealer',
        notes: collectionNotes.trim(),
        payment_status: collectionPayStatus,
        payment_method: collectionPayMethod,
      });
      setSelectedBatchForCollection(null);
      setCollectionQty('');
      setCollectionClient('');
      setCollectionNotes('');
      setActionMsg('Batch dispatch/collection recorded.');
      fetchPlantData();
    } catch (err) {
      setCollectionError(err.response?.data?.error || err.response?.data?.message || err.message || 'Failed to record collection');
    } finally {
      setIsCollecting(false);
    }
  };

  const handleBatchAdjustment = async (e) => {
    e.preventDefault();
    if (!adjustBatchModal || !batchAdjQty || !batchAdjReason.trim()) return;
    try {
      await apiClient.post(`/api/inventory/production-batches/${adjustBatchModal.id}/adjustment/`, {
        adjustment_type: batchAdjType,
        quantity: parseInt(batchAdjQty, 10),
        reason: batchAdjReason.trim(),
      });
      setAdjustBatchModal(null);
      setBatchAdjQty('');
      setBatchAdjReason('');
      setActionMsg('Batch stock adjusted successfully.');
      fetchPlantData();
    } catch (err) {
      alert(err.response?.data?.message || err.response?.data?.error || err.message);
    }
  };

  const openBatchHistory = async (batch) => {
    setBatchHistoryModal(batch);
    setBatchHistoryList([]);
    try {
      const res = await apiClient.get(`/api/inventory/production-batches/${batch.id}/history/`);
      setBatchHistoryList(res.data?.history || res.data?.results || (Array.isArray(res.data) ? res.data : []));
    } catch (err) {
      console.warn('Batch history fetch error:', err);
    }
  };

  const openLiveTracker = async (req) => {
    setTrackerModalReq(req);
    setTrackerLoading(true);
    try {
      const res = await apiClient.get(`/api/inventory/dealer-stock-requests/${req.id}/fulfillment/`);
      setTrackerData(res.data?.fulfillment || res.data || null);
    } catch (err) {
      console.warn('Live tracker fetch error:', err);
      setTrackerData(null);
    } finally {
      setTrackerLoading(false);
    }
  };

  const handleFulfillSingle = async (reqId) => {
    setIsFulfillingSingle(true);
    try {
      const res = await apiClient.post(`/api/inventory/dealer-stock-requests/${reqId}/fulfill/`, {
        auto_receive: false,
      });
      setActionMsg(res.data?.message || 'Stock request fulfilled & completed atomically.');
      setTrackerModalReq(null);
      fetchPlantData();
    } catch (err) {
      alert(err.response?.data?.message || err.response?.data?.error || err.message || 'Fulfillment failed');
    } finally {
      setIsFulfillingSingle(false);
    }
  };

  const handleFulfillAll = async () => {
    if (!window.confirm('Atomically fulfill ALL pending/approved franchise stock requests using available plant batches?')) return;
    setIsFulfillingAll(true);
    try {
      const res = await apiClient.post('/api/inventory/dealer-stock-requests/fulfill-all/', { auto_receive: false });
      setActionMsg(res.data?.message || 'All eligible franchise stock requests fulfilled.');
      fetchPlantData();
    } catch (err) {
      alert(err.response?.data?.message || err.response?.data?.error || err.message || 'Bulk fulfillment failed');
    } finally {
      setIsFulfillingAll(false);
    }
  };

  const handleDispatchStockRequest = async () => {
    if (!selectedRequest) return;
    setIsDispatching(true);
    setDispatchError('');
    try {
      await apiClient.post(`/api/inventory/dealer-stock-requests/${selectedRequest.id}/dispatch/`, {
        notes: dispatchNotes || 'Stock dispatched from Central Bottling Plant',
      });
      setSelectedRequest(null);
      setDispatchNotes('');
      setActionMsg('Stock request dispatched.');
      fetchPlantData();
    } catch (err) {
      setDispatchError(err.response?.data?.message || err.response?.data?.error || err.message || 'Failed to dispatch request');
    } finally {
      setIsDispatching(false);
    }
  };

  const openAddRawModal = () => {
    setEditingRawMaterial(null);
    setRawName('');
    setRawCategory('preform');
    setRawSku('');
    setRawQuantity(1000);
    setRawUnit('pcs');
    setRawMinLevel(500);
    setRawCost('1.50');
    setRawError('');
    setIsRawModalOpen(true);
  };

  const openEditRawModal = (rm) => {
    setEditingRawMaterial(rm);
    setRawName(rm.name || '');
    setRawCategory(rm.category || 'preform');
    setRawSku(rm.sku || '');
    setRawQuantity(rm.current_stock ?? 0);
    setRawUnit(rm.unit_of_measure || 'pcs');
    setRawMinLevel(rm.reorder_level ?? rm.minimum_stock_level ?? 500);
    setRawCost(String(rm.unit_cost ?? '1.50'));
    setRawError('');
    setIsRawModalOpen(true);
  };

  const handleSaveRawMaterial = async (e) => {
    e.preventDefault();
    setIsSubmittingRaw(true);
    setRawError('');
    const payload = {
      name: rawName.trim(),
      category: rawCategory,
      sku: rawSku.trim() || `RM-${rawCategory.slice(0, 3).toUpperCase()}-${Date.now().toString().slice(-4)}`,
      current_stock: parseFloat(rawQuantity || 0),
      unit_of_measure: rawUnit,
      reorder_level: parseFloat(rawMinLevel || 0),
      minimum_stock_level: parseFloat(rawMinLevel || 0),
      unit_cost: parseFloat(rawCost || 0),
    };
    try {
      if (editingRawMaterial) {
        await apiClient.patch(`/api/inventory/raw-materials/${editingRawMaterial.id}/`, payload);
        setActionMsg('Raw material updated.');
      } else {
        await apiClient.post('/api/inventory/raw-materials/', payload);
        setActionMsg('New raw material added to inventory.');
      }
      setIsRawModalOpen(false);
      fetchPlantData();
    } catch (err) {
      setRawError(err.response?.data?.message || err.response?.data?.error || JSON.stringify(err.response?.data || '') || err.message);
    } finally {
      setIsSubmittingRaw(false);
    }
  };

  const handleAdjustProductStock = async (e) => {
    e.preventDefault();
    if (!selectedAdjustProduct || !adjustStockQty) return;
    setIsSubmittingAdjust(true);
    setAdjustStockError('');
    try {
      await apiClient.post('/api/inventory/stock/adjust/', {
        entity_type: 'PRODUCT',
        entity_id: selectedAdjustProduct.id,
        adjusted_quantity: parseInt(adjustStockQty, 10),
        reason: adjustStockReason.trim() || 'Manual Finished Goods Correction',
      });
      setSelectedAdjustProduct(null);
      setAdjustStockQty('');
      setActionMsg('Finished goods physical stock adjusted.');
      fetchPlantData();
    } catch (err) {
      setAdjustStockError(err.response?.data?.error || err.response?.data?.message || err.message || 'Stock adjustment failed.');
    } finally {
      setIsSubmittingAdjust(false);
    }
  };

  const pendingReqCount = stockRequests.filter((r) =>
    ['PENDING', 'APPROVED', 'REQUESTED', 'SUBMITTED', 'PARTIALLY_DISPATCHED'].includes((r.status || '').toUpperCase())
  ).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Plant Inventory & Production</h1>
          <p className="text-sm text-slate-500">Central factory manufacturing batches, raw materials & franchise dispatch fulfillment</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={fetchPlantData}
            className="inline-flex items-center space-x-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin text-sky-600' : 'text-slate-500'}`} />
            <span>Refresh</span>
          </button>

          {hasPermission('inventory', 'edit') && (
            <button
              onClick={() => {
                const activeProds = products.filter((p) => (p.status || 'Active').toLowerCase() === 'active');
                setMovType('STOCK_IN');
                setMovEntityType('PRODUCT');
                setMovEntityId(activeProds[0]?.id ? String(activeProds[0].id) : (products[0]?.id ? String(products[0].id) : ''));
                setIsMovementOpen(true);
              }}
              className="inline-flex items-center space-x-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500 cursor-pointer"
            >
              <span>Stock In / Out</span>
            </button>
          )}

          {hasPermission('inventory', 'edit') && (
            <button
              onClick={() => openNewBatchModal()}
              className="inline-flex items-center space-x-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-sky-500 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Produce Batch</span>
            </button>
          )}
        </div>
      </div>

      {actionMsg && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          <span>{actionMsg}</span>
          <button onClick={() => setActionMsg('')} className="font-bold">×</button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex space-x-4 border-b border-slate-200 text-xs font-medium overflow-x-auto">
        <button
          onClick={() => switchTab('batches')}
          className={`pb-3 px-3 transition-colors flex items-center space-x-1.5 border-b-2 shrink-0 cursor-pointer ${activeTab === 'batches' ? 'border-sky-600 text-sky-600 font-bold' : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
        >
          <Factory className="h-4 w-4" />
          <span>Production Batches ({batches.length})</span>
        </button>

        <button
          onClick={() => switchTab('requests')}
          className={`pb-3 px-3 transition-colors flex items-center space-x-1.5 border-b-2 shrink-0 cursor-pointer ${activeTab === 'requests' ? 'border-sky-600 text-sky-600 font-bold' : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
        >
          <Truck className="h-4 w-4" />
          <span>Dealer Stock Requests ({stockRequests.length})</span>
          {pendingReqCount > 0 && (
            <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
              {pendingReqCount}
            </span>
          )}
        </button>

        <button
          onClick={() => switchTab('raw_materials')}
          className={`pb-3 px-3 transition-colors flex items-center space-x-1.5 border-b-2 shrink-0 cursor-pointer ${activeTab === 'raw_materials' ? 'border-sky-600 text-sky-600 font-bold' : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
        >
          <Layers className="h-4 w-4" />
          <span>Raw Materials ({rawMaterials.length})</span>
        </button>

        <button
          onClick={() => switchTab('central_stock')}
          className={`pb-3 px-3 transition-colors flex items-center space-x-1.5 border-b-2 shrink-0 cursor-pointer ${activeTab === 'central_stock' ? 'border-sky-600 text-sky-600 font-bold' : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
        >
          <Warehouse className="h-4 w-4" />
          <span>Finished Goods Inventory ({products.length})</span>
        </button>

        <button
          onClick={() => switchTab('near_expiry')}
          className={`pb-3 px-3 transition-colors flex items-center space-x-1.5 border-b-2 shrink-0 cursor-pointer ${activeTab === 'near_expiry' ? 'border-rose-600 text-rose-600 font-bold' : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
        >
          <AlertCircle className="h-4 w-4" />
          <span>Near Expiry & Expired</span>
          {((nearExpiryData.counts?.expired || 0) + (nearExpiryData.counts?.expiring_10 || 0) + (nearExpiryData.counts?.expiring_30 || 0)) > 0 && (
            <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
              {(nearExpiryData.counts?.expired || 0) + (nearExpiryData.counts?.expiring_10 || 0) + (nearExpiryData.counts?.expiring_15 || 0) + (nearExpiryData.counts?.expiring_30 || 0)}
            </span>
          )}
        </button>
      </div>

      {/* TAB 1: PRODUCTION BATCHES */}
      {activeTab === 'batches' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 text-slate-500 font-semibold uppercase">
                <tr>
                  <th className="pb-3">Batch #</th>
                  <th className="pb-3">Product Name</th>
                  <th className="pb-3">Manufactured</th>
                  <th className="pb-3">Remaining Plant Stock</th>
                  <th className="pb-3">Mfg / Expiry</th>
                  <th className="pb-3">Linked Order</th>
                  <th className="pb-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {batches.length === 0 ? (
                  <tr>
                    <td colSpan="7" className="py-12 text-center text-slate-400">No production batches recorded yet.</td>
                  </tr>
                ) : (
                  batches.map((b) => {
                    const remaining = b.quantity_remaining_company ?? b.quantity_manufactured ?? 0;
                    const isExhausted = remaining <= 0;
                    return (
                      <tr key={b.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3.5 font-mono font-bold text-sky-600">{b.batch_number}</td>
                        <td className="py-3.5 font-bold text-slate-900">{b.product_name || `Product #${b.product}`}</td>
                        <td className="py-3.5 text-slate-700">{b.quantity_manufactured ?? b.quantity_produced_units ?? 0} units</td>
                        <td className="py-3.5">
                          <span className={`font-bold ${isExhausted ? 'text-slate-400' : 'text-emerald-600'}`}>{remaining} units</span>
                        </td>
                        <td className="py-3.5 text-slate-500">
                          <div>{b.manufacture_date || b.manufacturing_date || 'Today'}</div>
                          <div className="text-[10px] text-slate-400">Exp: {b.expiry_date || '—'}</div>
                        </td>
                        <td className="py-3.5 text-slate-600">
                          {b.linked_order ? (
                            <span className="font-semibold text-sky-700">Order #{b.linked_order}</span>
                          ) : b.client_name ? (
                            <span className="font-semibold text-indigo-700">{b.client_name}</span>
                          ) : (
                            <span className="text-slate-400">General Plant Stock</span>
                          )}
                          {b.is_custom_batch && (
                            <div className="text-[10px] font-bold text-emerald-700">
                              Custom Batch • Sell ₹{Number(b.selling_price_per_unit || 0).toFixed(2)} • Total ₹{Number(b.final_order_amount || 0).toLocaleString('en-IN')}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {hasPermission('inventory', 'edit') && (
                              <button
                                onClick={() => openCostingModal(b)}
                                className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-1 font-semibold text-indigo-700 hover:bg-indigo-100 border border-indigo-200 cursor-pointer"
                                title="Component-Wise Costing & Price Audit"
                              >
                                <Edit3 className="h-3 w-3" />
                                <span>Costing</span>
                              </button>
                            )}
                            {b.is_custom_batch && hasPermission('inventory', 'edit') && (
                              <button
                                onClick={() => handleGenerateQuotation(b)}
                                disabled={quotationCreatingId === b.id}
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 font-semibold text-emerald-700 hover:bg-emerald-100 border border-emerald-200 cursor-pointer disabled:opacity-50"
                                title="Generate / View Linked Quotation"
                              >
                                <span>{quotationCreatingId === b.id ? '...' : (b.linked_quotation ? `Quote #${b.linked_quotation}` : 'Quote')}</span>
                              </button>
                            )}
                            <button
                              onClick={() => openBatchHistory(b)}
                              className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
                              title="Movement History"
                            >
                              <History className="h-3.5 w-3.5" />
                            </button>
                            {hasPermission('inventory', 'edit') && (
                              <button
                                onClick={() => {
                                  setAdjustBatchModal(b);
                                  setBatchAdjQty('');
                                  setBatchAdjReason('');
                                }}
                                className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-1 font-semibold text-amber-800 hover:bg-amber-100 border border-amber-200 cursor-pointer"
                              >
                                <Sliders className="h-3 w-3" />
                                <span>Adjust</span>
                              </button>
                            )}
                            {!isExhausted && hasPermission('inventory', 'edit') && (
                              <button
                                onClick={() => {
                                  setSelectedBatchForCollection(b);
                                  setCollectionQty(String(remaining));
                                  setCollectionError('');
                                }}
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700 hover:bg-emerald-100 border border-emerald-200 cursor-pointer"
                              >
                                <ArrowUpRight className="h-3.5 w-3.5" />
                                <span>Dispatch</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: DEALER STOCK REQUESTS (Fulfill All, Live Tracker & Dispatch) */}
      {activeTab === 'requests' && (
        <div className="space-y-4">
          {pendingReqCount > 0 && hasPermission('inventory', 'edit') && (
            <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs">
              <div>
                <p className="font-bold text-emerald-950">{pendingReqCount} Franchise Stock Request(s) ready for fulfillment or tracking</p>
                <p className="text-emerald-700">Use Live Tracker to inspect BOM & batch allocations, or Fulfill All atomically.</p>
              </div>
              <button
                onClick={handleFulfillAll}
                disabled={isFulfillingAll}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 font-bold text-white hover:bg-emerald-700 shadow-sm cursor-pointer disabled:opacity-50"
              >
                <CheckCheck className="h-4 w-4" />
                <span>{isFulfillingAll ? 'Fulfilling All...' : 'Fulfill All'}</span>
              </button>
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm overflow-hidden">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-700">Franchise Central Plant Stock Requests</div>
              <select
                value={reqUrgentFilter}
                onChange={(e) => setReqUrgentFilter(e.target.value)}
                aria-label="Stock Request Priority Filter"
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 focus:border-sky-500 focus:outline-none"
              >
                <option value="ALL">All Requests</option>
                <option value="URGENT">Urgent Priority Only</option>
                <option value="NORMAL">Normal Requests Only</option>
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 text-slate-500 font-semibold uppercase">
                  <tr>
                    <th className="pb-3">Request #</th>
                    <th className="pb-3">Franchise Dealer</th>
                    <th className="pb-3">Requested SKU</th>
                    <th className="pb-3">Quantity</th>
                    <th className="pb-3">Status</th>
                    <th className="pb-3">Request Date</th>
                    <th className="pb-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stockRequests.filter((r) => {
                    if (reqUrgentFilter === 'URGENT') return Boolean(r.is_urgent);
                    if (reqUrgentFilter === 'NORMAL') return !r.is_urgent;
                    return true;
                  }).length === 0 ? (
                    <tr>
                      <td colSpan="7" className="py-12 text-center text-slate-400">No dealer stock requests found.</td>
                    </tr>
                  ) : (
                    stockRequests.filter((r) => {
                      if (reqUrgentFilter === 'URGENT') return Boolean(r.is_urgent);
                      if (reqUrgentFilter === 'NORMAL') return !r.is_urgent;
                      return true;
                    }).map((req) => {
                      const statusStr = (req.status || 'PENDING').toUpperCase();
                      const isActionable = !['DELIVERED', 'RECEIVED', 'COMPLETED', 'CANCELLED', 'REJECTED'].includes(statusStr);
                      const qtyDisplay = req.requested_quantity ?? req.quantity_requested ?? req.quantity ?? 0;

                      return (
                        <tr key={req.id} className={`hover:bg-slate-50/80 transition-colors ${req.is_urgent ? 'bg-amber-50/40' : ''}`}>
                          <td className="py-3.5 font-mono font-bold text-sky-600">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span>{req.request_number || `#${req.id}`}</span>
                              {req.is_urgent && (
                                <span className="inline-flex items-center rounded-full bg-amber-100 border border-amber-300 px-2 py-0.5 text-[10px] font-extrabold text-amber-800 uppercase">
                                  Urgent Priority
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3.5 font-bold text-slate-900">{req.dealer_name || req.franchise_name || `Dealer #${req.dealer}`}</td>
                          <td className="py-3.5 text-slate-700">{req.product_name || `Product #${req.product}`}</td>
                          <td className="py-3.5 font-bold text-slate-900">{qtyDisplay} units</td>
                          <td className="py-3.5">
                            <StatusBadge status={statusStr} />
                          </td>
                          <td className="py-3.5 text-slate-500">
                            {req.created_at ? new Date(req.created_at).toLocaleDateString() : 'Today'}
                          </td>
                          <td className="py-3.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {hasPermission('inventory', 'edit') && (
                                <button
                                  onClick={() => {
                                    setStatusModalReq(req);
                                    setTargetOrderStatus(statusStr);
                                    setStatusNotes('');
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100 border border-amber-200 cursor-pointer"
                                >
                                  <Sliders className="h-3.5 w-3.5" />
                                  <span>Status</span>
                                </button>
                              )}
                              <button
                                onClick={() => openLiveTracker(req)}
                                className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 border border-indigo-200 cursor-pointer"
                              >
                                <Activity className="h-3.5 w-3.5" />
                                <span>Live Tracker</span>
                              </button>
                              {isActionable && hasPermission('inventory', 'edit') && (
                                <button
                                  onClick={() => {
                                    setSelectedRequest(req);
                                    setDispatchError('');
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-700 cursor-pointer"
                                >
                                  <Truck className="h-3.5 w-3.5" />
                                  <span>Dispatch</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: RAW MATERIALS INVENTORY */}
      {activeTab === 'raw_materials' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            {hasPermission('inventory', 'edit') && (
              <button
                onClick={openAddRawModal}
                className="inline-flex items-center space-x-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-sky-500 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Add Raw Material / Stock Intake</span>
              </button>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 text-slate-500 font-semibold uppercase">
                  <tr>
                    <th className="pb-3">Raw Material</th>
                    <th className="pb-3">Category</th>
                    <th className="pb-3">SKU</th>
                    <th className="pb-3">Current Stock</th>
                    <th className="pb-3">Unit Cost</th>
                    <th className="pb-3">Reorder Level</th>
                    <th className="pb-3">Status</th>
                    <th className="pb-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rawMaterials.length === 0 ? (
                    <tr>
                      <td colSpan="8" className="py-12 text-center text-slate-400">No raw materials recorded in ERP database.</td>
                    </tr>
                  ) : (
                    rawMaterials.map((rm) => {
                      const threshold = rm.reorder_level ?? rm.minimum_stock_level ?? 500;
                      const isLow = Number(rm.current_stock || 0) <= Number(threshold);
                      return (
                        <tr key={rm.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3.5 font-bold text-slate-900">{rm.name}</td>
                          <td className="py-3.5 text-slate-600">{rm.category || 'General'}</td>
                          <td className="py-3.5 font-mono text-slate-500">{rm.sku || '—'}</td>
                          <td className="py-3.5 font-bold text-slate-900">{rm.current_stock || 0} {rm.unit_of_measure || 'units'}</td>
                          <td className="py-3.5 font-semibold text-slate-700">₹{Number(rm.unit_cost || 0).toFixed(2)}</td>
                          <td className="py-3.5 text-slate-600">{threshold}</td>
                          <td className="py-3.5">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold ${isLow ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                }`}
                            >
                              {isLow ? 'REORDER REQUIRED' : 'SUFFICIENT'}
                            </span>
                          </td>
                          <td className="py-3.5 text-right">
                            {hasPermission('inventory', 'edit') && (
                              <button
                                onClick={() => openEditRawModal(rm)}
                                className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                <span>Restock / Edit</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: FINISHED GOODS INVENTORY */}
      {activeTab === 'central_stock' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 text-slate-500 font-semibold uppercase">
                <tr>
                  <th className="pb-3">Product Item</th>
                  <th className="pb-3">SKU</th>
                  <th className="pb-3">Package / Size</th>
                  <th className="pb-3">Central Plant Physical Stock</th>
                  <th className="pb-3">Threshold Alert</th>
                  <th className="pb-3">Unit Price</th>
                  <th className="pb-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {products.length === 0 ? (
                  <tr>
                    <td colSpan="7" className="py-12 text-center text-slate-400">No products recorded in catalog.</td>
                  </tr>
                ) : (
                  products.map((p) => {
                    const stock = p.stock ?? p.stock_quantity ?? p.current_stock ?? 0;
                    const minLvl = p.low_stock_threshold ?? p.reorder_level ?? 50;
                    const isLow = stock <= minLvl;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3.5 font-bold text-slate-900">{p.name}</td>
                        <td className="py-3.5 font-mono text-slate-600">{p.sku}</td>
                        <td className="py-3.5 text-slate-600">{p.size || p.unit || 'Packaged'}</td>
                        <td className="py-3.5">
                          <span className={`font-bold text-sm ${stock <= 0 ? 'text-rose-600 font-extrabold' : 'text-slate-900'}`}>
                            {Math.floor(stock / Math.max(1, p.units_per_case || 24))} Peti ({stock} units)
                          </span>
                        </td>
                        <td className="py-3.5">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold ${stock <= 0
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : isLow
                                ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              }`}
                          >
                            {stock <= 0 ? 'OUT OF STOCK' : isLow ? 'LOW STOCK' : 'IN STOCK'}
                          </span>
                        </td>
                        <td className="py-3.5 font-bold text-slate-900">₹{p.price || 0}</td>
                        <td className="py-3.5 text-right space-x-1">
                          <button
                            onClick={() => navigate(`/bom-recipes?productId=${p.id}`)}
                            className="inline-flex items-center rounded-md bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                          >
                            BOM
                          </button>
                          <button
                            onClick={() => {
                              setSelectedAdjustProduct(p);
                              setAdjustStockQty('');
                              setAdjustStockReason('Physical inventory audit correction');
                              setAdjustStockError('');
                            }}
                            className="inline-flex items-center space-x-1 rounded-md bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100 border border-sky-200 cursor-pointer"
                          >
                            <Sliders className="h-3.5 w-3.5" />
                            <span>Adjust Stock</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* LIVE FULFILLMENT TRACKER MODAL */}
      {trackerModalReq && (
        <Modal
          isOpen={true}
          onClose={() => setTrackerModalReq(null)}
          title={`Live Stock Fulfillment Tracker — ${trackerModalReq.request_number || `#${trackerModalReq.id}`}`}
          maxWidth="max-w-3xl"
        >
          {trackerLoading ? (
            <div className="py-12 text-center text-xs text-slate-500">Calculating plant batches, stock & BOM readiness...</div>
          ) : !trackerData ? (
            <div className="py-8 text-center text-xs text-rose-600">Unable to load fulfillment details for this request.</div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-slate-200 p-3">
                  <span className="text-[10px] uppercase text-slate-400 font-semibold block">Requested</span>
                  <strong className="text-base text-slate-900">{trackerData.requested_quantity ?? trackerModalReq.requested_quantity}</strong>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <span className="text-[10px] uppercase text-slate-400 font-semibold block">Dispatched / Received</span>
                  <strong className="text-base text-emerald-700">{trackerData.dispatched_quantity ?? 0} / {trackerData.received_quantity ?? 0}</strong>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <span className="text-[10px] uppercase text-slate-400 font-semibold block">Plant Available</span>
                  <strong className="text-base text-sky-700">{trackerData.central_stock_available ?? trackerData.plant_stock_available ?? 0}</strong>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <span className="text-[10px] uppercase text-slate-400 font-semibold block">Production Shortfall</span>
                  <strong className={`text-base ${(trackerData.production_needed || 0) > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                    {trackerData.production_needed ?? 0}
                  </strong>
                </div>
              </div>

              {/* BOM Raw Materials Check */}
              {(trackerData.raw_materials || trackerData.bom_requirements || []).length > 0 && (
                <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-slate-900">Raw Material & BOM Readiness</h4>
                    <button onClick={openAddRawModal} className="text-sky-600 font-semibold hover:underline cursor-pointer">+ Add Raw Material</button>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {(trackerData.raw_materials || trackerData.bom_requirements || []).map((rm, idx) => (
                      <div key={idx} className="py-2 flex items-center justify-between">
                        <span>{rm.raw_material_name || rm.name}</span>
                        <span className={rm.shortfall > 0 ? 'text-rose-600 font-bold' : 'text-emerald-700 font-semibold'}>
                          Need: {rm.required_quantity ?? rm.required} • Stock: {rm.available_quantity ?? rm.available}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Actions Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                <button
                  onClick={() => openNewBatchModal(trackerModalReq.product, trackerData.production_needed || trackerModalReq.requested_quantity)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2 font-bold text-sky-700 hover:bg-sky-100 cursor-pointer"
                >
                  <Factory className="h-4 w-4" />
                  <span>Produce Batch for Shortfall</span>
                </button>
                {hasPermission('inventory', 'edit') && !['DELIVERED', 'COMPLETED'].includes((trackerData.status || trackerModalReq.status || '').toUpperCase()) && (
                  <button
                    onClick={() => handleFulfillSingle(trackerModalReq.id)}
                    disabled={isFulfillingSingle}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
                  >
                    <Check className="h-4 w-4" />
                    <span>{isFulfillingSingle ? 'Fulfilling...' : 'Fulfill & Complete Atomically'}</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </Modal>
      )}

      {/* RECORD PRODUCTION BATCH MODAL */}
      {isBatchModalOpen && (
        <Modal isOpen={true} onClose={() => setIsBatchModalOpen(false)} title="Record Central Plant Bottling Intake" maxWidth="max-w-lg">
          <form onSubmit={handleCreateBatch} className="space-y-4 text-xs">
            {batchError && (
              <div className="flex items-center space-x-2 rounded-lg bg-rose-50 p-3 text-rose-800 border border-rose-200">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{batchError}</span>
              </div>
            )}
            <div>
              <label className="block font-semibold text-slate-700">Batch Code / Tracking ID</label>
              <input type="text" required value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700">Finished Product SKU</label>
              <select value={batchProductId} onChange={(e) => setBatchProductId(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 bg-white">
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700">Units Manufactured</label>
                <input type="number" min="1" required value={batchQuantity} onChange={(e) => setBatchQuantity(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700">Shelf Life (Days)</label>
                <input type="number" min="30" required value={batchExpiryDays} onChange={(e) => setBatchExpiryDays(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
            </div>

            {/* Live BOM Requirement Calculation */}
            {batchBomPreview && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">BOM Formula Check</span>
                  <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${batchBomPreview.is_configured ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                    {batchBomPreview.is_configured ? 'BOM: Configured' : 'BOM Not Set'}
                  </span>
                </div>
                {(batchBomPreview.items || []).map((item) => {
                  const needed = (Number(item.quantity_required_per_unit || 0) * Number(batchQuantity || 0)).toFixed(2);
                  return (
                    <div key={item.id} className="flex justify-between text-[11px] text-slate-600">
                      <span>{item.raw_material_name}</span>
                      <strong>Req: {needed} {item.unit_of_measure}</strong>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Standard vs Custom Branded Package Mode Switcher */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1.5">
              <button
                type="button"
                onClick={() => setIsCustomBatch(false)}
                className={`rounded-lg px-3 py-2 text-left transition-all cursor-pointer ${!isCustomBatch ? 'bg-white shadow-sm text-sky-700 font-bold' : 'text-slate-600 hover:text-slate-900'}`}
              >
                <div className="text-xs font-bold">1. Standard Production Batch</div>
                <div className="text-[10px] text-slate-500">Standard SKU bottling &amp; BOM deduction</div>
              </button>
              <button
                type="button"
                onClick={() => setIsCustomBatch(true)}
                className={`rounded-lg px-3 py-2 text-left transition-all cursor-pointer ${isCustomBatch ? 'bg-indigo-600 shadow-sm text-white font-bold' : 'text-slate-600 hover:text-slate-900'}`}
              >
                <div className="text-xs font-bold">2. Custom Branded Package</div>
                <div className="text-[10px] opacity-85">Client specs, box calc, component costing &amp; GST</div>
              </button>
            </div>

            {isCustomBatch && (() => {
              const live = computeLiveCustomPricing(
                batchQuantity,
                customComponents,
                customPerUnitCharge,
                customBatchCharge,
                customMarginType,
                customMarginValue,
                customApplyGst,
                activeGstRate,
                customAmountReceived
              );
              return (
                <div className="rounded-xl border border-slate-200 p-3 space-y-2.5 bg-white">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Client / Brand Name *</label>
                      <input value={customClientName} onChange={(e) => setCustomClientName(e.target.value)} placeholder="e.g. Digital Marketing Wala" className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Customer Phone</label>
                      <input value={customClientContact} onChange={(e) => setCustomClientContact(e.target.value)} placeholder="98XXXXXXXX" className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Customer Email</label>
                      <input type="email" value={customClientEmail} onChange={(e) => setCustomClientEmail(e.target.value)} placeholder="client@brand.com" className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Custom Package Name</label>
                      <input value={customPackageName} onChange={(e) => setCustomPackageName(e.target.value)} placeholder="e.g. Event 500ml Gold Pack" className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block font-semibold text-slate-700">Packaging &amp; Boxes</label>
                        <label className="flex items-center gap-1 text-[10px] font-semibold text-slate-600 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={!customUseBoxPackaging}
                            onChange={(e) => {
                              const unitOnly = e.target.checked;
                              setCustomUseBoxPackaging(!unitOnly);
                              if (unitOnly) {
                                setCustomPricingBasis('PER_UNIT');
                                setCustomUnitsPerBox('1');
                                setCustomTotalBoxes('0');
                              } else {
                                setCustomUnitsPerBox('24');
                              }
                            }}
                          />
                          <span>Unit-only (No boxes)</span>
                        </label>
                      </div>
                      {customUseBoxPackaging ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min="1"
                            placeholder="Boxes"
                            value={customTotalBoxes}
                            onChange={(e) => {
                              const boxes = e.target.value;
                              setCustomTotalBoxes(boxes);
                              const bNum = parseInt(boxes || 0, 10);
                              const uNum = parseInt(customUnitsPerBox || 0, 10);
                              if (bNum > 0 && uNum > 0) setBatchQuantity(String(bNum * uNum));
                            }}
                            className="w-1/2 rounded-lg border border-slate-200 px-2 py-1.5"
                          />
                          <span className="text-slate-400">×</span>
                          <input
                            type="number"
                            min="1"
                            placeholder="Units/Box"
                            value={customUnitsPerBox}
                            onChange={(e) => {
                              const upb = e.target.value;
                              setCustomUnitsPerBox(upb);
                              const bNum = parseInt(customTotalBoxes || 0, 10);
                              const uNum = parseInt(upb || 0, 10);
                              if (bNum > 0 && uNum > 0) setBatchQuantity(String(bNum * uNum));
                            }}
                            className="w-1/2 rounded-lg border border-slate-200 px-2 py-1.5"
                          />
                        </div>
                      ) : (
                        <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600">
                          Unit-only product ({batchQuantity || 0} units)
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Linked Order ID</label>
                      <input value={customLinkedOrder} onChange={(e) => setCustomLinkedOrder(e.target.value)} placeholder="e.g. 1001" className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" />
                    </div>
                  </div>

                  {/* Mandatory Pricing Basis Selector & Direct Rate */}
                  <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-indigo-900 mb-1">Pricing Basis *</label>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setCustomPricingBasis('PER_UNIT')}
                          className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold border cursor-pointer ${
                            customPricingBasis === 'PER_UNIT'
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-white text-slate-700 border-slate-200'
                          }`}
                        >
                          Per Bottle / Unit
                        </button>
                        <button
                          type="button"
                          disabled={!customUseBoxPackaging}
                          onClick={() => setCustomPricingBasis('PER_BOX')}
                          className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold border cursor-pointer disabled:opacity-40 ${
                            customPricingBasis === 'PER_BOX'
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-white text-slate-700 border-slate-200'
                          }`}
                        >
                          Per Box / Peti
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-indigo-900 mb-1">
                        {customPricingBasis === 'PER_BOX'
                          ? 'Selling / Quotation Price per Box (₹)'
                          : 'Selling / Quotation Price per Bottle (₹)'}
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={customEnteredPrice}
                        onChange={(e) => setCustomEnteredPrice(e.target.value)}
                        placeholder={customPricingBasis === 'PER_BOX' ? 'e.g. 92 or 2208 per box (optional)' : 'e.g. 92 or 5 per unit (optional)'}
                        className="w-full rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-semibold"
                      />
                      <span className="block text-[10px] text-slate-500 mt-0.5">
                        Leave blank to calculate from components + margin below.
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Bottle Design / Spec</label>
                      <input value={customBottleSpec} onChange={(e) => setCustomBottleSpec(e.target.value)} placeholder="e.g. 500ml Embossed PET" className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Cap Type / Spec</label>
                      <input value={customCapSpec} onChange={(e) => setCustomCapSpec(e.target.value)} placeholder="e.g. Matte Black 28mm" className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Label / Sticker Requirement</label>
                      <input value={customLabelReq} onChange={(e) => setCustomLabelReq(e.target.value)} placeholder="Waterproof Glossy Sticker" className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Printing / Branding Req</label>
                      <input value={customPrintingReq} onChange={(e) => setCustomPrintingReq(e.target.value)} placeholder="Front Logo + Back FSSAI" className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Packaging Requirement</label>
                      <input value={customPackagingReq} onChange={(e) => setCustomPackagingReq(e.target.value)} placeholder="24-unit Shrink Carton" className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Workflow Status</label>
                      <select value={customWorkflowStatus} onChange={(e) => setCustomWorkflowStatus(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white">
                        <option value="DRAFT">Draft</option>
                        <option value="AWAITING_CUSTOMER_CONFIRMATION">Awaiting Customer Confirmation</option>
                        <option value="APPROVED">Approved</option>
                        <option value="PRODUCTION_PENDING">Production Pending</option>
                        <option value="PRODUCTION_IN_PROGRESS">Production In Progress</option>
                        <option value="PRODUCTION_COMPLETED">Production Completed</option>
                        <option value="READY_FOR_DISPATCH">Ready for Dispatch</option>
                        <option value="DISPATCHED">Dispatched</option>
                        <option value="DELIVERED">Delivered</option>
                        <option value="ON_HOLD">On Hold</option>
                        <option value="CANCELLED">Cancelled</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input value={customBrandingNotes} onChange={(e) => setCustomBrandingNotes(e.target.value)} placeholder="Branding / Artwork Notes" className="rounded-lg border border-slate-200 px-2.5 py-1.5" />
                    <input value={customSpecialInstr} onChange={(e) => setCustomSpecialInstr(e.target.value)} placeholder="Special Instructions" className="rounded-lg border border-slate-200 px-2.5 py-1.5" />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">Component Costs (Per Unit)</span>
                    <button
                      type="button"
                      onClick={() => setCustomComponents([...customComponents, { component_name: '', quantity_per_unit: '1', unit_price: '0', remarks: '' }])}
                      className="rounded bg-slate-100 px-2 py-0.5 font-semibold text-slate-700 hover:bg-slate-200"
                    >
                      + Add Component
                    </button>
                  </div>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {customComponents.map((c, idx) => (
                      <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center">
                        <input
                          placeholder="Component"
                          value={c.component_name}
                          onChange={(e) => {
                            const next = [...customComponents];
                            next[idx].component_name = e.target.value;
                            setCustomComponents(next);
                          }}
                          className="col-span-5 rounded border border-slate-200 px-2 py-1"
                        />
                        <input
                          type="number"
                          step="0.01"
                          placeholder="Qty/unit"
                          value={c.quantity_per_unit}
                          onChange={(e) => {
                            const next = [...customComponents];
                            next[idx].quantity_per_unit = e.target.value;
                            setCustomComponents(next);
                          }}
                          className="col-span-3 rounded border border-slate-200 px-2 py-1 text-center"
                        />
                        <input
                          type="number"
                          step="0.01"
                          placeholder="₹ Rate"
                          value={c.unit_price}
                          onChange={(e) => {
                            const next = [...customComponents];
                            next[idx].unit_price = e.target.value;
                            setCustomComponents(next);
                          }}
                          className="col-span-3 rounded border border-slate-200 px-2 py-1 text-right"
                        />
                        <button
                          type="button"
                          onClick={() => setCustomComponents(customComponents.filter((_, i) => i !== idx))}
                          className="col-span-1 text-rose-500 font-bold"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500">Per-Unit Extra Charge (₹)</label>
                      <input type="number" step="0.01" value={customPerUnitCharge} onChange={(e) => setCustomPerUnitCharge(e.target.value)} className="w-full rounded border border-slate-200 px-2 py-1" />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500">Batch Setup/Design Fee (₹)</label>
                      <input type="number" step="0.01" value={customBatchCharge} onChange={(e) => setCustomBatchCharge(e.target.value)} className="w-full rounded border border-slate-200 px-2 py-1" />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500">Margin Type</label>
                      <select value={customMarginType} onChange={(e) => setCustomMarginType(e.target.value)} className="w-full rounded border border-slate-200 px-2 py-1 bg-white">
                        <option value="PERCENT">Margin %</option>
                        <option value="FLAT_PER_UNIT">Flat ₹/Unit</option>
                        <option value="NONE">No Margin (At Cost)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500">Margin Value</label>
                      <input type="number" step="0.01" value={customMarginValue} onChange={(e) => setCustomMarginValue(e.target.value)} className="w-full rounded border border-slate-200 px-2 py-1" />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                      <input type="checkbox" checked={customApplyGst} onChange={(e) => setCustomApplyGst(e.target.checked)} />
                      <span>Apply Centralized GST ({gstEnabled ? activeGstRate : 0}%)</span>
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] text-slate-500">Discount (₹):</span>
                      <input type="number" step="0.01" value={customDiscountAmt} onChange={(e) => setCustomDiscountAmt(e.target.value)} className="w-20 rounded border border-slate-200 px-2 py-1 text-right" />
                      <span className="text-[10px] text-slate-500">Advance Recd (₹):</span>
                      <input type="number" step="0.01" value={customAmountReceived} onChange={(e) => setCustomAmountReceived(e.target.value)} className="w-24 rounded border border-slate-200 px-2 py-1 text-right" />
                    </div>
                  </div>

                  <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-[11px] space-y-1">
                    <div className="flex justify-between">
                      <span>Total Manufactured:</span>
                      <strong>
                        {live.completePeti} Peti {live.looseBottles > 0 ? `+ ${live.looseBottles} Loose Bottles` : ''} ({live.qty.toLocaleString('en-IN')} Total Bottles @ {live.upb}/Peti)
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span>Pricing Basis:</span>
                      <strong className="text-indigo-700">
                        {live.isPerBox ? 'Per Box / Peti' : 'Per Bottle / Unit'}
                        {live.hasEntered ? ` (Entered ₹${live.enteredRate?.toFixed(2)} / ${live.isPerBox ? 'box' : 'unit'})` : ' (Component Cost + Margin)'}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span>{live.isPerBox ? 'Cost / Box (Material):' : 'Cost / Bottle (Material):'}</span>
                      <strong>
                        {live.isPerBox
                          ? `₹${live.costPerPeti.toFixed(2)} / Box (₹${live.unitCompCost.toFixed(2)} / bottle)`
                          : `₹${live.unitCompCost.toFixed(2)} / bottle (₹${live.costPerPeti.toFixed(2)} / Box)`}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span>Selling / Quotation Rate:</span>
                      <strong>₹{live.sellingPerPeti.toFixed(2)} / Box • ₹{live.sellingPerUnit.toFixed(2)} / Bottle</strong>
                    </div>
                    <div className="flex justify-between">
                      <span>
                        Subtotal ({live.isPerBox ? `${live.petiQty} Box × ₹${live.sellingPerPeti.toFixed(2)}` : `${live.qty} Units × ₹${live.sellingPerUnit.toFixed(2)}`}) − Discount (₹{live.disc.toFixed(2)}):
                      </span>
                      <strong>₹{live.taxableAmt.toFixed(2)} + GST ₹{live.gstAmt.toFixed(2)} ({live.effGst}%)</strong>
                    </div>
                    <div className="flex justify-between font-bold text-indigo-800 border-t border-slate-200 pt-1">
                      <span>Final Order Total (Balance Due: ₹{live.balanceDue.toFixed(2)}):</span>
                      <span>₹{live.finalAmt.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                    </div>
                  </div>

                  {/* Bottle Label & Package Design Preview */}
                  <div className="rounded-xl border border-indigo-200 bg-gradient-to-r from-indigo-50 to-sky-50 p-3 text-[11px]">
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-extrabold uppercase tracking-wider text-indigo-900">Bottle Label &amp; Package Design Preview</span>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-indigo-700 border border-indigo-200">
                        {customClientName.trim() ? 'CLIENT CUSTOM BRAND' : 'SHIVNATH AGENCIES DEFAULT'}
                      </span>
                    </div>
                    <div className="font-bold text-slate-900 text-xs">
                      {customClientName.trim() || 'SHIVNATH AGENCIES'} — {customPackageName.trim() || 'Custom Branded Water Pack'}
                    </div>
                    <div className="text-slate-600 mt-0.5">
                      Bottle: {customBottleSize || customBottleSpec || 'Standard PET'} • Cap: {customCapSpec || 'Standard Seal'} • Label: {customLabelReq || 'Waterproof Branded Sticker'} • Packaging: {customPackagingReq || customCartonType || `${live.upb} Bottles/Peti`}
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="flex justify-end space-x-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setIsBatchModalOpen(false)} className="rounded-lg border border-slate-200 px-3 py-2 font-semibold text-slate-600">Cancel</button>
              <button type="submit" disabled={isSubmittingBatch} className="rounded-lg bg-sky-600 px-4 py-2 font-semibold text-white hover:bg-sky-500 disabled:opacity-50">
                {isSubmittingBatch ? 'Logging...' : 'Confirm Production Intake'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* BATCH ADJUSTMENT MODAL */}
      {adjustBatchModal && (
        <Modal isOpen={true} onClose={() => setAdjustBatchModal(null)} title={`Adjust Batch Stock — ${adjustBatchModal.batch_number}`}>
          <form onSubmit={handleBatchAdjustment} className="space-y-3 text-xs">
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-[11px] text-slate-700">
              Remaining in Batch: <strong>{adjustBatchModal.quantity_remaining_company ?? 0} units</strong>
              {adjustBatchModal.units_per_box ? ` (${Math.floor((adjustBatchModal.quantity_remaining_company ?? 0) / adjustBatchModal.units_per_box)} Peti @ ${adjustBatchModal.units_per_box}/Peti)` : ''}
            </div>
            <select value={batchAdjType} onChange={(e) => setBatchAdjType(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white">
              <option value="WASTAGE">Deduct / Wastage (-)</option>
              <option value="DAMAGE">Damaged Stock (-)</option>
              <option value="EXPIRY">Expired Stock Disposal (-)</option>
              <option value="RETURN">Customer Return (Pending QC)</option>
              <option value="ADD">Authorized Addition (+)</option>
              <option value="AUDIT_ADJUSTMENT">Set Audited Physical Balance</option>
            </select>
            <input type="number" required min="1" placeholder="Quantity" value={batchAdjQty} onChange={(e) => setBatchAdjQty(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            <textarea required rows={2} placeholder="Audit reason..." value={batchAdjReason} onChange={(e) => setBatchAdjReason(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAdjustBatchModal(null)} className="rounded-lg border border-slate-200 px-3 py-2 font-semibold text-slate-600">Cancel</button>
              <button type="submit" className="rounded-lg bg-amber-600 px-4 py-2 font-bold text-white">Save Adjustment</button>
            </div>
          </form>
        </Modal>
      )}

      {/* BATCH MOVEMENT HISTORY MODAL */}
      {batchHistoryModal && (
        <Modal isOpen={true} onClose={() => setBatchHistoryModal(null)} title={`Movement History — ${batchHistoryModal.batch_number}`} maxWidth="max-w-2xl">
          <div className="space-y-2 text-xs max-h-80 overflow-y-auto">
            {batchHistoryList.length === 0 ? (
              <p className="py-8 text-center text-slate-400">No ledger movements recorded for this batch.</p>
            ) : (
              batchHistoryList.map((h) => (
                <div key={h.id} className="rounded-lg border border-slate-200 p-3 flex items-center justify-between">
                  <div>
                    <span className="font-bold text-slate-900">{h.transaction_type}</span>
                    <p className="text-[11px] text-slate-500">{h.notes || h.reason || 'ERP ledger event'} • By {h.actor_name || h.actor || 'Admin'}</p>
                  </div>
                  <div className="text-right">
                    <span className={`font-bold ${Number(h.quantity) < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{h.quantity}</span>
                    <span className="block text-[10px] text-slate-400">{h.timestamp}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </Modal>
      )}

      {/* CUSTOM BATCH COMPONENT COSTING & AUDIT MODAL */}
      {costingBatch && (() => {
        const live = computeLiveCustomPricing(
          costingBatch.quantity_produced_units || 1,
          customComponents,
          customPerUnitCharge,
          customBatchCharge,
          customMarginType,
          customMarginValue,
          customApplyGst,
          activeGstRate,
          customAmountReceived
        );
        return (
          <Modal isOpen={true} onClose={() => setCostingBatch(null)} title={`Batch Component Costing — ${costingBatch.batch_number}`} maxWidth="max-w-2xl">
            <form onSubmit={handleSaveBatchCosting} className="space-y-3 text-xs">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
                <div className="flex justify-between items-center">
                  <div>
                    <div className="font-bold text-slate-900">{costingBatch.product_name} ({costingBatch.quantity_produced_units} units)</div>
                    <div className="text-[11px] text-slate-500">Client: {customClientName || 'General Batch'} • Changes affect ONLY this batch</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCustomComponents([...customComponents, { component_name: '', quantity_per_unit: '1', unit_price: '0', remarks: '' }])}
                    className="rounded-lg bg-indigo-600 px-3 py-1.5 font-bold text-white cursor-pointer"
                  >
                    + Add Component
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <input value={customClientName} onChange={(e) => setCustomClientName(e.target.value)} placeholder="Client / Brand Name" className="rounded-lg border border-slate-200 px-2 py-1 bg-white" />
                  <input value={customClientContact} onChange={(e) => setCustomClientContact(e.target.value)} placeholder="Contact" className="rounded-lg border border-slate-200 px-2 py-1 bg-white" />
                  <select value={customWorkflowStatus} onChange={(e) => setCustomWorkflowStatus(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1 bg-white">
                    <option value="DRAFT">Draft</option>
                    <option value="AWAITING_CUSTOMER_CONFIRMATION">Awaiting Confirmation</option>
                    <option value="APPROVED">Approved</option>
                    <option value="PRODUCTION_PENDING">Production Pending</option>
                    <option value="PRODUCTION_IN_PROGRESS">In Progress</option>
                    <option value="PRODUCTION_COMPLETED">Completed</option>
                    <option value="READY_FOR_DISPATCH">Ready for Dispatch</option>
                    <option value="DISPATCHED">Dispatched</option>
                    <option value="DELIVERED">Delivered</option>
                    <option value="ON_HOLD">On Hold</option>
                    <option value="CANCELLED">Cancelled</option>
                  </select>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <input value={customBottleSpec} onChange={(e) => setCustomBottleSpec(e.target.value)} placeholder="Bottle Spec" className="rounded-lg border border-slate-200 px-2 py-1 bg-white" />
                  <input value={customCapSpec} onChange={(e) => setCustomCapSpec(e.target.value)} placeholder="Cap Spec" className="rounded-lg border border-slate-200 px-2 py-1 bg-white" />
                  <input value={customLabelReq} onChange={(e) => setCustomLabelReq(e.target.value)} placeholder="Label / Sticker" className="rounded-lg border border-slate-200 px-2 py-1 bg-white" />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <input value={customPrintingReq} onChange={(e) => setCustomPrintingReq(e.target.value)} placeholder="Printing / Branding" className="rounded-lg border border-slate-200 px-2 py-1 bg-white" />
                  <input value={customPackagingReq} onChange={(e) => setCustomPackagingReq(e.target.value)} placeholder="Packaging" className="rounded-lg border border-slate-200 px-2 py-1 bg-white" />
                  <input value={customSpecialInstr} onChange={(e) => setCustomSpecialInstr(e.target.value)} placeholder="Special Instructions" className="rounded-lg border border-slate-200 px-2 py-1 bg-white" />
                </div>
              </div>

              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {customComponents.map((c, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <input value={c.component_name} onChange={(e) => { const next = [...customComponents]; next[idx].component_name = e.target.value; setCustomComponents(next); }} placeholder="Component Name" className="col-span-5 rounded-lg border border-slate-200 px-2.5 py-1.5" />
                    <input type="number" step="0.01" value={c.quantity_per_unit} onChange={(e) => { const next = [...customComponents]; next[idx].quantity_per_unit = e.target.value; setCustomComponents(next); }} placeholder="Qty/unit" className="col-span-2 rounded-lg border border-slate-200 px-2 py-1.5 text-center" />
                    <input type="number" step="0.01" value={c.unit_price} onChange={(e) => { const next = [...customComponents]; next[idx].unit_price = e.target.value; setCustomComponents(next); }} placeholder="Unit Price" className="col-span-2 rounded-lg border border-slate-200 px-2 py-1.5 text-right" />
                    <div className="col-span-2 text-right font-bold text-slate-700">₹{(parseFloat(c.quantity_per_unit || 0) * parseFloat(c.unit_price || 0) * (costingBatch.quantity_produced_units || 1)).toFixed(0)}</div>
                    <button type="button" onClick={() => setCustomComponents(customComponents.filter((_, i) => i !== idx))} className="col-span-1 text-rose-600 font-bold">✕</button>
                  </div>
                ))}
              </div>

              <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-indigo-900 mb-1">Pricing Basis *</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setCustomPricingBasis('PER_UNIT')}
                      className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold border cursor-pointer ${
                        customPricingBasis === 'PER_UNIT'
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      Per Bottle / Unit
                    </button>
                    <button
                      type="button"
                      disabled={!customUseBoxPackaging}
                      onClick={() => setCustomPricingBasis('PER_BOX')}
                      className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold border cursor-pointer disabled:opacity-40 ${
                        customPricingBasis === 'PER_BOX'
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      Per Box / Peti
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-indigo-900 mb-1">
                    {customPricingBasis === 'PER_BOX'
                      ? 'Selling / Quotation Price per Box (₹)'
                      : 'Selling / Quotation Price per Bottle (₹)'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={customEnteredPrice}
                    onChange={(e) => setCustomEnteredPrice(e.target.value)}
                    placeholder={customPricingBasis === 'PER_BOX' ? 'e.g. 92 per box' : 'e.g. 92 per unit'}
                    className="w-full rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-semibold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2">
                <div><label className="block text-[10px] font-semibold">Per-Unit Charge (₹)</label><input type="number" step="0.01" value={customPerUnitCharge} onChange={(e) => setCustomPerUnitCharge(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" /></div>
                <div><label className="block text-[10px] font-semibold">Batch Extra Charge (₹)</label><input type="number" step="0.01" value={customBatchCharge} onChange={(e) => setCustomBatchCharge(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" /></div>
                <div>
                  <label className="block text-[10px] font-semibold">Margin Type</label>
                  <select value={customMarginType} onChange={(e) => setCustomMarginType(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white">
                    <option value="PERCENT">Percent %</option>
                    <option value="FLAT_PER_UNIT">Flat ₹/Unit</option>
                    <option value="NONE">None</option>
                  </select>
                </div>
                <div><label className="block text-[10px] font-semibold">Margin Value</label><input type="number" step="0.01" value={customMarginValue} onChange={(e) => setCustomMarginValue(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" /></div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-slate-200 p-3 bg-slate-50">
                <label className="flex items-center gap-2 font-semibold cursor-pointer">
                  <input type="checkbox" checked={customApplyGst} onChange={(e) => setCustomApplyGst(e.target.checked)} />
                  <span>Include Centralized GST ({gstEnabled ? activeGstRate : 0}%)</span>
                </label>
                <div className="flex items-center gap-2">
                  <span>Amount Received (₹):</span>
                  <input type="number" step="0.01" value={customAmountReceived} onChange={(e) => setCustomAmountReceived(e.target.value)} className="w-28 rounded-lg border border-slate-200 px-2.5 py-1.5 text-right bg-white" />
                </div>
              </div>

              <div className="rounded-xl bg-sky-50 border border-sky-200 p-3 grid grid-cols-2 gap-2 text-[11px]">
                <div>Unit Cost: <strong>₹{live.unitCompCost.toFixed(2)}</strong> • Prod Total: <strong>₹{live.batchProdCost.toLocaleString('en-IN')}</strong></div>
                <div className="text-right">Selling/Unit: <strong>₹{live.sellingPerUnit.toFixed(2)}</strong></div>
                <div>Taxable: <strong>₹{live.totalOrderAmt.toFixed(2)}</strong> + GST ({live.effGst}%): <strong>₹{live.gstAmt.toFixed(2)}</strong></div>
                <div className="text-right font-bold text-sky-900">Final: ₹{live.finalAmt.toLocaleString('en-IN')} (Bal: ₹{live.balanceDue.toFixed(2)})</div>
              </div>

              {costingBatch.price_audit_logs && costingBatch.price_audit_logs.length > 0 && (
                <div className="rounded-xl border border-slate-200 p-3 max-h-32 overflow-y-auto space-y-1">
                  <div className="font-bold text-slate-800 text-[11px]">Price Edit Audit Trail</div>
                  {costingBatch.price_audit_logs.map((al) => (
                    <div key={al.id} className="text-[10px] text-slate-500 flex justify-between">
                      <span>{al.action} by {al.changed_by_name}</span>
                      <span>Final: ₹{al.new_summary?.final_order_amount ?? 0} ({al.changed_at?.slice(0, 16)})</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setCostingBatch(null)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600">Close</button>
                <button type="submit" disabled={costingSaving} className="rounded-lg bg-indigo-600 px-5 py-2 font-bold text-white cursor-pointer">{costingSaving ? 'Saving...' : 'Save Batch Costing'}</button>
              </div>
            </form>
          </Modal>
        );
      })()}

      {/* DEALER ORDER COMPLETE STATUS WORKFLOW & TIMELINE MODAL */}
      {statusModalReq && (
        <Modal isOpen={true} onClose={() => setStatusModalReq(null)} title={`Order Workflow Status — ${statusModalReq.request_number}`} maxWidth="max-w-lg">
          <form onSubmit={handleUpdateOrderStatus} className="space-y-3 text-xs">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="font-bold text-slate-900">{statusModalReq.dealer_name} — {statusModalReq.product_name}</div>
              <div className="text-[11px] text-slate-500">Current Stage: <strong>{statusModalReq.status_label || statusModalReq.status}</strong> • Qty: {statusModalReq.requested_quantity} units</div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Next Order Lifecycle Stage</label>
              <select value={targetOrderStatus} onChange={(e) => setTargetOrderStatus(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white font-semibold">
                <option value="REQUESTED">1. Order Received (REQUESTED)</option>
                <option value="UNDER_REVIEW">2. Under Review</option>
                <option value="APPROVED">3. Approved by Admin</option>
                <option value="PRODUCTION_PENDING">4. Production Pending</option>
                <option value="PRODUCTION_IN_PROGRESS">5. Production in Progress</option>
                <option value="PRODUCTION_COMPLETED">6. Production Completed</option>
                <option value="READY_FOR_DISPATCH">7. Ready for Dispatch</option>
                <option value="DISPATCHED">8. Dispatched (Allocates Plant Stock & Creates Invoice Once)</option>
                <option value="RECEIVED">9. Delivered / Received by Franchise</option>
                <option value="ON_HOLD">On Hold</option>
                <option value="REJECTED">Rejected</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Transition Notes / Remarks</label>
              <textarea rows={2} value={statusNotes} onChange={(e) => setStatusNotes(e.target.value)} placeholder="e.g. Bottle blowing & QC verified, vehicle GJ-04 dispatched" className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>

            {statusModalReq.status_history && statusModalReq.status_history.length > 0 && (
              <div className="rounded-xl border border-slate-200 p-3 max-h-44 overflow-y-auto space-y-2">
                <div className="font-bold text-slate-800 text-[11px]">Status History Timeline</div>
                {statusModalReq.status_history.map((h) => (
                  <div key={h.id} className="flex justify-between border-b border-slate-100 pb-1.5 text-[11px]">
                    <div>
                      <span className="font-bold text-slate-900">{h.old_status ? `${h.old_status} → ` : ''}{h.new_status}</span>
                      <div className="text-[10px] text-slate-500">{h.notes} • {h.changed_by_name}</div>
                    </div>
                    <span className="text-[10px] text-slate-400 shrink-0">{h.created_at?.slice(0, 16)}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" onClick={() => setStatusModalReq(null)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600">Cancel</button>
              <button type="submit" disabled={statusUpdating} className="rounded-lg bg-amber-600 px-5 py-2 font-bold text-white cursor-pointer">{statusUpdating ? 'Updating...' : 'Apply Status Transition'}</button>
            </div>
          </form>
        </Modal>
      )}

      {/* DISPATCH STOCK REQUEST MODAL */}
      {selectedRequest && (
        <Modal isOpen={true} onClose={() => setSelectedRequest(null)} title={`Dispatch Stock Request ${selectedRequest.request_number || `#${selectedRequest.id}`}`} maxWidth="max-w-md">
          <div className="space-y-4 text-xs">
            {dispatchError && (
              <div className="flex items-center space-x-2 rounded-lg bg-rose-50 p-3 text-rose-800 border border-rose-200">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{dispatchError}</span>
              </div>
            )}
            <div className="rounded-xl bg-slate-50 p-3 border border-slate-200 space-y-1">
              <p className="font-bold text-slate-900">Franchise: {selectedRequest.dealer_name || `Dealer #${selectedRequest.dealer}`}</p>
              <p className="text-slate-600">Product: {selectedRequest.product_name || 'Assorted'}</p>
              <p className="text-slate-600 font-semibold">Qty: {selectedRequest.requested_quantity ?? selectedRequest.quantity} units</p>
            </div>
            <div>
              <label className="block font-semibold text-slate-700">Dispatch / Consignment Notes</label>
              <textarea rows="2" placeholder="Vehicle number / courier manifest..." value={dispatchNotes} onChange={(e) => setDispatchNotes(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="flex justify-end space-x-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setSelectedRequest(null)} className="rounded-lg border border-slate-200 px-3 py-2 font-semibold text-slate-600">Cancel</button>
              <button type="button" disabled={isDispatching} onClick={handleDispatchStockRequest} className="rounded-lg bg-sky-600 px-4 py-2 font-semibold text-white hover:bg-sky-500 disabled:opacity-50">
                {isDispatching ? 'Dispatching...' : 'Confirm Dispatch to Franchise'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* RECORD BATCH COLLECTION / DISPATCH MODAL */}
      {selectedBatchForCollection && (
        <Modal isOpen={true} onClose={() => setSelectedBatchForCollection(null)} title={`Dispatch from Batch #${selectedBatchForCollection.batch_number}`} maxWidth="max-w-md">
          <form onSubmit={handleRecordCollection} className="space-y-4 text-xs">
            {collectionError && (
              <div className="flex items-center space-x-2 rounded-lg bg-rose-50 p-3 text-rose-800 border border-rose-200">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{collectionError}</span>
              </div>
            )}
            <div className="bg-sky-50 rounded-xl p-3 border border-sky-100">
              <p className="text-sky-950 font-bold">{selectedBatchForCollection.product_name}</p>
              <p className="text-sky-700 text-[11px] mt-0.5">
                Available in batch: {selectedBatchForCollection.quantity_remaining_company ?? selectedBatchForCollection.quantity_manufactured} units
              </p>
            </div>
            <div>
              <label className="block font-semibold text-slate-700">Quantity to Dispatch / Collect</label>
              <input type="number" min="1" max={selectedBatchForCollection.quantity_remaining_company ?? selectedBatchForCollection.quantity_manufactured} required value={collectionQty} onChange={(e) => setCollectionQty(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-bold" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700">Receiving Client / Dealer Name</label>
              <input type="text" required value={collectionClient} onChange={(e) => setCollectionClient(e.target.value)} placeholder="Franchise / Client name..." className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <select value={collectionPayStatus} onChange={(e) => setCollectionPayStatus(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 bg-white">
                <option value="PAID">Paid / Cleared</option>
                <option value="UNPAID">Pending / Credit</option>
                <option value="PARTIAL">Partially Paid</option>
              </select>
              <select value={collectionPayMethod} onChange={(e) => setCollectionPayMethod(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 bg-white">
                <option value="CASH">Cash</option>
                <option value="UPI">UPI</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
              </select>
            </div>
            <div className="flex justify-end space-x-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setSelectedBatchForCollection(null)} className="rounded-lg border border-slate-200 px-3 py-2 font-semibold text-slate-600">Cancel</button>
              <button type="submit" disabled={isCollecting} className="rounded-lg bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-700 disabled:opacity-50">
                {isCollecting ? 'Recording...' : 'Confirm Dispatch'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ADD / EDIT RAW MATERIAL MODAL */}
      {isRawModalOpen && (
        <Modal isOpen={true} onClose={() => setIsRawModalOpen(false)} title={editingRawMaterial ? `Edit / Restock ${editingRawMaterial.name}` : 'Add Raw Material Stock Intake'} maxWidth="max-w-md">
          <form onSubmit={handleSaveRawMaterial} className="space-y-3 text-xs">
            {rawError && (
              <div className="flex items-center space-x-2 rounded-lg bg-rose-50 p-3 text-rose-800 border border-rose-200">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{rawError}</span>
              </div>
            )}
            <div>
              <label className="block font-semibold text-slate-700">Raw Material Name</label>
              <input required value={rawName} onChange={(e) => setRawName(e.target.value)} placeholder="e.g. 500ml PET Preforms" className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700">Category</label>
                <select value={rawCategory} onChange={(e) => setRawCategory(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 bg-white">
                  <option value="preform">Bottle Preform</option>
                  <option value="cap">Bottle Cap / Closure</option>
                  <option value="label">Printed Label</option>
                  <option value="carton">Corrugated Box / Carton</option>
                  <option value="shrink_wrap">Shrink Wrap Film</option>
                  <option value="chemical">Minerals & Treatment</option>
                  <option value="jar">20L PC Jar / Body</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700">SKU Code</label>
                <input value={rawSku} onChange={(e) => setRawSku(e.target.value)} placeholder="Auto-generated if blank" className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700">Current Stock</label>
                <input type="number" step="0.01" required value={rawQuantity} onChange={(e) => setRawQuantity(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700">Unit</label>
                <select value={rawUnit} onChange={(e) => setRawUnit(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 bg-white">
                  <option value="pcs">pcs</option>
                  <option value="kg">kg</option>
                  <option value="litre">litre</option>
                  <option value="rolls">rolls</option>
                  <option value="boxes">boxes</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700">Reorder Threshold</label>
                <input type="number" step="0.01" required value={rawMinLevel} onChange={(e) => setRawMinLevel(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700">Unit Cost (₹)</label>
                <input type="number" step="0.01" required value={rawCost} onChange={(e) => setRawCost(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
            </div>
            <div className="flex justify-end space-x-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setIsRawModalOpen(false)} className="rounded-lg border border-slate-200 px-3 py-2 font-semibold text-slate-600">Cancel</button>
              <button type="submit" disabled={isSubmittingRaw} className="rounded-lg bg-sky-600 px-4 py-2 font-semibold text-white hover:bg-sky-500 disabled:opacity-50">
                {isSubmittingRaw ? 'Saving...' : editingRawMaterial ? 'Save Raw Material' : 'Add Material Intake'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ADJUST PRODUCT STOCK MODAL */}
      {selectedAdjustProduct && (
        <Modal isOpen={true} onClose={() => setSelectedAdjustProduct(null)} title={`Adjust Physical Stock: ${selectedAdjustProduct.name}`} maxWidth="max-w-md">
          <form onSubmit={handleAdjustProductStock} className="space-y-4 text-xs">
            {adjustStockError && (
              <div className="flex items-center space-x-2 rounded-lg bg-rose-50 p-3 text-rose-700 border border-rose-200">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{adjustStockError}</span>
              </div>
            )}
            <div className="rounded-lg bg-slate-50 p-3 border border-slate-200">
              <p className="text-slate-500 font-medium">Current Recorded Stock:</p>
              <p className="text-lg font-bold text-slate-900 mt-0.5">{selectedAdjustProduct.stock ?? selectedAdjustProduct.current_stock ?? 0} units</p>
            </div>
            <div>
              <label className="block font-semibold text-slate-700">Adjustment Quantity (+/-)</label>
              <input type="number" required placeholder="e.g. 100 or -50" value={adjustStockQty} onChange={(e) => setAdjustStockQty(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700">Audit Reason</label>
              <textarea rows="2" required value={adjustStockReason} onChange={(e) => setAdjustStockReason(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="flex justify-end space-x-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setSelectedAdjustProduct(null)} className="rounded-lg border border-slate-200 px-3 py-2 font-semibold text-slate-600">Cancel</button>
              <button type="submit" disabled={isSubmittingAdjust} className="rounded-lg bg-sky-600 px-4 py-2 font-semibold text-white hover:bg-sky-500 disabled:opacity-50">
                {isSubmittingAdjust ? 'Updating...' : 'Save Stock Adjustment'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* TAB 5: NEAR EXPIRY & EXPIRED STOCK */}
      {activeTab === 'near_expiry' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              { key: 'expired', label: 'Expired Batches', val: nearExpiryData.counts?.expired || 0, cls: 'border-rose-200 bg-rose-50 text-rose-700' },
              { key: 'expiring_7', label: 'Expiring ≤ 7 Days', val: nearExpiryData.counts?.expiring_7 || 0, cls: 'border-red-200 bg-red-50 text-red-700' },
              { key: 'expiring_10', label: 'Expiring ≤ 10 Days', val: nearExpiryData.counts?.expiring_10 || 0, cls: 'border-amber-200 bg-amber-50 text-amber-800' },
              { key: 'expiring_15', label: 'Expiring ≤ 15 Days', val: nearExpiryData.counts?.expiring_15 || 0, cls: 'border-yellow-200 bg-yellow-50 text-yellow-800' },
              { key: 'expiring_30', label: 'Expiring ≤ 30 Days', val: nearExpiryData.counts?.expiring_30 || 0, cls: 'border-sky-200 bg-sky-50 text-sky-800' },
            ].map((card) => (
              <button
                key={card.key}
                onClick={() => { setNearExpiryFilter(card.key); fetchNearExpiry(card.key, nearExpirySearch, nearExpiryLocation); }}
                className={`rounded-xl border p-3 text-left transition cursor-pointer ${card.cls} ${nearExpiryFilter === card.key ? 'ring-2 ring-offset-1 ring-slate-900' : ''}`}
              >
                <div className="text-[11px] font-semibold uppercase">{card.label}</div>
                <div className="text-xl font-bold mt-1">{card.val}</div>
              </button>
            ))}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center gap-2 justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={nearExpiryFilter}
                  onChange={(e) => { setNearExpiryFilter(e.target.value); fetchNearExpiry(e.target.value, nearExpirySearch, nearExpiryLocation); }}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white"
                >
                  <option value="at_risk">All At-Risk (≤ 30d &amp; Expired)</option>
                  <option value="expired">Expired Only</option>
                  <option value="expiring_7">Expiring ≤ 7 Days</option>
                  <option value="expiring_10">Expiring ≤ 10 Days</option>
                  <option value="expiring_15">Expiring ≤ 15 Days</option>
                  <option value="expiring_30">Expiring ≤ 30 Days</option>
                  <option value="all">All Batches with Expiry</option>
                </select>
                <input
                  value={nearExpirySearch}
                  onChange={(e) => setNearExpirySearch(e.target.value)}
                  placeholder="Batch or product..."
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                />
                <input
                  value={nearExpiryLocation}
                  onChange={(e) => setNearExpiryLocation(e.target.value)}
                  placeholder="Location / Plant..."
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                />
                <button
                  onClick={() => fetchNearExpiry(nearExpiryFilter, nearExpirySearch, nearExpiryLocation)}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  Filter
                </button>
              </div>
              <div className="text-xs text-slate-600 font-semibold">
                At-Risk Stock: {(nearExpiryData.counts?.total_at_risk_units || 0).toLocaleString('en-IN')} units (₹{Number(nearExpiryData.counts?.total_at_risk_value || 0).toLocaleString('en-IN')})
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                    <th className="py-2">Batch</th>
                    <th className="py-2">Product</th>
                    <th className="py-2">Location</th>
                    <th className="py-2">Remaining</th>
                    <th className="py-2">Expiry Date</th>
                    <th className="py-2">Days Left</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {nearExpiryData.batches.length === 0 ? (
                    <tr><td colSpan="7" className="py-8 text-center text-slate-400">No batches matching expiry filter.</td></tr>
                  ) : nearExpiryData.batches.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50">
                      <td className="py-2.5 font-mono font-bold text-slate-900">{b.batch_code}</td>
                      <td className="py-2.5 font-semibold text-slate-800">{b.product_name}</td>
                      <td className="py-2.5 text-slate-600">{b.warehouse_location}</td>
                      <td className="py-2.5 font-bold">{b.quantity_remaining}</td>
                      <td className="py-2.5">{b.expiry_date}</td>
                      <td className="py-2.5">
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${b.days_to_expiry < 0 ? 'bg-rose-100 text-rose-700' : b.days_to_expiry <= 10 ? 'bg-amber-100 text-amber-800' : 'bg-sky-100 text-sky-700'}`}>
                          {b.days_to_expiry < 0 ? `Expired (${Math.abs(b.days_to_expiry)}d ago)` : `${b.days_to_expiry}d left`}
                        </span>
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          onClick={() => { setClearanceBatch(b); setClearanceQty(String(b.quantity_remaining)); setClearanceReason(''); }}
                          className="rounded-md bg-rose-50 border border-rose-200 px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                        >
                          Clear / Write-off
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      {/* SIMPLE STOCK IN / OUT (PRODUCT AAYA / GAYA) MODAL */}
      {isMovementOpen && (() => {
        const activeProducts = products.filter((p) => (p.status || 'Active').toLowerCase() === 'active');
        const itemsList = movEntityType === 'PRODUCT' ? activeProducts : rawMaterials.filter((r) => r.is_active !== false);
        const effectiveEntityId = movEntityId || (itemsList[0]?.id ? String(itemsList[0].id) : '');
        const selProd = movEntityType === 'PRODUCT' ? activeProducts.find((p) => String(p.id) === String(effectiveEntityId)) : null;
        const upb = selProd?.units_per_case || selProd?.units_per_box || 24;
        const qVal = parseFloat(movQty || 0);
        const movBottles = movUnitMode === 'PETI' ? Math.round(qVal * upb) : Math.round(qVal);
        const prevStock = selProd?.stock ?? 0;
        const prevPeti = Math.floor(prevStock / upb);
        const prevLoose = prevStock % upb;

        const newStock = movType === 'STOCK_IN' ? prevStock + movBottles : Math.max(0, prevStock - movBottles);
        const newPeti = Math.floor(newStock / upb);
        const newLoose = newStock % upb;

        return (
          <Modal isOpen={true} onClose={() => setIsMovementOpen(false)} title="Stock In / Out (Product Aaya / Gaya)" maxWidth="max-w-md">
            <form onSubmit={handleStockMovementSubmit} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setMovType('STOCK_IN')} className={`rounded-lg py-2 font-bold cursor-pointer ${movType === 'STOCK_IN' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700'}`}>Product Aaya (Stock In)</button>
                <button type="button" onClick={() => setMovType('STOCK_OUT')} className={`rounded-lg py-2 font-bold cursor-pointer ${movType === 'STOCK_OUT' ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-700'}`}>Product Gaya (Stock Out)</button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select value={movEntityType} onChange={(e) => { const nt = e.target.value; setMovEntityType(nt); setMovEntityId(nt === 'PRODUCT' ? (activeProducts[0]?.id ? String(activeProducts[0].id) : '') : (rawMaterials[0]?.id ? String(rawMaterials[0].id) : '')); }} className="rounded-lg border border-slate-200 px-2.5 py-2 bg-white">
                  <option value="PRODUCT">Finished Product</option>
                  <option value="RAW_MATERIAL">Raw Material</option>
                </select>
                {movEntityType === 'PRODUCT' && (
                  <select value={movUnitMode} onChange={(e) => setMovUnitMode(e.target.value)} className="rounded-lg border border-slate-200 px-2.5 py-2 bg-white">
                    <option value="PETI">Peti / Box</option>
                    <option value="UNIT">Bottle / Unit</option>
                  </select>
                )}
              </div>

              {itemsList.length === 0 ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-[11px] text-rose-800 space-y-2">
                  <p className="font-bold">No active {movEntityType === 'PRODUCT' ? 'finished products' : 'raw materials'} found.</p>
                  <button type="button" onClick={fetchPlantData} className="rounded bg-rose-600 px-2.5 py-1 text-white font-bold cursor-pointer">
                    Refresh Catalog Data
                  </button>
                </div>
              ) : (
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Select Item *</label>
                  <select
                    value={effectiveEntityId}
                    onChange={(e) => setMovEntityId(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-2 bg-white font-medium text-slate-900"
                  >
                    <option value="" disabled>-- Select {movEntityType === 'PRODUCT' ? 'Finished Product' : 'Raw Material'} --</option>
                    {itemsList.map((it) => {
                      const cat = it.category_name || (typeof it.category === 'object' ? it.category?.name : it.category) || 'Bottle';
                      return (
                        <option key={it.id} value={String(it.id)}>
                          {it.name} {it.sku ? `(${it.sku})` : ''} — [{cat}]
                        </option>
                      );
                    })}
                  </select>
                  {movEntityType === 'PRODUCT' && selProd && (
                    <div className="mt-1 text-[11px] text-slate-600 font-medium">
                      Current Existing Stock: <strong>{prevPeti} Peti {prevLoose > 0 ? `+ ${prevLoose} Loose` : ''}</strong> ({prevStock} Total Bottles @ {upb}/Peti)
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Actual {movType === 'STOCK_IN' ? 'Received' : 'Issued'} Quantity *</label>
                  <input type="number" step="0.01" min="0.01" required value={movQty} onChange={(e) => setMovQty(e.target.value)} placeholder="e.g. 2, 5, 10" className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-bold text-slate-900" />
                </div>
                {movEntityType === 'PRODUCT' && (
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Units / Peti Multiplier</label>
                    <input type="number" min="1" value={upb} readOnly className="w-full rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-2 font-bold text-slate-700" />
                  </div>
                )}
              </div>

              {movEntityType === 'PRODUCT' && qVal > 0 && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 text-[11px] space-y-1.5">
                  <div className="flex justify-between text-slate-700">
                    <span>Item Selected:</span>
                    <strong>{selProd?.name || 'Finished Product'}</strong>
                  </div>
                  <div className="flex justify-between text-slate-700">
                    <span>Current Existing Stock:</span>
                    <span>{prevPeti} Peti {prevLoose > 0 ? `+ ${prevLoose} Loose` : ''} ({prevStock} Bottles)</span>
                  </div>
                  <div className={`flex justify-between font-bold ${movType === 'STOCK_IN' ? 'text-emerald-700' : 'text-rose-700'}`}>
                    <span>{movType === 'STOCK_IN' ? 'Product Aaya (Stock In):' : 'Product Gaya (Stock Out):'}</span>
                    <span>{movType === 'STOCK_IN' ? '+' : '−'} {qVal} {movUnitMode === 'PETI' ? 'Peti' : 'Bottles'} ({movBottles} Bottles)</span>
                  </div>
                  <div className="flex justify-between font-extrabold text-indigo-900 border-t border-indigo-200 pt-1 text.xs">
                    <span>Updated New Stock:</span>
                    <span>{newPeti} Peti {newLoose > 0 ? `+ ${newLoose} Loose` : ''} ({newStock} Total Bottles)</span>
                  </div>
                </div>
              )}

              {movType === 'STOCK_OUT' ? (
                <select value={movReason} onChange={(e) => setMovReason(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2.5 py-2 bg-white">
                  {['Customer order', 'Franchise order', 'Production consumption', 'Damaged product', 'Expired product', 'Internal use', 'Stock transfer', 'Other'].map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              ) : (
                <input value={movSupplier} onChange={(e) => setMovSupplier(e.target.value)} placeholder="Supplier / Source (optional)" className="w-full rounded-lg border border-slate-200 px-2.5 py-2" />
              )}
              <input value={movRef} onChange={(e) => setMovRef(e.target.value)} placeholder="Invoice / Ref # (optional)" className="w-full rounded-lg border border-slate-200 px-2.5 py-2" />
              <textarea rows="2" value={movNotes} onChange={(e) => setMovNotes(e.target.value)} placeholder="Notes" className="w-full rounded-lg border border-slate-200 px-2.5 py-2" />
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setIsMovementOpen(false)} className="rounded-lg border border-slate-200 px-3 py-2 font-semibold text-slate-600">Cancel</button>
                <button type="submit" disabled={movSaving} className={`rounded-lg px-4 py-2 font-semibold text-white cursor-pointer disabled:opacity-50 ${movType === 'STOCK_IN' ? 'bg-emerald-600' : 'bg-rose-600'}`}>
                  {movSaving ? 'Saving...' : 'Confirm Movement'}
                </button>
              </div>
            </form>
          </Modal>
        );
      })()}

      {/* NEAR EXPIRY CLEARANCE / WRITE-OFF MODAL */}
      {clearanceBatch && (
        <Modal isOpen={true} onClose={() => setClearanceBatch(null)} title={`Stock Clearance / Write-Off — ${clearanceBatch.batch_code}`} maxWidth="max-w-md">
          <form onSubmit={handleClearanceSubmit} className="space-y-3 text-xs">
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
              <div className="font-bold text-slate-900">{clearanceBatch.product_name}</div>
              <div className="text-slate-600">Remaining: <strong>{clearanceBatch.quantity_remaining}</strong> units • Expiry: <strong>{clearanceBatch.expiry_date}</strong></div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Action *</label>
              <select value={clearanceAction} onChange={(e) => setClearanceAction(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white">
                <option value="DISCOUNT_CLEARANCE">Discounted Clearance Sale (Keep Stock)</option>
                <option value="WRITE_OFF_EXPIRED">Write-Off Expired Stock (Audit Ledger)</option>
                <option value="WRITE_OFF_DAMAGED">Write-Off Damaged Stock (Audit Ledger)</option>
              </select>
            </div>
            {clearanceAction === 'DISCOUNT_CLEARANCE' ? (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Clearance Discount (%)</label>
                <input type="number" step="0.1" value={clearanceDiscountPct} onChange={(e) => setClearanceDiscountPct(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
              </div>
            ) : (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Write-Off Quantity *</label>
                <input type="number" min="1" max={clearanceBatch.quantity_remaining} required value={clearanceQty} onChange={(e) => setClearanceQty(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
              </div>
            )}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Mandatory Audit Reason *</label>
              <textarea rows="2" required value={clearanceReason} onChange={(e) => setClearanceReason(e.target.value)} placeholder="Explain clearance or write-off reason for audit trail..." className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" onClick={() => setClearanceBatch(null)} className="rounded-lg border border-slate-200 px-3 py-2 font-semibold text-slate-600">Cancel</button>
              <button type="submit" disabled={clearanceSaving} className="rounded-lg bg-rose-600 px-4 py-2 font-semibold text-white hover:bg-rose-700 disabled:opacity-50">
                {clearanceSaving ? 'Saving...' : 'Confirm & Log Audit'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
