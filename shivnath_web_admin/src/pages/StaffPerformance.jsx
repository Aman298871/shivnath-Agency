import React, { useState, useEffect, useCallback } from 'react';
import {
  Activity,
  RefreshCw,
  ShoppingCart,
  Truck,
  CheckCircle2,
  Building2,
  Users,
  Target,
  PhoneCall,
  Sliders,
} from 'lucide-react';
import apiClient from '../api/client';
import MetricCard from '../components/common/MetricCard';
import Modal from '../components/common/Modal';
import StatusBadge from '../components/common/StatusBadge';

export default function StaffPerformance() {
  const [dateFilter, setDateFilter] = useState('today'); // today | yesterday | last_7_days | this_month | custom
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [staffData, setStaffData] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedStaff, setSelectedStaff] = useState(null);

  const fetchPerformance = useCallback(async () => {
    if (dateFilter === 'custom' && (!startDate || !endDate)) return;
    try {
      setIsLoading(true);
      const params = { date_filter: dateFilter };
      if (dateFilter === 'custom') {
        params.start_date = startDate;
        params.end_date = endDate;
      }
      const res = await apiClient.get('/api/accounts/super-admin/admin-performance/', { params });
      setStaffData(res.data?.admin_performance || []);
    } catch (err) {
      console.warn('Staff performance fetch error:', err);
    } finally {
      setIsLoading(false);
    }
  }, [dateFilter, startDate, endDate]);

  useEffect(() => {
    fetchPerformance();
  }, [fetchPerformance]);

  const totals = staffData.reduce(
    (acc, row) => {
      const m = row.metrics || {};
      acc.orders_handled += m.orders_handled || 0;
      acc.orders_dispatched += m.orders_dispatched || 0;
      acc.orders_delivered += m.orders_delivered || 0;
      acc.stock_requests_reviewed += m.stock_requests_reviewed || 0;
      acc.dealer_onboarding_actions += m.dealer_onboarding_actions || 0;
      acc.leads_handled += m.leads_handled || 0;
      acc.followups_completed += m.followups_completed || 0;
      acc.inventory_adjustments += m.inventory_adjustments || 0;
      return acc;
    },
    {
      orders_handled: 0,
      orders_dispatched: 0,
      orders_delivered: 0,
      stock_requests_reviewed: 0,
      dealer_onboarding_actions: 0,
      leads_handled: 0,
      followups_completed: 0,
      inventory_adjustments: 0,
    }
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Staff Operational Performance</h1>
          <p className="text-sm text-slate-500">Live productivity telemetry across Admin, Sales Executive & Inventory managers</p>
        </div>
        <button onClick={fetchPerformance} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
          <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin text-sky-600' : 'text-slate-500'}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Period Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm flex flex-wrap items-center gap-2">
        {[
          ['today', 'Today'],
          ['yesterday', 'Yesterday'],
          ['last_7_days', 'Last 7 Days'],
          ['this_month', 'This Month'],
          ['custom', 'Custom'],
        ].map(([id, label]) => (
          <button
            key={id}
            onClick={() => setDateFilter(id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              dateFilter === id ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
        {dateFilter === 'custom' && (
          <div className="flex items-center gap-2 ml-2 text-xs">
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="rounded-lg border border-slate-200 px-2.5 py-1" />
            <span>to</span>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="rounded-lg border border-slate-200 px-2.5 py-1" />
          </div>
        )}
      </div>

      {/* 8 Enterprise Output KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard title="Orders Handled" value={String(totals.orders_handled)} subtitle="Distinct order transitions" icon={ShoppingCart} color="sky" />
        <MetricCard title="Orders Dispatched" value={String(totals.orders_dispatched)} subtitle="Dispatch stage moves" icon={Truck} color="indigo" />
        <MetricCard title="Orders Delivered" value={String(totals.orders_delivered)} subtitle="Completed deliveries" icon={CheckCircle2} color="emerald" />
        <MetricCard title="Stock Reqs Reviewed" value={String(totals.stock_requests_reviewed)} subtitle="Franchise stock actions" icon={Activity} color="amber" />
        <MetricCard title="Dealer KYC Actions" value={String(totals.dealer_onboarding_actions)} subtitle="Approve / reject / suspend" icon={Building2} color="sky" />
        <MetricCard title="Leads Handled" value={String(totals.leads_handled)} subtitle="CRM touchpoints" icon={Target} color="rose" />
        <MetricCard title="Follow-ups Closed" value={String(totals.followups_completed)} subtitle="Completed follow-up calls" icon={PhoneCall} color="emerald" />
        <MetricCard title="Stock Adjustments" value={String(totals.inventory_adjustments)} subtitle="Manual & batch adjustments" icon={Sliders} color="indigo" />
      </div>

      {/* Per-Staff Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-100 text-slate-500 font-semibold uppercase">
            <tr>
              <th className="pb-3">Staff Member</th>
              <th className="pb-3">Role</th>
              <th className="pb-3">Orders</th>
              <th className="pb-3">Dispatched / Deliv</th>
              <th className="pb-3">Stock Reqs</th>
              <th className="pb-3">Leads / Follow-ups</th>
              <th className="pb-3">Last Active</th>
              <th className="pb-3 text-right">Audit Trail</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {staffData.length === 0 ? (
              <tr><td colSpan="8" className="py-10 text-center text-slate-400">No staff performance telemetry in this period.</td></tr>
            ) : (
              staffData.map((row) => {
                const m = row.metrics || {};
                return (
                  <tr key={row.admin_id} className="hover:bg-slate-50/80">
                    <td className="py-3.5">
                      <div className="font-bold text-slate-900">{row.name}</div>
                      <div className="text-[11px] text-slate-400">{row.email}</div>
                    </td>
                    <td className="py-3.5 capitalize font-semibold text-slate-700">{(row.role || '').replace(/_/g, ' ')}</td>
                    <td className="py-3.5 font-bold text-sky-700">{m.orders_handled ?? 0}</td>
                    <td className="py-3.5">{m.orders_dispatched ?? 0} / {m.orders_delivered ?? 0}</td>
                    <td className="py-3.5 font-semibold">{m.stock_requests_reviewed ?? 0}</td>
                    <td className="py-3.5">{m.leads_handled ?? 0} / {m.followups_completed ?? 0}</td>
                    <td className="py-3.5 text-slate-500">{row.last_active_time || row.last_login || '—'}</td>
                    <td className="py-3.5 text-right">
                      <button
                        onClick={() => setSelectedStaff(row)}
                        className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
                      >
                        View Activity
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Staff Detail Modal */}
      {selectedStaff && (
        <Modal isOpen={true} onClose={() => setSelectedStaff(null)} title={`Audit Log — ${selectedStaff.name}`} maxWidth="max-w-2xl">
          <div className="space-y-3 text-xs max-h-96 overflow-y-auto">
            {(selectedStaff.audit_trail || []).length === 0 ? (
              <p className="py-8 text-center text-slate-400">No audit trail events recorded in this period.</p>
            ) : (
              selectedStaff.audit_trail.map((ev) => (
                <div key={ev.id} className="rounded-xl border border-slate-200 p-3 flex items-center justify-between">
                  <div>
                    <span className="font-bold text-slate-900">{ev.action}</span>
                    <span className="block text-[11px] text-slate-500">{ev.resource_type} #{ev.resource_id}</span>
                  </div>
                  <span className="text-[10px] text-slate-400">{ev.created_at}</span>
                </div>
              ))
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
