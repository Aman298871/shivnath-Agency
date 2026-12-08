import React, { useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  RefreshCw,
  Search,
  Eye,
  Download,
  ExternalLink,
  CheckCircle2,
  XCircle,
  Clock,
  FileWarning,
  Upload,
  History,
  FileText,
} from 'lucide-react';
import apiClient from '../api/client';
import { useAuth } from '../context/AuthContext';
import Modal from '../components/common/Modal';
import { normalizeApiResourceUrl } from '../utils/authUrl';

const STATUS_META = {
  VERIFIED: {
    label: 'Verified',
    group: 'VERIFIED',
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    desc: 'Authoritatively verified',
  },
  APPROVED_WITH_EXCEPTION: {
    label: 'Approved with Exception',
    group: 'EXCEPTION_APPROVED',
    badge: 'bg-amber-100 text-amber-900 border-amber-300',
    desc: 'Temporary / controlled exception (NOT Verified)',
  },
  UNDER_REVIEW: {
    label: 'Under Review',
    group: 'TECHNICAL_OR_REVIEW',
    badge: 'bg-sky-100 text-sky-800 border-sky-200',
    desc: 'Verification could not be auto-completed; queued for Admin review',
  },
  PENDING_VERIFICATION: {
    label: 'Pending Verification',
    group: 'PENDING',
    badge: 'bg-slate-100 text-slate-700 border-slate-200',
    desc: 'Awaiting initial verification check',
  },
  VERIFICATION_SERVICE_UNAVAILABLE: {
    label: 'Service Unavailable',
    group: 'TECHNICAL_OR_REVIEW',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
    desc: 'External verification service failed/timed out (not marked invalid)',
  },
  INVALID_CERTIFICATE: {
    label: 'Invalid Certificate',
    group: 'PROBLEM',
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
    desc: 'Certificate number/record failed validation',
  },
  EXPIRED: {
    label: 'Expired',
    group: 'PROBLEM',
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
    desc: 'FSSAI license validity date has passed',
  },
  DOCUMENT_UNREADABLE: {
    label: 'Document Unreadable',
    group: 'PROBLEM',
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
    desc: 'Uploaded certificate is corrupt, empty, or illegible',
  },
  BUSINESS_DETAILS_MISMATCH: {
    label: 'Details Mismatch',
    group: 'PROBLEM',
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
    desc: 'Business name or details do not match FSSAI record',
  },
  CORRECTION_REQUIRED: {
    label: 'Correction Required',
    group: 'PROBLEM',
    badge: 'bg-orange-100 text-orange-800 border-orange-200',
    desc: 'Franchise must correct details or re-upload certificate',
  },
  REJECTED: {
    label: 'Rejected',
    group: 'PROBLEM',
    badge: 'bg-red-100 text-red-900 border-red-300',
    desc: 'Rejected by Administrator',
  },
  NOT_SUBMITTED: {
    label: 'Not Submitted',
    group: 'NOT_SUBMITTED',
    badge: 'bg-slate-100 text-slate-600 border-slate-200',
    desc: 'No FSSAI number or document uploaded',
  },
};

const FILTER_TABS = [
  { key: 'ALL', label: 'All' },
  { key: 'NEEDS_ACTION', label: 'Needs Action' },
  { key: 'UNDER_REVIEW', label: 'Under Review' },
  { key: 'VERIFICATION_SERVICE_UNAVAILABLE', label: 'Service Unavailable' },
  { key: 'INVALID_CERTIFICATE', label: 'Invalid' },
  { key: 'EXPIRED', label: 'Expired' },
  { key: 'DOCUMENT_UNREADABLE', label: 'Unreadable' },
  { key: 'BUSINESS_DETAILS_MISMATCH', label: 'Mismatch' },
  { key: 'CORRECTION_REQUIRED', label: 'Correction Required' },
  { key: 'REJECTED', label: 'Rejected' },
  { key: 'APPROVED_WITH_EXCEPTION', label: 'Exception Approved' },
  { key: 'VERIFIED', label: 'Verified' },
  { key: 'NOT_SUBMITTED', label: 'Not Submitted' },
];

