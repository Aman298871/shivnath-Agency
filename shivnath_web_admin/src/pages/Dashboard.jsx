import React, { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ShoppingCart,
  IndianRupee,
  Truck,
  AlertTriangle,
  Users,
  Building2,
  RefreshCw,
  Target,
  Flame,
  CalendarClock,
  Award,
  Package,
  ArrowRight,
  X,
} from 'lucide-react';
import MetricCard from '../components/common/MetricCard';
import StatusBadge from '../components/common/StatusBadge';
import apiClient from '../api/client';
import { useRealTime } from '../context/RealTimeContext';

export default function Dashboard() {
  const navigate = useNavigate();
  const [metrics, setMetrics] = useState({
    totalLeads: 0,
    hotLeads: 0,
    warmLeads: 0,
    coldLeads: 0,
    followupsToday: 0,
    confirmedDealers: 0,
    totalOrders: 0,
    totalRevenue: 0,
    pendingOrders: 0,
    deliveredOrders: 0,
    totalCustomers: 0,
    activeCustomers: 0,
    totalFranchises: 0,
    pendingFranchises: 0,
    stockRequestsTotal: 0,
    stockRequestsPending: 0,
    lowStockCount: 0,
  });
  const [pipeline, setPipeline] = useState({});
  const [pendingStockRequests, setPendingStockRequests] = useState([]);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [recentOrders, setRecentOrders] = useState([]);
  const [lowStockProducts, setLowStockProducts] = useState([]);
  const [nearExpirySummary, setNearExpirySummary] = useState({ expired: 0, expiring_10: 0, expiring_15: 0, expiring_30: 0, total_at_risk_units: 0 });
  const [refillSummary, setRefillSummary] = useState({ total_due_10d: 0, pending: 0, reminder_sent: 0 });
  const [crmErpFinance, setCrmErpFinance] = useState({ crm: {}, erp: {}, finance: {} });
  const [dashPeriod, setDashPeriod] = useState('this_month');
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');
  const { subscribe } = useRealTime();

  const fetchDashboardData = useCallback(async () => {
    try {
      setIsLoading(true);
      setFetchError('');
      let fetchSuccessCount = 0;

      // 1. Authoritative Admin Dashboard Stats
      let stats = {};
      try {
        const statsRes = await apiClient.get(`/api/auth/admin/dashboard-stats/?period=${dashPeriod}`);
        stats = statsRes.data?.stats || statsRes.data || {};
        setCrmErpFinance({
          crm: statsRes.data?.crm || {},
          erp: statsRes.data?.erp || {},
          finance: statsRes.data?.finance || {},
        });
        fetchSuccessCount += 1;
      } catch (statsErr) {
        console.warn('Dashboard stats API error:', statsErr);
      }

      // 2. Fetch Recent Orders
      let orders = [];
      try {
        const ordersRes = await apiClient.get('/api/orders/');
        orders = ordersRes.data?.orders || ordersRes.data?.results || (Array.isArray(ordersRes.data) ? ordersRes.data : []);
        setRecentOrders(orders.slice(0, 10));
        fetchSuccessCount += 1;
      } catch (ordErr) {
        console.warn('Orders API error:', ordErr);
      }

      // 3. Fetch Franchise Stock Requests for Pending Action Banner
      let stockReqs = [];
      try {
        const srRes = await apiClient.get('/api/inventory/dealer-stock-requests/');
        stockReqs = srRes.data?.requests || srRes.data?.results || (Array.isArray(srRes.data) ? srRes.data : []);
        const pendingReqs = stockReqs.filter((r) =>
          ['PENDING', 'APPROVED', 'REQUESTED', 'SUBMITTED', 'PARTIALLY_DISPATCHED'].includes(
            (r.status || '').toUpperCase()
          )
        );
        setPendingStockRequests(pendingReqs);
      } catch (srErr) {
        console.warn('Stock requests fetch error:', srErr);
      }

      // 4. Fetch Products + Raw Materials for Low Stock Alerts
      let alerts = [];
      try {
        const [prodRes, rmRes, expRes, refRes] = await Promise.allSettled([
          apiClient.get('/api/products/?all=true'),
          apiClient.get('/api/inventory/raw-materials/'),
          apiClient.get('/api/inventory/near-expiry-stock/?category=at_risk'),
          apiClient.get('/api/accounts/refill-reminders/?days=10'),
        ]);
        if (expRes.status === 'fulfilled') {
          setNearExpirySummary(expRes.value.data?.counts || { expired: 0, expiring_10: 0, expiring_15: 0, expiring_30: 0, total_at_risk_units: 0 });
        }
        if (refRes.status === 'fulfilled') {
          setRefillSummary(refRes.value.data?.counts || { total_due_10d: 0, pending: 0, reminder_sent: 0 });
        }
        if (prodRes.status === 'fulfilled') {
          const prods = prodRes.value.data?.products || prodRes.value.data?.results || (Array.isArray(prodRes.value.data) ? prodRes.value.data : []);
          prods.forEach((p) => {
            const avail = Number(p.stock_quantity ?? p.stock ?? 0);
            const min = Number(p.low_stock_threshold ?? p.minimum_stock_level ?? 20);
            if (avail <= min) {
              alerts.push({ id: `prod-${p.id}`, name: p.name, sku: p.sku || 'Product', current_stock: avail, minimum: min });
            }
          });
        }
        if (rmRes.status === 'fulfilled') {
          const rms = rmRes.value.data?.results || (Array.isArray(rmRes.value.data) ? rmRes.value.data : []);
          rms.forEach((rm) => {
            const avail = Number(rm.current_stock ?? 0);
            const min = Number(rm.reorder_level ?? rm.minimum_stock_level ?? 500);
            if (avail <= min) {
              alerts.push({ id: `rm-${rm.id}`, name: rm.name, sku: `${rm.sku || 'RM'} (Raw)`, current_stock: avail, minimum: min });
            }
          });
        }
        setLowStockProducts(alerts.slice(0, 6));
        fetchSuccessCount += 1;
      } catch (invErr) {
        console.warn('Inventory items API error:', invErr);
      }

      if (fetchSuccessCount === 0) {
        setFetchError('Unable to connect to backend server. Please verify your connection or session.');
      }

      const ordStats = stats.orders || {};
      const custStats = stats.customers || {};
      const franStats = stats.franchises || {};
      const leadStats = stats.leads || {};
      const srStats = stats.stock_requests || {};

      setPipeline(leadStats.pipeline || stats.pipeline || {});

      setMetrics({
        totalLeads: leadStats.total ?? leadStats.total_leads ?? 0,
        hotLeads: leadStats.hot ?? leadStats.hot_leads ?? 0,
        warmLeads: leadStats.warm ?? 0,
        coldLeads: leadStats.cold ?? 0,
        followupsToday: stats.followups?.today ?? stats.followups_today ?? 0,
        confirmedDealers: leadStats.confirmed_dealers ?? 0,
        totalOrders: ordStats.total ?? ordStats.total_orders ?? orders.length,
        totalRevenue: ordStats.total_value ?? ordStats.total_order_value ?? orders.reduce((sum, o) => sum + parseFloat(o.grand_total ?? o.total_amount ?? o.amount ?? 0), 0),
        pendingOrders: ordStats.pending ?? ordStats.pending_orders ?? 0,
        deliveredOrders: ordStats.delivered ?? ordStats.delivered_orders ?? 0,
        totalCustomers: custStats.total ?? custStats.total_customers ?? 0,
        activeCustomers: custStats.active ?? custStats.total ?? 0,
        totalFranchises: franStats.total ?? franStats.total_franchises ?? 0,
        pendingFranchises: franStats.pending ?? franStats.pending_franchises ?? 0,
        stockRequestsTotal: srStats.total ?? stockReqs.length,
        stockRequestsPending: srStats.pending ?? stockReqs.filter((r) => ['PENDING', 'APPROVED'].includes((r.status || '').toUpperCase())).length,
        lowStockCount: alerts.length,
      });
      if (fetchSuccessCount === 0) {
        setFetchError('Unable to connect to Django API backend at http://127.0.0.1:8000. Please verify the backend server is running.');
      }
    } catch (err) {
      console.error('Dashboard fetch error:', err);
      setFetchError(err.message || 'Failed to load live dashboard metrics');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboardData();
    const pollInterval = setInterval(fetchDashboardData, 30000);
    const unsubs = [
      subscribe('order.created', fetchDashboardData),
      subscribe('order.updated', fetchDashboardData),
      subscribe('payment.recorded', fetchDashboardData),
      subscribe('inventory.adjusted', fetchDashboardData),
      subscribe('stock_request.created', fetchDashboardData),
    ];
    return () => {
      clearInterval(pollInterval);
      unsubs.forEach((u) => u && u());
    };
  }, [fetchDashboardData, subscribe, dashPeriod]);

  const latestReq = pendingStockRequests[0];

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Executive Dashboard</h1>
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${fetchError ? 'bg-rose-100 text-rose-800 border border-rose-200' : 'bg-emerald-100 text-emerald-800 border border-emerald-200'}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${fetchError ? 'bg-rose-600' : 'bg-emerald-600 animate-pulse'}`}></span>
              {fetchError ? 'API DISCONNECTED' : 'API CONNECTED'}
            </span>
          </div>
          <p className="text-sm text-slate-500">Authoritative real-time multi-franchise operational snapshot</p>
        </div>
        <button
          onClick={fetchDashboardData}
          className="inline-flex items-center space-x-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin text-sky-600' : 'text-slate-500'}`} />
          <span>Refresh Data</span>
        </button>
      </div>

      {/* API Connection Error Banner */}
      {fetchError && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-900 flex items-center justify-between gap-3 shadow-sm">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0" />
            <div>
              <strong className="font-bold text-rose-900">Backend Connection Error:</strong> {fetchError}
            </div>
          </div>
          <button onClick={fetchDashboardData} className="rounded-lg bg-rose-600 px-3 py-1.5 font-bold text-white hover:bg-rose-700 shrink-0 cursor-pointer">
            Retry Connection
          </button>
        </div>
      )}

      {/* Pending Franchise Stock Request Action Banner (matching Flutter Admin Dashboard) */}
      {!bannerDismissed && pendingStockRequests.length > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-50 via-orange-50 to-amber-50 p-4 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white shadow-sm">
              <Package className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  {pendingStockRequests.length} Pending Franchise Stock Request{pendingStockRequests.length > 1 ? 's' : ''}
                </h3>
                <span className="rounded-full bg-amber-200/80 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-900">
                  Action Required
                </span>
              </div>
              <p className="text-xs text-slate-700 mt-0.5">
                {latestReq ? (
                  <>
                    Latest: <strong>{latestReq.request_number || `#${latestReq.id}`}</strong> from{' '}
                    <strong>{latestReq.dealer_name || latestReq.franchise_name || 'Franchise'}</strong> ({latestReq.product_name} × {latestReq.requested_quantity})
                  </>
                ) : (
                  'Review and fulfill pending B2B franchise stock dispatch allocations.'
                )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => navigate('/plant-stock?tab=requests')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-700 shadow-sm cursor-pointer"
            >
              <span>View Request</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => setBannerDismissed(true)}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-amber-200/50 hover:text-slate-800 cursor-pointer"
              title="Dismiss"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {fetchError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">
          <strong>Sync Error:</strong> {fetchError}
        </div>
      )}

      {/* Integrated CRM • ERP • Finance Snapshot */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">SHIVNATH AGENCIES — Integrated CRM, ERP &amp; Finance</h2>
            <p className="text-[11px] text-slate-500">Live backend figures synchronized across Web Admin &amp; Mobile Admin</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'today', label: 'Today' },
              { id: 'this_week', label: 'This Week' },
              { id: 'this_month', label: 'This Month' },
              { id: 'all', label: 'All Time' },
            ].map((p) => (
              <button
                key={p.id}
                onClick={() => setDashPeriod(p.id)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${dashPeriod === p.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="rounded-xl bg-sky-50/70 border border-sky-200 p-3 space-y-1">
            <div className="font-bold text-sky-900 uppercase text-[10px]">CRM Snapshot</div>
            <div className="flex justify-between"><span>Customers (New / Active / Inactive):</span><strong>{crmErpFinance.crm?.new_customers ?? 0} / {crmErpFinance.crm?.active_customers ?? 0} / {crmErpFinance.crm?.inactive_customers ?? 0}</strong></div>
            <div className="flex justify-between"><span>Leads / Follow-ups Due / 10d Refills:</span><strong>{crmErpFinance.crm?.new_leads ?? 0} / {crmErpFinance.crm?.followups_due ?? 0} / {crmErpFinance.crm?.upcoming_refills ?? 0}</strong></div>
          </div>
          <div className="rounded-xl bg-indigo-50/70 border border-indigo-200 p-3 space-y-1">
            <div className="font-bold text-indigo-900 uppercase text-[10px]">ERP &amp; Peti Inventory</div>
            <div className="flex justify-between"><span>Peti Sold / Today Prod (Peti):</span><strong>{crmErpFinance.erp?.peti_sold ?? 0} / {crmErpFinance.erp?.production_today_peti ?? 0}</strong></div>
            <div className="flex justify-between"><span>Finished Stock / Near Expiry / Expired:</span><strong>{crmErpFinance.erp?.available_finished_stock ?? 0} / {crmErpFinance.erp?.near_expiry_stock ?? 0} / {crmErpFinance.erp?.expired_stock ?? 0}</strong></div>
          </div>
          <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3 space-y-1">
            <div className="font-bold text-emerald-900 uppercase text-[10px]">Finance &amp; P&amp;L</div>
            <div className="flex justify-between"><span>Sales / Collected / Outstanding:</span><strong>₹{Number(crmErpFinance.finance?.sales ?? 0).toLocaleString('en-IN')} / ₹{Number(crmErpFinance.finance?.amount_collected ?? 0).toLocaleString('en-IN')} / ₹{Number(crmErpFinance.finance?.outstanding_payments ?? 0).toLocaleString('en-IN')}</strong></div>
            <div className="flex justify-between"><span>Purchases / Expenses / Net Profit:</span><strong>₹{Number(crmErpFinance.finance?.purchases ?? 0).toLocaleString('en-IN')} / ₹{Number(crmErpFinance.finance?.expenses ?? 0).toLocaleString('en-IN')} / ₹{Number(crmErpFinance.finance?.net_profit ?? 0).toLocaleString('en-IN')}</strong></div>
          </div>
        </div>
      </div>

      {/* Operational Alerts: Near Expiry Stock & 10-Day Customer Refill Reminders */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div
          onClick={() => navigate('/plant-stock?tab=near_expiry')}
          className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4 shadow-sm flex items-center justify-between gap-3 cursor-pointer hover:bg-rose-50 transition"
        >
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-rose-700">Near Expiry &amp; Expired Stock</div>
            <div className="text-lg font-bold text-slate-900 mt-0.5">
              {(nearExpirySummary.expired || 0) + (nearExpirySummary.expiring_10 || 0) + (nearExpirySummary.expiring_15 || 0) + (nearExpirySummary.expiring_30 || 0)} Batches At Risk
            </div>
            <div className="text-xs text-slate-600 mt-0.5">
              Expired: <strong>{nearExpirySummary.expired || 0}</strong> • ≤10d: <strong>{nearExpirySummary.expiring_10 || 0}</strong> • ≤30d: <strong>{nearExpirySummary.expiring_30 || 0}</strong> ({nearExpirySummary.total_at_risk_units || 0} units)
            </div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-3 py-2 text-xs font-bold text-white shrink-0">
            Review <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </div>

        <div
          onClick={() => navigate('/leads-followups?tab=refills')}
          className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 shadow-sm flex items-center justify-between gap-3 cursor-pointer hover:bg-indigo-50 transition"
        >
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-indigo-700">10-Day Customer Refill Reminders</div>
            <div className="text-lg font-bold text-slate-900 mt-0.5">
              {refillSummary.total_due_10d || 0} Customers Due for Refill
            </div>
            <div className="text-xs text-slate-600 mt-0.5">
              Pending: <strong>{refillSummary.pending || 0}</strong> • Reminder Sent: <strong>{refillSummary.reminder_sent || 0}</strong> • Followed Up: <strong>{refillSummary.followed_up || 0}</strong>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white shrink-0">
            Follow Up <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </div>
      </div>

      {/* Primary KPI Grid — 8 Cards Matching Flutter Admin App */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          title="Total Leads"
          value={metrics.totalLeads.toString()}
          subtitle={`${metrics.hotLeads} hot • ${metrics.warmLeads} warm`}
          icon={Target}
          color="sky"
        />
        <MetricCard
          title="Customer Orders"
          value={metrics.totalOrders.toString()}
          subtitle={`${metrics.pendingOrders} pending • ${metrics.deliveredOrders} delivered`}
          icon={ShoppingCart}
          color="indigo"
        />
        <MetricCard
          title="Customers CRM"
          value={metrics.totalCustomers.toString()}
          subtitle={`${metrics.activeCustomers} active accounts`}
          icon={Users}
          color="emerald"
        />
        <MetricCard
          title="Franchises"
          value={metrics.totalFranchises.toString()}
          subtitle={`${metrics.pendingFranchises} pending approval`}
          icon={Building2}
          color="amber"
        />
        <MetricCard
          title="Total Order Value"
          value={`₹${parseFloat(metrics.totalRevenue || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`}
          subtitle="All recorded non-cancelled orders"
          icon={IndianRupee}
          color="emerald"
        />
        <MetricCard
          title="Stock Requests"
          value={metrics.stockRequestsTotal.toString()}
          subtitle={`${metrics.stockRequestsPending} awaiting fulfillment`}
          icon={Truck}
          color="amber"
        />
        <MetricCard
          title="Hot Leads & Follow-ups"
          value={`${metrics.hotLeads} / ${metrics.followupsToday}`}
          subtitle={`${metrics.followupsToday} follow-ups scheduled today`}
          icon={Flame}
          color="rose"
        />
        <MetricCard
          title="Confirmed Dealers"
          value={metrics.confirmedDealers.toString()}
          subtitle="Lead pipeline conversions"
          icon={Award}
          color="sky"
        />
      </div>

      {/* Lead Pipeline Overview Strip */}
      {Object.keys(pipeline).length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Lead & Expansion Pipeline Overview</h2>
              <p className="text-xs text-slate-500">Live stage counts from PostgreSQL/Django CRM</p>
            </div>
            <Link to="/leads" className="text-xs font-semibold text-sky-600 hover:underline">
              Open Leads CRM →
            </Link>
          </div>
          <div className="flex flex-wrap gap-2">
            {Object.entries(pipeline).map(([stage, count]) => (
              <div
                key={stage}
                className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs"
              >
                <span className="font-medium capitalize text-slate-600">{stage.replace(/_/g, ' ')}</span>
                <span className="rounded-md bg-white px-2 py-0.5 font-bold text-slate-900 border border-slate-200">
                  {count}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Grid: Orders & Stock Alerts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Recent Live Orders Table */}
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">Recent Live Orders</h2>
              <p className="text-xs text-slate-500">Real-time order intake across Customer & Franchise apps</p>
            </div>
            <Link to="/orders" className="text-xs font-semibold text-sky-600 hover:underline">
              Manage Orders →
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 text-slate-500 font-semibold uppercase">
                <tr>
                  <th className="pb-3">Order ID</th>
                  <th className="pb-3">Customer / Dealer</th>
                  <th className="pb-3">Amount</th>
                  <th className="pb-3">Status</th>
                  <th className="pb-3">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentOrders.length === 0 ? (
                  <tr>
                    <td colSpan="5" className="py-8 text-center text-slate-400">
                      No recent orders found.
                    </td>
                  </tr>
                ) : (
                  recentOrders.map((ord) => (
                    <tr key={ord.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 font-semibold text-sky-600">
                        {ord.order_code || `#${ord.id}`}
                      </td>
                      <td className="py-3 font-medium text-slate-800">
                        {ord.customer_name || ord.user_name || ord.dealer_name || `User #${ord.user || ord.id}`}
                      </td>
                      <td className="py-3 font-semibold text-slate-900">
                        ₹{parseFloat(ord.grand_total ?? ord.total_amount ?? ord.amount ?? 0).toLocaleString('en-IN')}
                      </td>
                      <td className="py-3">
                        <StatusBadge status={ord.status || ord.order_status || 'PENDING'} />
                      </td>
                      <td className="py-3 text-slate-500">
                        {ord.created_at ? new Date(ord.created_at).toLocaleDateString() : 'Today'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Low Stock Alert Card */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">Inventory Warnings</h2>
                <p className="text-xs text-slate-500">Threshold breach alert panel</p>
              </div>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600 border border-amber-200">
                <AlertTriangle className="h-4 w-4" />
              </div>
            </div>

            {lowStockProducts.length === 0 ? (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-center text-xs text-emerald-700 font-medium">
                All plant SKUs & raw materials are above safety threshold!
              </div>
            ) : (
              <div className="space-y-3">
                {lowStockProducts.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between rounded-xl border border-amber-100 bg-amber-50/50 p-3"
                  >
                    <div className="min-w-0 pr-2">
                      <p className="truncate text-xs font-semibold text-slate-800">{item.name}</p>
                      <p className="text-[11px] text-slate-500">{item.sku} • Min: {item.minimum}</p>
                    </div>
                    <span className="shrink-0 rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-bold text-rose-700">
                      {item.current_stock} left
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mt-6 border-t border-slate-100 pt-4 text-xs text-slate-500 flex items-center justify-between">
            <span>Alerts active: {metrics.lowStockCount}</span>
            <Link to="/plant-stock" className="font-semibold text-sky-600 hover:text-sky-700 flex items-center space-x-1">
              <Truck className="h-3.5 w-3.5" />
              <span>View Plant Stock →</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
