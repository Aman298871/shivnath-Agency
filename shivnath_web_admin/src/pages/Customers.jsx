import React, { useState, useEffect, useCallback } from 'react';
import {
  Users,
  Search,
  Phone,
  Mail,
  MapPin,
  Eye,
  RefreshCw,
  ShoppingBag,
  Building2,
  Droplets,
  Wallet,
  FileCheck,
  UserCheck,
  IndianRupee,
} from 'lucide-react';
import apiClient from '../api/client';
import Modal from '../components/common/Modal';
import MetricCard from '../components/common/MetricCard';
import StatusBadge from '../components/common/StatusBadge';

export default function Customers() {
  const [customers, setCustomers] = useState([]);
  const [summary, setSummary] = useState({ total_customers: 0, active_customers: 0, total_orders: 0, total_revenue: 0 });
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [segmentFilter, setSegmentFilter] = useState('all');

  const [selectedDetail, setSelectedDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState('profile');

  const fetchCustomers = useCallback(async () => {
    try {
      setIsLoading(true);
      const params = { page_size: 100 };
      if (statusFilter !== 'ALL') params.status = statusFilter.toLowerCase();
      if (segmentFilter && segmentFilter !== 'all') params.segment = segmentFilter;
      const res = await apiClient.get('/api/auth/admin/customers/', { params });
      const results = res.data?.results || res.data?.customers || (Array.isArray(res.data) ? res.data : []);
      setCustomers(results);
      if (res.data?.summary) {
        setSummary(res.data.summary);
      } else {
        setSummary({
          total_customers: results.length,
          active_customers: results.filter((c) => c.is_active !== false).length,
          total_orders: results.reduce((s, c) => s + Number(c.metrics?.total_orders ?? c.total_orders_count ?? 0), 0),
          total_revenue: results.reduce((s, c) => s + Number(c.metrics?.total_spent ?? c.total_spent ?? 0), 0),
        });
      }
    } catch (err) {
      console.warn('Customers fetch error:', err);
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter, segmentFilter]);

  useEffect(() => {
    fetchCustomers();
  }, [fetchCustomers]);

  const handleOpenCustomer = async (cust) => {
    setDetailTab('profile');
    setDetailLoading(true);
    setSelectedDetail({ customer: cust, statistics: {}, order_history: { orders: [] } });
    try {
      const detailRes = await apiClient.get(`/api/auth/admin/customers/${cust.id}/`);
      if (detailRes.data?.customer) {
        setSelectedDetail(detailRes.data);
      }
    } catch (err) {
      console.warn('Customer detail fetch notice:', err);
    } finally {
      setDetailLoading(false);
    }
  };

  const filtered = customers.filter((c) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      (c.name || '').toLowerCase().includes(q) ||
      (c.phone || '').includes(q) ||
      (c.email || '').toLowerCase().includes(q) ||
      (c.city || '').toLowerCase().includes(q)
    );
  });

  const cust = selectedDetail?.customer;
  const stats = selectedDetail?.statistics || {};
  const orders = selectedDetail?.order_history?.orders || [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Customer CRM</h1>
          <p className="text-sm text-slate-500">Territory resolution, origin/serving franchise attribution, GST & order lifecycles</p>
        </div>

        <button
          onClick={fetchCustomers}
          className="inline-flex items-center space-x-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 cursor-pointer"
        >
          <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin text-sky-600' : 'text-slate-500'}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard title="Total Customers" value={String(summary.total_customers ?? customers.length)} subtitle="Registered retail buyers" icon={Users} color="sky" />
        <MetricCard title="Active Accounts" value={String(summary.active_customers ?? 0)} subtitle="Active service eligibility" icon={UserCheck} color="emerald" />
        <MetricCard title="Total Orders Placed" value={String(summary.total_orders ?? 0)} subtitle="Lifetime intake count" icon={ShoppingBag} color="indigo" />
        <MetricCard
          title="Total CRM Spend"
          value={`₹${Number(summary.total_revenue || 0).toLocaleString('en-IN')}`}
          subtitle="Net non-cancelled revenue"
          icon={IndianRupee}
          color="amber"
        />
      </div>

      {/* Search & Status Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col md:flex-row md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search customer by name, mobile number, city, or email..."
            className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-xs focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {['ALL', 'ACTIVE', 'INACTIVE'].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                statusFilter === st ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {st === 'ALL' ? 'All' : st}
            </button>
          ))}
        </div>
      </div>

      {/* CRM Segmentation Chips */}
      <div className="flex flex-wrap items-center gap-1.5">
        {[
          { id: 'all', label: 'All Segments' },
          { id: 'new', label: 'New Customers' },
          { id: 'regular', label: 'Regular (3+ Orders)' },
          { id: 'active', label: 'Active (45d)' },
          { id: 'inactive', label: 'Inactive' },
          { id: 'high_value', label: 'High Value (₹10k+)' },
          { id: 'outstanding', label: 'Outstanding Due' },
          { id: 'due_refill', label: 'Due for Refill (10d)' },
          { id: 'not_reordered', label: 'Not Reordered' },
        ].map((seg) => (
          <button
            key={seg.id}
            onClick={() => setSegmentFilter(seg.id)}
            className={`rounded-full px-3 py-1 text-[11px] font-semibold cursor-pointer border transition ${
              segmentFilter === seg.id
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {seg.label}
          </button>
        ))}
      </div>

      {/* Customer Directory Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-100 text-slate-500 font-semibold uppercase">
              <tr>
                <th className="pb-3">Customer</th>
                <th className="pb-3">Contact</th>
                <th className="pb-3">City / Zone</th>
                <th className="pb-3">Orders & Spend</th>
                <th className="pb-3">Status</th>
                <th className="pb-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan="6" className="py-12 text-center text-slate-400">No customer records found.</td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5">
                      <div className="flex items-center space-x-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sky-100 text-sky-700 font-bold text-[10px]">
                          {c.name ? c.name.slice(0, 2).toUpperCase() : 'CU'}
                        </div>
                        <div>
                          <div className="font-bold text-slate-900">{c.name || 'Anonymous Customer'}</div>
                          <div className="text-[10px] font-mono text-slate-400">CUST-{1000 + c.id}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5">
                      <div className="font-mono text-slate-800">{c.phone || 'N/A'}</div>
                      <div className="text-[11px] text-slate-500">{c.email || 'No email'}</div>
                    </td>
                    <td className="py-3.5">
                      <div className="font-medium text-slate-800">{typeof c.city === 'object' ? (c.city?.name || 'N/A') : (c.city || 'N/A')}</div>
                      <div className="text-[11px] text-slate-500">
                        {(typeof c.zone === 'object' ? c.zone?.name : c.zone) || (typeof c.district === 'object' ? c.district?.name : c.district) || 'Unassigned Zone'}
                      </div>
                    </td>
                    <td className="py-3.5">
                      <div className="font-bold text-slate-900">₹{Number(c.metrics?.total_spent ?? c.total_spent ?? 0).toLocaleString('en-IN')}</div>
                      <div className="text-[11px] text-slate-500">{c.metrics?.total_orders ?? c.total_orders_count ?? 0} orders</div>
                    </td>
                    <td className="py-3.5">
                      <StatusBadge status={c.status || (c.is_active === false ? 'INACTIVE' : 'ACTIVE')} />
                    </td>
                    <td className="py-3.5 text-right">
                      <button
                        onClick={() => handleOpenCustomer(c)}
                        className="inline-flex items-center space-x-1 rounded-md bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-100 transition-colors cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>View Profile</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* FULL CUSTOMER 360° DETAIL MODAL */}
      {cust && (
        <Modal
          isOpen={true}
          onClose={() => setSelectedDetail(null)}
          title={`Customer Profile — ${cust.name}`}
          maxWidth="max-w-4xl"
        >
          <div className="space-y-4 text-xs">
            {/* Hero Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-4 border border-slate-200">
              <div className="flex items-center space-x-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-sky-600 text-white font-bold text-base">
                  {cust.name ? cust.name.slice(0, 2).toUpperCase() : 'CU'}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-bold text-slate-900 text-sm">{cust.name}</h3>
                    <span className="font-mono text-[10px] rounded bg-slate-200 px-1.5 py-0.5 text-slate-700">
                      {cust.customer_code || `CUST-${1000 + cust.id}`}
                    </span>
                    <StatusBadge status={cust.status || 'ACTIVE'} />
                  </div>
                  <p className="text-slate-500 mt-0.5">Joined: {cust.date_joined_formatted || cust.date_joined || 'Active'}</p>
                </div>
              </div>
              <div className="flex gap-2">
                {cust.phone && (
                  <a href={`tel:${cust.phone}`} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700">
                    <Phone className="h-3.5 w-3.5" />
                    <span>Call</span>
                  </a>
                )}
                {cust.email && (
                  <a href={`mailto:${cust.email}`} className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-700">
                    <Mail className="h-3.5 w-3.5" />
                    <span>Email</span>
                  </a>
                )}
              </div>
            </div>

            {/* Tabs */}
            <div className="flex gap-1.5 border-b border-slate-200 pb-2">
              {[
                { id: 'profile', label: 'Profile & Attributes' },
                { id: 'orders', label: `Order History (${orders.length})` },
                { id: 'financials', label: 'Financials & Insights' },
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => setDetailTab(t.id)}
                  className={`rounded-lg px-3 py-1.5 font-semibold cursor-pointer ${
                    detailTab === t.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {detailLoading ? (
              <div className="py-10 text-center text-slate-400">Loading customer 360° telemetry...</div>
            ) : (
              <>
                {detailTab === 'profile' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                      <h4 className="font-bold text-slate-800 uppercase text-[11px] flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-sky-600" />
                        <span>Territory & Address</span>
                      </h4>
                      <p className="text-slate-600">Zone: <strong>{cust.zone?.name || 'Not assigned'}</strong> {cust.zone?.code && `(${cust.zone.code})`}</p>
                      <p className="text-slate-600">City / District: <strong>{cust.city || 'N/A'}</strong> / <strong>{cust.district || 'N/A'}</strong></p>
                      <p className="text-slate-600">Locality / PIN: <strong>{cust.locality || 'N/A'}</strong> ({cust.pincode || '—'})</p>
                      <p className="text-slate-600">Street Address: <strong>{cust.address || 'No street address on file'}</strong></p>
                    </div>

                    <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                      <h4 className="font-bold text-slate-800 uppercase text-[11px] flex items-center gap-1.5">
                        <Building2 className="h-3.5 w-3.5 text-indigo-600" />
                        <span>Dealer & Franchise Attribution</span>
                      </h4>
                      <p className="text-slate-600">
                        Registered Origin Dealer:{' '}
                        <strong>{cust.attribution?.registered_franchise?.name || 'Direct Company'}</strong>
                      </p>
                      <p className="text-slate-600">
                        Current Serving Dealer:{' '}
                        <strong>{cust.attribution?.current_serving_franchise?.name || 'Direct Company'}</strong>
                      </p>
                      <p className="text-slate-600">
                        Service Status: <StatusBadge status={cust.attribution?.service_status || 'ACTIVE'} />
                      </p>
                    </div>

                    <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                      <h4 className="font-bold text-slate-800 uppercase text-[11px] flex items-center gap-1.5">
                        <FileCheck className="h-3.5 w-3.5 text-emerald-600" />
                        <span>GST & Commercial Profile</span>
                      </h4>
                      <p className="text-slate-600">GSTIN: <strong className="font-mono">{cust.gst_profile?.gstin || 'Not registered (B2C)'}</strong></p>
                      <p className="text-slate-600">Legal Name: <strong>{cust.gst_profile?.legal_name || cust.name}</strong></p>
                      <p className="text-slate-600">Billing State: <strong>{cust.gst_profile?.state_name || 'Chhattisgarh'}</strong></p>
                    </div>

                    <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                      <h4 className="font-bold text-slate-800 uppercase text-[11px] flex items-center gap-1.5">
                        <Droplets className="h-3.5 w-3.5 text-sky-500" />
                        <span>Active Water Stock Cycles ({cust.stock_cycles?.length || 0})</span>
                      </h4>
                      {(cust.stock_cycles || []).length === 0 ? (
                        <p className="text-slate-400">No active recurring water stock cycles.</p>
                      ) : (
                        <div className="space-y-1.5 max-h-32 overflow-y-auto">
                          {cust.stock_cycles.map((cyc) => (
                            <div key={cyc.id} className="rounded bg-slate-50 p-2 flex items-center justify-between">
                              <div>
                                <span className="font-semibold text-slate-800">{cyc.product_name} × {cyc.quantity}</span>
                                <span className="block text-[10px] text-slate-500">{cyc.duration_choice} • Ends {cyc.expected_end_date}</span>
                              </div>
                              <StatusBadge status={cyc.service_status} />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {detailTab === 'orders' && (
                  <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-xl">
                    {orders.length === 0 ? (
                      <p className="py-8 text-center text-slate-400">No orders placed by this customer yet.</p>
                    ) : (
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                          <tr>
                            <th className="p-2.5">Order ID</th>
                            <th className="p-2.5">Date</th>
                            <th className="p-2.5">Fulfilled By</th>
                            <th className="p-2.5">Amount</th>
                            <th className="p-2.5">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {orders.map((o) => (
                            <tr key={o.id}>
                              <td className="p-2.5 font-semibold text-sky-600">{o.order_code || `#${o.id}`}</td>
                              <td className="p-2.5 text-slate-500">{o.order_date}</td>
                              <td className="p-2.5">{o.serving_franchise?.name || o.serving_franchise_name || 'Direct Company'}</td>
                              <td className="p-2.5 font-bold">₹{Number(o.grand_total || o.amount || 0).toLocaleString('en-IN')}</td>
                              <td className="p-2.5"><StatusBadge status={o.status} /></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}

                {detailTab === 'financials' && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="rounded-xl border border-slate-200 p-3">
                      <p className="text-[10px] uppercase text-slate-400 font-semibold">Total Order Value</p>
                      <p className="text-lg font-bold text-slate-900 mt-0.5">₹{Number(stats.total_order_value || 0).toLocaleString('en-IN')}</p>
                    </div>
                    <div className="rounded-xl border border-slate-200 p-3">
                      <p className="text-[10px] uppercase text-slate-400 font-semibold">Total Paid</p>
                      <p className="text-lg font-bold text-emerald-700 mt-0.5">₹{Number(stats.total_paid || 0).toLocaleString('en-IN')}</p>
                    </div>
                    <div className="rounded-xl border border-slate-200 p-3">
                      <p className="text-[10px] uppercase text-slate-400 font-semibold">Outstanding</p>
                      <p className="text-lg font-bold text-rose-600 mt-0.5">₹{Number(stats.total_outstanding || 0).toLocaleString('en-IN')}</p>
                    </div>
                    <div className="rounded-xl border border-slate-200 p-3">
                      <p className="text-[10px] uppercase text-slate-400 font-semibold flex items-center gap-1"><Wallet className="h-3 w-3" /> Wallet / Points</p>
                      <p className="text-lg font-bold text-sky-700 mt-0.5">
                        ₹{Number(cust.wallet?.balance || 0).toLocaleString('en-IN')} ({cust.wallet?.reward_points || 0} pts)
                      </p>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