export default function FSSAIVerificationReview() {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState({});
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [selectedItem, setSelectedItem] = useState(null);
  const [previewDocUrl, setPreviewDocUrl] = useState('');
  const [previewBlob, setPreviewBlob] = useState({ url: '', mimeType: '', loading: false, error: '' });
  const [actionType, setActionType] = useState('mark_verified');
  const [actionForm, setActionForm] = useState({
    reason: '',
    notes: '',
    evidence: '',
    official_business_name: '',
    official_reference: '',
    official_expiry_date: '',
    exception_expiry_date: '',
    confirm_authoritative_check: false,
  });
  const [reuploadFile, setReuploadFile] = useState(null);
  const [reuploadNumber, setReuploadNumber] = useState('');
  const [reuploadExpiry, setReuploadExpiry] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    if (!previewDocUrl) {
      setPreviewBlob({ url: '', mimeType: '', loading: false, error: '' });
      return () => {};
    }
    const fetchPreview = async () => {
      setPreviewBlob({ url: '', mimeType: '', loading: true, error: '' });
      try {
        const reqUrl = normalizeApiResourceUrl(previewDocUrl);
        const resp = await apiClient.get(reqUrl, { responseType: 'blob' });
        const rawMime = (resp.headers?.['content-type'] || resp.data?.type || '').toLowerCase();
        const mime =
          rawMime && rawMime !== 'application/octet-stream'
            ? rawMime
            : previewDocUrl.toLowerCase().includes('.pdf')
            ? 'application/pdf'
            : 'image/jpeg';
        const typedBlob = new Blob([resp.data], { type: mime });
        objectUrl = URL.createObjectURL(typedBlob);
        if (active) {
          setPreviewBlob({ url: objectUrl, mimeType: mime, loading: false, error: '' });
        } else {
          URL.revokeObjectURL(objectUrl);
        }
      } catch (err) {
        if (active) {
          setPreviewBlob({
            url: '',
            mimeType: '',
            loading: false,
            error: err.response?.data?.detail || err.message || 'Unable to load certificate preview.',
          });
        }
      }
    };
    fetchPreview();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [previewDocUrl]);

  const handleDownloadFssaiBlob = async (rawDownloadUrl) => {
    if (!rawDownloadUrl) return;
    try {
      const reqUrl = normalizeApiResourceUrl(rawDownloadUrl);
      const resp = await apiClient.get(reqUrl, { responseType: 'blob' });
      const mime = (resp.headers?.['content-type'] || 'application/octet-stream').toLowerCase();
      const ext = mime.includes('pdf') ? 'pdf' : mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
      const typedBlob = new Blob([resp.data], { type: mime });
      const tempUrl = URL.createObjectURL(typedBlob);
      const a = document.createElement('a');
      a.href = tempUrl;
      a.download = `FSSAI_${selectedItem?.franchise_id || 'certificate'}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(tempUrl), 5000);
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.detail || err.message || 'Failed to download certificate.' });
    }
  };

  const isAuthorizedAdmin = useMemo(() => {
    const role = (user?.role || '').toLowerCase();
    return role === 'admin' || role === 'super_admin' || user?.is_superuser || user?.is_staff;
  }, [user]);

  const fetchQueue = async () => {
    setLoading(true);
    try {
      const res = await apiClient.get('/api/accounts/fssai/review-queue/', {
        params: { status: statusFilter, search: search.trim() || undefined },
      });
      const list = res.data?.results || [];
      setItems(list);
      setSummary(res.data?.summary || {});
      if (selectedItem) {
        const updated = list.find((x) => x.franchise_id === selectedItem.franchise_id);
        if (updated) {
          setSelectedItem(updated);
          setPreviewDocUrl(updated.document?.document_url || '');
        }
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || err.message || 'Failed to load FSSAI review queue.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchQueue();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  const openReviewModal = (item) => {
    setSelectedItem(item);
    setPreviewDocUrl(item.document?.document_url || '');
    setActionType('mark_verified');
    setActionForm({
      reason: item.fssai_rejection_reason || '',
      notes: item.fssai_notes || '',
      evidence: item.fssai_exception_evidence || '',
      official_business_name: item.fssai_business_name || item.business_name || '',
      official_reference: '',
      official_expiry_date: item.fssai_expiry_date || '',
      exception_expiry_date: item.fssai_exception_expiry_date || '',
      confirm_authoritative_check: false,
    });
    setReuploadFile(null);
    setReuploadNumber(item.fssai_number || '');
    setReuploadExpiry(item.fssai_expiry_date || '');
    setFeedback({ type: '', text: '' });
  };

  const handleQuickRetry = async (franchiseId) => {
    setSubmitting(true);
    setFeedback({ type: '', text: '' });
    try {
      const res = await apiClient.post(`/api/accounts/fssai/${franchiseId}/review/`, {
        action: 'retry',
      });
      setFeedback({ type: 'success', text: res.data?.message || 'Verification re-run completed.' });
      await fetchQueue();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || err.message || 'Retry verification failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitAction = async (e) => {
    e.preventDefault();
    if (!selectedItem) return;
    setSubmitting(true);
    setFeedback({ type: '', text: '' });
    try {
      const payload = {
        action: actionType,
        reason: actionForm.reason,
        notes: actionForm.notes,
        evidence: actionForm.evidence,
        official_business_name: actionForm.official_business_name,
        official_reference: actionForm.official_reference,
        official_expiry_date: actionForm.official_expiry_date || null,
        exception_expiry_date: actionForm.exception_expiry_date || null,
        confirm_authoritative_check: actionForm.confirm_authoritative_check,
      };
      const res = await apiClient.post(
        `/api/accounts/fssai/${selectedItem.franchise_id}/review/`,
        payload
      );
      setFeedback({ type: 'success', text: res.data?.message || 'FSSAI review decision saved.' });
      if (res.data?.data) {
        setSelectedItem(res.data.data);
        setPreviewDocUrl(res.data.data.document?.document_url || '');
      }
      await fetchQueue();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || err.message || 'Failed to apply FSSAI action.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReplacementUpload = async (e) => {
    e.preventDefault();
    if (!selectedItem || !reuploadFile) {
      setFeedback({ type: 'error', text: 'Please select a replacement PDF/image certificate file.' });
      return;
    }
    setSubmitting(true);
    setFeedback({ type: '', text: '' });
    try {
      const fd = new FormData();
      fd.append('franchise_id', selectedItem.franchise_id);
      fd.append('document_file', reuploadFile);
      if (reuploadNumber.trim()) fd.append('fssai_number', reuploadNumber.trim());
      if (reuploadExpiry) fd.append('fssai_expiry_date', reuploadExpiry);
      const res = await apiClient.post('/api/accounts/fssai/reupload/', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setFeedback({
        type: 'success',
        text: `Replacement certificate uploaded (v${res.data?.version || '?'}). ${res.data?.message || ''}`,
      });
      setReuploadFile(null);
      if (res.data?.data) {
        setSelectedItem(res.data.data);
        setPreviewDocUrl(res.data.data.document?.document_url || '');
      }
      await fetchQueue();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || err.message || 'Replacement upload failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const renderBadge = (status) => {
    const code = (status || 'PENDING_VERIFICATION').toUpperCase();
    const meta = STATUS_META[code] || {
      label: code.replaceAll('_', ' '),
      badge: 'bg-slate-100 text-slate-700 border-slate-200',
    };
    return (
      <span
        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${meta.badge}`}
        title={meta.desc || ''}
      >
        {meta.label}
      </span>
    );
  };

  const isPdfUrl = (url) => (url || '').toLowerCase().includes('.pdf');

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="h-6 w-6 text-sky-600" />
            FSSAI Verification Review Queue
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Inspect certificates, resolve verification problems or service outages, and manage controlled manual exceptions.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="https://foscos.fssai.gov.in/"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ExternalLink className="h-3.5 w-3.5 text-sky-600" />
            Open FoSCoS Portal
          </a>
          <button
            onClick={fetchQueue}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Queue
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Needs Admin Review</p>
          <p className="mt-1 text-2xl font-bold text-amber-600">{summary.NEEDS_ACTION || 0}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Verified</p>
          <p className="mt-1 text-2xl font-bold text-emerald-600">{summary.VERIFIED || 0}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Approved w/ Exception</p>
          <p className="mt-1 text-2xl font-bold text-orange-600">{summary.APPROVED_WITH_EXCEPTION || 0}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Service Unavailable</p>
          <p className="mt-1 text-2xl font-bold text-sky-600">{summary.VERIFICATION_SERVICE_UNAVAILABLE || 0}</p>
        </div>
      </div>

      {feedback.text && !selectedItem && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            feedback.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Search + Status Filter Tabs */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            fetchQueue();
          }}
          className="flex flex-col gap-2 sm:flex-row sm:items-center"
        >
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by franchise name, owner, city, or 14-digit FSSAI number..."
              className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Search
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {FILTER_TABS.map((tab) => {
            const count = summary[tab.key];
            const active = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => setStatusFilter(tab.key)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {tab.label}
                {typeof count === 'number' ? ` (${count})` : ''}
              </button>
            );
          })}
        </div>
      </div>

      {/* Queue Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Franchise / Application</th>
                <th className="px-4 py-3">FSSAI & Expiry</th>
                <th className="px-4 py-3">Verification Status</th>
                <th className="px-4 py-3">Reason / Last Outcome</th>
                <th className="px-4 py-3">Attempts & Doc</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    Loading FSSAI verification queue...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    No franchise FSSAI records match the current filter.
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={item.franchise_id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{item.business_name}</div>
                      <div className="text-xs text-slate-500">
                        {item.application_id} • {item.owner_name} • {item.city}
                      </div>
                      <div className="mt-0.5 text-[11px] uppercase tracking-wide text-slate-400">
                        App status: {item.application_status}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs font-semibold text-slate-800">
                        {item.fssai_number || 'Not provided'}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Expiry: {item.fssai_expiry_date || 'Not set'}
                      </div>
                      {item.is_duplicate && (
                        <div className="mt-1 inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
                          <AlertTriangle className="h-3 w-3" /> Duplicate: {item.duplicate_franchise}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {renderBadge(item.fssai_verification_status)}
                      {item.fssai_exception_approved && (
                        <div className="mt-1 text-[11px] font-semibold text-orange-700">
                          Exception by {item.fssai_exception_approved_by || 'Admin'}
                          {item.fssai_exception_expiry_date ? ` (until ${item.fssai_exception_expiry_date})` : ''}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 max-w-xs">
                      <p className="text-xs text-slate-600 line-clamp-2">
                        {item.fssai_rejection_reason || item.fssai_notes || 'No issues logged'}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Source: {item.fssai_verification_source || 'N/A'}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <div>Attempts: {item.fssai_verification_attempts || 0}</div>
                      {item.document ? (
                        <div className="text-slate-500">Doc v{item.document.version || 1}</div>
                      ) : (
                        <div className="text-rose-500">No file</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                      <button
                        onClick={() => handleQuickRetry(item.franchise_id)}
                        disabled={submitting}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                        title="Re-run verification check"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Retry
                      </button>
                      <button
                        onClick={() => openReviewModal(item)}
                        className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Review
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Review & Audit Modal */}
      {selectedItem && (
        <Modal
          isOpen={!!selectedItem}
          onClose={() => setSelectedItem(null)}
          title={`FSSAI Review — ${selectedItem.business_name} (${selectedItem.application_id})`}
          size="xl"
        >
          <div className="space-y-5 max-h-[80vh] overflow-y-auto pr-1">
            {feedback.text && (
              <div
                className={`rounded-lg border px-4 py-2.5 text-sm ${
                  feedback.type === 'error'
                    ? 'border-rose-200 bg-rose-50 text-rose-800'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                }`}
              >
                {feedback.text}
              </div>
            )}

            {/* Status & Problem / Exception Banner */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div>
                <div className="flex items-center gap-2">
                  {renderBadge(selectedItem.fssai_verification_status)}
                  <span className="text-xs font-mono text-slate-600">
                    FSSAI #{selectedItem.fssai_number || 'N/A'}
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-slate-600">
                  {selectedItem.fssai_rejection_reason || selectedItem.fssai_notes || 'Ready for review.'}
                </p>
              </div>
              <div className="text-right text-xs text-slate-500">
                <div>Attempts: {selectedItem.fssai_verification_attempts || 0}</div>
                <div>Expiry: {selectedItem.fssai_expiry_date || 'Not specified'}</div>
              </div>
            </div>

            {selectedItem.fssai_exception_approved && (
              <div className="rounded-xl border border-orange-300 bg-orange-50 p-3 text-xs text-orange-900">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-orange-600" />
                  Controlled Manual Exception Active (Distinct from VERIFIED)
                </div>
                <p className="mt-1">Reason: {selectedItem.fssai_exception_reason}</p>
                <p>Evidence: {selectedItem.fssai_exception_evidence || 'N/A'}</p>
                {selectedItem.fssai_exception_expiry_date && (
                  <p>Temporary Review Expiry: {selectedItem.fssai_exception_expiry_date}</p>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              {/* Left: Certificate Preview & Replacement Upload */}
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                      <FileText className="h-4 w-4 text-sky-600" />
                      Uploaded Certificate
                    </span>
                    {selectedItem.document?.download_url && (
                      <button
                        type="button"
                        onClick={() => handleDownloadFssaiBlob(selectedItem.document.download_url)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 hover:underline"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download
                      </button>
                    )}
                  </div>

                  {selectedItem.document_versions?.length > 1 && (
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {selectedItem.document_versions.map((dv) => (
                        <button
                          key={dv.id}
                          type="button"
                          onClick={() => setPreviewDocUrl(dv.document_url)}
                          className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                            previewDocUrl === dv.document_url
                              ? 'bg-sky-600 text-white'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          v{dv.version} ({dv.verification_status})
                        </button>
                      ))}
                    </div>
                  )}

                  {previewDocUrl ? (
                    previewBlob.loading ? (
                      <div className="flex h-72 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-500">
                        Loading authenticated certificate preview...
                      </div>
                    ) : previewBlob.error ? (
                      <div className="flex h-48 flex-col items-center justify-center rounded-lg border border-rose-200 bg-rose-50 p-4 text-center text-xs text-rose-700">
                        <FileWarning className="h-7 w-7 mb-1 text-rose-500" />
                        <span className="font-semibold">{previewBlob.error}</span>
                      </div>
                    ) : previewBlob.mimeType.includes('pdf') ? (
                      <iframe
                        title="FSSAI Certificate PDF"
                        src={previewBlob.url}
                        className="h-72 w-full rounded-lg border border-slate-200 bg-slate-100"
                      />
                    ) : (
                      <img
                        src={previewBlob.url}
                        alt="FSSAI Certificate"
                        className="max-h-72 w-full rounded-lg border border-slate-200 object-contain bg-slate-50"
                      />
                    )
                  ) : (
                    <div className="flex h-48 flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 text-xs text-slate-400">
                      <FileWarning className="h-8 w-8 mb-1 text-slate-300" />
                      No FSSAI certificate document uploaded
                    </div>
                  )}
                </div>

                {/* Replacement Upload Form */}
                <form onSubmit={handleReplacementUpload} className="rounded-xl border border-slate-200 p-3 space-y-2.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <Upload className="h-4 w-4 text-sky-600" />
                    Upload Replacement Certificate (New Version)
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={reuploadNumber}
                      onChange={(e) => setReuploadNumber(e.target.value)}
                      placeholder="14-digit FSSAI #"
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="date"
                      value={reuploadExpiry}
                      onChange={(e) => setReuploadExpiry(e.target.value)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.webp"
                    onChange={(e) => setReuploadFile(e.target.files?.[0] || null)}
                    className="w-full text-xs text-slate-600"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    Upload & Re-run Verification
                  </button>
                </form>
              </div>

              {/* Right: Role-Gated Admin Review Actions */}
              <div className="space-y-4">
                {isAuthorizedAdmin ? (
                  <form onSubmit={handleSubmitAction} className="rounded-xl border border-slate-200 p-4 space-y-3">
                    <div className="text-xs font-bold uppercase tracking-wider text-slate-700">
                      Admin Verification Decision
                    </div>

                    <select
                      value={actionType}
                      onChange={(e) => setActionType(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-800"
                    >
                      <option value="mark_verified">Mark Verified (Authoritative Check)</option>
                      <option value="retry">Retry Automated Verification</option>
                      <option value="request_correction">Request Correction from Franchise</option>
                      <option value="request_reupload">Request Clearer / Renewed Upload</option>
                      <option value="reject">Reject Certificate</option>
                      <option value="approve_with_exception">Approve with Controlled Exception (Temporary)</option>
                      <option value="save_note">Save Review Note Only</option>
                    </select>

                    {actionType === 'approve_with_exception' && (
                      <div className="rounded-lg border border-orange-300 bg-orange-50 p-2.5 text-xs text-orange-900">
                        <strong>Warning:</strong> Exception approval does <strong>NOT</strong> mark the certificate as{' '}
                        <code>VERIFIED</code>. It records <code>APPROVED_WITH_EXCEPTION</code> with full audit trail.
                      </div>
                    )}

                    {actionType === 'mark_verified' && (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={actionForm.official_business_name}
                          onChange={(e) =>
                            setActionForm({ ...actionForm, official_business_name: e.target.value })
                          }
                          placeholder="Official Business Name on FoSCoS"
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={actionForm.official_reference}
                            onChange={(e) =>
                              setActionForm({ ...actionForm, official_reference: e.target.value })
                            }
                            placeholder="FoSCoS Ref / Receipt #"
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                          />
                          <input
                            type="date"
                            value={actionForm.official_expiry_date}
                            onChange={(e) =>
                              setActionForm({ ...actionForm, official_expiry_date: e.target.value })
                            }
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <label className="flex items-start gap-2 text-xs text-slate-700">
                          <input
                            type="checkbox"
                            checked={actionForm.confirm_authoritative_check}
                            onChange={(e) =>
                              setActionForm({
                                ...actionForm,
                                confirm_authoritative_check: e.target.checked,
                              })
                            }
                            className="mt-0.5"
                          />
                          <span>
                            I confirm I have verified the license number, validity, and business details against FoSCoS.
                          </span>
                        </label>
                      </div>
                    )}

                    {['request_correction', 'request_reupload', 'reject', 'approve_with_exception'].includes(
                      actionType
                    ) && (
                      <textarea
                        rows={2}
                        required
                        value={actionForm.reason}
                        onChange={(e) => setActionForm({ ...actionForm, reason: e.target.value })}
                        placeholder="Mandatory reason / defect / exception justification (min 5 chars)..."
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                    )}

                    {actionType === 'approve_with_exception' && (
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          required
                          value={actionForm.evidence}
                          onChange={(e) => setActionForm({ ...actionForm, evidence: e.target.value })}
                          placeholder="Evidence / FoSCoS receipt *"
                          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="date"
                          value={actionForm.exception_expiry_date}
                          onChange={(e) =>
                            setActionForm({ ...actionForm, exception_expiry_date: e.target.value })
                          }
                          title="Optional temporary review expiry date"
                          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    )}

                    <textarea
                      rows={2}
                      value={actionForm.notes}
                      onChange={(e) => setActionForm({ ...actionForm, notes: e.target.value })}
                      placeholder="Internal admin remarks / verification notes..."
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    />

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                    >
                      {submitting ? 'Saving Decision...' : 'Apply Decision'}
                    </button>
                  </form>
                ) : (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                    Read-only view: Only authorized Admin or Super Admin users can approve, reject, or grant exceptions.
                  </div>
                )}

                {/* Audit History Timeline */}
                <div className="rounded-xl border border-slate-200 p-4">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5 mb-3">
                    <History className="h-4 w-4 text-sky-600" />
                    FSSAI Verification Audit History ({selectedItem.audit_logs?.length || 0})
                  </div>
                  <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                    {(selectedItem.audit_logs || []).length === 0 ? (
                      <p className="text-xs text-slate-400">No verification events recorded yet.</p>
                    ) : (
                      selectedItem.audit_logs.map((log) => (
                        <div key={log.id} className="rounded-lg border border-slate-100 bg-slate-50 p-2.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-800">{log.action_taken}</span>
                            <span className="text-[11px] text-slate-400">
                              {new Date(log.created_at).toLocaleString()}
                            </span>
                          </div>
                          <div className="mt-1 text-[11px] text-slate-600">
                            {log.previous_status} → <strong>{log.new_status}</strong> • Doc v{log.document_version || 1} • By{' '}
                            {log.verified_by}
                          </div>
                          {(log.failure_reason || log.admin_remarks) && (
                            <p className="mt-1 text-[11px] text-slate-500">
                              {log.failure_reason || log.admin_remarks}
                            </p>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
