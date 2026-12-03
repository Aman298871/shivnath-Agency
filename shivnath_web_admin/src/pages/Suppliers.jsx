import React, { useState, useEffect, useCallback } from 'react';
import { Truck, Search, Plus, RefreshCw, Edit3, Trash2, Phone, Mail, Building2, CheckCircle2 } from 'lucide-react';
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
  const [stats, setStats] = useState({ total: 0, active: 0 });
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(INITIAL_SUPPLIER);
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  const fetchSuppliers = useCallback(async () => {
    try {
      setIsLoading(true);
      const [listRes, statsRes] = await Promise.all([
        apiClient.get('/api/suppliers/'),
        apiClient.get('/api/suppliers/stats/').catch(() => ({ data: {} })),
      ]);
      const list = listRes.data?.suppliers || listRes.data?.results || (Array.isArray(listRes.data) ? listRes.data : []);
      setSuppliers(list);
      setStats({
        total: statsRes.data?.total_suppliers ?? statsRes.data?.total ?? list.length,
        active: statsRes.data?.active_suppliers ?? statsRes.data?.active ?? list.filter((s) => s.status === 'Active').length,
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
          <button onClick={openAdd} className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-sky-700 cursor-pointer">
            <Plus className="h-4 w-4" />
            <span>Add Supplier</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MetricCard title="Total Suppliers" value={String(stats.total)} subtitle="Registered vendors" icon={Building2} color="sky" />
        <MetricCard title="Active Vendors" value={String(stats.active)} subtitle="Eligible for purchase orders" icon={CheckCircle2} color="emerald" />
        <MetricCard title="Categories" value={String(new Set(suppliers.map((s) => s.category).filter(Boolean)).size)} subtitle="Material segments" icon={Truck} color="indigo" />
      </div>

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
                    <button onClick={() => openEdit(s)} className="inline-flex items-center rounded bg-slate-100 p-1.5 text-slate-700 hover:bg-slate-200 cursor-pointer"><Edit3 className="h-3.5 w-3.5" /></button>
                    <button onClick={() => handleDelete(s)} className="inline-flex items-center rounded bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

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
    </div>
  );
}
