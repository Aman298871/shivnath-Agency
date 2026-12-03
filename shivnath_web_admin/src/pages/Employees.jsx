import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  UserPlus,
  Search,
  UserX,
  UserCheck,
  RefreshCw,
  AlertCircle,
  KeyRound,
  Sliders,
} from 'lucide-react';
import Modal from '../components/common/Modal';
import apiClient from '../api/client';
import { useAuth } from '../context/AuthContext';
import StatusBadge from '../components/common/StatusBadge';

const AVAILABLE_PERMISSIONS = [
  { id: 'orders:view', label: 'View Orders' },
  { id: 'orders:edit', label: 'Dispatch & Update Orders' },
  { id: 'customers:view', label: 'View Customers' },
  { id: 'customers:create', label: 'Create Leads & CRM' },
  { id: 'customers:edit', label: 'Edit Leads & CRM' },
  { id: 'dealers:view', label: 'View Franchises' },
  { id: 'dealers:create', label: 'Create Franchises' },
  { id: 'dealers:edit', label: 'Approve & Edit Franchises' },
  { id: 'products:view', label: 'View Catalog' },
  { id: 'products:create', label: 'Add Products' },
  { id: 'products:edit', label: 'Edit Products & Pricing' },
  { id: 'inventory:view', label: 'View Plant Stock' },
  { id: 'inventory:edit', label: 'Production & Dispatch' },
  { id: 'moq:view', label: 'View MOQ & Delivery' },
  { id: 'moq:edit', label: 'Edit MOQ & Delivery' },
  { id: 'billing:view', label: 'View Invoices' },
  { id: 'billing:create', label: 'Create Invoices' },
  { id: 'billing:edit', label: 'Verify Payments' },
  { id: 'reports:view', label: 'View P&L Reports' },
  { id: 'reports:export', label: 'Export CSV Reports' },
  { id: 'activity:view', label: 'View Audit Logs' },
];

