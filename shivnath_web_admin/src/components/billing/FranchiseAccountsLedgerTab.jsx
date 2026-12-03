import React, { useState, useEffect, useCallback } from 'react';
import {
  Building2, RefreshCw, IndianRupee, Plus, ArrowLeft, Download,
  FileText, RotateCcw, CreditCard, CheckCircle2, AlertCircle, Layers
} from 'lucide-react';
import apiClient from '../../api/client';
import Modal from '../common/Modal';
import { buildAuthenticatedUrl } from '../../utils/authUrl';

const fmtInr = (n) =>
  `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function FranchiseAccountsLedgerTab({ initialDealerId = null }) {
  const [overview, setOverview] = useState([]);
  const [summary, setSummary] = useState({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  // Selected Account Detail Cockpit
  const [selectedDealerId, setSelectedDealerId] = useState(initialDealerId);
  const [account, setAccount] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [subTab, setSubTab] = useState('overview'); // overview | orders | payments | credit | ledger

  // Statement Date Filter
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Record Payment Modal (partial / multi-invoice / advance)
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payForm, setPayForm] = useState({
    amount: '',
    payment_mode: 'BANK_TRANSFER',
    payment_date: new Date().toISOString().slice(0, 10),
    reference_number: '',
    allocation_mode: 'AUTO_FIFO', // AUTO_FIFO | MANUAL | ADVANCE
    remarks: '',
  });
  const [manualAllocMap, setManualAllocMap] = useState({});
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [actionMsg, setActionMsg] = useState('');

  // Allocate Advance Modal
  const [allocPayment, setAllocPayment] = useState(null);
  const [allocMap, setAllocMap] = useState({});

  // Adjustment Modal
  const [adjModalOpen, setAdjModalOpen] = useState(false);
  const [adjForm, setAdjForm] = useState({
    adjustment_type: 'ADJUSTMENT_CREDIT',
    amount: '',
    invoice_id: '',
    reference_number: '',
    reason: '',
  });

  // Reverse Payment Modal
  const [reverseTarget, setReverseTarget] = useState(null);
  const [reverseReason, setReverseReason] = useState('');

  const loadOverview = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiClient.get('/api/billing/franchise-accounts/');
      setSummary(res.data?.summary || {});
      setOverview(res.data?.franchises || []);
    } catch (err) {
      console.warn('Franchise accounts overview error:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDetail = useCallback(async (dealerId, sd = startDate, ed = endDate) => {
    if (!dealerId) return;
    try {
      setDetailLoading(true);
      const params = new URLSearchParams();
      if (sd) params.set('start_date', sd);
      if (ed) params.set('end_date', ed);
      const q = params.toString() ? `?${params.toString()}` : '';
      const res = await apiClient.get(`/api/billing/franchise-accounts/${dealerId}/${q}`);
      setAccount(res.data);
    } catch (err) {
      console.warn('Franchise account detail error:', err);
    } finally {
      setDetailLoading(false);
    }
  }, [startDate, endDate]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (selectedDealerId) {
      loadDetail(selectedDealerId);
    }
  }, [selectedDealerId, loadDetail]);

  const handleRecordPayment = async (e) => {
    e.preventDefault();
    if (!selectedDealerId) return;
    setPaySubmitting(true);
    setActionMsg('');
    try {
      const payload = {
        amount: parseFloat(payForm.amount),
        payment_mode: payForm.payment_mode,
        payment_date: payForm.payment_date,
        reference_number: payForm.reference_number.trim(),
        allocation_mode: payForm.allocation_mode,
        remarks: payForm.remarks.trim(),
      };
      if (payForm.allocation_mode === 'MANUAL') {
        payload.allocations = Object.entries(manualAllocMap)
          .filter(([, amt]) => parseFloat(amt) > 0)
          .map(([invoice_id, amt]) => ({ invoice_id: Number(invoice_id), amount: parseFloat(amt) }));
      }
      const res = await apiClient.post(`/api/billing/franchise-accounts/${selectedDealerId}/payments/`, payload);
      setAccount(res.data?.account || null);
      setPayModalOpen(false);
      setPayForm({
        amount: '',
        payment_mode: 'BANK_TRANSFER',
        payment_date: new Date().toISOString().slice(0, 10),
        reference_number: '',
        allocation_mode: 'AUTO_FIFO',
        remarks: '',
      });
      setManualAllocMap({});
      setActionMsg(res.data?.message || 'Payment recorded on franchise ledger.');
      loadOverview();
    } catch (err) {
      alert(err.response?.data?.message || err.response?.data?.error || err.message || 'Failed to record payment');
    } finally {
      setPaySubmitting(false);
    }
  };

  const handleAllocateAdvance = async (e) => {
    e.preventDefault();
    if (!allocPayment) return;
    setPaySubmitting(true);
    try {
      const allocs = Object.entries(allocMap)
        .filter(([, amt]) => parseFloat(amt) > 0)
        .map(([invoice_id, amt]) => ({ invoice_id: Number(invoice_id), amount: parseFloat(amt) }));
      const res = await apiClient.post(
        `/api/billing/franchise-accounts/${selectedDealerId}/payments/${allocPayment.id}/allocate/`,
        { allocations: allocs }
      );
      setAccount(res.data?.account || null);
      setAllocPayment(null);
      setAllocMap({});
      setActionMsg(res.data?.message || 'Advance allocated to invoices.');
      loadOverview();
    } catch (err) {
      alert(err.response?.data?.message || err.response?.data?.error || 'Allocation failed');
    } finally {
      setPaySubmitting(false);
    }
  };

  const handleReversePayment = async (e) => {
    e.preventDefault();
    if (!reverseTarget) return;
    setPaySubmitting(true);
    try {
      const res = await apiClient.post(
        `/api/billing/franchise-accounts/${selectedDealerId}/payments/${reverseTarget.id}/reverse/`,
        { reason: reverseReason }
      );
      setAccount(res.data?.account || null);
      setReverseTarget(null);
      setReverseReason('');
      setActionMsg(res.data?.message || 'Payment reversed cleanly.');
      loadOverview();
    } catch (err) {
      alert(err.response?.data?.message || err.response?.data?.error || 'Reversal failed');
    } finally {
      setPaySubmitting(false);
    }
  };

  const handleCreateAdjustment = async (e) => {
    e.preventDefault();
    setPaySubmitting(true);
    try {
      const res = await apiClient.post(`/api/billing/franchise-accounts/${selectedDealerId}/adjustments/`, {
        adjustment_type: adjForm.adjustment_type,
        amount: parseFloat(adjForm.amount),
        invoice_id: adjForm.invoice_id || undefined,
        reference_number: adjForm.reference_number.trim(),
        reason: adjForm.reason.trim(),
      });
      setAccount(res.data?.account || null);
      setAdjModalOpen(false);
      setAdjForm({ adjustment_type: 'ADJUSTMENT_CREDIT', amount: '', invoice_id: '', reference_number: '', reason: '' });
      setActionMsg(res.data?.message || 'Ledger adjustment posted.');
      loadOverview();
    } catch (err) {
      alert(err.response?.data?.message || err.response?.data?.error || 'Adjustment failed');
    } finally {
      setPaySubmitting(false);
    }
  };

  const handleExport = (fmt) => {
    const params = new URLSearchParams({ format: fmt });
    if (startDate) params.set('start_date', startDate);
    if (endDate) params.set('end_date', endDate);
    window.open(
      buildAuthenticatedUrl(`/api/billing/franchise-accounts/${selectedDealerId}/statement/export/?${params.toString()}`),
      '_blank'
    );
  };

  const filteredOverview = overview.filter((f) => {
    if (!search.trim()) return true;
    const s = search.toLowerCase();
    return (
      (f.business_name || '').toLowerCase().includes(s) ||
      (f.dealer_code || '').toLowerCase().includes(s) ||
      (f.city || '').toLowerCase().includes(s)
    );
  });

  if (!selectedDealerId) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <span className="text-slate-400 uppercase font-semibold text-[10px]">Total Credit Limit</span>
            <p className="text-lg font-bold text-slate-900 mt-1">{fmtInr(summary.total_credit_limit)}</p>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4">
            <span className="text-rose-700 uppercase font-semibold text-[10px]">Franchise Outstanding</span>
            <p className="text-lg font-bold text-rose-800 mt-1">{fmtInr(summary.total_outstanding)}</p>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
            <span className="text-emerald-700 uppercase font-semibold text-[10px]">Unallocated Advances</span>
            <p className="text-lg font-bold text-emerald-800 mt-1">{fmtInr(summary.total_unallocated_advance)}</p>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
            <span className="text-amber-700 uppercase font-semibold text-[10px]">Overdue Dues</span>
            <p className="text-lg font-bold text-amber-800 mt-1">{fmtInr(summary.total_overdue)}</p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search franchise by name, code, city..."
            className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
          />
          <button
            onClick={loadOverview}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-sky-600' : ''}`} />
            <span>Refresh Accounts</span>
          </button>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-100 text-slate-500 uppercase font-semibold">
                <tr>
                  <th className="p-3.5">Franchise</th>
                  <th className="p-3.5 text-right">Credit Limit</th>
                  <th className="p-3.5 text-right">Used / Outstanding</th>
                  <th className="p-3.5 text-right">Available</th>
                  <th className="p-3.5 text-right">Advance Credit</th>
                  <th className="p-3.5 text-center">Status</th>
                  <th className="p-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredOverview.length === 0 ? (
                  <tr><td colSpan="7" className="p-10 text-center text-slate-400">No franchise accounts found.</td></tr>
                ) : (
                  filteredOverview.map((f) => (
                    <tr key={f.dealer_id} className="hover:bg-slate-50/70">
                      <td className="p-3.5">
                        <div className="font-bold text-slate-900">{f.business_name}</div>
                        <div className="text-[11px] text-slate-400 font-mono">{f.dealer_code} • {f.city || '—'}</div>
                      </td>
                      <td className="p-3.5 text-right font-semibold">{fmtInr(f.credit_limit)}</td>
                      <td className="p-3.5 text-right font-bold text-rose-700">{fmtInr(f.current_outstanding)}</td>
                      <td className="p-3.5 text-right font-semibold text-emerald-700">{fmtInr(f.available_credit)}</td>
                      <td className="p-3.5 text-right font-semibold text-sky-700">{fmtInr(f.unallocated_advance)}</td>
                      <td className="p-3.5 text-center">
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          f.credit_status === 'BLOCKED' || f.credit_status === 'CREDIT_BLOCKED'
                            ? 'bg-rose-100 text-rose-700'
                            : f.credit_status === 'PAYMENT_DUE'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-700'
                        }`}>
                          {f.credit_status}
                        </span>
                      </td>
                      <td className="p-3.5 text-right">
                        <button
                          onClick={() => setSelectedDealerId(f.dealer_id)}
                          className="rounded-lg bg-sky-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-sky-700 cursor-pointer"
                        >
                          Open Account & Ledger
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  const dInfo = account?.dealer || {};
  const accSum = account?.summary || {};
  const invoices = account?.invoices || [];
  const openInvoices = invoices.filter((i) => Number(i.outstanding_balance) > 0);
  const payments = account?.payments || [];
  const orders = account?.orders || [];
  const ledger = account?.ledger || { entries: [] };
  const audits = account?.credit_audits || [];

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-3">
          <button
            onClick={() => { setSelectedDealerId(null); setAccount(null); }}
            className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <h3 className="text-base font-bold text-slate-900">{dInfo.business_name || 'Franchise Account'}</h3>
            <p className="text-[11px] text-slate-500 font-mono">{dInfo.dealer_code} • GSTIN: {dInfo.gst_number || 'Unregistered'}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setAdjModalOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Layers className="h-3.5 w-3.5 text-amber-600" />
            <span>Post Adjustment</span>
          </button>
          <button
            onClick={() => setPayModalOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3.5 py-2 font-bold text-white hover:bg-emerald-700 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Record Partial / Full Payment</span>
          </button>
        </div>
      </div>

      {actionMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 font-semibold text-emerald-800 flex items-center justify-between">
          <span>{actionMsg}</span>
          <button onClick={() => setActionMsg('')} className="text-emerald-600 font-bold">✕</button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <span className="text-[10px] uppercase font-semibold text-slate-400">Credit Limit</span>
          <p className="text-base font-bold text-slate-900 mt-0.5">{fmtInr(accSum.credit_limit)}</p>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3.5">
          <span className="text-[10px] uppercase font-semibold text-rose-700">Outstanding</span>
          <p className="text-base font-bold text-rose-800 mt-0.5">{fmtInr(accSum.current_outstanding)}</p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
          <span className="text-[10px] uppercase font-semibold text-emerald-700">Available Credit</span>
          <p className="text-base font-bold text-emerald-800 mt-0.5">{fmtInr(accSum.available_credit)}</p>
        </div>
        <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-3.5">
          <span className="text-[10px] uppercase font-semibold text-sky-700">Advance Credit</span>
          <p className="text-base font-bold text-sky-800 mt-0.5">{fmtInr(accSum.unallocated_advance)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <span className="text-[10px] uppercase font-semibold text-slate-400">Utilization</span>
          <p className="text-base font-bold text-slate-900 mt-0.5">{accSum.credit_utilization_percent ?? 0}%</p>
        </div>
      </div>

      {/* 5 Account Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
        {[
          { id: 'overview', label: '1. Overview' },
          { id: 'orders', label: `2. Orders & Stock (${orders.length})` },
          { id: 'payments', label: `3. Payments (${payments.length})` },
          { id: 'credit', label: `4. Credit & Outstanding (${openInvoices.length})` },
          { id: 'ledger', label: `5. Ledger / Statement (${ledger.entries?.length || 0})` },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setSubTab(t.id)}
            className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
              subTab === t.id ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {detailLoading && <div className="p-8 text-center text-slate-400">Loading franchise account data...</div>}

      {!detailLoading && subTab === 'overview' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2">
            <h4 className="font-bold text-slate-900 text-sm">Financial Summary</h4>
            <div className="flex justify-between py-1 border-b border-slate-100"><span className="text-slate-500">Total Wholesale Billed:</span><strong>{fmtInr(accSum.total_billed)}</strong></div>
            <div className="flex justify-between py-1 border-b border-slate-100"><span className="text-slate-500">Total Paid:</span><strong className="text-emerald-700">{fmtInr(accSum.total_paid)}</strong></div>
            <div className="flex justify-between py-1 border-b border-slate-100"><span className="text-slate-500">Net Outstanding Balance:</span><strong className="text-rose-700">{fmtInr(accSum.current_outstanding)}</strong></div>
            <div className="flex justify-between py-1 border-b border-slate-100"><span className="text-slate-500">Payment Terms:</span><strong>{accSum.payment_terms_days || 15} Days</strong></div>
            <div className="flex justify-between py-1"><span className="text-slate-500">Last Payment Date:</span><strong>{accSum.last_payment_date || 'No payments yet'}</strong></div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2">
            <h4 className="font-bold text-slate-900 text-sm">Credit Aging Breakdown</h4>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="rounded-lg bg-emerald-50 p-3"><span className="text-[10px] text-emerald-700 block">Current Terms</span><strong>{fmtInr(accSum.aging?.current)}</strong></div>
              <div className="rounded-lg bg-amber-50 p-3"><span className="text-[10px] text-amber-700 block">16–30 Days</span><strong>{fmtInr(accSum.aging?.bucket_16_to_30 ?? accSum.aging?.days_16_30)}</strong></div>
              <div className="rounded-lg bg-orange-50 p-3"><span className="text-[10px] text-orange-700 block">31–60 Days</span><strong>{fmtInr(accSum.aging?.bucket_31_to_60)}</strong></div>
              <div className="rounded-lg bg-rose-50 p-3"><span className="text-[10px] text-rose-700 block">60+ Days</span><strong>{fmtInr(accSum.aging?.bucket_60_plus)}</strong></div>
            </div>
          </div>
        </div>
      )}

      {!detailLoading && subTab === 'orders' && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <table className="w-full text-left">
            <thead className="bg-slate-50 border-b border-slate-100 text-slate-500 font-semibold">
              <tr>
                <th className="p-3">Order #</th>
                <th className="p-3">Product</th>
                <th className="p-3">Qty</th>
                <th className="p-3">Status</th>
                <th className="p-3">Linked Invoice</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orders.map((o) => (
                <tr key={o.id}>
                  <td className="p-3 font-mono font-bold text-sky-700">{o.request_number}</td>
                  <td className="p-3 font-semibold">{o.product_name}</td>
                  <td className="p-3">{o.dispatched_quantity}/{o.requested_quantity}</td>
                  <td className="p-3"><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold">{o.status_label || o.status}</span></td>
                  <td className="p-3">{o.invoice_summary ? `${o.invoice_summary.invoice_number} (${fmtInr(o.invoice_summary.grand_total)} • ${o.invoice_summary.status})` : 'Pending dispatch'}</td>
                </tr>
              ))}
              {orders.length === 0 && <tr><td colSpan="5" className="p-8 text-center text-slate-400">No wholesale stock orders.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {!detailLoading && subTab === 'payments' && (
        <div className="space-y-3">
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-100 text-slate-500 font-semibold">
                <tr>
                  <th className="p-3">Receipt #</th>
                  <th className="p-3">Date & Mode</th>
                  <th className="p-3 text-right">Amount</th>
                  <th className="p-3 text-right">Allocated</th>
                  <th className="p-3 text-right">Advance</th>
                  <th className="p-3">Allocations</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.map((p) => (
                  <tr key={p.id} className={p.status === 'REVERSED' ? 'opacity-60 bg-rose-50/30' : ''}>
                    <td className="p-3 font-mono font-bold text-slate-900">
                      {p.payment_number}
                      <span className={`block text-[10px] ${p.status === 'REVERSED' ? 'text-rose-600' : 'text-emerald-600'}`}>{p.status}</span>
                    </td>
                    <td className="p-3">{p.payment_date?.slice(0, 10)} • <strong>{p.payment_mode}</strong><div className="text-[10px] text-slate-400">Ref: {p.reference_number || '—'}</div></td>
                    <td className="p-3 text-right font-bold">{fmtInr(p.amount)}</td>
                    <td className="p-3 text-right text-emerald-700 font-semibold">{fmtInr(p.allocated_amount)}</td>
                    <td className="p-3 text-right text-sky-700 font-semibold">{fmtInr(p.unallocated_amount)}</td>
                    <td className="p-3">
                      {(p.allocations || []).map((a, idx) => (
                        <div key={idx} className="text-[11px]">{a.invoice_number}: {fmtInr(a.allocated_amount)}</div>
                      ))}
                      {p.reversal_reason && <div className="text-[10px] text-rose-600">Reversed: {p.reversal_reason}</div>}
                    </td>
                    <td className="p-3 text-right space-x-1">
                      {p.status === 'ACTIVE' && Number(p.unallocated_amount) > 0 && openInvoices.length > 0 && (
                        <button
                          onClick={() => { setAllocPayment(p); setAllocMap({}); }}
                          className="rounded bg-sky-50 border border-sky-200 px-2 py-1 text-[10px] font-bold text-sky-700 cursor-pointer"
                        >
                          Allocate Advance
                        </button>
                      )}
                      {p.status === 'ACTIVE' && (
                        <button
                          onClick={() => { setReverseTarget(p); setReverseReason(''); }}
                          className="rounded bg-rose-50 border border-rose-200 px-2 py-1 text-[10px] font-bold text-rose-700 cursor-pointer"
                        >
                          Reverse
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {payments.length === 0 && <tr><td colSpan="7" className="p-8 text-center text-slate-400">No payments recorded yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!detailLoading && subTab === 'credit' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 font-bold text-slate-900">Wholesale Invoices & Balance Status</div>
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-100 text-slate-500">
                <tr>
                  <th className="p-3">Invoice #</th>
                  <th className="p-3">Issued / Due</th>
                  <th className="p-3 text-right">Total</th>
                  <th className="p-3 text-right">Paid</th>
                  <th className="p-3 text-right">Balance</th>
                  <th className="p-3 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="p-3 font-mono font-bold text-sky-700">{inv.invoice_number}</td>
                    <td className="p-3">{inv.issued_at?.slice(0, 10)} <span className="text-slate-400">Due: {inv.due_date || '—'}</span></td>
                    <td className="p-3 text-right font-bold">{fmtInr(inv.grand_total)}</td>
                    <td className="p-3 text-right text-emerald-700">{fmtInr(inv.amount_paid)}</td>
                    <td className="p-3 text-right font-bold text-rose-700">{fmtInr(inv.outstanding_balance)}</td>
                    <td className="p-3 text-center"><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold">{inv.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
            <h4 className="font-bold text-slate-900">Credit Limit Audit Trail</h4>
            {audits.length === 0 ? <p className="text-slate-400">No credit limit changes logged.</p> : audits.map((a) => (
              <div key={a.id} className="flex justify-between border-b border-slate-100 py-1.5">
                <div>
                  <strong>{fmtInr(a.old_credit_limit)} → {fmtInr(a.new_credit_limit)}</strong> ({a.old_payment_terms_days}d → {a.new_payment_terms_days}d)
                  <div className="text-[10px] text-slate-500">{a.reason} • By {a.changed_by}</div>
                </div>
                <span className="text-[10px] text-slate-400">{a.changed_at?.slice(0, 16)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {!detailLoading && subTab === 'ledger' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3">
            <div className="flex items-center gap-2">
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="rounded-lg border border-slate-200 px-2.5 py-1.5" />
              <span className="text-slate-400">to</span>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="rounded-lg border border-slate-200 px-2.5 py-1.5" />
              <button onClick={() => loadDetail(selectedDealerId, startDate, endDate)} className="rounded-lg bg-slate-900 px-3 py-1.5 font-bold text-white cursor-pointer">Apply Filter</button>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => handleExport('csv')} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                <Download className="h-3.5 w-3.5" /><span>Export CSV</span>
              </button>
              <button onClick={() => handleExport('pdf')} className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 font-bold text-white hover:bg-sky-700 cursor-pointer">
                <FileText className="h-3.5 w-3.5" /><span>Export PDF Statement</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-3 text-center">
            <div className="rounded-xl bg-white border border-slate-200 p-2.5"><span className="text-[10px] text-slate-400 block">Opening Balance</span><strong>{fmtInr(ledger.opening_balance)}</strong></div>
            <div className="rounded-xl bg-white border border-slate-200 p-2.5"><span className="text-[10px] text-slate-400 block">Total Debits</span><strong className="text-rose-700">{fmtInr(ledger.period_debits)}</strong></div>
            <div className="rounded-xl bg-white border border-slate-200 p-2.5"><span className="text-[10px] text-slate-400 block">Total Credits</span><strong className="text-emerald-700">{fmtInr(ledger.period_credits)}</strong></div>
            <div className="rounded-xl bg-white border border-slate-200 p-2.5"><span className="text-[10px] text-slate-400 block">Closing Balance</span><strong className="text-slate-900">{fmtInr(ledger.closing_balance)}</strong></div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-100 text-slate-500">
                <tr>
                  <th className="p-3">Date</th>
                  <th className="p-3">Ref / Doc #</th>
                  <th className="p-3">Description</th>
                  <th className="p-3 text-right">Debit</th>
                  <th className="p-3 text-right">Credit</th>
                  <th className="p-3 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(ledger.entries || []).map((row) => (
                  <tr key={row.id}>
                    <td className="p-3 font-mono">{row.date?.slice(0, 10)}</td>
                    <td className="p-3 font-mono font-bold">{row.reference_number}</td>
                    <td className="p-3">{row.description} <span className="block text-[10px] text-slate-400">{row.entry_type} • {row.actor}</span></td>
                    <td className="p-3 text-right text-rose-700 font-semibold">{row.debit > 0 ? fmtInr(row.debit) : '—'}</td>
                    <td className="p-3 text-right text-emerald-700 font-semibold">{row.credit > 0 ? fmtInr(row.credit) : '—'}</td>
                    <td className="p-3 text-right font-bold">{fmtInr(row.running_balance)}</td>
                  </tr>
                ))}
                {(!ledger.entries || ledger.entries.length === 0) && <tr><td colSpan="6" className="p-8 text-center text-slate-400">No ledger transactions in selected date range.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Record Payment Modal */}
      {payModalOpen && (
        <Modal isOpen={true} onClose={() => setPayModalOpen(false)} title={`Record Franchise Payment — ${dInfo.business_name}`} maxWidth="max-w-lg">
          <form onSubmit={handleRecordPayment} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Amount Received (₹) *</label>
                <input type="number" step="0.01" min="1" required value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 font-bold" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Payment Mode</label>
                <select value={payForm.payment_mode} onChange={(e) => setPayForm({ ...payForm, payment_mode: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white">
                  <option value="BANK_TRANSFER">Bank Transfer (NEFT/RTGS/IMPS)</option>
                  <option value="UPI">UPI</option>
                  <option value="CASH">Cash</option>
                  <option value="CHEQUE">Cheque</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Payment Date</label>
                <input type="date" value={payForm.payment_date} onChange={(e) => setPayForm({ ...payForm, payment_date: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Reference / UTR #</label>
                <input value={payForm.reference_number} onChange={(e) => setPayForm({ ...payForm, reference_number: e.target.value })} placeholder="UTR / Cheque #" className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono" />
              </div>
            </div>

            <div>
              <label className="block font-semibold mb-1">Allocation Strategy</label>
              <select value={payForm.allocation_mode} onChange={(e) => setPayForm({ ...payForm, allocation_mode: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white">
                <option value="AUTO_FIFO">Auto-FIFO across oldest open invoices (excess becomes Advance Credit)</option>
                <option value="MANUAL">Manual Allocation across specific invoices</option>
                <option value="ADVANCE">Hold full amount as Unallocated Advance Credit</option>
              </select>
            </div>

            {payForm.allocation_mode === 'MANUAL' && (
              <div className="rounded-xl border border-slate-200 p-3 space-y-2 max-h-44 overflow-y-auto">
                <div className="font-bold text-slate-700">Allocate to Open Invoices:</div>
                {openInvoices.length === 0 ? <p className="text-slate-400">No open invoices; entire amount will be Advance Credit.</p> : openInvoices.map((inv) => (
                  <div key={inv.id} className="flex items-center justify-between gap-2">
                    <span>{inv.invoice_number} (Bal: {fmtInr(inv.outstanding_balance)})</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max={inv.outstanding_balance}
                      placeholder="0.00"
                      value={manualAllocMap[inv.id] || ''}
                      onChange={(e) => setManualAllocMap({ ...manualAllocMap, [inv.id]: e.target.value })}
                      className="w-28 rounded border border-slate-200 px-2 py-1 text-right"
                    />
                  </div>
                ))}
              </div>
            )}

            <div>
              <label className="block font-semibold mb-1">Notes / Remarks</label>
              <textarea rows={2} value={payForm.remarks} onChange={(e) => setPayForm({ ...payForm, remarks: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" onClick={() => setPayModalOpen(false)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600">Cancel</button>
              <button type="submit" disabled={paySubmitting} className="rounded-lg bg-emerald-600 px-5 py-2 font-bold text-white cursor-pointer">{paySubmitting ? 'Posting...' : 'Record Payment'}</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Allocate Advance Modal */}
      {allocPayment && (
        <Modal isOpen={true} onClose={() => setAllocPayment(null)} title={`Allocate Advance — ${allocPayment.payment_number}`} maxWidth="max-w-md">
          <form onSubmit={handleAllocateAdvance} className="space-y-3 text-xs">
            <p className="font-semibold text-sky-700">Available Unallocated Balance: {fmtInr(allocPayment.unallocated_amount)}</p>
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {openInvoices.map((inv) => (
                <div key={inv.id} className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <span>{inv.invoice_number} (Due: {fmtInr(inv.outstanding_balance)})</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max={Math.min(Number(allocPayment.unallocated_amount), Number(inv.outstanding_balance))}
                    value={allocMap[inv.id] || ''}
                    onChange={(e) => setAllocMap({ ...allocMap, [inv.id]: e.target.value })}
                    className="w-28 rounded border border-slate-200 px-2 py-1 text-right"
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAllocPayment(null)} className="rounded-lg border border-slate-200 px-4 py-2">Cancel</button>
              <button type="submit" disabled={paySubmitting} className="rounded-lg bg-sky-600 px-4 py-2 font-bold text-white">Apply Advance</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Reverse Payment Modal */}
      {reverseTarget && (
        <Modal isOpen={true} onClose={() => setReverseTarget(null)} title={`Reverse Payment — ${reverseTarget.payment_number}`} maxWidth="max-w-md">
          <form onSubmit={handleReversePayment} className="space-y-3 text-xs">
            <p className="text-rose-700 font-semibold">Reversing {fmtInr(reverseTarget.amount)} restores invoice balances and posts an audit debit entry.</p>
            <textarea required rows={3} placeholder="Mandatory audit reason (e.g. Cheque bounced)..." value={reverseReason} onChange={(e) => setReverseReason(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReverseTarget(null)} className="rounded-lg border border-slate-200 px-4 py-2">Cancel</button>
              <button type="submit" disabled={paySubmitting} className="rounded-lg bg-rose-600 px-4 py-2 font-bold text-white">Confirm Reversal</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Ledger Adjustment Modal */}
      {adjModalOpen && (
        <Modal isOpen={true} onClose={() => setAdjModalOpen(false)} title={`Post Ledger Adjustment — ${dInfo.business_name}`} maxWidth="max-w-md">
          <form onSubmit={handleCreateAdjustment} className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold mb-1">Adjustment Type</label>
              <select value={adjForm.adjustment_type} onChange={(e) => setAdjForm({ ...adjForm, adjustment_type: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white">
                <option value="ADJUSTMENT_CREDIT">Credit Note / Waiver (Reduces Balance)</option>
                <option value="ADJUSTMENT_DEBIT">Debit Note / Penalty / Opening (Increases Balance)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Amount (₹) *</label>
              <input type="number" step="0.01" min="1" required value={adjForm.amount} onChange={(e) => setAdjForm({ ...adjForm, amount: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Apply to Specific Invoice (Optional)</label>
              <select value={adjForm.invoice_id} onChange={(e) => setAdjForm({ ...adjForm, invoice_id: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white">
                <option value="">Account-level adjustment</option>
                {invoices.map((i) => <option key={i.id} value={i.id}>{i.invoice_number} (Bal: {fmtInr(i.outstanding_balance)})</option>)}
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Reason / Audit Description *</label>
              <textarea required rows={2} value={adjForm.reason} onChange={(e) => setAdjForm({ ...adjForm, reason: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAdjModalOpen(false)} className="rounded-lg border border-slate-200 px-4 py-2">Cancel</button>
              <button type="submit" disabled={paySubmitting} className="rounded-lg bg-slate-900 px-4 py-2 font-bold text-white">Post Adjustment</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
