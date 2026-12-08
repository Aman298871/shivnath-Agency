import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Store,
  Search,
  ShieldCheck,
  Check,
  X,
  FileText,
  CreditCard,
  RefreshCw,
  AlertCircle,
  ExternalLink,
  Phone,
  Mail,
  MapPin,
  Building,
  Plus,
  Edit3,
  Trash2,
  Eye,
  KeyRound,
  Download,
  CheckCircle2,
  Users,
  ShoppingCart,
} from 'lucide-react';
import StatusBadge from '../components/common/StatusBadge';
import MetricCard from '../components/common/MetricCard';
import Modal from '../components/common/Modal';
import apiClient from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useRealTime } from '../context/RealTimeContext';
import { normalizeApiResourceUrl } from '../utils/authUrl';
import FranchiseAccountsLedgerTab from '../components/billing/FranchiseAccountsLedgerTab';

const INITIAL_FRANCHISE_FORM = {
  owner_name: '',
  business_name: '',
  phone: '',
  email: '',
  city: '',
  address: '',
  territory: '',
  gst_number: '',
  pan_number: '',
  aadhaar_number: '',
  password: '',
  security_deposit: '0',
  commission: '12',
  status: 'approved',
};

export default function Franchises() {
  const { hasPermission } = useAuth();
  const { subscribe } = useRealTime();
  const [searchParams, setSearchParams] = useSearchParams();
  const handledDeepLinkRef = useRef('');
  const canEdit = hasPermission('dealers', 'edit') || hasPermission('franchises', 'edit');
  const canCreate = hasPermission('dealers', 'create') || canEdit;

  const [franchises, setFranchises] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');

  // Full Detail Drawer / Modal
  const [detailDealer, setDetailDealer] = useState(null);
  const [detailData, setDetailData] = useState(null);
  const [detailDocs, setDetailDocs] = useState([]);
  const [detailCredit, setDetailCredit] = useState(null);
  const [detailAging, setDetailAging] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState('overview');
  const [detailCustomerSearch, setDetailCustomerSearch] = useState('');

  // Credit edit form
  const [creditForm, setCreditForm] = useState({
    credit_limit: '',
    payment_terms_days: '',
    credit_status: 'ACTIVE',
  });
  const [savingCredit, setSavingCredit] = useState(false);

  // Create / Edit Franchise Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formState, setFormState] = useState(INITIAL_FRANCHISE_FORM);
  const [savingForm, setSavingForm] = useState(false);

  // FSSAI Verification Modal
  const [fssaiModalDealer, setFssaiModalDealer] = useState(null);
  const [fssaiForm, setFssaiForm] = useState({
    decision: 'VERIFIED',
    official_business_name: '',
    expiry_date: '',
    rejection_reason: '',
    notes: '',
  });
  const [savingFssai, setSavingFssai] = useState(false);

  // KYC Document Reject Modal
  const [rejectDocModal, setRejectDocModal] = useState(null);
  const [rejectDocReason, setRejectDocReason] = useState('');

  // Document Inline Preview Modal (authenticated blob URL for PDF & Images)
  const [docPreview, setDocPreview] = useState(null);
  const [docPreviewLoading, setDocPreviewLoading] = useState(false);

  // Admin KYC Document Upload State
  const [kycUploadType, setKycUploadType] = useState('FSSAI_CERTIFICATE');
  const [kycUploadNumber, setKycUploadNumber] = useState('');
  const [kycUploadFile, setKycUploadFile] = useState(null);
  const [kycUploading, setKycUploading] = useState(false);

  // Admin Password Reset Modal
  const [resetPwdDealer, setResetPwdDealer] = useState(null);
  const [resetReason, setResetReason] = useState('');
  const [resetTempPwd, setResetTempPwd] = useState('');
  const [resettingPwd, setResettingPwd] = useState(false);

  const fetchFranchises = useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await apiClient.get('/api/accounts/franchises/');
      setFranchises(res.data?.franchises || res.data?.results || (Array.isArray(res.data) ? res.data : []));
    } catch (err) {
      console.warn('Franchises fetch error:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchFranchises();
    const unsubs = [
      subscribe?.('franchise.registered', fetchFranchises),
      subscribe?.('franchise.updated', fetchFranchises),
    ];
    return () => unsubs.forEach((u) => typeof u === 'function' && u());
  }, [fetchFranchises, subscribe]);

  // Open target application directly when routed via notification (?franchiseId=<id>)
  useEffect(() => {
    const fId = searchParams.get('franchiseId');
    if (!fId || handledDeepLinkRef.current === fId) return;
    const found = franchises.find((f) => String(f.id) === String(fId));
    if (found) {
      handledDeepLinkRef.current = fId;
      loadFranchiseDetail(found);
      const next = new URLSearchParams(searchParams);
      next.delete('franchiseId');
      setSearchParams(next, { replace: true });
    } else if (!isLoading) {
      handledDeepLinkRef.current = fId;
      loadFranchiseDetail({ id: Number(fId) || fId, business_name: `Franchise #${fId}` });
      const next = new URLSearchParams(searchParams);
      next.delete('franchiseId');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, franchises, isLoading, setSearchParams]);

  const loadFranchiseDetail = async (dealer) => {
    setDetailDealer(dealer);
    setDetailTab('overview');
    setDetailLoading(true);
    setActionError('');
    try {
      const [detRes, docsRes, creditRes, agingRes] = await Promise.allSettled([
        apiClient.get(`/api/accounts/admin/franchises/${dealer.id}/detail/`),
        apiClient.get(`/api/accounts/dealers/${dealer.id}/documents/`),
        apiClient.get(`/api/billing/dealers/${dealer.id}/credit-profile/`),
        apiClient.get(`/api/billing/dealers/${dealer.id}/aging/`),
      ]);

      if (detRes.status === 'fulfilled') {
        setDetailData(detRes.value.data);
      } else {
        setDetailData({ franchise: dealer, customers: [], summary: {} });
      }

      if (docsRes.status === 'fulfilled') {
        setDetailDocs(docsRes.value.data?.documents || docsRes.value.data || []);
      } else {
        setDetailDocs(dealer.documents || []);
      }

      if (creditRes.status === 'fulfilled') {
        const cp = creditRes.value.data?.credit_profile || creditRes.value.data || {};
        setDetailCredit(cp);
        setCreditForm({
          credit_limit: String(cp.credit_limit ?? dealer.credit_limit ?? 0),
          payment_terms_days: String(cp.payment_terms_days ?? 15),
          credit_status: cp.credit_status || 'ACTIVE',
        });
      }

      if (agingRes.status === 'fulfilled') {
        setDetailAging(agingRes.value.data?.aging || agingRes.value.data || null);
      }
    } finally {
      setDetailLoading(false);
    }
  };

  const handleOpenDocument = async (rawUrl, title = 'KYC Document', downloadUrl = null) => {
    if (!rawUrl) return;
    const reqUrl = normalizeApiResourceUrl(rawUrl);
    const dlReqUrl = normalizeApiResourceUrl(downloadUrl || rawUrl);
    setDocPreview({ title, reqUrl, dlReqUrl, blobUrl: null, mimeType: '' });
    setDocPreviewLoading(true);
    try {
      const resp = await apiClient.get(reqUrl, { responseType: 'blob' });
      const rawMime = (resp.headers?.['content-type'] || resp.data?.type || '').toLowerCase();
      const mime =
        rawMime && rawMime !== 'application/octet-stream'
          ? rawMime
          : rawUrl.toLowerCase().includes('.pdf')
          ? 'application/pdf'
          : 'image/jpeg';
      const typedBlob = new Blob([resp.data], { type: mime });
      const objUrl = URL.createObjectURL(typedBlob);
      setDocPreview({ title, reqUrl, dlReqUrl, blobUrl: objUrl, mimeType: mime, error: '' });
    } catch (err) {
      let errText = err.message || 'Unable to load document preview.';
      if (err.response?.data instanceof Blob) {
        try {
          const txt = await err.response.data.text();
          const parsed = JSON.parse(txt);
          errText = parsed.detail || parsed.message || txt || errText;
        } catch {
          // keep fallback errText
        }
      } else if (err.response?.data?.detail || err.response?.data?.message) {
        errText = err.response.data.detail || err.response.data.message;
      }
      setDocPreview({
        title,
        reqUrl,
        dlReqUrl,
        blobUrl: null,
        mimeType: '',
        error: errText,
      });
    } finally {
      setDocPreviewLoading(false);
    }
  };

  const handleDownloadPreviewBlob = async () => {
    if (!docPreview?.dlReqUrl) return;
    try {
      const resp = await apiClient.get(docPreview.dlReqUrl, { responseType: 'blob' });
      const mime = (resp.headers?.['content-type'] || docPreview.mimeType || 'application/octet-stream').toLowerCase();
      const ext = mime.includes('pdf') ? 'pdf' : mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
      const typedBlob = new Blob([resp.data], { type: mime });
      const tempUrl = URL.createObjectURL(typedBlob);
      const a = document.createElement('a');
      a.href = tempUrl;
      const safeTitle = (docPreview.title || 'document').replace(/[^a-zA-Z0-9_-]+/g, '_');
      a.download = `${safeTitle}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(tempUrl), 5000);
    } catch (err) {
      setActionError(err.response?.data?.detail || err.message || 'Failed to download document.');
    }
  };

  const handleUploadKycDoc = async (e) => {
    e.preventDefault();
    if (!detailDealer?.id || !kycUploadFile) return;
    setKycUploading(true);
    setActionError('');
    try {
      const fd = new FormData();
      fd.append('document_type', kycUploadType);
      if (kycUploadNumber.trim()) fd.append('document_number', kycUploadNumber.trim());
      fd.append('document_file', kycUploadFile);
      await apiClient.post(`/api/accounts/dealers/${detailDealer.id}/documents/`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setKycUploadFile(null);
      setKycUploadNumber('');
      setActionSuccess('KYC document uploaded successfully.');
      loadFranchiseDetail(detailDealer);
      fetchFranchises();
    } catch (err) {
      setActionError(err.response?.data?.message || err.message || 'Failed to upload KYC document.');
    } finally {
      setKycUploading(false);
    }
  };

  const closeDocPreview = () => {
    if (docPreview?.blobUrl) {
      try {
        URL.revokeObjectURL(docPreview.blobUrl);
      } catch {
        // ignore
      }
    }
    setDocPreview(null);
  };

  const handleUpdateStatus = async (dealerId, newStatus, customReason = '') => {
    setActionError('');
    setActionSuccess('');
    try {
      if (newStatus === 'approved') {
        await apiClient.post(`/api/accounts/franchises/${dealerId}/approve/`, {
          override_reason: customReason || 'Approved via Web Admin Portal',
        });
      } else if (newStatus === 'rejected') {
        await apiClient.post(`/api/accounts/franchises/${dealerId}/reject/`, {
          rejection_reason: customReason || 'Rejected via Web Admin Portal',
        });
      } else {
        await apiClient.patch(`/api/accounts/franchises/${dealerId}/update/`, {
          status: newStatus,
        });
      }
      setActionSuccess(`Franchise status updated to ${newStatus}.`);
      fetchFranchises();
      if (detailDealer && detailDealer.id === dealerId) {
        loadFranchiseDetail({ ...detailDealer, status: newStatus });
      }
    } catch (err) {
      setActionError(err.response?.data?.message || err.response?.data?.error || err.message || 'Status update failed');
    }
  };

  const openAddFranchise = () => {
    setEditingId(null);
    setFormState(INITIAL_FRANCHISE_FORM);
    setActionError('');
    setFormOpen(true);
  };

  const openEditFranchise = (dealer) => {
    setEditingId(dealer.id);
    setFormState({
      owner_name: dealer.owner_name || '',
      business_name: dealer.business_name || dealer.franchise_name || '',
      phone: dealer.phone || '',
      email: dealer.email || '',
      city: dealer.city || '',
      address: dealer.address || '',
      territory: dealer.territory || '',
      gst_number: dealer.gst_number || dealer.gst || '',
      pan_number: dealer.pan_number || dealer.pan || '',
      aadhaar_number: dealer.aadhaar_number || dealer.aadhaar || '',
      password: '',
      security_deposit: String(dealer.security_deposit ?? 0),
      commission: String(dealer.commission ?? 12),
      status: dealer.status || 'approved',
    });
    setActionError('');
    setFormOpen(true);
  };

  const handleSaveFranchise = async (e) => {
    e.preventDefault();
    setSavingForm(true);
    setActionError('');
    try {
      if (editingId) {
        const payload = { ...formState };
        delete payload.password;
        await apiClient.patch(`/api/accounts/franchises/${editingId}/update/`, payload);
        setActionSuccess('Franchise updated successfully.');
      } else {
        await apiClient.post('/api/accounts/franchises/create/', formState);
        setActionSuccess('New franchise partner onboarded successfully.');
      }
      setFormOpen(false);
      fetchFranchises();
      if (detailDealer && detailDealer.id === editingId) {
        loadFranchiseDetail(detailDealer);
      }
    } catch (err) {
      setActionError(err.response?.data?.message || JSON.stringify(err.response?.data?.errors || '') || err.message);
    } finally {
      setSavingForm(false);
    }
  };

  const handleDeleteFranchise = async (dealer) => {
    if (!window.confirm(`Delete franchise "${dealer.business_name || dealer.franchise_name}"? This cannot be undone.`)) return;
    try {
      await apiClient.delete(`/api/accounts/franchises/${dealer.id}/delete/`);
      setActionSuccess('Franchise removed.');
      if (detailDealer?.id === dealer.id) setDetailDealer(null);
      fetchFranchises();
    } catch (err) {
      setActionError(err.response?.data?.message || err.message || 'Delete failed');
    }
  };

  const openFssaiModal = (dealer) => {
    setFssaiModalDealer(dealer);
    setFssaiForm({
      decision: dealer.fssai_verification_status === 'VERIFIED' ? 'VERIFIED' : 'VERIFIED',
      official_business_name: dealer.fssai_business_name || dealer.business_name || dealer.franchise_name || '',
      expiry_date: dealer.fssai_expiry_date || '',
      rejection_reason: dealer.fssai_rejection_reason || '',
      notes: dealer.fssai_notes || '',
    });
    setActionError('');
  };

  const handleVerifyFssai = async (e) => {
    e.preventDefault();
    if (!fssaiModalDealer) return;
    setSavingFssai(true);
    setActionError('');
    try {
      await apiClient.post(`/api/accounts/franchises/${fssaiModalDealer.id}/verify-fssai/`, {
        action: fssaiForm.decision === 'NEEDS_REVIEW' ? 'MANUAL_REVIEW_REQUIRED' : fssaiForm.decision,
        decision: fssaiForm.decision,
        official_business_name: fssaiForm.official_business_name,
        official_expiry_date: fssaiForm.expiry_date || null,
        reason: fssaiForm.rejection_reason,
        rejection_reason: fssaiForm.rejection_reason,
        notes: fssaiForm.notes,
      });
      setFssaiModalDealer(null);
      setActionSuccess('FSSAI compliance decision saved.');
      fetchFranchises();
      if (detailDealer && detailDealer.id === fssaiModalDealer.id) {
        loadFranchiseDetail(detailDealer);
      }
    } catch (err) {
      setActionError(err.response?.data?.message || err.response?.data?.error || err.message);
    } finally {
      setSavingFssai(false);
    }
  };

  const handleVerifyDoc = async (docId, decision, rejectionReason = '') => {
    try {
      await apiClient.post(`/api/accounts/dealers/documents/${docId}/verify/`, {
        status: decision,
        decision,
        verification_status: decision,
        rejection_reason: rejectionReason,
      });
      setRejectDocModal(null);
      setRejectDocReason('');
      if (detailDealer) loadFranchiseDetail(detailDealer);
      fetchFranchises();
    } catch (err) {
      setActionError(err.response?.data?.message || err.message || 'Document verification failed');
    }
  };

  const handleSaveCredit = async (e) => {
    e.preventDefault();
    if (!detailDealer) return;
    setSavingCredit(true);
    try {
      await apiClient.put(`/api/billing/dealers/${detailDealer.id}/credit-profile/`, {
        credit_limit: Number(creditForm.credit_limit || 0),
        payment_terms_days: Number(creditForm.payment_terms_days || 15),
        credit_status: creditForm.credit_status,
      });
      setActionSuccess('Credit profile updated.');
      loadFranchiseDetail(detailDealer);
      fetchFranchises();
    } catch (err) {
      setActionError(err.response?.data?.message || err.message);
    } finally {
      setSavingCredit(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (!resetPwdDealer) return;
    const uid = resetPwdDealer.user_id || detailData?.franchise?.user_id;
    if (!uid) {
      setActionError('Unable to resolve franchise login user ID.');
      return;
    }
    setResettingPwd(true);
    setActionError('');
    try {
      const res = await apiClient.post(`/api/accounts/users/${uid}/reset-password/`, {
        verification_reason: resetReason.trim(),
      });
      setResetTempPwd(res.data?.temporary_password || 'Generated (check audit log)');
    } catch (err) {
      setActionError(err.response?.data?.message || err.response?.data?.errors?.verification_reason?.[0] || err.message);
    } finally {
      setResettingPwd(false);
    }
  };

  const filtered = franchises.filter((f) => {
    const st = (f.status || 'pending').toLowerCase();
    if (statusFilter !== 'ALL' && st !== statusFilter.toLowerCase()) return false;
    if (!search) return true;
    const q = search.toLowerCase();
    const bName = (f.business_name || f.franchise_name || '').toLowerCase();
    return (
      bName.includes(q) ||
      (f.owner_name || '').toLowerCase().includes(q) ||
      (f.phone || '').includes(q) ||
      (f.city || '').toLowerCase().includes(q) ||
      (f.territory || '').toLowerCase().includes(q)
    );
  });

  const activeCount = franchises.filter((f) => (f.status || '').toLowerCase() === 'approved').length;
  const pendingCount = franchises.filter((f) => (f.status || '').toLowerCase() === 'pending').length;
  const totalDeposit = franchises.reduce((sum, f) => sum + Number(f.security_deposit || 0), 0);

  const activeFran = detailData?.franchise || detailDealer;
  const detailCustomers = detailData?.customers || [];
  const filteredCustomers = detailCustomers.filter((c) => {
    if (!detailCustomerSearch) return true;
    const q = detailCustomerSearch.toLowerCase();
    return (c.name || '').toLowerCase().includes(q) || (c.phone || '').includes(q) || (c.email || '').toLowerCase().includes(q);
  });
  const detailOrders = detailCustomers.flatMap((c) =>
    (c.orders || []).map((o) => ({ ...o, customer_name: c.name, customer_code: c.customer_code }))
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Franchise & Dealer Network</h1>
          <p className="text-sm text-slate-500">Full B2B onboarding, FSSAI FoSCoS compliance, KYC verification, credit & operations</p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={fetchFranchises}
            className="inline-flex items-center space-x-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin text-sky-600' : 'text-slate-500'}`} />
            <span>Refresh</span>
          </button>
          {canCreate && (
            <button
              onClick={openAddFranchise}
              className="inline-flex items-center space-x-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-sky-700 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Add Franchise</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard title="Total Franchises" value={franchises.length.toString()} subtitle="All registered partners" icon={Store} color="sky" />
        <MetricCard title="Active Approved" value={activeCount.toString()} subtitle="Operational territories" icon={CheckCircle2} color="emerald" />
        <MetricCard title="Pending Approval" value={pendingCount.toString()} subtitle="Awaiting KYC / review" icon={ShieldCheck} color="amber" />
        <MetricCard
          title="Security Deposits"
          value={`₹${totalDeposit.toLocaleString('en-IN')}`}
          subtitle="Total partner deposits"
          icon={CreditCard}
          color="indigo"
        />
      </div>

      {actionError && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}
      {actionSuccess && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
          <span>{actionSuccess}</span>
          <button onClick={() => setActionSuccess('')} className="font-bold">×</button>
        </div>
      )}

      {/* Search & Status Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col md:flex-row md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search dealers by business name, proprietor, city, territory, or phone..."
            className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-xs focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {['ALL', 'approved', 'pending', 'rejected', 'suspended'].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition-colors cursor-pointer ${
                statusFilter === st ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {st === 'ALL' ? 'All' : st}
            </button>
          ))}
        </div>
      </div>

      {/* Franchises Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-100 text-slate-500 font-semibold uppercase">
              <tr>
                <th className="pb-3">Dealer / Business</th>
                <th className="pb-3">Proprietor & Contact</th>
                <th className="pb-3">Territory & City</th>
                <th className="pb-3">FSSAI Compliance</th>
                <th className="pb-3">Credit Limit</th>
                <th className="pb-3">Status</th>
                <th className="pb-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan="7" className="py-12 text-center text-slate-400">
                    No franchise dealers matching your criteria.
                  </td>
                </tr>
              ) : (
                filtered.map((dealer) => (
                  <tr key={dealer.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5">
                      <button
                        onClick={() => loadFranchiseDetail(dealer)}
                        className="text-left group cursor-pointer"
                      >
                        <div className="font-bold text-slate-900 group-hover:text-sky-600 transition-colors">
                          {dealer.business_name || dealer.franchise_name || `Dealer #${dealer.id}`}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {dealer.gst_number || dealer.gst ? `GST: ${dealer.gst_number || dealer.gst}` : `FRN-${String(dealer.id).padStart(4, '0')}`}
                        </div>
                      </button>
                    </td>
                    <td className="py-3.5">
                      <div className="font-semibold text-slate-800">{dealer.owner_name || 'N/A'}</div>
                      <div className="text-[11px] text-slate-500 font-mono">{dealer.phone || 'N/A'}</div>
                    </td>
                    <td className="py-3.5">
                      <div className="font-medium text-slate-800">{dealer.city || 'N/A'}</div>
                      <div className="text-[11px] text-slate-500">{dealer.territory || 'Unassigned'}</div>
                    </td>
                    <td className="py-3.5">
                      <div className="flex flex-col items-start gap-1">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            dealer.fssai_verification_status === 'VERIFIED'
                              ? 'bg-emerald-100 text-emerald-800'
                              : dealer.fssai_verification_status === 'FAILED'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {dealer.fssai_verification_status || 'PENDING'}
                        </span>
                        {dealer.fssai_certificate_url && (
                          <button
                            onClick={() => handleOpenDocument(dealer.fssai_certificate_url, `${dealer.business_name || 'Franchise'} — FSSAI Certificate`)}
                            className="inline-flex items-center gap-1 text-[10px] font-semibold text-sky-600 hover:underline cursor-pointer"
                          >
                            <FileText className="h-3 w-3" />
                            <span>View Cert</span>
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 font-semibold text-slate-800">
                      ₹{parseFloat(dealer.credit_limit || 0).toLocaleString('en-IN')}
                      {Number(dealer.current_outstanding || 0) > 0 && (
                        <div className="text-[10px] font-normal text-rose-600">
                          Due: ₹{parseFloat(dealer.current_outstanding).toLocaleString('en-IN')}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5">
                      <StatusBadge status={dealer.status || 'PENDING'} />
                    </td>
                    <td className="py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          onClick={() => loadFranchiseDetail(dealer)}
                          className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-700 hover:bg-sky-100 cursor-pointer"
                          title="Open Full Franchise Cockpit"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Detail</span>
                        </button>
                        <button
                          onClick={() => openFssaiModal(dealer)}
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                          title="Verify FSSAI License"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                        </button>
                        {canEdit && (
                          <>
                            <button
                              onClick={() => openEditFranchise(dealer)}
                              className="inline-flex items-center rounded-md bg-slate-100 p-1.5 text-slate-600 hover:bg-slate-200 cursor-pointer"
                              title="Edit Franchise"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteFranchise(dealer)}
                              className="inline-flex items-center rounded-md bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100 cursor-pointer"
                              title="Delete Franchise"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* FULL FRANCHISE DETAIL COCKPIT MODAL */}
      {detailDealer && (
        <Modal
          isOpen={true}
          onClose={() => setDetailDealer(null)}
          title={activeFran?.business_name || activeFran?.franchise_name || 'Franchise Details'}
          maxWidth="max-w-4xl"
        >
          {detailLoading ? (
            <div className="py-12 text-center text-xs text-slate-500">Loading authoritative franchise telemetry...</div>
          ) : (
            <div className="space-y-4 text-xs">
              {/* Top Action Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200 p-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-600 text-white">
                    <Building className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-slate-900">{activeFran?.business_name || activeFran?.franchise_name}</span>
                      <StatusBadge status={activeFran?.status || 'PENDING'} />
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Owner: {activeFran?.owner_name} • {activeFran?.city} ({activeFran?.territory || 'N/A'})
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => {
                      setResetPwdDealer(activeFran);
                      setResetReason('');
                      setResetTempPwd('');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>Reset Password</span>
                  </button>
                  <button
                    onClick={() => openFssaiModal(activeFran)}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>Verify FSSAI</span>
                  </button>
                  {canEdit && activeFran?.status !== 'approved' && (
                    <button
                      onClick={() => handleUpdateStatus(activeFran.id, 'approved')}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700 cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Approve</span>
                    </button>
                  )}
                  {canEdit && activeFran?.status !== 'rejected' && (
                    <button
                      onClick={() => handleUpdateStatus(activeFran.id, 'rejected')}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 font-bold text-white hover:bg-rose-700 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>Reject</span>
                    </button>
                  )}
                </div>
              </div>

              {/* 4 Summary Tiles */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-slate-200 p-3">
                  <p className="text-[10px] uppercase font-semibold text-slate-400">Registered Customers</p>
                  <p className="text-lg font-bold text-slate-900 mt-0.5">{detailData?.summary?.registered_customers_count ?? 0}</p>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <p className="text-[10px] uppercase font-semibold text-slate-400">Customers Served</p>
                  <p className="text-lg font-bold text-sky-700 mt-0.5">{detailData?.summary?.customers_served_count ?? 0}</p>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <p className="text-[10px] uppercase font-semibold text-slate-400">Credit Limit</p>
                  <p className="text-lg font-bold text-emerald-700 mt-0.5">₹{Number(detailCredit?.credit_limit ?? activeFran?.credit_limit ?? 0).toLocaleString('en-IN')}</p>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <p className="text-[10px] uppercase font-semibold text-slate-400">Outstanding</p>
                  <p className="text-lg font-bold text-rose-600 mt-0.5">₹{Number(detailCredit?.current_outstanding ?? activeFran?.current_outstanding ?? 0).toLocaleString('en-IN')}</p>
                </div>
              </div>

              {/* Detail Tabs */}
              <div className="flex flex-wrap gap-1 border-b border-slate-200 pb-2">
                {[
                  { id: 'overview', label: 'Overview & FSSAI' },
                  { id: 'customers', label: `Customers (${detailCustomers.length})` },
                  { id: 'orders', label: `Orders (${detailOrders.length})` },
                  { id: 'kyc', label: `KYC Docs (${detailDocs.length})` },
                  { id: 'credit', label: 'Credit & Aging' },
                  { id: 'ledger', label: 'Account Ledger & Payments' },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setDetailTab(t.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      detailTab === t.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Tab Content */}
              {detailTab === 'overview' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                    <h4 className="font-bold text-slate-800 uppercase text-[11px] tracking-wider">Business & Contact</h4>
                    <div className="flex items-center gap-2 text-slate-600"><Phone className="h-3.5 w-3.5 text-slate-400" /><a href={`tel:${activeFran?.phone}`} className="hover:underline font-mono">{activeFran?.phone || 'N/A'}</a></div>
                    <div className="flex items-center gap-2 text-slate-600"><Mail className="h-3.5 w-3.5 text-slate-400" /><a href={`mailto:${activeFran?.email}`} className="hover:underline">{activeFran?.email || 'N/A'}</a></div>
                    <div className="flex items-center gap-2 text-slate-600"><MapPin className="h-3.5 w-3.5 text-slate-400" /><span>{activeFran?.address || activeFran?.city || 'N/A'}</span></div>
                    <div className="pt-2 grid grid-cols-2 gap-2 text-[11px]">
                      <div className="rounded bg-slate-50 p-2"><span className="text-slate-400 block">Security Deposit</span><strong>₹{Number(activeFran?.security_deposit || 0).toLocaleString('en-IN')}</strong></div>
                      <div className="rounded bg-slate-50 p-2"><span className="text-slate-400 block">Commission Rate</span><strong>{activeFran?.commission || 0}%</strong></div>
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <h4 className="font-bold text-slate-800 uppercase text-[11px] tracking-wider">FSSAI Regulatory Compliance</h4>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold">{activeFran?.fssai_verification_status || 'PENDING'}</span>
                    </div>
                    <p className="text-slate-600">License No: <strong className="font-mono text-slate-900">{activeFran?.fssai_number || 'Not Uploaded'}</strong></p>
                    <p className="text-slate-600">Official Name: <strong>{activeFran?.fssai_business_name || activeFran?.business_name || 'N/A'}</strong></p>
                    <p className="text-slate-600">Expiry Date: <strong>{activeFran?.fssai_expiry_date || 'N/A'}</strong></p>
                    <div className="pt-2 flex flex-wrap gap-2">
                      {activeFran?.fssai_certificate_url && (
                        <button
                          onClick={() => handleOpenDocument(activeFran.fssai_certificate_url, 'FSSAI Certificate')}
                          className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2.5 py-1.5 font-semibold text-sky-700 hover:bg-sky-100 cursor-pointer"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          <span>View Certificate</span>
                        </button>
                      )}
                      <a
                        href="https://foscos.fssai.gov.in/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-200"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>FoSCoS Portal</span>
                      </a>
                    </div>
                  </div>
                </div>
              )}

              {detailTab === 'customers' && (
                <div className="space-y-3">
                  <input
                    type="text"
                    value={detailCustomerSearch}
                    onChange={(e) => setDetailCustomerSearch(e.target.value)}
                    placeholder="Filter linked customers..."
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  />
                  {filteredCustomers.length === 0 ? (
                    <p className="text-center text-slate-400 py-8">No customers linked to this franchise yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto border border-slate-200 rounded-xl">
                      {filteredCustomers.map((c) => (
                        <div key={c.id} className="p-3 flex items-center justify-between">
                          <div>
                            <p className="font-bold text-slate-900">{c.name} <span className="font-mono text-[10px] text-slate-400">{c.customer_code}</span></p>
                            <p className="text-[11px] text-slate-500">{c.phone} • {c.zone || c.city || 'No zone'}</p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {c.is_registered_here && <span className="rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">Registered</span>}
                            {c.is_served_here && <span className="rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">Serving</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {detailTab === 'orders' && (
                <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-xl">
                  {detailOrders.length === 0 ? (
                    <p className="text-center text-slate-400 py-8">No customer orders recorded for this franchise.</p>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                        <tr>
                          <th className="p-2.5">Order</th>
                          <th className="p-2.5">Customer</th>
                          <th className="p-2.5">Amount</th>
                          <th className="p-2.5">Status</th>
                          <th className="p-2.5">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {detailOrders.map((o) => (
                          <tr key={o.id}>
                            <td className="p-2.5 font-semibold text-sky-600">{o.order_code || `#${o.id}`}</td>
                            <td className="p-2.5">{o.customer_name}</td>
                            <td className="p-2.5 font-bold">₹{Number(o.amount || 0).toLocaleString('en-IN')}</td>
                            <td className="p-2.5"><StatusBadge status={o.status} /></td>
                            <td className="p-2.5 text-slate-500">{o.order_date}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {detailTab === 'kyc' && (
                <div className="space-y-3">
                  {canEdit && (
                    <form onSubmit={handleUploadKycDoc} className="rounded-xl border border-slate-200 bg-slate-50 p-3 grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Document Type</label>
                        <select value={kycUploadType} onChange={(e) => setKycUploadType(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white text-xs">
                          <option value="FSSAI_CERTIFICATE">FSSAI Certificate</option>
                          <option value="GST">GST Certificate</option>
                          <option value="PAN">PAN Card</option>
                          <option value="AADHAAR">Aadhaar Card</option>
                          <option value="TRADE_LICENSE">Trade License</option>
                          <option value="AGREEMENT">Distributor Agreement</option>
                          <option value="OTHER">Other KYC Document</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Document Number</label>
                        <input value={kycUploadNumber} onChange={(e) => setKycUploadNumber(e.target.value)} placeholder="Optional ID #" className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white text-xs" />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">File (PDF/JPG/PNG)</label>
                        <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={(e) => setKycUploadFile(e.target.files?.[0] || null)} className="w-full text-[11px]" />
                      </div>
                      <button type="submit" disabled={kycUploading || !kycUploadFile} className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 cursor-pointer">
                        {kycUploading ? 'Uploading...' : '+ Upload Document'}
                      </button>
                    </form>
                  )}
                  {detailDocs.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 p-6 text-center text-slate-400">
                      No uploaded KYC documents found for this dealer.
                    </div>
                  ) : (
                    detailDocs.map((doc) => (
                      <div key={doc.id} className="rounded-xl border border-slate-200 p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <FileText className="h-4 w-4 text-sky-600" />
                            <span className="font-bold text-slate-900">{doc.document_type_display || doc.document_type}</span>
                            <StatusBadge status={doc.verification_status || 'PENDING'} />
                            {doc.file_exists === false && (
                              <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                                File missing on server
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            No: <span className="font-mono">{doc.document_number || 'N/A'}</span> • Version v{doc.version || 1}
                            {doc.uploaded_at && ` • Uploaded ${new Date(doc.uploaded_at).toLocaleDateString()}`}
                            {doc.rejection_reason && <span className="text-rose-600 block">Rejection Reason: {doc.rejection_reason}</span>}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          {doc.document_url && (
                            <button
                              onClick={() => handleOpenDocument(doc.document_url, doc.document_type_display || doc.document_type, doc.download_url)}
                              className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2.5 py-1.5 font-semibold text-sky-700 hover:bg-sky-100 cursor-pointer"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>View</span>
                            </button>
                          )}
                          {canEdit && doc.verification_status !== 'VERIFIED' && (
                            <button
                              onClick={() => handleVerifyDoc(doc.id, 'VERIFIED')}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                            >
                              <Check className="h-3.5 w-3.5" />
                              <span>Verify</span>
                            </button>
                          )}
                          {canEdit && doc.verification_status !== 'REJECTED' && (
                            <button
                              onClick={() => {
                                setRejectDocModal(doc);
                                setRejectDocReason('');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1.5 font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                              <span>Reject</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {detailTab === 'credit' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <form onSubmit={handleSaveCredit} className="rounded-xl border border-slate-200 p-4 space-y-3">
                    <h4 className="font-bold text-slate-900">Edit Credit & Billing Terms</h4>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Credit Limit (₹)</label>
                      <input
                        type="number"
                        value={creditForm.credit_limit}
                        onChange={(e) => setCreditForm({ ...creditForm, credit_limit: e.target.value })}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Payment Terms (Days)</label>
                      <input
                        type="number"
                        value={creditForm.payment_terms_days}
                        onChange={(e) => setCreditForm({ ...creditForm, payment_terms_days: e.target.value })}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Credit Account Status</label>
                      <select
                        value={creditForm.credit_status}
                        onChange={(e) => setCreditForm({ ...creditForm, credit_status: e.target.value })}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs bg-white"
                      >
                        <option value="ACTIVE">ACTIVE</option>
                        <option value="ON_HOLD">ON_HOLD</option>
                        <option value="BLOCKED">BLOCKED</option>
                      </select>
                    </div>
                    <button
                      type="submit"
                      disabled={savingCredit}
                      className="w-full rounded-lg bg-sky-600 py-2 font-bold text-white hover:bg-sky-700 cursor-pointer disabled:opacity-50"
                    >
                      {savingCredit ? 'Saving...' : 'Save Credit Profile'}
                    </button>
                  </form>

                  <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                    <h4 className="font-bold text-slate-900">Receivables Aging Buckets</h4>
                    {detailAging ? (
                      <div className="space-y-2">
                        {[
                          ['Current (0–30 days)', detailAging['0_30'] ?? detailAging.current ?? 0],
                          ['31–60 Days', detailAging['31_60'] ?? 0],
                          ['61–90 Days', detailAging['61_90'] ?? 0],
                          ['Over 90 Days', detailAging['90_plus'] ?? detailAging.over_90 ?? 0],
                        ].map(([label, amt]) => (
                          <div key={label} className="flex items-center justify-between rounded-lg bg-slate-50 p-2.5">
                            <span className="text-slate-600">{label}</span>
                            <span className="font-bold text-slate-900">₹{Number(amt || 0).toLocaleString('en-IN')}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-slate-400">No overdue aging buckets recorded.</p>
                    )}
                  </div>
                </div>
              )}

              {detailTab === 'ledger' && activeFran?.id && (
                <FranchiseAccountsLedgerTab initialDealerId={activeFran.id} />
              )}
            </div>
          )}
        </Modal>
      )}

      {/* ADD / EDIT FRANCHISE MODAL */}
      <Modal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingId ? 'Edit Franchise Partner' : 'Onboard New Franchise Partner'}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSaveFranchise} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Owner Name *</label>
              <input required value={formState.owner_name} onChange={(e) => setFormState({ ...formState, owner_name: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Business Name *</label>
              <input required value={formState.business_name} onChange={(e) => setFormState({ ...formState, business_name: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Phone Number *</label>
              <input required value={formState.phone} onChange={(e) => setFormState({ ...formState, phone: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Email *</label>
              <input required type="email" value={formState.email} onChange={(e) => setFormState({ ...formState, email: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">City *</label>
              <input required value={formState.city} onChange={(e) => setFormState({ ...formState, city: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Assigned Territory</label>
              <input value={formState.territory} onChange={(e) => setFormState({ ...formState, territory: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Full Address</label>
            <input value={formState.address} onChange={(e) => setFormState({ ...formState, address: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">GSTIN</label>
              <input value={formState.gst_number} onChange={(e) => setFormState({ ...formState, gst_number: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">PAN Number</label>
              <input value={formState.pan_number} onChange={(e) => setFormState({ ...formState, pan_number: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Security Deposit (₹)</label>
              <input type="number" value={formState.security_deposit} onChange={(e) => setFormState({ ...formState, security_deposit: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Commission (%)</label>
              <input type="number" step="0.1" value={formState.commission} onChange={(e) => setFormState({ ...formState, commission: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            {!editingId ? (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Initial Login Password *</label>
                <input required minLength={6} type="password" value={formState.password} onChange={(e) => setFormState({ ...formState, password: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
              </div>
            ) : (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Status</label>
                <select value={formState.status} onChange={(e) => setFormState({ ...formState, status: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white">
                  <option value="approved">Approved</option>
                  <option value="pending">Pending</option>
                  <option value="rejected">Rejected</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button type="button" onClick={() => setFormOpen(false)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600 cursor-pointer">Cancel</button>
            <button type="submit" disabled={savingForm} className="rounded-lg bg-sky-600 px-5 py-2 font-bold text-white hover:bg-sky-700 cursor-pointer disabled:opacity-50">
              {savingForm ? 'Saving...' : editingId ? 'Save Changes' : 'Create Franchise'}
            </button>
          </div>
        </form>
      </Modal>

      {/* VERIFY FSSAI MODAL */}
      <Modal
        isOpen={!!fssaiModalDealer}
        onClose={() => setFssaiModalDealer(null)}
        title={`Verify FSSAI Compliance — ${fssaiModalDealer?.business_name || fssaiModalDealer?.franchise_name || ''}`}
      >
        <form onSubmit={handleVerifyFssai} className="space-y-3 text-xs">
          <div className="flex items-center justify-between rounded-xl bg-slate-50 border border-slate-200 p-3">
            <div>
              <span className="text-[10px] uppercase text-slate-400 font-bold block">Submitted License Number</span>
              <span className="font-mono font-bold text-sm text-slate-900">{fssaiModalDealer?.fssai_number || 'Not provided'}</span>
            </div>
            <div className="flex gap-2">
              {fssaiModalDealer?.fssai_certificate_url && (
                <button
                  type="button"
                  onClick={() => handleOpenDocument(fssaiModalDealer.fssai_certificate_url, 'FSSAI Certificate Preview')}
                  className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2.5 py-1.5 font-semibold text-sky-700 hover:bg-sky-100 cursor-pointer"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>Preview Cert</span>
                </button>
              )}
              <a
                href="https://foscos.fssai.gov.in/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg bg-slate-200 px-2.5 py-1.5 font-semibold text-slate-800 hover:bg-slate-300"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>FoSCoS</span>
              </a>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Compliance Decision</label>
            <select value={fssaiForm.decision} onChange={(e) => setFssaiForm({ ...fssaiForm, decision: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white">
              <option value="VERIFIED">Verified (Authentic License)</option>
              <option value="NEEDS_REVIEW">Needs Review / Resubmission</option>
              <option value="FAILED">Failed / Rejected</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Official FoSCoS Business Name</label>
            <input value={fssaiForm.official_business_name} onChange={(e) => setFssaiForm({ ...fssaiForm, official_business_name: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">License Expiry Date</label>
            <input type="date" value={fssaiForm.expiry_date} onChange={(e) => setFssaiForm({ ...fssaiForm, expiry_date: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
          </div>
          {fssaiForm.decision !== 'VERIFIED' && (
            <div>
              <label className="block font-semibold text-rose-700 mb-1">Rejection / Review Reason *</label>
              <textarea required rows={2} value={fssaiForm.rejection_reason} onChange={(e) => setFssaiForm({ ...fssaiForm, rejection_reason: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
          )}
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Internal Audit Notes</label>
            <textarea rows={2} value={fssaiForm.notes} onChange={(e) => setFssaiForm({ ...fssaiForm, notes: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setFssaiModalDealer(null)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600 cursor-pointer">Cancel</button>
            <button type="submit" disabled={savingFssai} className="rounded-lg bg-emerald-600 px-5 py-2 font-bold text-white hover:bg-emerald-700 cursor-pointer">
              {savingFssai ? 'Saving...' : 'Submit Verification'}
            </button>
          </div>
        </form>
      </Modal>

      {/* REJECT KYC DOCUMENT MODAL */}
      <Modal isOpen={!!rejectDocModal} onClose={() => setRejectDocModal(null)} title="Reject KYC Document">
        <div className="space-y-3 text-xs">
          <p className="text-slate-600">Provide mandatory rejection reason for <strong>{rejectDocModal?.document_type_display || rejectDocModal?.document_type}</strong>:</p>
          <textarea
            rows={3}
            value={rejectDocReason}
            onChange={(e) => setRejectDocReason(e.target.value)}
            placeholder="e.g. Blurry scan, expired license, mismatched proprietor name..."
            className="w-full rounded-lg border border-slate-200 px-3 py-2"
          />
          <div className="flex justify-end gap-2">
            <button onClick={() => setRejectDocModal(null)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600">Cancel</button>
            <button
              onClick={() => handleVerifyDoc(rejectDocModal.id, 'REJECTED', rejectDocReason)}
              disabled={!rejectDocReason.trim()}
              className="rounded-lg bg-rose-600 px-4 py-2 font-bold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              Confirm Reject
            </button>
          </div>
        </div>
      </Modal>

      {/* DOCUMENT PREVIEW MODAL */}
      <Modal
        isOpen={!!docPreview}
        onClose={closeDocPreview}
        title={docPreview?.title || 'Document Viewer'}
        maxWidth="max-w-4xl"
      >
        {docPreview && (
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleDownloadPreviewBlob}
                disabled={docPreviewLoading}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download Original</span>
              </button>
              {docPreview.blobUrl && (
                <button
                  type="button"
                  onClick={() => window.open(docPreview.blobUrl, '_blank', 'noopener,noreferrer')}
                  className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-700"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Open in Browser</span>
                </button>
              )}
            </div>
            {docPreviewLoading ? (
              <div className="h-[55vh] flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500">
                Loading encrypted document stream...
              </div>
            ) : docPreview.error ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-center text-rose-700">
                <p className="font-bold">Document Preview Error</p>
                <p className="mt-1">{docPreview.error}</p>
              </div>
            ) : docPreview.mimeType.startsWith('image/') ? (
              <div className="max-h-[65vh] w-full rounded-xl border border-slate-200 bg-slate-900/5 p-4 flex items-center justify-center overflow-auto">
                <img src={docPreview.blobUrl} alt={docPreview.title} className="max-h-[60vh] w-auto object-contain rounded shadow-sm" />
              </div>
            ) : (
              <div className="h-[65vh] w-full rounded-xl border border-slate-200 overflow-hidden bg-slate-100">
                <iframe title={docPreview.title} src={docPreview.blobUrl || ''} className="w-full h-full border-0" />
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* ADMIN PASSWORD RESET MODAL */}
      <Modal
        isOpen={!!resetPwdDealer}
        onClose={() => setResetPwdDealer(null)}
        title={`Admin Assisted Password Reset — ${resetPwdDealer?.business_name || ''}`}
      >
        {resetTempPwd ? (
          <div className="space-y-4 text-xs">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <p className="font-bold text-emerald-900">Temporary Password Issued</p>
              <p className="text-emerald-700 mt-1">Share this credential securely with the franchise partner. They must reset it on next login.</p>
              <div className="mt-3 rounded-lg bg-white border border-emerald-200 p-3 font-mono text-base font-bold text-center text-slate-900 select-all">
                {resetTempPwd}
              </div>
            </div>
            <button onClick={() => setResetPwdDealer(null)} className="w-full rounded-lg bg-slate-900 py-2 font-bold text-white cursor-pointer">Done</button>
          </div>
        ) : (
          <form onSubmit={handleResetPassword} className="space-y-3 text-xs">
            <p className="text-slate-600">Enter identity verification reason (min 5 characters) to issue a new temporary password:</p>
            <textarea
              required
              minLength={5}
              rows={3}
              value={resetReason}
              onChange={(e) => setResetReason(e.target.value)}
              placeholder="e.g. Verified proprietor phone & GSTIN over official support call"
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setResetPwdDealer(null)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600">Cancel</button>
              <button type="submit" disabled={resettingPwd} className="rounded-lg bg-amber-600 px-4 py-2 font-bold text-white hover:bg-amber-700 disabled:opacity-50">
                {resettingPwd ? 'Generating...' : 'Generate Temp Password'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
