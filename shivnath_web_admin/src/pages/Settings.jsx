import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, Shield, Bell, Settings as SettingsIcon, Save, Database, QrCode, Download, Printer, Copy, Truck, Plus, Trash2, Edit3, ArrowUp, ArrowDown, Calculator } from 'lucide-react';
import QRCode from 'qrcode';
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
  const qrCanvasRef = useRef(null);
  const [appQrCfg, setAppQrCfg] = useState({
    app_link_url: 'https://api.shivnathagencies.com/app',
    play_store_url: 'https://play.google.com/store/apps/details?id=com.shivnath.waterwala',
    android_package_name: 'com.shivnath.waterwala',
    sha256_fingerprints: '',
  });
  const [savingQrCfg, setSavingQrCfg] = useState(false);

  // Urgent Delivery & Distance-Based Pricing State
  const [urgentCfg, setUrgentCfg] = useState({
    is_enabled: true,
    pricing_method: 'SLAB',
    fixed_charge: '50.00',
    base_charge: '50.00',
    per_km_charge: '15.00',
    min_charge: '50.00',
    max_charge: '500.00',
    max_urgent_radius_km: '50.00',
    min_order_amount: '0.00',
    currency: 'INR',
    allowed_for_customers: true,
    allowed_for_franchises: true,
    distance_method: 'HAVERSINE',
    reference_rule: 'CUSTOMER_REGISTERED_GPS',
    slabs: [],
    audit_logs: [],
  });
  const [savingUrgentCfg, setSavingUrgentCfg] = useState(false);
  const [urgentError, setUrgentError] = useState('');
  const [slabForm, setSlabForm] = useState({ id: null, min_distance_km: '', max_distance_km: '', charge_amount: '', description: '', is_active: true });
  const [previewDistance, setPreviewDistance] = useState('4.5');
  const [previewResult, setPreviewResult] = useState(null);
  const [previewError, setPreviewError] = useState('');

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
      const qrRes = await apiClient.get('/api/accounts/app-qr-config/').catch(() => null);
      if (qrRes?.data?.config) {
        setAppQrCfg(qrRes.data.config);
      }
      const urgRes = await apiClient.get('/api/billing/delivery/urgent-config/').catch(() => null);
      if (urgRes?.data?.config) {
        setUrgentCfg(urgRes.data.config);
      }
    } catch (err) {
      console.warn('Company profile load error:', err);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    if (activeTab === 'app_qr' && qrCanvasRef.current && appQrCfg.app_link_url) {
      QRCode.toCanvas(qrCanvasRef.current, appQrCfg.app_link_url, {
        width: 260,
        margin: 2,
        color: { dark: '#0f172a', light: '#ffffff' },
      }).catch(() => {});
    }
  }, [activeTab, appQrCfg.app_link_url]);

  const handleSaveAppQrConfig = async (e) => {
    e.preventDefault();
    setSavingQrCfg(true);
    setSavedMsg('');
    try {
      const res = await apiClient.put('/api/accounts/app-qr-config/', appQrCfg);
      if (res.data?.config) setAppQrCfg(res.data.config);
      setSavedMsg('Official App QR & App Links configuration saved.');
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to save App QR configuration.');
    } finally {
      setSavingQrCfg(false);
    }
  };

  const handleDownloadAppQrPng = () => {
    if (!qrCanvasRef.current) return;
    const url = qrCanvasRef.current.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = 'water-wala-app-qr.png';
    a.click();
  };

  const handlePrintAppQr = () => {
    if (!qrCanvasRef.current) return;
    const dataUrl = qrCanvasRef.current.toDataURL('image/png');
    const w = window.open('', '_blank', 'width=600,height=760');
    if (!w) return;
    w.document.write(`<!doctype html><html><head><title>Water Wala App QR</title></head>
      <body style="font-family:sans-serif;text-align:center;padding:40px;">
        <h1 style="margin-bottom:6px;color:#0f172a;">WATER WALA — SHIVNATH AGENCIES</h1>
        <p style="color:#475569;margin-bottom:24px;">Scan to open or install the Water Wala Android App</p>
        <img src="${dataUrl}" style="width:280px;height:280px;border:1px solid #cbd5e1;padding:12px;border-radius:16px;" />
        <p style="margin-top:16px;font-size:13px;color:#334155;">${appQrCfg.app_link_url}</p>
        <script>window.onload=function(){window.print();}</script>
      </body></html>`);
    w.document.close();
  };

  const handleSaveUrgentConfig = async (e) => {
    e.preventDefault();
    setSavingUrgentCfg(true);
    setUrgentError('');
    setSavedMsg('');
    try {
      const res = await apiClient.put('/api/billing/delivery/urgent-config/', urgentCfg);
      if (res.data?.config) setUrgentCfg(res.data.config);
      setSavedMsg('Urgent Order & Distance-Based Delivery settings saved.');
    } catch (err) {
      setUrgentError(err.response?.data?.message || 'Failed to save urgent delivery settings.');
    } finally {
      setSavingUrgentCfg(false);
    }
  };

  const handleSaveSlab = async (e) => {
    e.preventDefault();
    setUrgentError('');
    setSavedMsg('');
    try {
      if (slabForm.id) {
        await apiClient.put(`/api/billing/delivery/urgent-slabs/${slabForm.id}/`, slabForm);
        setSavedMsg('Distance slab updated.');
      } else {
        await apiClient.post('/api/billing/delivery/urgent-slabs/', slabForm);
        setSavedMsg('Distance slab added.');
      }
      setSlabForm({ id: null, min_distance_km: '', max_distance_km: '', charge_amount: '', description: '', is_active: true });
      await loadSettings();
    } catch (err) {
      setUrgentError(err.response?.data?.message || 'Failed to save slab.');
    }
  };

  const handleToggleSlab = async (slab) => {
    setUrgentError('');
    try {
      await apiClient.patch(`/api/billing/delivery/urgent-slabs/${slab.id}/`, { is_active: !slab.is_active });
      await loadSettings();
    } catch (err) {
      setUrgentError(err.response?.data?.message || 'Failed to toggle slab.');
    }
  };

  const handleReorderSlab = async (idx, dir) => {
    const slabs = [...(urgentCfg.slabs || [])];
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= slabs.length) return;
    try {
      await apiClient.patch(`/api/billing/delivery/urgent-slabs/${slabs[idx].id}/`, { sort_order: targetIdx + 1 });
      await apiClient.patch(`/api/billing/delivery/urgent-slabs/${slabs[targetIdx].id}/`, { sort_order: idx + 1 });
      await loadSettings();
    } catch (err) {
      setUrgentError(err.response?.data?.message || 'Failed to reorder slab.');
    }
  };

  const handleDeleteSlab = async (slab) => {
    if (!window.confirm(`Delete distance slab ${slab.min_distance_km}–${slab.max_distance_km} km (₹${slab.charge_amount})?`)) return;
    setUrgentError('');
    try {
      await apiClient.delete(`/api/billing/delivery/urgent-slabs/${slab.id}/`);
      setSavedMsg('Distance slab deleted.');
      await loadSettings();
    } catch (err) {
      setUrgentError(err.response?.data?.message || 'Failed to delete slab.');
    }
  };

  const handlePreviewUrgentDistance = async () => {
    setPreviewError('');
    setPreviewResult(null);
    try {
      const res = await apiClient.post('/api/billing/delivery/urgent-preview/', {
        test_distance_km: previewDistance,
      });
      setPreviewResult(res.data);
    } catch (err) {
      setPreviewError(err.response?.data?.message || 'Distance is not eligible.');
    }
  };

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
          { id: 'delivery', label: 'Delivery Settings', icon: Truck },
          { id: 'app_qr', label: 'Download App QR Code', icon: QrCode },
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

      {activeTab === 'delivery' && (
        <div className="space-y-6 text-xs">
          {urgentError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 font-semibold text-rose-700">
              {urgentError}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Main Controls */}
            <form onSubmit={handleSaveUrgentConfig} className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Urgent Order & Distance-Based Pricing</h3>
                  <p className="text-slate-500">Reference Point: Customer Registered GPS ({urgentCfg.distance_method || 'HAVERSINE'})</p>
                </div>
                <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(urgentCfg.is_enabled)}
                    onChange={(e) => setUrgentCfg({ ...urgentCfg, is_enabled: e.target.checked })}
                  />
                  <span>Enable Urgent Orders Globally</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Pricing Method</label>
                  <select
                    value={urgentCfg.pricing_method || 'SLAB'}
                    onChange={(e) => setUrgentCfg({ ...urgentCfg, pricing_method: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2"
                  >
                    <option value="SLAB">Distance Slabs</option>
                    <option value="FIXED">Fixed Charge</option>
                    <option value="BASE_PLUS_PER_KM">Base + Per-KM</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Max Eligible Distance (km)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={urgentCfg.max_urgent_radius_km ?? ''}
                    onChange={(e) => setUrgentCfg({ ...urgentCfg, max_urgent_radius_km: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Min Order Amount ({urgentCfg.currency || 'INR'})</label>
                  <input
                    type="number"
                    step="0.01"
                    value={urgentCfg.min_order_amount ?? '0.00'}
                    onChange={(e) => setUrgentCfg({ ...urgentCfg, min_order_amount: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Fixed / Default Charge (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={urgentCfg.fixed_charge ?? '50.00'}
                    onChange={(e) => setUrgentCfg({ ...urgentCfg, fixed_charge: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Base Charge (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={urgentCfg.base_charge ?? '50.00'}
                    onChange={(e) => setUrgentCfg({ ...urgentCfg, base_charge: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Per-KM Charge (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={urgentCfg.per_km_charge ?? '15.00'}
                    onChange={(e) => setUrgentCfg({ ...urgentCfg, per_km_charge: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-6 pt-1">
                <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(urgentCfg.allowed_for_customers)}
                    onChange={(e) => setUrgentCfg({ ...urgentCfg, allowed_for_customers: e.target.checked })}
                  />
                  <span>Allow for Customer Orders</span>
                </label>
                <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(urgentCfg.allowed_for_franchises)}
                    onChange={(e) => setUrgentCfg({ ...urgentCfg, allowed_for_franchises: e.target.checked })}
                  />
                  <span>Allow for Franchise Orders</span>
                </label>
              </div>

              <button type="submit" disabled={savingUrgentCfg} className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 font-bold text-white hover:bg-sky-700 cursor-pointer">
                <Save className="h-4 w-4" />
                <span>{savingUrgentCfg ? 'Saving...' : 'Save Delivery Settings'}</span>
              </button>
            </form>

            {/* Admin Preview & Calculator */}
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
              <div className="flex items-center gap-2">
                <Calculator className="h-4 w-4 text-sky-600" />
                <h3 className="text-sm font-bold text-slate-900">Admin Distance Preview</h3>
              </div>
              <p className="text-slate-500">Test any distance against active backend rules & slabs.</p>
              <div className="flex gap-2">
                <input
                  type="number"
                  step="0.01"
                  value={previewDistance}
                  onChange={(e) => setPreviewDistance(e.target.value)}
                  placeholder="Distance (km)"
                  className="flex-1 rounded-lg border border-slate-200 px-3 py-2"
                />
                <button
                  type="button"
                  onClick={handlePreviewUrgentDistance}
                  className="rounded-lg bg-slate-900 px-3.5 py-2 font-bold text-white cursor-pointer"
                >
                  Calculate
                </button>
              </div>
              {previewResult && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 space-y-1 text-emerald-900">
                  <p className="font-bold">Eligible: YES ({previewResult.distance_km} km)</p>
                  <p>Urgent Fee: <span className="font-bold">₹{previewResult.urgent_delivery_fee}</span></p>
                  <p>Matched Rule: {previewResult.slab_label || previewResult.pricing_method}</p>
                </div>
              )}
              {previewError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-800 font-semibold">
                  Eligible: NO — {previewError}
                </div>
              )}
            </div>
          </div>

          {/* Distance-Based Pricing Slabs */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Distance-Based Pricing Slabs</h3>
            <form onSubmit={handleSaveSlab} className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-6 gap-3 items-end bg-slate-50 p-3 rounded-xl border border-slate-200">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Min (km)</label>
                <input type="number" step="0.01" required value={slabForm.min_distance_km} onChange={(e) => setSlabForm({ ...slabForm, min_distance_km: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Max (km)</label>
                <input type="number" step="0.01" required value={slabForm.max_distance_km} onChange={(e) => setSlabForm({ ...slabForm, max_distance_km: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Charge (₹)</label>
                <input type="number" step="0.01" required value={slabForm.charge_amount} onChange={(e) => setSlabForm({ ...slabForm, charge_amount: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5" />
              </div>
              <div className="md:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Description / Note</label>
                <input type="text" value={slabForm.description} onChange={(e) => setSlabForm({ ...slabForm, description: e.target.value })} placeholder="e.g. Above 3–5 km" className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5" />
              </div>
              <div className="flex gap-2">
                <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-2 font-bold text-white cursor-pointer">
                  <Plus className="h-3.5 w-3.5" />
                  <span>{slabForm.id ? 'Update' : 'Add Slab'}</span>
                </button>
                {slabForm.id && (
                  <button type="button" onClick={() => setSlabForm({ id: null, min_distance_km: '', max_distance_km: '', charge_amount: '', description: '', is_active: true })} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-semibold">
                    Cancel
                  </button>
                )}
              </div>
            </form>

            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="border-b border-slate-200 text-slate-500 uppercase text-[10px]">
                  <tr>
                    <th className="py-2">Order</th>
                    <th className="py-2">Distance Range</th>
                    <th className="py-2">Urgent Charge</th>
                    <th className="py-2">Description</th>
                    <th className="py-2">Status</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(urgentCfg.slabs || []).map((s, idx) => (
                    <tr key={s.id}>
                      <td className="py-2.5 flex items-center gap-1">
                        <button type="button" onClick={() => handleReorderSlab(idx, -1)} className="p-1 rounded hover:bg-slate-100"><ArrowUp className="h-3.5 w-3.5" /></button>
                        <button type="button" onClick={() => handleReorderSlab(idx, 1)} className="p-1 rounded hover:bg-slate-100"><ArrowDown className="h-3.5 w-3.5" /></button>
                      </td>
                      <td className="py-2.5 font-bold text-slate-800">{s.min_distance_km} – {s.max_distance_km} km</td>
                      <td className="py-2.5 font-bold text-emerald-700">₹{s.charge_amount}</td>
                      <td className="py-2.5 text-slate-600">{s.description || '-'}</td>
                      <td className="py-2.5">
                        <button
                          type="button"
                          onClick={() => handleToggleSlab(s)}
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold cursor-pointer ${s.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}
                        >
                          {s.is_active ? 'Active' : 'Disabled'}
                        </button>
                      </td>
                      <td className="py-2.5 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => setSlabForm({ id: s.id, min_distance_km: s.min_distance_km, max_distance_km: s.max_distance_km, charge_amount: s.charge_amount, description: s.description || '', is_active: s.is_active })}
                          className="inline-flex items-center gap-1 text-sky-700 font-semibold hover:underline cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSlab(s)}
                          className="inline-flex items-center gap-1 text-rose-600 font-semibold hover:underline cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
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

      {activeTab === 'app_qr' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm flex flex-col items-center text-center space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">Official Water Wala App QR</h3>
              <p className="text-xs text-slate-500 mt-1">
                Opens Water Wala directly if installed, or redirects to Google Play Store if not installed.
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-inner">
              <canvas ref={qrCanvasRef} />
            </div>
            <p className="text-xs font-mono text-slate-700 break-all">{appQrCfg.app_link_url}</p>
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={handleDownloadAppQrPng}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 cursor-pointer"
              >
                <Download className="h-4 w-4" />
                <span>Download PNG</span>
              </button>
              <button
                type="button"
                onClick={handlePrintAppQr}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                <Printer className="h-4 w-4" />
                <span>Print Poster</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(appQrCfg.app_link_url);
                  setSavedMsg('Copied official App Redirect URL to clipboard.');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Copy className="h-4 w-4" />
                <span>Copy URL</span>
              </button>
            </div>
          </div>

          <form onSubmit={handleSaveAppQrConfig} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4 text-xs">
            <h3 className="text-sm font-bold text-slate-900">Central Redirect & Android App Links Config</h3>
            <div>
              <label className="block font-semibold text-slate-700">Official App Link URL (Encoded in QR)</label>
              <input
                type="url"
                required
                value={appQrCfg.app_link_url}
                onChange={(e) => setAppQrCfg({ ...appQrCfg, app_link_url: e.target.value })}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700">Google Play Store Destination (Fallback)</label>
              <input
                type="url"
                required
                value={appQrCfg.play_store_url}
                onChange={(e) => setAppQrCfg({ ...appQrCfg, play_store_url: e.target.value })}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700">Android Package Name</label>
              <input
                type="text"
                required
                value={appQrCfg.android_package_name}
                onChange={(e) => setAppQrCfg({ ...appQrCfg, android_package_name: e.target.value })}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700">SHA-256 Certificate Fingerprints (for assetlinks.json)</label>
              <textarea
                rows={2}
                placeholder="AA:BB:CC:..., 11:22:33:..."
                value={appQrCfg.sha256_fingerprints}
                onChange={(e) => setAppQrCfg({ ...appQrCfg, sha256_fingerprints: e.target.value })}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </div>
            <button
              type="submit"
              disabled={savingQrCfg}
              className="rounded-xl bg-sky-600 px-5 py-2.5 font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
            >
              {savingQrCfg ? 'Saving...' : 'Save App QR Configuration'}
            </button>
          </form>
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
