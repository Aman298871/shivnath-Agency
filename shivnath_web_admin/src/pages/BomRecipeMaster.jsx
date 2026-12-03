import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  FlaskConical,
  Plus,
  Trash2,
  RefreshCw,
  DollarSign,
  Sliders,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import apiClient from '../api/client';
import Modal from '../components/common/Modal';
import { useAuth } from '../context/AuthContext';

export default function BomRecipeMaster() {
  const { hasPermission } = useAuth();
  const [searchParams] = useSearchParams();
  const initialProductId = searchParams.get('productId');

  const [products, setProducts] = useState([]);
  const [selectedProductId, setSelectedProductId] = useState(initialProductId || '');
  const [bom, setBom] = useState(null);
  const [rawMaterialsAvail, setRawMaterialsAvail] = useState([]);
  const [activeTab, setActiveTab] = useState('formula'); // formula | pricing
  const [isLoading, setIsLoading] = useState(true);
  const [msg, setMsg] = useState('');

  // Add BOM Material Modal
  const [addOpen, setAddOpen] = useState(false);
  const [matId, setMatId] = useState('');
  const [qtyPerUnit, setQtyPerUnit] = useState('1');
  const [notes, setNotes] = useState('');
  const [savingItem, setSavingItem] = useState(false);

  // Master Pricing & Stock Threshold Form
  const [pricingForm, setPricingForm] = useState({
    dealer_wholesale_price: '',
    retail_mrp: '',
    customer_price: '',
    units_per_case: '24',
    minimum_stock_threshold: '500',
  });
  const [savingRules, setSavingRules] = useState(false);

  const loadProducts = useCallback(async () => {
    try {
      const res = await apiClient.get('/api/products/?all=true');
      const list = res.data?.products || res.data?.results || (Array.isArray(res.data) ? res.data : []);
      setProducts(list);
      if (list.length > 0 && !selectedProductId) {
        setSelectedProductId(String(list[0].id));
      }
    } catch (err) {
      console.warn('Products load error:', err);
    }
  }, [selectedProductId]);

  const loadBom = useCallback(async () => {
    if (!selectedProductId) return;
    try {
      setIsLoading(true);
      const res = await apiClient.get(`/api/products/${selectedProductId}/bom/`);
      const bomData = res.data?.bom || res.data?.data || {};
      setBom(bomData);
      setRawMaterialsAvail(res.data?.raw_materials_available || []);
      const p = bomData.pricing || {};
      setPricingForm({
        dealer_wholesale_price: String(p.dealer_wholesale_price ?? ''),
        retail_mrp: String(p.retail_mrp ?? ''),
        customer_price: String(p.customer_price ?? ''),
        units_per_case: String(p.units_per_case ?? p.minimum_order_quantity_cases ?? 24),
        minimum_stock_threshold: String(bomData.minimum_stock_threshold ?? 500),
      });
    } catch (err) {
      console.warn('BOM load error:', err);
    } finally {
      setIsLoading(false);
    }
  }, [selectedProductId]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    loadBom();
  }, [loadBom]);

  const handleAddBomItem = async (e) => {
    e.preventDefault();
    if (!selectedProductId || !matId) return;
    setSavingItem(true);
    try {
      await apiClient.post(`/api/products/${selectedProductId}/bom-items/`, {
        raw_material_id: parseInt(matId, 10),
        quantity_required_per_unit: parseFloat(qtyPerUnit),
        notes: notes.trim(),
      });
      setAddOpen(false);
      setQtyPerUnit('1');
      setNotes('');
      setMsg('BOM formula ingredient saved.');
      loadBom();
    } catch (err) {
      alert(err.response?.data?.message || err.message || 'Failed to add BOM item');
    } finally {
      setSavingItem(false);
    }
  };

  const handleDeleteBomItem = async (itemId) => {
    if (!window.confirm('Remove this raw material from the recipe?')) return;
    try {
      await apiClient.delete(`/api/products/${selectedProductId}/bom-items/${itemId}/`);
      setMsg('Ingredient removed from BOM.');
      loadBom();
    } catch (err) {
      alert(err.response?.data?.message || err.message);
    }
  };

  const handleUpdatePricing = async (e) => {
    e.preventDefault();
    if (!selectedProductId) return;
    setSavingRules(true);
    try {
      await apiClient.patch(`/api/products/${selectedProductId}/pricing/`, {
        dealer_transfer_price: parseFloat(pricingForm.dealer_wholesale_price || 0),
        mrp: parseFloat(pricingForm.retail_mrp || 0),
        price: parseFloat(pricingForm.customer_price || 0),
        units_per_case: parseInt(pricingForm.units_per_case || 24, 10),
      });
      setMsg('Master pricing rules updated.');
      loadBom();
    } catch (err) {
      alert(err.response?.data?.message || err.message);
    } finally {
      setSavingRules(false);
    }
  };

  const handleSaveThreshold = async () => {
    if (!selectedProductId) return;
    setSavingRules(true);
    try {
      await apiClient.patch(`/api/products/${selectedProductId}/threshold/`, {
        company_low_stock_threshold: parseInt(pricingForm.minimum_stock_threshold || 500, 10),
      });
      setMsg('Safety stock threshold saved.');
      loadBom();
    } catch (err) {
      alert(err.response?.data?.message || err.message);
    } finally {
      setSavingRules(false);
    }
  };

  const selectedProduct = products.find((p) => String(p.id) === String(selectedProductId));
  const bomItems = bom?.items || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">BOM & Recipe Master</h1>
          <p className="text-sm text-slate-500">Per-SKU bill of materials, manufacturing cost estimation & safety stock rules</p>
        </div>
        <button
          onClick={loadBom}
          className="inline-flex items-center space-x-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin text-sky-600' : 'text-slate-500'}`} />
          <span>Refresh</span>
        </button>
      </div>

      {msg && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          <span>{msg}</span>
          <button onClick={() => setMsg('')} className="font-bold">×</button>
        </div>
      )}

      {/* SKU Selector + Cost Card */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="flex-1">
            <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1.5">Select Finished Water SKU</label>
            <select
              value={selectedProductId}
              onChange={(e) => setSelectedProductId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs font-bold text-slate-900 bg-white"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.sku})
                </option>
              ))}
            </select>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 text-xs">
            <span className="text-[10px] uppercase font-semibold text-slate-400 block">Status</span>
            {bom?.is_configured ? (
              <span className="inline-flex items-center gap-1 font-bold text-emerald-700 mt-0.5">
                <CheckCircle2 className="h-4 w-4" /> Configured ({bomItems.length} materials)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 font-bold text-amber-700 mt-0.5">
                <AlertCircle className="h-4 w-4" /> Formula Empty
              </span>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 to-indigo-50 p-5 shadow-sm">
          <span className="text-[11px] font-bold uppercase text-sky-700 block">Estimated Production Cost / Unit</span>
          <div className="text-2xl font-extrabold text-slate-900 mt-1">
            ₹{Number(bom?.total_production_cost_per_unit || 0).toFixed(2)}
          </div>
          <p className="text-[11px] text-slate-600 mt-1">
            Retail ₹{selectedProduct?.price || 0} • Dealer ₹{selectedProduct?.dealer_transfer_price || 0}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-200 pb-3">
        <button
          onClick={() => setActiveTab('formula')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold cursor-pointer ${
            activeTab === 'formula' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'
          }`}
        >
          <FlaskConical className="h-4 w-4" />
          <span>BOM Formula (Raw Materials)</span>
        </button>
        <button
          onClick={() => setActiveTab('pricing')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold cursor-pointer ${
            activeTab === 'pricing' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'
          }`}
        >
          <DollarSign className="h-4 w-4" />
          <span>Master Pricing & Stock Rules</span>
        </button>
      </div>

      {activeTab === 'formula' ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">Recipe Ingredients per 1 Unit</h2>
              <p className="text-xs text-slate-500">Automatically deducted during bottling production runs</p>
            </div>
            {hasPermission('products', 'edit') && (
              <button
                onClick={() => {
                  if (rawMaterialsAvail.length > 0 && !matId) setMatId(String(rawMaterialsAvail[0].id));
                  setAddOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-sky-700 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Add Material</span>
              </button>
            )}
          </div>

          {bomItems.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              No raw materials linked to {selectedProduct?.name || 'this SKU'} yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 text-slate-500 uppercase font-semibold">
                  <tr>
                    <th className="pb-2.5">Raw Material</th>
                    <th className="pb-2.5">Qty / Unit</th>
                    <th className="pb-2.5">Unit Cost Snapshot</th>
                    <th className="pb-2.5">Line Cost</th>
                    <th className="pb-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bomItems.map((it) => (
                    <tr key={it.id}>
                      <td className="py-3 font-bold text-slate-900">{it.raw_material_name || it.raw_material?.name}</td>
                      <td className="py-3 font-semibold text-sky-700">{it.quantity_required_per_unit} {it.unit_of_measure || 'pcs'}</td>
                      <td className="py-3">₹{Number(it.unit_cost_snapshot || 0).toFixed(2)}</td>
                      <td className="py-3 font-bold text-slate-900">
                        ₹{(Number(it.quantity_required_per_unit || 0) * Number(it.unit_cost_snapshot || 0)).toFixed(2)}
                      </td>
                      <td className="py-3 text-right">
                        <button onClick={() => handleDeleteBomItem(it.id)} className="rounded bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100 cursor-pointer">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <form onSubmit={handleUpdatePricing} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-3 text-xs">
            <h3 className="text-sm font-bold text-slate-900">Master Pricing Tiers</h3>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Dealer Wholesale Transfer Price (₹)</label>
              <input type="number" step="0.01" value={pricingForm.dealer_wholesale_price} onChange={(e) => setPricingForm({ ...pricingForm, dealer_wholesale_price: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Customer Retail Price (₹)</label>
              <input type="number" step="0.01" value={pricingForm.customer_price} onChange={(e) => setPricingForm({ ...pricingForm, customer_price: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Printed Retail MRP (₹)</label>
              <input type="number" step="0.01" value={pricingForm.retail_mrp} onChange={(e) => setPricingForm({ ...pricingForm, retail_mrp: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Pack / Carton Units Per Case</label>
              <input type="number" value={pricingForm.units_per_case} onChange={(e) => setPricingForm({ ...pricingForm, units_per_case: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <button type="submit" disabled={savingRules} className="w-full rounded-lg bg-sky-600 py-2.5 font-bold text-white hover:bg-sky-700 cursor-pointer disabled:opacity-50">
              Update Pricing Rules
            </button>
          </form>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4 text-xs">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2"><Sliders className="h-4 w-4 text-amber-600" /> Safety Stock Thresholds</h3>
            <p className="text-slate-500">Alerts trigger on the Executive Dashboard whenever Central Plant finished inventory drops below this threshold.</p>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Company Low Stock Threshold (Units)</label>
              <input type="number" value={pricingForm.minimum_stock_threshold} onChange={(e) => setPricingForm({ ...pricingForm, minimum_stock_threshold: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 font-bold" />
            </div>
            <button type="button" onClick={handleSaveThreshold} disabled={savingRules} className="w-full rounded-lg bg-slate-900 py-2.5 font-bold text-white hover:bg-slate-800 cursor-pointer disabled:opacity-50">
              Save Stock Threshold
            </button>
          </div>
        </div>
      )}

      {/* ADD MATERIAL MODAL */}
      <Modal isOpen={addOpen} onClose={() => setAddOpen(false)} title="Add Material to BOM Recipe">
        <form onSubmit={handleAddBomItem} className="space-y-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Raw Material</label>
            <select required value={matId} onChange={(e) => setMatId(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white">
              <option value="">Select raw material...</option>
              {rawMaterialsAvail.map((rm) => (
                <option key={rm.id} value={rm.id}>
                  {rm.name} ({rm.unit_of_measure}, ₹{rm.unit_cost})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Quantity Required Per Unit</label>
            <input type="number" step="0.001" min="0.001" required value={qtyPerUnit} onChange={(e) => setQtyPerUnit(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Notes (Optional)</label>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAddOpen(false)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600">Cancel</button>
            <button type="submit" disabled={savingItem} className="rounded-lg bg-sky-600 px-4 py-2 font-bold text-white">Save Ingredient</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
