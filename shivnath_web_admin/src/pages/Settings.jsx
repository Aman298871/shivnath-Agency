import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, Users, Shield, Bell, Settings as SettingsIcon, Save, RefreshCw, Database } from 'lucide-react';
import apiClient from '../api/client';
import { invalidateGstConfigCache } from '../utils/gstConfig';

export default function Settings() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('business'); // business | roles | notifications | system
  const [profile, setProfile] = useState({
    legal_name: '',
    trade_name: '',
    gstin: '',
    pan: '',
    registered_address: '',
    state_name: 'Chhattisgarh',
    state_code: '22',
    invoice_prefix: 'SHV/2026/',
    default_gst_rate: '18.00',
    gst_enabled: true,
    gst_effective_date: new Date().toISOString().slice(0, 10),
    is_price_inclusive_gst: true,
    is_delivery_taxable: false,
    round_off_enabled: false,
    bank_name: '',
    bank_account_number: '',
    bank_ifsc_code: '',
    upi_id: '',
    phone: '',
    email: '',
  });
  const [gstChangeReason, setGstChangeReason] = useState('');
  const [gstAuditLogs, setGstAuditLogs] = useState([]);
  const [notifPrefs, setNotifPrefs] = useState({
    franchise_applications: true,
    stock_requests: true,
    order_updates: true,
    low_stock_alerts: true,
    payment_verification: true,
  });
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [backingUp, setBackingUp] = useState(false);

  const loadSettings = useCallback(async () => {
    try {
      const res = await apiClient.get('/api/billing/company-profile/');
      const data = res.data?.profile || res.data?.company_profile || res.data || {};
      setProfile((prev) => ({
        ...prev,
        ...data,
        gst_enabled: data.gst_enabled !== undefined ? Boolean(data.gst_enabled) : prev.gst_enabled,
        round_off_enabled: data.round_off_enabled !== undefined ? Boolean(data.round_off_enabled) : prev.round_off_enabled,
        gst_effective_date: data.gst_effective_date || prev.gst_effective_date,
        default_gst_rate: String(data.default_gst_rate ?? prev.default_gst_rate),
      }));
      if (Array.isArray(data.gst_audit_logs || res.data?.gst_audit_logs)) {
        setGstAuditLogs(data.gst_audit_logs || res.data?.gst_audit_logs || []);
      }
    } catch (err) {
      console.warn('Company profile load error:', err);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg('');
    try {
      const rateNum = parseFloat(profile.default_gst_rate || 0);
      const res = await apiClient.put('/api/billing/company-profile/', {
        ...profile,
        default_gst_rate: rateNum,
        cgst_rate: Math.round((rateNum / 2) * 100) / 100,
        sgst_rate: Math.round((rateNum / 2) * 100) / 100,
        igst_rate: rateNum,
        gst_change_reason: gstChangeReason.trim() || undefined,
      });
      invalidateGstConfigCache();
      setGstChangeReason('');
      if (Array.isArray(res.data?.gst_audit_logs)) {
        setGstAuditLogs(res.data.gst_audit_logs);
      }
      setSavedMsg('Company billing & centralized GST configuration saved and applied globally.');
    } catch (err) {
      alert(err.response?.data?.error || err.response?.data?.message || err.message || 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const triggerBackup = async () => {
    setBackingUp(true);
    try {
      const res = await apiClient.post('/api/accounts/backup/', {});
      setSavedMsg(res.data?.message || 'Database snapshot backup completed.');
    } catch (err) {
      alert(err.response?.data?.message || err.message || 'Backup trigger failed');
    } finally {
      setBackingUp(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Enterprise System Settings</h1>
          <p className="text-sm text-slate-500">Company billing identity, GST tax behavior, role governance & operational shortcuts</p>
        </div>
        <button onClick={triggerBackup} disabled={backingUp} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
          <Database className="h-4 w-4 text-sky-600" />
          <span>{backingUp ? 'Backing up...' : 'Trigger DB Backup'}</span>
        </button>
      </div>

      {savedMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
          {savedMsg}
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          { id: 'business', label: 'Business Profile', icon: Building2 },
          { id: 'system', label: 'GST & System Rules', icon: SettingsIcon },
          { id: 'roles', label: 'Roles & Permissions', icon: Shield },
          { id: 'notifications', label: 'Notification Alerts', icon: Bell },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold cursor-pointer ${
                activeTab === t.id ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'business' && (
        <form onSubmit={handleSaveProfile} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Trade Name</label>
              <input value={profile.trade_name} onChange={(e) => setProfile({ ...profile, trade_name: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Legal Registered Name</label>
              <input value={profile.legal_name} onChange={(e) => setProfile({ ...profile, legal_name: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Company GSTIN</label>
              <input value={profile.gstin} onChange={(e) => setProfile({ ...profile, gstin: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">PAN Number</label>
              <input value={profile.pan} onChange={(e) => setProfile({ ...profile, pan: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Support Phone</label>
              <input value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Official Email</label>
              <input value={profile.email} onChange={(e) => setProfile({ ...profile, email: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Registered Address</label>
            <textarea rows={2} value={profile.registered_address} onChange={(e) => setProfile({ ...profile, registered_address: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Bank Name</label>
              <input value={profile.bank_name} onChange={(e) => setProfile({ ...profile, bank_name: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">IFSC Code</label>
              <input value={profile.bank_ifsc_code} onChange={(e) => setProfile({ ...profile, bank_ifsc_code: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">UPI ID</label>
              <input value={profile.upi_id} onChange={(e) => setProfile({ ...profile, upi_id: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono" />
            </div>
          </div>
          <div className="flex justify-end pt-2">
            <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-5 py-2.5 font-bold text-white hover:bg-sky-700 cursor-pointer disabled:opacity-50">
              <Save className="h-4 w-4" />
              <span>{saving ? 'Saving...' : 'Save Business Profile'}</span>
            </button>
          </div>
        </form>
      )}

      {activeTab === 'system' && (
        <div className="space-y-6 text-xs">
          <form onSubmit={handleSaveProfile} className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Centralized Global GST Configuration</h3>
                <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${profile.gst_enabled ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                  {profile.gst_enabled ? `ACTIVE (${profile.default_gst_rate || 0}%)` : 'GST DISABLED (0%)'}
                </span>
              </div>

              <label className="flex items-center justify-between rounded-xl border border-slate-200 p-3 cursor-pointer bg-slate-50/50">
                <div>
                  <span className="font-bold text-slate-900 block">Enable GST Across System</span>
                  <span className="text-[11px] text-slate-500">Applies single source of truth GST to Quotations, Invoices, Checkout, Orders & Custom Batches</span>
                </div>
                <input type="checkbox" checked={!!profile.gst_enabled} onChange={(e) => setProfile({ ...profile, gst_enabled: e.target.checked })} />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Default GST Rate (%)</label>
                  <input type="number" step="0.01" min="0" max="100" value={profile.default_gst_rate} onChange={(e) => setProfile({ ...profile, default_gst_rate: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 font-bold" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Effective Date</label>
                  <input type="date" value={profile.gst_effective_date || ''} onChange={(e) => setProfile({ ...profile, gst_effective_date: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Origin State Name</label>
                  <input value={profile.state_name || ''} onChange={(e) => setProfile({ ...profile, state_name: e.target.value })} placeholder="Chhattisgarh" className="w-full rounded-lg border border-slate-200 px-3 py-2" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">GST State Code</label>
                  <input value={profile.state_code || ''} onChange={(e) => setProfile({ ...profile, state_code: e.target.value })} placeholder="22" className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono" />
                </div>
              </div>

              <div className="rounded-xl bg-sky-50 border border-sky-200 p-3 flex items-center justify-between text-[11px]">
                <span>Intra-state Split: <strong>CGST {(Number(profile.default_gst_rate || 0) / 2).toFixed(2)}% + SGST {(Number(profile.default_gst_rate || 0) / 2).toFixed(2)}%</strong></span>
                <span>Inter-state: <strong>IGST {Number(profile.default_gst_rate || 0).toFixed(2)}%</strong></span>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Invoice Prefix</label>
                <input value={profile.invoice_prefix} onChange={(e) => setProfile({ ...profile, invoice_prefix: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono" />
              </div>

              <label className="flex items-center justify-between rounded-xl border border-slate-200 p-3 cursor-pointer">
                <div>
                  <span className="font-bold text-slate-900 block">GST-Inclusive Catalog Prices</span>
                  <span className="text-[11px] text-slate-500">Retail catalog prices already include GST instead of adding GST on top</span>
                </div>
                <input type="checkbox" checked={!!profile.is_price_inclusive_gst} onChange={(e) => setProfile({ ...profile, is_price_inclusive_gst: e.target.checked })} />
              </label>

              <label className="flex items-center justify-between rounded-xl border border-slate-200 p-3 cursor-pointer">
                <div>
                  <span className="font-bold text-slate-900 block">Taxable Delivery Charges</span>
                  <span className="text-[11px] text-slate-500">Include distance delivery fee in taxable GST base</span>
                </div>
                <input type="checkbox" checked={!!profile.is_delivery_taxable} onChange={(e) => setProfile({ ...profile, is_delivery_taxable: e.target.checked })} />
              </label>

              <label className="flex items-center justify-between rounded-xl border border-slate-200 p-3 cursor-pointer">
                <div>
                  <span className="font-bold text-slate-900 block">Enable Invoice/Quotation Round-Off</span>
                  <span className="text-[11px] text-slate-500">Round final payable amount to nearest rupee and show round-off row</span>
                </div>
                <input type="checkbox" checked={!!profile.round_off_enabled} onChange={(e) => setProfile({ ...profile, round_off_enabled: e.target.checked })} />
              </label>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Audit Note / Reason for GST Change (Optional)</label>
                <input value={gstChangeReason} onChange={(e) => setGstChangeReason(e.target.value)} placeholder="e.g. Revised GST slab effective Q2" className="w-full rounded-lg border border-slate-200 px-3 py-2" />
              </div>

              <button type="submit" disabled={saving} className="w-full rounded-lg bg-sky-600 py-2.5 font-bold text-white hover:bg-sky-700 cursor-pointer disabled:opacity-50">
                {saving ? 'Saving GST Configuration...' : 'Save Centralized GST & System Rules'}
              </button>
            </div>

            <div className="space-y-6">
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-3">
                <h3 className="text-sm font-bold text-slate-900">Operational Controls & Shortcuts</h3>
                <p className="text-slate-500">Quick access to enterprise configuration screens matching Mobile Admin:</p>
                {[
                  ['Packaging, MOQ & Delivery Pricing', '/moq-delivery'],
                  ['BOM & Recipe Master Formula', '/bom-recipes'],
                  ['Staff Governance & Permissions', '/employees'],
                  ['Raw Material Suppliers', '/suppliers'],
                  ['User Directory', '/users'],
                ].map(([label, path]) => (
                  <button
                    type="button"
                    key={path}
                    onClick={() => navigate(path)}
                    className="w-full text-left rounded-xl border border-slate-200 px-4 py-3 font-semibold text-slate-800 hover:bg-slate-50 hover:border-sky-300 flex items-center justify-between cursor-pointer"
                  >
                    <span>{label}</span>
                    <span className="text-sky-600">→</span>
                  </button>
                ))}
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-3">
                <h3 className="text-sm font-bold text-slate-900">GST Configuration Change Audit Log</h3>
                <p className="text-[11px] text-slate-500">Historical issued quotations & invoices preserve their saved GST rate; future draft/new records inherit active settings.</p>
                {gstAuditLogs.length === 0 ? (
                  <p className="text-slate-400 py-4 text-center">No GST configuration changes logged yet.</p>
                ) : (
                  <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                    {gstAuditLogs.map((log) => (
                      <div key={log.id} className="py-2.5 flex items-start justify-between gap-3">
                        <div>
                          <div className="font-bold text-slate-900">
                            {log.old_rate}% → {log.new_rate}%
                            {log.old_gst_enabled !== log.new_gst_enabled && (
                              <span className="ml-2 text-[10px] font-semibold text-sky-700">
                                ({log.new_gst_enabled ? 'Enabled' : 'Disabled'})
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500">{log.notes || 'Updated GST configuration'}</div>
                          <div className="text-[10px] text-slate-400">By {log.changed_by_name || 'Admin'} • Effective: {log.effective_date || 'Immediate'}</div>
                        </div>
                        <span className="text-[10px] text-slate-400 shrink-0">{log.changed_at ? new Date(log.changed_at).toLocaleString() : ''}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </form>
        </div>
      )}

      {activeTab === 'roles' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm text-xs space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Role Permission Matrix</h3>
              <p className="text-slate-500">Authoritative RBAC access tiers enforced on backend API & Web Admin</p>
            </div>
            <button onClick={() => navigate('/employees')} className="rounded-lg bg-sky-600 px-3.5 py-2 font-bold text-white cursor-pointer">
              Manage Individual Staff
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="border-b border-slate-100 text-slate-500 uppercase">
                <tr>
                  <th className="py-2.5">Role</th>
                  <th className="py-2.5">Orders & Stock Requests</th>
                  <th className="py-2.5">Franchises & KYC</th>
                  <th className="py-2.5">Billing & Finance</th>
                  <th className="py-2.5">Admin Governance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="py-3 font-bold text-slate-900">Super Admin</td>
                  <td className="py-3 text-emerald-700 font-semibold">Full Access</td>
                  <td className="py-3 text-emerald-700 font-semibold">Full Approve / Verify</td>
                  <td className="py-3 text-emerald-700 font-semibold">Full P&L + GST</td>
                  <td className="py-3 text-emerald-700 font-semibold">Full Access</td>
                </tr>
                <tr>
                  <td className="py-3 font-bold text-slate-900">Operational Admin</td>
                  <td className="py-3 text-sky-700">Assigned Scope / Granular</td>
                  <td className="py-3 text-sky-700">Per Privilege</td>
                  <td className="py-3 text-sky-700">Per Privilege</td>
                  <td className="py-3 text-slate-400">Restricted</td>
                </tr>
                <tr>
                  <td className="py-3 font-bold text-slate-900">Stock Manager</td>
                  <td className="py-3 text-sky-700">Plant Stock & Dispatch Only</td>
                  <td className="py-3 text-slate-400">Denied</td>
                  <td className="py-3 text-slate-400">Denied (Financials Isolated)</td>
                  <td className="py-3 text-slate-400">Denied</td>
                </tr>
                <tr>
                  <td className="py-3 font-bold text-slate-900">Sales Executive</td>
                  <td className="py-3 text-sky-700">Leads & Follow-ups Scope</td>
                  <td className="py-3 text-slate-400">View Assigned</td>
                  <td className="py-3 text-slate-400">Restricted</td>
                  <td className="py-3 text-slate-400">Denied</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'notifications' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm text-xs space-y-3 max-w-2xl">
          <h3 className="text-sm font-bold text-slate-900">Operational Alert Preferences</h3>
          {[
            ['franchise_applications', 'New Franchise Application Alerts'],
            ['stock_requests', 'Franchise B2B Stock Request Alerts'],
            ['order_updates', 'Customer & Franchise Order Notifications'],
            ['low_stock_alerts', 'Low Plant Inventory Threshold Warnings'],
            ['payment_verification', 'Pending Bank / UPI Payment Verifications'],
          ].map(([key, label]) => (
            <label key={key} className="flex items-center justify-between rounded-xl border border-slate-200 p-3.5 cursor-pointer">
              <span className="font-semibold text-slate-800">{label}</span>
              <input
                type="checkbox"
                checked={!!notifPrefs[key]}
                onChange={(e) => setNotifPrefs({ ...notifPrefs, [key]: e.target.checked })}
              />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
