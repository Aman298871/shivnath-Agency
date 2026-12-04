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
    if (t && ['batches', 'requests', 'raw_materials', 'central_stock'].includes(t) && t !== activeTab) {
      setActiveTab(t);
    }
  }, [searchParams, activeTab]);

  const fetchPlantData = useCallback(async () => {
    try {
      setIsLoading(true);
      const [batchesRes, reqRes, rawRes, prodsRes] = await Promise.all([
        apiClient.get('/api/inventory/production-batches/').catch(() => ({ data: [] })),
        apiClient.get('/api/inventory/dealer-stock-requests/').catch(() => ({ data: [] })),
        apiClient.get('/api/inventory/raw-materials/').catch(() => ({ data: [] })),
        apiClient.get('/api/products/?all=true').catch(() => ({ data: [] })),
      ]);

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

  const computeLiveCustomPricing = (qtyUnits, comps, perUnitChg, batchChg, mType, mVal, applyGstFlag, gstPct, receivedAmt) => {
    const qty = Math.max(1, parseInt(qtyUnits || 0, 10));
    const unitCompCost = comps.reduce((s, c) => s + (parseFloat(c.quantity_per_unit || 0) * parseFloat(c.unit_price || 0)), 0);
    const batchProdCost = unitCompCost * qty;
    const puCharge = parseFloat(perUnitChg || 0);
    const bCharge = parseFloat(batchChg || 0);
    const effUnitCost = unitCompCost + puCharge + (bCharge / qty);
    const mv = parseFloat(mVal || 0);
    let sellingPerUnit = effUnitCost;
    if (mType === 'PERCENT') sellingPerUnit = effUnitCost * (1 + mv / 100);
    else if (mType === 'FLAT_PER_UNIT') sellingPerUnit = effUnitCost + mv;
    const totalOrderAmt = Math.round(sellingPerUnit * qty * 100) / 100;
    const disc = Math.max(0, parseFloat(customDiscountAmt || 0));
    const taxableAmt = Math.max(0, Math.round((totalOrderAmt - disc) * 100) / 100);
    const effGst = applyGstFlag && gstEnabled ? Number(gstPct || 0) : 0;
    const gstAmt = Math.round((taxableAmt * effGst / 100) * 100) / 100;
    const finalAmt = Math.round((taxableAmt + gstAmt) * 100) / 100;
    const recAmt = parseFloat(receivedAmt || 0);
    return {
      qty,
      unitCompCost: Math.round(unitCompCost * 10000) / 10000,
      batchProdCost: Math.round(batchProdCost * 100) / 100,
      sellingPerUnit: Math.round(sellingPerUnit * 100) / 100,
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
                          <div className="inline-flex items-center gap-1.5">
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
                          <span className={`font-bold text-sm ${stock <= 0 ? 'text-rose-600 font-extrabold' : 'text-slate-900'}`}>{stock} units</span>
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

            {/* Custom Branded Batch Component-Wise Costing Toggle */}
            <label className="flex items-center justify-between rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 cursor-pointer">
              <div>
                <span className="font-bold text-indigo-950 block">Custom Branded Batch & Component Costing</span>
                <span className="text-[11px] text-indigo-700">Configure custom component prices, charges, margin & GST only for this batch</span>
              </div>
              <input type="checkbox" checked={isCustomBatch} onChange={(e) => setIsCustomBatch(e.target.checked)} />
            </label>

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
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Client / Brand Name *</label>
                      <input value={customClientName} onChange={(e) => setCustomClientName(e.target.value)} placeholder="e.g. Digital Marketing Wala" className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Customer Contact</label>
                      <input value={customClientContact} onChange={(e) => setCustomClientContact(e.target.value)} placeholder="Phone / Email" className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Linked Order ID</label>
                      <input value={customLinkedOrder} onChange={(e) => setCustomLinkedOrder(e.target.value)} placeholder="e.g. 1001" className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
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
                  <div className="grid grid-cols-2 gap-2">
                    <input value={customBrandingNotes} onChange={(e) => setCustomBrandingNotes(e.target.value)} placeholder="Branding / Artwork Notes" className="rounded-lg border border-slate-200 px-2.5 py-1.5" />
                    <input value={customSpecialInstr} onChange={(e) => setCustomSpecialInstr(e.target.value)} placeholder="Special Instructions" className="rounded-lg border border-slate-200 px-2.5 py-1.5" />
                  </div>
                  <div className="flex items-center justify-between">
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
                      <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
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

                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                      <input type="checkbox" checked={customApplyGst} onChange={(e) => setCustomApplyGst(e.target.checked)} />
                      <span>Apply Centralized GST ({gstEnabled ? activeGstRate : 0}%)</span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-slate-500">Discount (₹):</span>
                      <input type="number" step="0.01" value={customDiscountAmt} onChange={(e) => setCustomDiscountAmt(e.target.value)} className="w-20 rounded border border-slate-200 px-2 py-1 text-right" />
                      <span className="text-[10px] text-slate-500">Advance Recd (₹):</span>
                      <input type="number" step="0.01" value={customAmountReceived} onChange={(e) => setCustomAmountReceived(e.target.value)} className="w-24 rounded border border-slate-200 px-2 py-1 text-right" />
                    </div>
                  </div>

                  <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-[11px] space-y-1">
                    <div className="flex justify-between"><span>Cost / Unit:</span><strong>₹{live.unitCompCost.toFixed(2)} (Batch Prod: ₹{live.batchProdCost.toLocaleString('en-IN')})</strong></div>
                    <div className="flex justify-between"><span>Selling Price / Unit:</span><strong>₹{live.sellingPerUnit.toFixed(2)}</strong></div>
                    <div className="flex justify-between"><span>Taxable Total + GST ({live.effGst}%):</span><strong>₹{live.totalOrderAmt.toFixed(2)} + ₹{live.gstAmt.toFixed(2)}</strong></div>
                    <div className="flex justify-between font-bold text-indigo-800 border-t border-slate-200 pt-1"><span>Final Order Total (Balance Due: ₹{live.balanceDue.toFixed(2)}):</span><span>₹{live.finalAmt.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span></div>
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
            <select value={batchAdjType} onChange={(e) => setBatchAdjType(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white">
              <option value="ADD">Add Stock (+)</option>
              <option value="SUBTRACT">Deduct / Wastage (-)</option>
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
    </div>
  );
}
