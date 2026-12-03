import React, { useState, useEffect, useCallback } from 'react';
import { Users, Search, RefreshCw, ShoppingBag, Store, Shield } from 'lucide-react';
import apiClient from '../api/client';
import StatusBadge from '../components/common/StatusBadge';
import MetricCard from '../components/common/MetricCard';

export default function UserDirectory() {
  const [users, setUsers] = useState([]);
  const [roleFilter, setRoleFilter] = useState('ALL'); // ALL | customer | franchise
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);

  const fetchUsers = useCallback(async () => {
    try {
      setIsLoading(true);
      const params = {};
      if (roleFilter !== 'ALL') params.role = roleFilter;
      if (search.trim()) params.search = search.trim();
      const res = await apiClient.get('/api/accounts/users/', { params });
      setUsers(res.data?.users || res.data?.results || (Array.isArray(res.data) ? res.data : []));
    } catch (err) {
      console.warn('User directory fetch error:', err);
    } finally {
      setIsLoading(false);
    }
  }, [roleFilter, search]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const customersCount = users.filter((u) => (u.role || '').toLowerCase() === 'customer').length;
  const franchisesCount = users.filter((u) => (u.role || '').toLowerCase() === 'franchise').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">User Directory</h1>
          <p className="text-sm text-slate-500">Unified registry across Retail Customers, Franchise Partners & Stock Managers</p>
        </div>
        <button onClick={fetchUsers} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
          <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin text-sky-600' : 'text-slate-500'}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MetricCard title="Directory Total" value={String(users.length)} subtitle="Loaded accounts" icon={Users} color="sky" />
        <MetricCard title="Customers" value={String(customersCount)} subtitle="Retail buyers" icon={ShoppingBag} color="emerald" />
        <MetricCard title="Franchise Dealers" value={String(franchisesCount)} subtitle="B2B territories" icon={Store} color="indigo" />
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by user ID, name, mobile phone, email, or city..."
            className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-xs"
          />
        </div>
        <div className="flex gap-1.5">
          {[
            ['ALL', 'All Users'],
            ['customer', 'Customers'],
            ['franchise', 'Franchises'],
          ].map(([id, label]) => (
            <button key={id} onClick={() => setRoleFilter(id)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${roleFilter === id ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-600'}`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-100 text-slate-500 uppercase font-semibold">
            <tr>
              <th className="pb-3">User Code & Name</th>
              <th className="pb-3">Role</th>
              <th className="pb-3">Contact</th>
              <th className="pb-3">Orders</th>
              <th className="pb-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {users.length === 0 ? (
              <tr><td colSpan="5" className="py-12 text-center text-slate-400">No users matched your filter.</td></tr>
            ) : (
              users.map((u) => {
                const role = (u.role || 'customer').toLowerCase();
                const code = role === 'franchise' ? `FRAN-${u.id}` : `CUST-${u.id}`;
                return (
                  <tr key={u.id} className="hover:bg-slate-50/80">
                    <td className="py-3.5">
                      <div className="font-bold text-slate-900">{u.name || u.business_name || u.username}</div>
                      <div className="text-[10px] font-mono text-slate-400">{code} • {u.city || 'No city'}</div>
                    </td>
                    <td className="py-3.5 uppercase font-bold text-indigo-700 text-[11px]">{role.replace(/_/g, ' ')}</td>
                    <td className="py-3.5">
                      <div className="font-mono text-slate-700">{u.phone || '—'}</div>
                      <div className="text-[11px] text-slate-400">{u.email || '—'}</div>
                    </td>
                    <td className="py-3.5 font-semibold text-slate-900">{u.orders_count ?? u.order_count ?? 0}</td>
                    <td className="py-3.5"><StatusBadge status={u.status || (u.is_active === false ? 'INACTIVE' : 'ACTIVE')} /></td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
