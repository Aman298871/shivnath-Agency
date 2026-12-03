import React, { useState, useEffect, useCallback } from 'react';
import { Bot, Plus, RefreshCw, Edit3, Trash2, GitBranch, Zap } from 'lucide-react';
import apiClient from '../api/client';
import Modal from '../components/common/Modal';

const INITIAL_OPTION = {
  title: '',
  inquiry_type: 'both',
  parent: '',
  order: '0',
  is_active: true,
  is_lead_trigger: false,
  answer_text: '',
  keywords: '',
};

export default function ChatbotBuilder() {
  const [options, setOptions] = useState([]);
  const [audienceFilter, setAudienceFilter] = useState('ALL'); // ALL | customer | franchise
  const [isLoading, setIsLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingOpt, setEditingOpt] = useState(null);
  const [form, setForm] = useState(INITIAL_OPTION);
  const [saving, setSaving] = useState(false);

  const fetchOptions = useCallback(async () => {
    try {
      setIsLoading(true);
      const params = audienceFilter !== 'ALL' ? { inquiry_type: audienceFilter } : {};
      const res = await apiClient.get('/api/chat/admin/options/', { params });
      setOptions(res.data?.options || []);
    } catch (err) {
      console.warn('Chatbot options fetch error:', err);
    } finally {
      setIsLoading(false);
    }
  }, [audienceFilter]);

  useEffect(() => {
    fetchOptions();
  }, [fetchOptions]);

  const openAdd = (parentId = '') => {
    setEditingOpt(null);
    setForm({ ...INITIAL_OPTION, parent: parentId ? String(parentId) : '' });
    setModalOpen(true);
  };

  const openEdit = (opt) => {
    setEditingOpt(opt);
    setForm({
      title: opt.title || '',
      inquiry_type: opt.inquiry_type || 'both',
      parent: opt.parent ? String(opt.parent) : '',
      order: String(opt.order ?? 0),
      is_active: opt.is_active !== false,
      is_lead_trigger: !!opt.is_lead_trigger,
      answer_text: opt.answer_text || '',
      keywords: opt.keywords || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    const payload = {
      ...form,
      parent: form.parent ? parseInt(form.parent, 10) : null,
      order: parseInt(form.order || 0, 10),
    };
    try {
      if (editingOpt) {
        await apiClient.patch(`/api/chat/admin/options/${editingOpt.id}/`, payload);
      } else {
        await apiClient.post('/api/chat/admin/options/', payload);
      }
      setModalOpen(false);
      fetchOptions();
    } catch (err) {
      alert(err.response?.data?.message || JSON.stringify(err.response?.data?.errors || '') || err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (opt) => {
    if (!window.confirm(`Delete chatbot node "${opt.title}"?`)) return;
    try {
      await apiClient.delete(`/api/chat/admin/options/${opt.id}/`);
      fetchOptions();
    } catch (err) {
      alert(err.response?.data?.message || err.message);
    }
  };

  const rootNodes = options.filter((o) => !o.parent);
  const childrenByParent = options.reduce((map, o) => {
    if (o.parent) {
      if (!map[o.parent]) map[o.parent] = [];
      map[o.parent].push(o);
    }
    return map;
  }, {});

  const renderNode = (opt, depth = 0) => {
    const kids = childrenByParent[opt.id] || [];
    return (
      <div key={opt.id} className={depth > 0 ? 'ml-6 pl-4 border-l-2 border-slate-200 mt-2' : 'mt-3'}>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Bot className="h-4 w-4 text-sky-600" />
              <span className="font-bold text-slate-900">{opt.title}</span>
              <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-700">{opt.inquiry_type}</span>
              {opt.is_lead_trigger && (
                <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                  <Zap className="h-3 w-3" /> Lead Trigger
                </span>
              )}
              {!opt.is_active && (
                <span className="rounded bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">Inactive</span>
              )}
            </div>
            {opt.answer_text && <p className="text-[11px] text-slate-600 mt-1 line-clamp-2">{opt.answer_text}</p>}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button onClick={() => openAdd(opt.id)} className="inline-flex items-center gap-1 rounded bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer">
              <GitBranch className="h-3 w-3" />
              <span>+ Child</span>
            </button>
            <button onClick={() => openEdit(opt)} className="rounded bg-slate-100 p-1.5 text-slate-700 hover:bg-slate-200 cursor-pointer"><Edit3 className="h-3.5 w-3.5" /></button>
            <button onClick={() => handleDelete(opt)} className="rounded bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
          </div>
        </div>
        {kids.map((child) => renderNode(child, depth + 1))}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Chatbot Flow Builder</h1>
          <p className="text-sm text-slate-500">Configure hierarchical interactive menu trees & lead triggers for Customer & Franchise apps</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={fetchOptions} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin text-sky-600' : 'text-slate-500'}`} />
            <span>Refresh</span>
          </button>
          <button onClick={() => openAdd('')} className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-sky-700 cursor-pointer">
            <Plus className="h-4 w-4" />
            <span>Add Root Option</span>
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm flex gap-2">
        {[
          ['ALL', 'All Audiences'],
          ['customer', 'Customer App Tree'],
          ['franchise', 'Franchise App Tree'],
        ].map(([id, label]) => (
          <button key={id} onClick={() => setAudienceFilter(id)} className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${audienceFilter === id ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-600'}`}>
            {label}
          </button>
        ))}
      </div>

      <div>
        {rootNodes.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-xs text-slate-400">
            No chatbot menu options found. Click "+ Add Root Option" to build your decision tree.
          </div>
        ) : (
          rootNodes.map((n) => renderNode(n))
        )}
      </div>

      <Modal isOpen={modalOpen} onClose={() => setModalOpen(false)} title={editingOpt ? `Edit Option — ${editingOpt.title}` : 'Create Chatbot Menu Option'}>
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Menu Title *</label>
            <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Apply for Franchise" className="w-full rounded-lg border border-slate-200 px-3 py-2" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Target Audience</label>
              <select value={form.inquiry_type} onChange={(e) => setForm({ ...form, inquiry_type: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white">
                <option value="both">Both Apps</option>
                <option value="customer">Customer Only</option>
                <option value="franchise">Franchise Only</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Parent Node (Optional)</label>
              <select value={form.parent} onChange={(e) => setForm({ ...form, parent: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white">
                <option value="">None (Root Level)</option>
                {options.filter((o) => !editingOpt || o.id !== editingOpt.id).map((o) => (
                  <option key={o.id} value={o.id}>{o.title}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Automated Reply Text</label>
            <textarea rows={3} value={form.answer_text} onChange={(e) => setForm({ ...form, answer_text: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
          </div>
          <div className="grid grid-cols-2 gap-3 items-center">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Display Order</label>
              <input type="number" value={form.order} onChange={(e) => setForm({ ...form, order: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div className="space-y-1.5 pt-4">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={form.is_lead_trigger} onChange={(e) => setForm({ ...form, is_lead_trigger: e.target.checked })} />
                <span>Triggers CRM Lead Capture</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
                <span>Option Active</span>
              </label>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button type="button" onClick={() => setModalOpen(false)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600">Cancel</button>
            <button type="submit" disabled={saving} className="rounded-lg bg-sky-600 px-5 py-2 font-bold text-white hover:bg-sky-700 disabled:opacity-50">
              {saving ? 'Saving...' : 'Save Option'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
