import React, { useState, useEffect, useCallback } from 'react';
import {
  BarChart3,
  Download,
  DollarSign,
  Package,
  TrendingUp,
  RefreshCw,
  IndianRupee,
  Wallet,
  Building2,
  ShoppingCart,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import apiClient from '../api/client';
import MetricCard from '../components/common/MetricCard';
import StatusBadge from '../components/common/StatusBadge';

const PERIODS = [
  { id: 'today', label: 'Today' },
  { id: 'this_week', label: 'This Week' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'last_3_months', label: 'Last 3 Months' },
  { id: 'this_year', label: 'This Year' },
  { id: 'all', label: 'All Time' },
];

export default function Reports() {
  const [period, setPeriod] = useState('this_month');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [reportData, setReportData] = useState(null);
  const [dailyRegister, setDailyRegister] = useState({ closing_summary: {}, entries: [] });
  const [activityTab, setActivityTab] = useState('orders'); // orders | stock_requests | customer_wise | custom_packages | pending | register
  const [isLoading, setIsLoading] = useState(true);

  const fetchReports = useCallback(async () => {
    try {
      setIsLoading(true);
      const params = { period };
      if (period === 'custom' && customStartDate && customEndDate) {
        params.start_date = customStartDate;
        params.end_date = customEndDate;
      }
      const [res, regRes] = await Promise.all([
        apiClient.get('/api/inventory/daily-reports/', { params }),
        apiClient.get('/api/inventory/daily-register/', { params }).catch(() => ({ data: { closing_summary: {}, entries: [] } })),
      ]);
      setReportData(res.data || null);
      setDailyRegister(regRes.data || { closing_summary: {}, entries: [] });
    } catch (err) {
      console.warn('Daily business report fetch error:', err);
    } finally {
      setIsLoading(false);
    }
  }, [period, customStartDate, customEndDate]);

  useEffect(() => {
    fetchReports();
  }, [fetchReports]);

  const handleExportCSV = async () => {
    try {
      try {
        const response = await apiClient.get('/api/reports/export/orders/', { responseType: 'blob' });
        const url = URL.createObjectURL(new Blob([response.data], { type: 'text/csv;charset=utf-8;' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = `shivnath_business_report_${period}_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return;
      } catch {
        // fallback client CSV from customer_orders & summary
      }
      const orders = reportData?.customer_orders || [];
      const headers = ['Order Code', 'Customer', 'Items', 'Amount (INR)', 'Status', 'Source', 'Franchise', 'Date'];
      const rows = orders.map((o) => [
        o.order_code,
        `"${o.customer || ''}"`,
        o.items_count || 0,
        o.amount || 0,
        o.status || '',
        o.order_source || '',
        `"${o.serving_franchise || ''}"`,
        `"${o.created_at || ''}"`,
      ]);
      const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
      const link = document.createElement('a');
      link.href = encodeURI(csvContent);
      link.download = `shivnath_pnl_${period}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      alert('Failed to generate CSV report.');
    }
  };

  const summary = reportData?.summary || {};
  const paymentReport = reportData?.payment_report || {};
  const salesReport = reportData?.sales_report || {};
  const monthlySales = reportData?.monthly_sales || reportData?.sales_report?.monthly_sales || [];
  const customerOrders = reportData?.customer_orders || reportData?.customer_activity || [];
  const franchiseActivity = reportData?.franchise_activity || [];
  const customerWiseSales = reportData?.customer_wise_sales || [];
  const customPackageSales = reportData?.custom_package_sales || [];
  const pendingOrders = reportData?.pending_orders || [];
  const productWise = salesReport.product_wise || [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Daily P&L & Enterprise Reports</h1>
          <p className="text-sm text-slate-500">
            Delivered revenue recognition, COGS, net profit, YTD chart & activity breakup
          </p>
        </div>

        <div className="flex items-center space-x-2">
          <button
            onClick={handleExportCSV}
            className="inline-flex items-center space-x-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500 cursor-pointer"
          >
            <Download className="h-4 w-4" />
            <span>Export CSV</span>
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center space-x-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 cursor-pointer print:hidden"
          >
            <span>Print / PDF</span>
          </button>
          <button
            onClick={fetchReports}
            className="inline-flex items-center space-x-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin text-sky-600' : 'text-slate-500'}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Period Filter Strip */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
          Window {reportData?.start_date ? `(${reportData.start_date} → ${reportData.end_date})` : ''}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {PERIODS.map((p) => (
            <button
              key={p.id}
              onClick={() => setPeriod(p.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                period === p.id ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {p.label}
            </button>
          ))}
          <button
            onClick={() => setPeriod('custom')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              period === 'custom' ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            Custom Range
          </button>
          {period === 'custom' && (
            <div className="flex flex-wrap items-center gap-1.5 ml-1">
              <input type="date" value={customStartDate} onChange={(e) => setCustomStartDate(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1 text-xs" />
              <span className="text-xs text-slate-400">to</span>
              <input type="date" value={customEndDate} onChange={(e) => setCustomEndDate(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1 text-xs" />
            </div>
          )}
        </div>
      </div>

      {/* P&L KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          title="Gross Revenue (Delivered)"
          value={`₹${Number(summary.gross_revenue ?? summary.total_revenue ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`}
          subtitle={`Booking value: ₹${Number(summary.total_booking_value || 0).toLocaleString('en-IN')}`}
          icon={IndianRupee}
          color="sky"
        />
        <MetricCard
          title="COGS & Expenses"
          value={`₹${(Number(summary.cogs || 0) + Number(summary.expenses || 0)).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`}
          subtitle={`COGS ₹${Number(summary.cogs || 0).toLocaleString('en-IN')} • Exp ₹${Number(summary.expenses || 0).toLocaleString('en-IN')}`}
          icon={TrendingUp}
          color="amber"
        />
        <MetricCard
          title="Net Profit"
          value={`₹${Number(summary.net_profit ?? summary.gross_profit ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`}
          subtitle={`Gross profit: ₹${Number(summary.gross_profit || 0).toLocaleString('en-IN')}`}
          icon={BarChart3}
          color="emerald"
        />
        <MetricCard
          title="Collected vs Outstanding"
          value={`₹${Number(paymentReport.total_collected ?? summary.collected_amount ?? 0).toLocaleString('en-IN')}`}
          subtitle={`Pending due: ₹${Number(paymentReport.outstanding ?? summary.pending_amount ?? 0).toLocaleString('en-IN')}`}
          icon={Wallet}
          color="indigo"
        />
      </div>

      {/* YTD Monthly Sales Chart & Product Margin Table */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">Year-to-Date Monthly Sales</h2>
              <p className="text-xs text-slate-500">Delivered revenue & dealer wholesale billing across months</p>
            </div>
          </div>
          {monthlySales.length === 0 ? (
            <div className="h-56 flex items-center justify-center rounded-xl bg-slate-50 text-xs text-slate-400">
              Monthly sales chart populates as delivered orders & dealer invoices are recorded.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlySales}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(val) => [`₹${Number(val).toLocaleString('en-IN')}`, 'Revenue']} />
                  <Bar dataKey="amount" fill="#0284c7" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-base font-bold text-slate-900 mb-3">Product Profitability</h2>
          {productWise.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">No delivered SKU sales in selected window.</p>
          ) : (
            <div className="space-y-2.5 max-h-64 overflow-y-auto">
              {productWise.map((p, idx) => (
                <div key={p.sku || idx} className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs">
                  <div className="flex justify-between font-bold text-slate-900">
                    <span>{p.name}</span>
                    <span>₹{Number(p.revenue || 0).toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-500 mt-1">
                    <span>Qty: {p.quantity} • Margin: {p.margin_pct}%</span>
                    <span className="text-emerald-700 font-semibold">+₹{Number(p.gross_profit || 0).toLocaleString('en-IN')}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Activity Breakup & Details (Customer Orders vs Franchise Stock Req) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 mb-4">
          <h2 className="text-base font-bold text-slate-900">Activity Breakup & Details</h2>
          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => setActivityTab('orders')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                activityTab === 'orders' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
              }`}
            >
              <ShoppingCart className="h-3.5 w-3.5" />
              <span>Customer Orders ({customerOrders.length})</span>
            </button>
            <button
              onClick={() => setActivityTab('stock_requests')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                activityTab === 'stock_requests' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
              }`}
            >
              <Building2 className="h-3.5 w-3.5" />
              <span>Franchise Stock Req ({franchiseActivity.length})</span>
            </button>
            <button
              onClick={() => setActivityTab('customer_wise')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                activityTab === 'customer_wise' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
              }`}
            >
              <span>Customer-Wise Sales ({customerWiseSales.length})</span>
            </button>
            <button
              onClick={() => setActivityTab('custom_packages')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                activityTab === 'custom_packages' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'
              }`}
            >
              <span>Custom Packages ({customPackageSales.length})</span>
            </button>
            <button
              onClick={() => setActivityTab('pending')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                activityTab === 'pending' ? 'bg-amber-600 text-white' : 'bg-slate-100 text-slate-600'
              }`}
            >
              <span>Pending Orders ({pendingOrders.length})</span>
            </button>
            <button
              onClick={() => setActivityTab('register')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                activityTab === 'register' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'
              }`}
            >
              <span>Daily Business Register ({(dailyRegister.entries || []).length})</span>
            </button>
          </div>
        </div>

        {activityTab === 'orders' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 text-slate-500 font-semibold uppercase">
                <tr>
                  <th className="pb-2.5">Order</th>
                  <th className="pb-2.5">Customer</th>
                  <th className="pb-2.5">Fulfilled By</th>
                  <th className="pb-2.5">Amount</th>
                  <th className="pb-2.5">Status</th>
                  <th className="pb-2.5">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customerOrders.length === 0 ? (
                  <tr><td colSpan="6" className="py-8 text-center text-slate-400">No customer orders in selected period.</td></tr>
                ) : (
                  customerOrders.map((o) => (
                    <tr key={o.id}>
                      <td className="py-2.5 font-mono font-bold text-sky-600">{o.order_code || `#${o.id}`}</td>
                      <td className="py-2.5 font-semibold text-slate-800">{o.customer}</td>
                      <td className="py-2.5 text-slate-600">{o.serving_franchise}</td>
                      <td className="py-2.5 font-bold">₹{Number(o.amount || 0).toLocaleString('en-IN')}</td>
                      <td className="py-2.5"><StatusBadge status={o.status} /></td>
                      <td className="py-2.5 text-slate-500">{o.created_at}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : activityTab === 'stock_requests' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 text-slate-500 font-semibold uppercase">
                <tr>
                  <th className="pb-2.5">Request #</th>
                  <th className="pb-2.5">Franchise</th>
                  <th className="pb-2.5">Product</th>
                  <th className="pb-2.5">Req / Dispatched</th>
                  <th className="pb-2.5">Status</th>
                  <th className="pb-2.5">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {franchiseActivity.length === 0 ? (
                  <tr><td colSpan="6" className="py-8 text-center text-slate-400">No franchise stock requests in selected period.</td></tr>
                ) : (
                  franchiseActivity.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 font-mono font-bold text-sky-600">{r.request_number}</td>
                      <td className="py-2.5 font-semibold text-slate-800">{r.franchise_name}</td>
                      <td className="py-2.5">{r.product_name}</td>
                      <td className="py-2.5 font-bold">{r.requested_quantity} / {r.dispatched_quantity}</td>
                      <td className="py-2.5"><StatusBadge status={r.status} /></td>
                      <td className="py-2.5 text-slate-500">{r.created_at}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : activityTab === 'customer_wise' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 text-slate-500 font-semibold uppercase">
                <tr>
                  <th className="pb-2.5">Customer</th>
                  <th className="pb-2.5">Orders</th>
                  <th className="pb-2.5">Qty</th>
                  <th className="pb-2.5">Total Sales</th>
                  <th className="pb-2.5">Collected</th>
                  <th className="pb-2.5">Outstanding</th>
                  <th className="pb-2.5">Est. Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customerWiseSales.length === 0 ? (
                  <tr><td colSpan="7" className="py-8 text-center text-slate-400">No customer sales in selected period.</td></tr>
                ) : (
                  customerWiseSales.map((c, idx) => (
                    <tr key={idx}>
                      <td className="py-2.5 font-semibold text-slate-800">{c.customer_name}</td>
                      <td className="py-2.5">{c.orders_count}</td>
                      <td className="py-2.5">{c.quantity}</td>
                      <td className="py-2.5 font-bold">₹{Number(c.total_amount || 0).toLocaleString('en-IN')}</td>
                      <td className="py-2.5 text-emerald-700 font-semibold">₹{Number(c.collected_amount || 0).toLocaleString('en-IN')}</td>
                      <td className="py-2.5 text-amber-700">₹{Number(c.outstanding_amount || 0).toLocaleString('en-IN')}</td>
                      <td className="py-2.5 font-bold text-indigo-700">₹{Number(c.profit || 0).toLocaleString('en-IN')}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : activityTab === 'custom_packages' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 text-slate-500 font-semibold uppercase">
                <tr>
                  <th className="pb-2.5">Batch</th>
                  <th className="pb-2.5">Package / Client</th>
                  <th className="pb-2.5">Units</th>
                  <th className="pb-2.5">Prod Cost</th>
                  <th className="pb-2.5">Order Value</th>
                  <th className="pb-2.5">Advance / Due</th>
                  <th className="pb-2.5">Expected vs Actual Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customPackageSales.length === 0 ? (
                  <tr><td colSpan="7" className="py-8 text-center text-slate-400">No custom packages produced in selected period.</td></tr>
                ) : (
                  customPackageSales.map((cb) => (
                    <tr key={cb.id}>
                      <td className="py-2.5 font-mono font-bold text-indigo-700">{cb.batch_code}</td>
                      <td className="py-2.5">
                        <div className="font-semibold text-slate-800">{cb.package_name}</div>
                        <div className="text-[10px] text-slate-500">{cb.client_name}</div>
                      </td>
                      <td className="py-2.5">{cb.quantity_produced}</td>
                      <td className="py-2.5">₹{Number(cb.total_production_cost || 0).toLocaleString('en-IN')}</td>
                      <td className="py-2.5 font-bold">₹{Number(cb.final_order_amount || 0).toLocaleString('en-IN')}</td>
                      <td className="py-2.5">
                        <span className="text-emerald-700 font-semibold">₹{Number(cb.amount_received || 0).toLocaleString('en-IN')}</span>
                        {' / '}
                        <span className="text-amber-700">₹{Number(cb.balance_due || 0).toLocaleString('en-IN')}</span>
                      </td>
                      <td className="py-2.5 font-bold">
                        <span className="text-sky-700">₹{Number(cb.expected_profit || 0).toLocaleString('en-IN')}</span>
                        {' / '}
                        <span className="text-emerald-700">₹{Number(cb.actual_profit || 0).toLocaleString('en-IN')}</span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : activityTab === 'register' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <span className="text-[10px] uppercase text-slate-500 font-bold block">Stock In / Dispatched</span>
                <strong className="text-slate-900">{dailyRegister.closing_summary?.stock_in_units ?? 0} / {dailyRegister.closing_summary?.dispatched_units ?? 0} units</strong>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <span className="text-[10px] uppercase text-slate-500 font-bold block">Peti Produced (Std / Custom)</span>
                <strong className="text-indigo-700">{dailyRegister.closing_summary?.standard_peti_produced ?? 0} / {dailyRegister.closing_summary?.custom_peti_produced ?? 0} Peti</strong>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <span className="text-[10px] uppercase text-slate-500 font-bold block">Payments / Expenses</span>
                <strong className="text-emerald-700">₹{Number(dailyRegister.closing_summary?.payments_received ?? 0).toLocaleString('en-IN')} / ₹{Number(dailyRegister.closing_summary?.expenses_total ?? 0).toLocaleString('en-IN')}</strong>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <span className="text-[10px] uppercase text-slate-500 font-bold block">Fulfilled Sales / Net Profit</span>
                <strong className="text-sky-700">₹{Number(dailyRegister.closing_summary?.sales_fulfilled ?? 0).toLocaleString('en-IN')} / ₹{Number(dailyRegister.closing_summary?.net_profit ?? 0).toLocaleString('en-IN')}</strong>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 text-slate-500 font-semibold uppercase">
                  <tr>
                    <th className="pb-2.5">Tx ID</th>
                    <th className="pb-2.5">Date &amp; Time</th>
                    <th className="pb-2.5">Type</th>
                    <th className="pb-2.5">Item / Details</th>
                    <th className="pb-2.5">Qty</th>
                    <th className="pb-2.5">Amount</th>
                    <th className="pb-2.5">By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(dailyRegister.entries || []).length === 0 ? (
                    <tr><td colSpan="7" className="py-8 text-center text-slate-400">No register transactions in selected window.</td></tr>
                  ) : (
                    (dailyRegister.entries || []).map((e, i) => (
                      <tr key={i} className="hover:bg-slate-50">
                        <td className="py-2 font-mono font-bold text-slate-800">{e.tx_id}</td>
                        <td className="py-2 text-slate-500">{e.date} {e.time}</td>
                        <td className="py-2 font-semibold text-indigo-700">{e.tx_type}</td>
                        <td className="py-2">
                          <div className="font-semibold text-slate-800">{e.item}</div>
                          {e.notes && <div className="text-[10px] text-slate-500">{e.notes}</div>}
                        </td>
                        <td className="py-2 font-bold">{e.quantity} {e.unit}</td>
                        <td className="py-2 font-bold">₹{Number(e.amount || 0).toLocaleString('en-IN')}</td>
                        <td className="py-2 text-slate-500">{e.actor}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 text-slate-500 font-semibold uppercase">
                <tr>
                  <th className="pb-2.5">Order #</th>
                  <th className="pb-2.5">Customer</th>
                  <th className="pb-2.5">Qty</th>
                  <th className="pb-2.5">Amount</th>
                  <th className="pb-2.5">Status</th>
                  <th className="pb-2.5">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pendingOrders.length === 0 ? (
                  <tr><td colSpan="6" className="py-8 text-center text-slate-400">No pending orders in selected period.</td></tr>
                ) : (
                  pendingOrders.map((o) => (
                    <tr key={o.id}>
                      <td className="py-2.5 font-mono font-bold text-amber-700">{o.order_code || `#${o.id}`}</td>
                      <td className="py-2.5 font-semibold text-slate-800">{o.customer}</td>
                      <td className="py-2.5">{o.quantity}</td>
                      <td className="py-2.5 font-bold">₹{Number(o.amount || 0).toLocaleString('en-IN')}</td>
                      <td className="py-2.5"><StatusBadge status={o.status} /></td>
                      <td className="py-2.5 text-slate-500">{o.created_at}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
