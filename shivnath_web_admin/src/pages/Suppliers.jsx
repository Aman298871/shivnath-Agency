import React, { useState, useEffect, useCallback } from 'react';
import { Truck, Search, Plus, RefreshCw, Edit3, Trash2, Building2, CheckCircle2, FileText, CreditCard, PackageCheck } from 'lucide-react';
import apiClient from '../api/client';
import Modal from '../components/common/Modal';
import MetricCard from '../components/common/MetricCard';
import StatusBadge from '../components/common/StatusBadge';

const INITIAL_SUPPLIER = {
  supplier_code: '',
  name: '',
  contact: '',
  phone: '',
  email: '',
  category: 'Preforms',
  gst: '',
  city: '',
  payment_terms_days: '15',
  status: 'Active',
};

export default function Suppliers() {
  const [suppliers, setSuppliers] = useState([]);
  const [purchaseOrders, setPurchaseOrders] = useState([]);
  const [rawMaterials, setRawMaterials] = useState([]);
  const [activeTab, setActiveTab] = useState('suppliers');
  const [stats, setStats] = useState({ total: 0, active: 0, poCount: 0, pendingDue: 0 });
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(INITIAL_SUPPLIER);
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  // PO Create, Receive, Payment & Ledger Modals
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [poForm, setPoForm] = useState({ supplier_id: '', raw_material_id: '', quantity: '100', unit_price: '', tax_amount: '0', notes: '' });
  const [receivePo, setReceivePo] = useState(null);
  const [receiveQtys, setReceiveQtys] = useState({});
  const [payPo, setPayPo] = useState(null);
  const [payForm, setPayForm] = useState({ amount: '', payment_method: 'BANK_TRANSFER', reference_number: '', notes: '' });
  const [ledgerData, setLedgerData] = useState(null);

  const fetchSuppliers = useCallback(async () => {
    try {
      setIsLoading(true);
      const [listRes, statsRes, poRes, rmRes] = await Promise.all([
        apiClient.get('/api/suppliers/'),
        apiClient.get('/api/suppliers/stats/').catch(() => ({ data: {} })),
        apiClient.get('/api/suppliers/purchase-orders/').catch(() => ({ data: {} })),
        apiClient.get('/api/inventory/raw-materials/').catch(() => ({ data: [] })),
      ]);
      const list = listRes.data?.suppliers || listRes.data?.results || (Array.isArray(listRes.data) ? listRes.data : []);
      const st = statsRes.data?.stats || statsRes.data || {};
      setSuppliers(list);
      setPurchaseOrders(poRes.data?.purchase_orders || []);
      setRawMaterials(Array.isArray(rmRes.data) ? rmRes.data : (rmRes.data?.raw_materials || rmRes.data?.results || []));
      setStats({
        total: st.total_suppliers ?? st.total ?? list.length,
        active: st.active_suppliers ?? st.active ?? list.filter((s) => s.status === 'Active').length,
        poCount: st.purchase_orders_count ?? 0,
        pendingDue: st.pending_payment_total ?? 0,
      });
    } catch (err) {
      console.warn('Suppliers fetch error:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSuppliers();
  }, [fetchSuppliers]);

  const openAdd = () => {
    setEditing(null);
    setForm(INITIAL_SUPPLIER);
    setErrMsg('');
    setModalOpen(true);
  };

  const openEdit = (sup) => {
    setEditing(sup);
    setForm({
      supplier_code: sup.supplier_code || '',
      name: sup.name || '',
      contact: sup.contact || '',
      phone: sup.phone || '',
      email: sup.email || '',
      category: sup.category || 'Preforms',
      gst: sup.gst || '',
      city: sup.city || '',
      payment_terms_days: String(sup.payment_terms_days ?? 15),
      status: sup.status || 'Active',
    });
    setErrMsg('');
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setErrMsg('');
    const payload = {
      ...form,
      payment_terms_days: parseInt(form.payment_terms_days || 15, 10),
    };
    try {
      if (editing) {
        await apiClient.patch(`/api/suppliers/${editing.id}/`, payload);
      } else {
        await apiClient.post('/api/suppliers/', payload);
      }
      setModalOpen(false);
      fetchSuppliers();
    } catch (err) {
      setErrMsg(err.response?.data?.message || JSON.stringify(err.response?.data?.errors || '') || err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (sup) => {
    if (!window.confirm(`Delete supplier "${sup.name}"?`)) return;
    try {
      await apiClient.delete(`/api/suppliers/${sup.id}/`);
      fetchSuppliers();
    } catch (err) {
      alert(err.response?.data?.message || err.message);
    }
  };

  const handleCreatePo = async (e) => {
    e.preventDefault();
    setSaving(true);
    setErrMsg('');
    try {
      await apiClient.post('/api/suppliers/purchase-orders/', {
        supplier_id: Number(poForm.supplier_id),
        tax_amount: Number(poForm.tax_amount || 0),
        notes: poForm.notes,
        items: [{
          raw_material_id: Number(poForm.raw_material_id),
          quantity: Number(poForm.quantity),
          ...(poForm.unit_price ? { unit_price: Number(poForm.unit_price) } : {}),
        }],
      });
      setPoModalOpen(false);
      setActiveTab('pos');
      fetchSuppliers();
    } catch (err) {
      setErrMsg(err.response?.data?.message || err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleReceivePo = async (e) => {
    e.preventDefault();
    if (!receivePo) return;
    setSaving(true);
    setErrMsg('');
    try {
      const items = (receivePo.items || []).map((it) => ({
        item_id: it.id,
        received_quantity: Number(receiveQtys[it.id] ?? it.remaining_quantity ?? 0),
      }));
      await apiClient.post(`/api/suppliers/purchase-orders/${receivePo.id}/receive/`, { items });
      setReceivePo(null);
      fetchSuppliers();
    } catch (err) {
      setErrMsg(err.response?.data?.message || err.message);
    } finally {
      setSaving(false);
    }
  };

  const handlePayPo = async (e) => {
    e.preventDefault();
    if (!payPo) return;
    setSaving(true);
    setErrMsg('');
    try {
      await apiClient.post(`/api/suppliers/purchase-orders/${payPo.id}/payments/`, {
        amount: Number(payForm.amount),
        payment_method: payForm.payment_method,
        reference_number: payForm.reference_number,
        notes: payForm.notes,
      });
      setPayPo(null);
      fetchSuppliers();
    } catch (err) {
      setErrMsg(err.response?.data?.message || err.message);
    } finally {
      setSaving(false);
    }
  };

  const openSupplierLedger = async (sup) => {
    try {
      const res = await apiClient.get(`/api/suppliers/${sup.id}/ledger/`);
      setLedgerData(res.data);
    } catch (err) {
      alert(err.response?.data?.message || err.message);
    }
  };

  const filtered = suppliers.filter((s) => {
    if (statusFilter !== 'ALL' && (s.status || 'Active').toUpperCase() !== statusFilter) return false;
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      (s.name || '').toLowerCase().includes(q) ||
      (s.contact || '').toLowerCase().includes(q) ||
      (s.phone || '').includes(q) ||
      (s.category || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Suppliers & Procurement</h1>
          <p className="text-sm text-slate-500">Vendors for PET preforms, caps, printed labels, cartons & treatment minerals</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={fetchSuppliers} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin text-sky-600' : 'text-slate-500'}`} />
            <span>Refresh</span>
          </button>
          <button onClick={() => { setPoForm({ supplier_id: suppliers[0]?.id || '', raw_material_id: rawMaterials[0]?.id || '', quantity: '100', unit_price: '', tax_amount: '0', notes: '' }); setErrMsg(''); setPoModalOpen(true); }} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer">
            <FileText className="h-4 w-4" />
            <span>New Purchase Order</span>
          </button>
          <button onClick={openAdd} className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-sky-700 cursor-pointer">
            <Plus className="h-4 w-4" />
            <span>Add Supplier</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <MetricCard title="Total Suppliers" value={String(stats.total)} subtitle="Registered vendors" icon={Building2} color="sky" />
        <MetricCard title="Active Vendors" value={String(stats.active)} subtitle="Eligible for purchase orders" icon={CheckCircle2} color="emerald" />
        <MetricCard title="Purchase Orders" value={String(stats.poCount)} subtitle="Recorded procurement POs" icon={FileText} color="indigo" />
        <MetricCard title="Pending Dues" value={`₹${Number(stats.pendingDue || 0).toLocaleString('en-IN')}`} subtitle="Unpaid PO balance" icon={CreditCard} color="amber" />
      </div>

      <div className="flex gap-2 border-b border-slate-200 text-xs font-semibold">
        <button onClick={() => setActiveTab('suppliers')} className={`pb-2.5 px-3 border-b-2 cursor-pointer ${activeTab === 'suppliers' ? 'border-sky-600 text-sky-600' : 'border-transparent text-slate-500'}`}>
          Suppliers ({suppliers.length})
        </button>
        <button onClick={() => setActiveTab('pos')} className={`pb-2.5 px-3 border-b-2 cursor-pointer ${activeTab === 'pos' ? 'border-sky-600 text-sky-600' : 'border-transparent text-slate-500'}`}>
          Purchase Orders & Receiving ({purchaseOrders.length})
        </button>
      </div>

      {activeTab === 'pos' ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-100 text-slate-500 font-semibold uppercase">
              <tr>
                <th className="pb-3">PO # & Date</th>
                <th className="pb-3">Supplier</th>
                <th className="pb-3">Items & Received</th>
                <th className="pb-3">Total / Paid / Due</th>
                <th className="pb-3">Status</th>
                <th className="pb-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {purchaseOrders.length === 0 ? (
                <tr><td colSpan="6" className="py-12 text-center text-slate-400">No purchase orders created yet.</td></tr>
              ) : (
                purchaseOrders.map((po) => (
                  <tr key={po.id} className="hover:bg-slate-50/80">
                    <td className="py-3.5">
                      <div className="font-bold text-slate-900 font-mono">{po.po_number}</div>
                      <div className="text-[10px] text-slate-400">{po.order_date}</div>
                    </td>
                    <td className="py-3.5 font-semibold text-slate-800">{po.supplier_name}</td>
                    <td className="py-3.5 space-y-0.5">
                      {(po.items || []).map((it) => (
                        <div key={it.id} className="text-[11px] text-slate-700">
                          {it.raw_material_name}: <b>{it.received_quantity}/{it.quantity}</b> {it.unit_of_measure}
                        </div>
                      ))}
                    </td>
                    <td className="py-3.5">
                      <div className="font-bold text-slate-900">₹{po.grand_total}</div>
                      <div className="text-[10px] text-emerald-700">Paid: ₹{po.amount_paid} • Due: ₹{po.outstanding_amount}</div>
                    </td>
                    <td className="py-3.5"><StatusBadge status={po.status} /></td>
                    <td className="py-3.5 text-right space-x-1">
                      {po.status !== 'RECEIVED' && po.status !== 'CANCELLED' && (
                        <button
                          onClick={() => {
                            const init = {};
                            (po.items || []).forEach((it) => { init[it.id] = String(it.remaining_quantity); });
                            setReceiveQtys(init);
                            setErrMsg('');
                            setReceivePo(po);
                          }}
                          className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                        >
                          <PackageCheck className="h-3.5 w-3.5" />
                          Receive
                        </button>
                      )}
                      {po.outstanding_amount > 0 && po.status !== 'CANCELLED' && (
                        <button
                          onClick={() => {
                            setPayForm({ amount: String(po.outstanding_amount), payment_method: 'BANK_TRANSFER', reference_number: '', notes: '' });
                            setErrMsg('');
                            setPayPo(po);
                          }}
                          className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
                        >
                          <CreditCard className="h-3.5 w-3.5" />
                          Pay
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
      <>

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search suppliers by name, contact, phone, category..." className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-xs" />
        </div>
        <div className="flex gap-1.5">
          {['ALL', 'ACTIVE', 'INACTIVE'].map((st) => (
            <button key={st} onClick={() => setStatusFilter(st)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${statusFilter === st ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-600'}`}>
              {st}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-100 text-slate-500 font-semibold uppercase">
            <tr>
              <th className="pb-3">Supplier & Code</th>
              <th className="pb-3">Contact & Phone</th>
              <th className="pb-3">Category & City</th>
              <th className="pb-3">GST & Credit Terms</th>
              <th className="pb-3">Status</th>
              <th className="pb-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <tr><td colSpan="6" className="py-12 text-center text-slate-400">No suppliers found.</td></tr>
            ) : (
              filtered.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50/80">
                  <td className="py-3.5">
                    <div className="font-bold text-slate-900">{s.name}</div>
                    <div className="text-[10px] font-mono text-slate-400">{s.supplier_code || `SUP-${s.id}`}</div>
                  </td>
                  <td className="py-3.5">
                    <div className="font-medium text-slate-800">{s.contact || '—'}</div>
                    <div className="text-[11px] font-mono text-slate-500">{s.phone}</div>
                  </td>
                  <td className="py-3.5">
                    <div className="font-semibold text-indigo-700">{s.category || 'General'}</div>
                    <div className="text-[11px] text-slate-500">{s.city || '—'}</div>
                  </td>
                  <td className="py-3.5">
                    <div className="font-mono text-slate-700">{s.gst || 'Unregistered'}</div>
                    <div className="text-[10px] text-slate-400">Terms: {s.payment_terms_days ?? 15} days</div>
                  </td>
                  <td className="py-3.5"><StatusBadge status={s.status || 'Active'} /></td>
                  <td className="py-3.5 text-right space-x-1">
                    <button onClick={() => openSupplierLedger(s)} className="inline-flex items-center rounded bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100 cursor-pointer">Ledger</button>
                    <button onClick={() => openEdit(s)} className="inline-flex items-center rounded bg-slate-100 p-1.5 text-slate-700 hover:bg-slate-200 cursor-pointer"><Edit3 className="h-3.5 w-3.5" /></button>
                    <button onClick={() => handleDelete(s)} className="inline-flex items-center rounded bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      </>
      )}

      <Modal isOpen={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `Edit Supplier — ${editing.name}` : 'Add Raw Material Supplier'}>
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          {errMsg && <div className="rounded-lg bg-rose-50 border border-rose-200 p-2.5 text-rose-700">{errMsg}</div>}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Supplier Name *</label>
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Supplier Code</label>
              <input value={form.supplier_code} onChange={(e) => setForm({ ...form, supplier_code: e.target.value })} placeholder="SUP-PRE-001" className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Contact Person</label>
              <input value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Phone *</label>
              <input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Email</label>
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Category</label>
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white">
                <option value="Preforms">Preforms</option>
                <option value="Caps">Caps</option>
                <option value="Labels">Labels</option>
                <option value="Packaging">Packaging & Cartons</option>
                <option value="Chemicals">Water Treatment Minerals</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">GSTIN</label>
              <input value={form.gst} onChange={(e) => setForm({ ...form, gst: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">City</label>
              <input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Credit Terms (Days)</label>
              <input type="number" value={form.payment_terms_days} onChange={(e) => setForm({ ...form, payment_terms_days: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Status</label>
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white">
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button type="button" onClick={() => setModalOpen(false)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600">Cancel</button>
            <button type="submit" disabled={saving} className="rounded-lg bg-sky-600 px-5 py-2 font-bold text-white hover:bg-sky-700 disabled:opacity-50">
              {saving ? 'Saving...' : 'Save Supplier'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={poModalOpen} onClose={() => setPoModalOpen(false)} title="Create Raw Material Purchase Order">
        <form onSubmit={handleCreatePo} className="space-y-3 text-xs">
          {errMsg && <div className="rounded-lg bg-rose-50 border border-rose-200 p-2.5 text-rose-700">{errMsg}</div>}
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Supplier *</label>
            <select required value={poForm.supplier_id} onChange={(e) => setPoForm({ ...poForm, supplier_id: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white">
              <option value="">Select Supplier...</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Raw Material *</label>
            <select required value={poForm.raw_material_id} onChange={(e) => setPoForm({ ...poForm, raw_material_id: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white">
              <option value="">Select Raw Material...</option>
              {rawMaterials.map((rm) => <option key={rm.id} value={rm.id}>{rm.name} ({rm.unit_of_measure})</option>)}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Quantity *</label>
              <input required type="number" step="0.01" min="0.01" value={poForm.quantity} onChange={(e) => setPoForm({ ...poForm, quantity: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Unit Price (₹)</label>
              <input type="number" step="0.01" value={poForm.unit_price} onChange={(e) => setPoForm({ ...poForm, unit_price: e.target.value })} placeholder="Auto" className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tax (₹)</label>
              <input type="number" step="0.01" value={poForm.tax_amount} onChange={(e) => setPoForm({ ...poForm, tax_amount: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button type="button" onClick={() => setPoModalOpen(false)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600">Cancel</button>
            <button type="submit" disabled={saving} className="rounded-lg bg-emerald-600 px-5 py-2 font-bold text-white hover:bg-emerald-700 disabled:opacity-50">
              {saving ? 'Creating...' : 'Create PO'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={!!receivePo} onClose={() => setReceivePo(null)} title={`Receive PO — ${receivePo?.po_number || ''}`}>
        {receivePo && (
          <form onSubmit={handleReceivePo} className="space-y-3 text-xs">
            {errMsg && <div className="rounded-lg bg-rose-50 border border-rose-200 p-2.5 text-rose-700">{errMsg}</div>}
            {(receivePo.items || []).map((it) => (
              <div key={it.id} className="rounded-lg border border-slate-200 p-3 flex items-center justify-between gap-3">
                <div>
                  <div className="font-bold text-slate-800">{it.raw_material_name}</div>
                  <div className="text-[11px] text-slate-500">Remaining: {it.remaining_quantity} {it.unit_of_measure}</div>
                </div>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max={it.remaining_quantity}
                  value={receiveQtys[it.id] ?? ''}
                  onChange={(e) => setReceiveQtys({ ...receiveQtys, [it.id]: e.target.value })}
                  className="w-28 rounded-lg border border-slate-200 px-2.5 py-1.5 text-right font-bold"
                />
              </div>
            ))}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setReceivePo(null)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600">Cancel</button>
              <button type="submit" disabled={saving} className="rounded-lg bg-emerald-600 px-5 py-2 font-bold text-white">Confirm Receipt</button>
            </div>
          </form>
        )}
      </Modal>

      <Modal isOpen={!!payPo} onClose={() => setPayPo(null)} title={`Record Supplier Payment — ${payPo?.po_number || ''}`}>
        {payPo && (
          <form onSubmit={handlePayPo} className="space-y-3 text-xs">
            {errMsg && <div className="rounded-lg bg-rose-50 border border-rose-200 p-2.5 text-rose-700">{errMsg}</div>}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Amount (₹) *</label>
                <input required type="number" step="0.01" min="0.01" max={payPo.outstanding_amount} value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Method</label>
                <select value={payForm.payment_method} onChange={(e) => setPayForm({ ...payForm, payment_method: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white">
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="UPI">UPI</option>
                  <option value="CASH">Cash</option>
                  <option value="CHEQUE">Cheque</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Reference #</label>
              <input value={payForm.reference_number} onChange={(e) => setPayForm({ ...payForm, reference_number: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPayPo(null)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600">Cancel</button>
              <button type="submit" disabled={saving} className="rounded-lg bg-amber-600 px-5 py-2 font-bold text-white">Record Payment</button>
            </div>
          </form>
        )}
      </Modal>

      <Modal isOpen={!!ledgerData} onClose={() => setLedgerData(null)} title={`Supplier Ledger — ${ledgerData?.supplier_name || ''}`}>
        {ledgerData && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 border border-slate-200">
              <div><div className="text-slate-500">Total Billed</div><div className="font-bold text-slate-900">₹{ledgerData.total_billed}</div></div>
              <div><div className="text-slate-500">Total Paid</div><div className="font-bold text-emerald-700">₹{ledgerData.total_paid}</div></div>
              <div><div className="text-slate-500">Outstanding</div><div className="font-bold text-rose-700">₹{ledgerData.outstanding_balance}</div></div>
            </div>
            <div className="font-bold text-slate-700">Payments ({ledgerData.payments?.length || 0})</div>
            {(ledgerData.payments || []).map((p) => (
              <div key={p.id} className="flex justify-between rounded border border-slate-100 p-2">
                <span>{p.po_number} • {p.payment_method} ({p.payment_date})</span>
                <span className="font-bold text-emerald-700">₹{p.amount}</span>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