export default function Employees() {
  const { user: currentUser } = useAuth();
  const [admins, setAdmins] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  // Add Employee Form State
  const [formData, setFormData] = useState({
    username: '',
    email: '',
    name: '',
    phone: '',
    password: '',
    confirm_password: '',
    role: 'admin',
    data_scope_type: 'ALL',
    admin_permissions: ['orders:view', 'orders:edit', 'inventory:view'],
  });
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Edit Permissions & Scope Modal
  const [editingAdmin, setEditingAdmin] = useState(null);
  const [editPerms, setEditPerms] = useState([]);
  const [editRole, setEditRole] = useState('admin');
  const [editScope, setEditScope] = useState('ALL');
  const [editActive, setEditActive] = useState(true);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Reset Password Modal
  const [resetAdmin, setResetAdmin] = useState(null);
  const [resetReason, setResetReason] = useState('');
  const [resetTempPwd, setResetTempPwd] = useState('');
  const [resetting, setResetting] = useState(false);

  const fetchAdmins = async () => {
    try {
      setIsLoading(true);
      const res = await apiClient.get('/api/accounts/super-admin/admins/');
      setAdmins(res.data?.admins || []);
    } catch (err) {
      console.warn('Employees fetch error:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchAdmins();
  }, []);

  const handleToggleCreatePerm = (permId) => {
    setFormData((prev) => {
      const current = new Set(prev.admin_permissions);
      if (current.has(permId)) current.delete(permId);
      else current.add(permId);
      return { ...prev, admin_permissions: Array.from(current) };
    });
  };

  const handleCreateAdmin = async (e) => {
    e.preventDefault();
    setFormError('');
    if (formData.password !== formData.confirm_password) {
      setFormError('Passwords do not match.');
      return;
    }
    setIsSubmitting(true);
    try {
      await apiClient.post('/api/accounts/super-admin/admins/', formData);
      setIsAddModalOpen(false);
      setFormData({
        username: '',
        email: '',
        name: '',
        phone: '',
        password: '',
        confirm_password: '',
        role: 'admin',
        data_scope_type: 'ALL',
        admin_permissions: ['orders:view', 'orders:edit', 'inventory:view'],
      });
      fetchAdmins();
    } catch (err) {
      setFormError(err.response?.data?.error || err.response?.data?.message || err.message || 'Failed to create employee account.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const openEditPermissions = (adm) => {
    setEditingAdmin(adm);
    setEditRole(adm.role || 'admin');
    setEditScope(adm.data_scope_type || 'ALL');
    setEditPerms(Array.isArray(adm.admin_permissions) ? [...adm.admin_permissions] : []);
    setEditActive(adm.is_active !== false);
  };

  const handleSavePermissions = async (e) => {
    e.preventDefault();
    if (!editingAdmin) return;
    setIsSavingEdit(true);
    try {
      await apiClient.patch(`/api/accounts/super-admin/admins/${editingAdmin.id}/`, {
        role: editRole,
        data_scope_type: editScope,
        admin_permissions: editPerms,
        is_active: editActive,
      });
      setEditingAdmin(null);
      fetchAdmins();
    } catch (err) {
      alert(err.response?.data?.error || err.response?.data?.message || err.message || 'Failed to update permissions.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleToggleActive = async (adm, targetActive) => {
    const label = targetActive ? 'reactivate' : 'deactivate';
    if (!window.confirm(`Are you sure you want to ${label} "${adm.name || adm.username}"?`)) return;
    try {
      if (targetActive) {
        await apiClient.patch(`/api/accounts/super-admin/admins/${adm.id}/`, { is_active: true });
      } else {
        await apiClient.delete(`/api/accounts/super-admin/admins/${adm.id}/`);
      }
      fetchAdmins();
    } catch (err) {
      alert(err.response?.data?.error || err.response?.data?.message || err.message || 'Status update failed.');
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (!resetAdmin) return;
    setResetting(true);
    try {
      const res = await apiClient.post(`/api/accounts/users/${resetAdmin.id}/reset-password/`, {
        verification_reason: resetReason.trim(),
      });
      setResetTempPwd(res.data?.temporary_password || 'Generated (check audit log)');
    } catch (err) {
      alert(err.response?.data?.message || err.response?.data?.errors?.verification_reason?.[0] || err.message);
    } finally {
      setResetting(false);
    }
  };

  const filtered = admins.filter((adm) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      (adm.name || '').toLowerCase().includes(q) ||
      (adm.email || '').toLowerCase().includes(q) ||
      (adm.username || '').toLowerCase().includes(q) ||
      (adm.role || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Admin & Staff Governance</h1>
          <p className="text-sm text-slate-500">Staff roles, server-side data scope, granular module permissions & password reset</p>
        </div>

        <div className="flex items-center space-x-2">
          <button
            onClick={fetchAdmins}
            className="inline-flex items-center space-x-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin text-sky-600' : 'text-slate-500'}`} />
            <span>Refresh</span>
          </button>

          <button
            onClick={() => setIsAddModalOpen(true)}
            className="inline-flex items-center space-x-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-sky-500 cursor-pointer"
          >
            <UserPlus className="h-4 w-4" />
            <span>Add Admin / Staff</span>
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="relative w-full">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search operational staff by name, role, or email..."
            className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Staff Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-100 text-slate-500 font-semibold uppercase">
              <tr>
                <th className="pb-3">Employee Name</th>
                <th className="pb-3">Email / Username</th>
                <th className="pb-3">Role & Scope</th>
                <th className="pb-3">Granular Permissions</th>
                <th className="pb-3">Status</th>
                <th className="pb-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan="6" className="py-12 text-center text-slate-400">No administrative employees found.</td>
                </tr>
              ) : (
                filtered.map((adm) => (
                  <tr key={adm.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 font-bold text-slate-900">{adm.name || adm.username}</td>
                    <td className="py-3.5 text-slate-600 font-mono">{adm.email}</td>
                    <td className="py-3.5">
                      <div className="font-semibold text-slate-800 capitalize">{adm.role?.replace(/_/g, ' ')}</div>
                      {adm.data_scope_type && (
                        <span className="text-[10px] text-indigo-600 font-semibold">Scope: {adm.data_scope_type}</span>
                      )}
                    </td>
                    <td className="py-3.5 text-slate-500">
                      <div className="flex flex-wrap gap-1 max-w-xs">
                        {(adm.admin_permissions || []).length === 0 ? (
                          <span className="text-slate-400">Default Role Access</span>
                        ) : (
                          adm.admin_permissions.slice(0, 3).map((p, idx) => (
                            <span key={idx} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono">
                              {p}
                            </span>
                          ))
                        )}
                        {(adm.admin_permissions || []).length > 3 && (
                          <span className="text-[10px] text-slate-400">+{adm.admin_permissions.length - 3} more</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5">
                      <StatusBadge status={adm.is_active ? 'ACTIVE' : 'INACTIVE'} />
                    </td>
                    <td className="py-3.5 text-right whitespace-nowrap space-x-1">
                      <button
                        onClick={() => openEditPermissions(adm)}
                        className="inline-flex items-center space-x-1 rounded-md bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-700 hover:bg-sky-100 cursor-pointer"
                      >
                        <Sliders className="h-3.5 w-3.5" />
                        <span>Permissions</span>
                      </button>
                      {adm.id !== currentUser?.id && (
                        <>
                          <button
                            onClick={() => {
                              setResetAdmin(adm);
                              setResetReason('');
                              setResetTempPwd('');
                            }}
                            className="inline-flex items-center space-x-1 rounded-md bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
                            title="Reset Password"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            <span>Reset Pass</span>
                          </button>
                          {adm.is_active ? (
                            <button
                              onClick={() => handleToggleActive(adm, false)}
                              className="inline-flex items-center space-x-1 rounded-md bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                            >
                              <UserX className="h-3.5 w-3.5" />
                            </button>
                          ) : (
                            <button
                              onClick={() => handleToggleActive(adm, true)}
                              className="inline-flex items-center space-x-1 rounded-md bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                            >
                              <UserCheck className="h-3.5 w-3.5" />
                              <span>Reactivate</span>
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ADD EMPLOYEE MODAL */}
      {isAddModalOpen && (
        <Modal isOpen={true} onClose={() => setIsAddModalOpen(false)} title="Create Operational Administrative Employee" maxWidth="max-w-2xl">
          <form onSubmit={handleCreateAdmin} className="space-y-4 text-xs">
            {formError && (
              <div className="flex items-center space-x-2 rounded-lg bg-rose-50 p-3 text-rose-700 border border-rose-200">
                <AlertCircle className="h-4 w-4" />
                <span>{formError}</span>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700">Full Name</label>
                <input required value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} placeholder="Ramesh Patel" className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700">Official Email</label>
                <input type="email" required value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })} placeholder="ramesh@waterwala.in" className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-700">Mobile Phone</label>
                <input value={formData.phone} onChange={(e) => setFormData({ ...formData, phone: e.target.value })} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700">Staff Role</label>
                <select value={formData.role} onChange={(e) => setFormData({ ...formData, role: e.target.value })} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 bg-white">
                  <option value="admin">Operational Admin</option>
                  <option value="sales_executive">Sales Executive</option>
                  <option value="stock_manager">Stock & Inventory Manager</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700">Server-Side Data Scope</label>
                <select value={formData.data_scope_type} onChange={(e) => setFormData({ ...formData, data_scope_type: e.target.value })} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 bg-white">
                  <option value="ALL">All Enterprise Data</option>
                  <option value="ASSIGNED_ONLY">Assigned Only</option>
                  <option value="TERRITORY">Territory Restricted</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700">Initial Password</label>
                <input type="password" required value={formData.password} onChange={(e) => setFormData({ ...formData, password: e.target.value })} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700">Confirm Password</label>
                <input type="password" required value={formData.confirm_password} onChange={(e) => setFormData({ ...formData, confirm_password: e.target.value })} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-2">Granular Module Permissions</label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 border border-slate-200 max-h-48 overflow-y-auto">
                {AVAILABLE_PERMISSIONS.map((perm) => (
                  <label key={perm.id} className="flex items-center space-x-2 text-[11px] text-slate-700 cursor-pointer">
                    <input type="checkbox" checked={formData.admin_permissions.includes(perm.id)} onChange={() => handleToggleCreatePerm(perm.id)} className="rounded border-slate-300 text-sky-600" />
                    <span>{perm.label}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="flex justify-end space-x-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setIsAddModalOpen(false)} className="rounded-lg border border-slate-200 px-3 py-2 font-semibold text-slate-600">Cancel</button>
              <button type="submit" disabled={isSubmitting} className="rounded-lg bg-sky-600 px-4 py-2 font-semibold text-white hover:bg-sky-500 disabled:opacity-50">
                {isSubmitting ? 'Creating...' : 'Create Employee'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* EDIT PERMISSIONS MODAL */}
      {editingAdmin && (
        <Modal isOpen={true} onClose={() => setEditingAdmin(null)} title={`Edit Role & Permissions — ${editingAdmin.name || editingAdmin.username}`} maxWidth="max-w-2xl">
          <form onSubmit={handleSavePermissions} className="space-y-4 text-xs">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Staff Role</label>
                <select value={editRole} onChange={(e) => setEditRole(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white">
                  <option value="admin">Operational Admin</option>
                  <option value="super_admin">Super Admin</option>
                  <option value="sales_executive">Sales Executive</option>
                  <option value="stock_manager">Stock & Inventory Manager</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Data Scope</label>
                <select value={editScope} onChange={(e) => setEditScope(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white">
                  <option value="ALL">All Enterprise Data</option>
                  <option value="ASSIGNED_ONLY">Assigned Only</option>
                  <option value="TERRITORY">Territory Restricted</option>
                </select>
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex items-center space-x-2 font-semibold text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={editActive} onChange={(e) => setEditActive(e.target.checked)} className="rounded text-sky-600" />
                  <span>Account Active</span>
                </label>
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-2">Module Privileges</label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 border border-slate-200 max-h-56 overflow-y-auto">
                {AVAILABLE_PERMISSIONS.map((perm) => (
                  <label key={perm.id} className="flex items-center space-x-2 text-[11px] text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editPerms.includes(perm.id)}
                      onChange={() => {
                        setEditPerms((prev) =>
                          prev.includes(perm.id) ? prev.filter((x) => x !== perm.id) : [...prev, perm.id]
                        );
                      }}
                      className="rounded border-slate-300 text-sky-600"
                    />
                    <span>{perm.label}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setEditingAdmin(null)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600">Cancel</button>
              <button type="submit" disabled={isSavingEdit} className="rounded-lg bg-sky-600 px-4 py-2 font-bold text-white hover:bg-sky-700 disabled:opacity-50">
                {isSavingEdit ? 'Saving...' : 'Save Permissions'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ADMIN PASSWORD RESET MODAL */}
      {resetAdmin && (
        <Modal isOpen={true} onClose={() => setResetAdmin(null)} title={`Reset Password — ${resetAdmin.name || resetAdmin.username}`}>
          {resetTempPwd ? (
            <div className="space-y-4 text-xs">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4">
                <p className="font-bold text-emerald-900">Temporary Password Issued</p>
                <div className="mt-3 rounded-lg bg-white border border-emerald-200 p-3 font-mono text-base font-bold text-center text-slate-900 select-all">
                  {resetTempPwd}
                </div>
              </div>
              <button onClick={() => setResetAdmin(null)} className="w-full rounded-lg bg-slate-900 py-2 font-bold text-white">Done</button>
            </div>
          ) : (
            <form onSubmit={handleResetPassword} className="space-y-3 text-xs">
              <p className="text-slate-600">Provide audit verification reason (min 5 chars):</p>
              <textarea required minLength={5} rows={3} value={resetReason} onChange={(e) => setResetReason(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setResetAdmin(null)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600">Cancel</button>
                <button type="submit" disabled={resetting} className="rounded-lg bg-amber-600 px-4 py-2 font-bold text-white">
                  {resetting ? 'Resetting...' : 'Reset Password'}
                </button>
              </div>
            </form>
          )}
        </Modal>
      )}
    </div>
  );
}
