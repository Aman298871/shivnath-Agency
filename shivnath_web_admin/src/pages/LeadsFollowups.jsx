import React, { useState, useEffect, useCallback } from 'react';
import {
  Target,
  UserPlus,
  Search,
  RefreshCw,
  Phone,
  Mail,
  CheckCircle2,
  MessageSquare,
  ArrowRightCircle,
  CalendarClock,
  Check,
  Clock,
  Flame,
  Building2,
  MapPin,
  Trash2,
  Globe,
  FileText,
  Eye,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import apiClient from '../api/client';
import Modal from '../components/common/Modal';
import MetricCard from '../components/common/MetricCard';
import StatusBadge from '../components/common/StatusBadge';
import { useAuth } from '../context/AuthContext';

const LEAD_STATUS_OPTIONS = [
  { value: 'NEW', label: 'New Lead' },
  { value: 'CONTACTED', label: 'Contacted' },
  { value: 'followup_1', label: 'Follow-up 1' },
  { value: 'followup_2', label: 'Follow-up 2' },
  { value: 'INTERESTED', label: 'Interested' },
  { value: 'SITE_VISIT_SCHEDULED', label: 'Site Visit Scheduled' },
  { value: 'AGREEMENT_PENDING', label: 'Agreement Pending' },
  { value: 'FRANCHISE_CONFIRMED', label: 'Franchise Confirmed' },
  { value: 'CONVERTED', label: 'Converted' },
  { value: 'NOT_INTERESTED', label: 'Not Interested' },
  { value: 'LOST', label: 'Lost' },
];

export default function LeadsFollowups() {
  const { hasPermission } = useAuth();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState(() => {
    const p = new URLSearchParams(window.location.search).get('tab');
    return p === 'refills' ? 'refills' : p === 'followups' ? 'followups' : 'leads';
  }); // leads | followups | refills
  const [leads, setLeads] = useState([]);
  const [followups, setFollowups] = useState([]);
  const [completedFollowups, setCompletedFollowups] = useState([]);
  const [refillReminders, setRefillReminders] = useState([]);
  const [refillCounts, setRefillCounts] = useState({ total_due_10d: 0, pending: 0, reminder_sent: 0, followed_up: 0, renewed: 0 });
  const [refillCreatingId, setRefillCreatingId] = useState(null);
  const [stats, setStats] = useState({ total_leads: 0, new_leads: 0, converted_leads: 0 });
  const [isLoading, setIsLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [scoreFilter, setScoreFilter] = useState('ALL');
  const [sourceFilter, setSourceFilter] = useState(() => {
    const src = new URLSearchParams(window.location.search).get('source');
    return src ? src.toUpperCase() : 'ALL';
  });
  const [detailLead, setDetailLead] = useState(null);
  const [followupTab, setFollowupTab] = useState('ALL'); // ALL | TODAY | OVERDUE | UPCOMING | COMPLETED
  const [completedWindow, setCompletedWindow] = useState('all'); // today | yesterday | week | month | all

  // Add Lead Modal State
  const [isAddLeadOpen, setIsAddLeadOpen] = useState(false);
  const [leadForm, setLeadForm] = useState({
    name: '',
    phone: '',
    email: '',
    city: '',
    district: '',
    preferred_location: '',
    investment_budget: '',
    business_name: '',
    previous_experience: '',
    source: 'DIRECT',
    score: 'WARM',
    status: 'NEW',
    assigned_executive: '',
    notes: '',
  });
  const [isSubmittingLead, setIsSubmittingLead] = useState(false);
  const [leadError, setLeadError] = useState('');

  // Log Activity / Schedule Follow-up Modal
  const [selectedLead, setSelectedLead] = useState(null);
  const [activityNote, setActivityNote] = useState('');
  const [activityType, setActivityType] = useState('CALL');
  const [isLoggingActivity, setIsLoggingActivity] = useState(false);

  // Schedule Follow-up Modal
  const [followupModalLead, setFollowupModalLead] = useState(null);
  const [followupDateTime, setFollowupDateTime] = useState('');
  const [followupType, setFollowupType] = useState('Call');
  const [followupNotes, setFollowupNotes] = useState('');

  // Complete Follow-up Modal
  const [completingFollowup, setCompletingFollowup] = useState(null);
  const [completeOutcome, setCompleteOutcome] = useState('');

  const fetchAll = useCallback(async () => {
    try {
      setIsLoading(true);
      const [leadsRes, statsRes, fupRes, compRes, refillRes] = await Promise.all([
        apiClient.get('/api/leads/').catch(() => ({ data: [] })),
        apiClient.get('/api/leads/stats/').catch(() => ({ data: {} })),
        apiClient.get('/api/followups/').catch(() => ({ data: [] })),
        apiClient.get(`/api/followups/completed/${completedWindow !== 'all' ? `?filter=${completedWindow}` : ''}`).catch(() => ({ data: [] })),
        apiClient.get('/api/accounts/refill-reminders/?days=10').catch(() => ({ data: { reminders: [], counts: {} } })),
      ]);

      const lList = leadsRes.data?.leads || leadsRes.data?.results || (Array.isArray(leadsRes.data) ? leadsRes.data : []);
      setLeads(lList);
      setStats(statsRes.data?.stats || statsRes.data || { total_leads: lList.length });
      setFollowups(fupRes.data?.followups || fupRes.data?.results || (Array.isArray(fupRes.data) ? fupRes.data : []));
      setCompletedFollowups(compRes.data?.completed_followups || compRes.data?.followups || compRes.data?.results || []);
      setRefillReminders(refillRes.data?.reminders || []);
      setRefillCounts(refillRes.data?.counts || { total_due_10d: 0, pending: 0, reminder_sent: 0, followed_up: 0, renewed: 0 });
    } catch (err) {
      console.warn('Leads/followups fetch error:', err);
    } finally {
      setIsLoading(false);
    }
  }, [completedWindow]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const handleAddLead = async (e) => {
    e.preventDefault();
    setIsSubmittingLead(true);
    setLeadError('');
    try {
      await apiClient.post('/api/leads/', {
        ...leadForm,
        email: leadForm.email || undefined,
      });
      setIsAddLeadOpen(false);
      setLeadForm({
        name: '',
        phone: '',
        email: '',
        city: '',
        district: '',
        preferred_location: '',
        investment_budget: '',
        business_name: '',
        previous_experience: '',
        source: 'DIRECT',
        score: 'WARM',
        status: 'NEW',
        assigned_executive: '',
        notes: '',
      });
      fetchAll();
    } catch (err) {
      setLeadError(err.response?.data?.message || err.response?.data?.error || err.message || 'Failed to add lead');
    } finally {
      setIsSubmittingLead(false);
    }
  };

  const handleLeadStatusChange = async (leadId, newStatus) => {
    try {
      await apiClient.patch(`/api/leads/${leadId}/`, { status: newStatus });
      fetchAll();
    } catch (err) {
      alert(err.response?.data?.message || err.message || 'Failed to update lead status');
    }
  };

  const handleUpdateRefillStatus = async (cycleId, newStatus) => {
    try {
      await apiClient.patch('/api/accounts/refill-reminders/', {
        cycle_id: cycleId,
        refill_followup_status: newStatus,
      });
      fetchAll();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to update refill follow-up status');
    }
  };

  const handleCreateRefillOrder = async (r) => {
    setRefillCreatingId(r.cycle_id);
    try {
      const res = await apiClient.post(`/api/accounts/refill-reminders/${r.cycle_id}/create-order/`, {
        quantity: r.quantity || 1,
      });
      alert(res.data?.message || `Refill order ${res.data?.order_code || ''} created.`);
      fetchAll();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to create refill order');
    } finally {
      setRefillCreatingId(null);
    }
  };

  const handleTrigger10DayReminders = async () => {
    try {
      const res = await apiClient.post('/api/accounts/refill-reminders/');
      alert(`10-day refill reminder check complete. Dispatched: ${res.data?.dispatched_count || 0}`);
      fetchAll();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to run refill reminder check');
    }
  };

  const handleConvertLead = async (leadId) => {
    if (!window.confirm('Convert this lead into an active Customer account?')) return;
    try {
      await apiClient.post(`/api/leads/${leadId}/convert/`, {});
      fetchAll();
    } catch (err) {
      alert(err.response?.data?.message || err.message || 'Conversion failed');
    }
  };

  const handleLogActivity = async (e) => {
    e.preventDefault();
    if (!activityNote.trim() || !selectedLead) return;
    setIsLoggingActivity(true);
    try {
      await apiClient.post(`/api/leads/${selectedLead.id}/activities/`, {
        activity_type: activityType,
        notes: activityNote.trim(),
        description: activityNote.trim(),
      });
      setActivityNote('');
      setSelectedLead(null);
      fetchAll();
    } catch (err) {
      alert(err.response?.data?.message || err.message);
    } finally {
      setIsLoggingActivity(false);
    }
  };

  const handleCreateFollowup = async (e) => {
    e.preventDefault();
    if (!followupModalLead || !followupDateTime) return;
    try {
      await apiClient.post('/api/followups/', {
        lead_id: followupModalLead.id,
        followup_datetime: new Date(followupDateTime).toISOString(),
        followup_type: followupType,
        notes: followupNotes.trim(),
      });
      setFollowupModalLead(null);
      setFollowupDateTime('');
      setFollowupNotes('');
      fetchAll();
    } catch (err) {
      alert(err.response?.data?.message || JSON.stringify(err.response?.data?.errors || '') || err.message);
    }
  };

  const handleCompleteFollowup = async (e) => {
    e.preventDefault();
    if (!completingFollowup) return;
    try {
      await apiClient.post(`/api/followups/${completingFollowup.id}/complete/`, {
        outcome_notes: completeOutcome.trim(),
        notes: completeOutcome.trim(),
      });
      setCompletingFollowup(null);
      setCompleteOutcome('');
      fetchAll();
    } catch (err) {
      alert(err.response?.data?.message || err.message);
    }
  };

  const handleDeleteFollowup = async (id) => {
    if (!window.confirm('Cancel/delete this follow-up?')) return;
    try {
      await apiClient.delete(`/api/followups/${id}/`);
      fetchAll();
    } catch (err) {
      alert(err.response?.data?.message || err.message);
    }
  };

  const filteredLeads = leads.filter((l) => {
    const lStatus = (l.status || '').toUpperCase();
    const lScore = (l.score_category || l.score || 'WARM').toUpperCase();
    const lSource = (l.source || 'DIRECT').toUpperCase();
    if (statusFilter !== 'ALL' && lStatus !== statusFilter.toUpperCase()) return false;
    if (scoreFilter !== 'ALL' && lScore !== scoreFilter.toUpperCase()) return false;
    if (sourceFilter !== 'ALL' && lSource !== sourceFilter.toUpperCase()) return false;
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      (l.name || '').toLowerCase().includes(q) ||
      (l.phone || '').includes(q) ||
      (l.city || '').toLowerCase().includes(q) ||
      (l.business_name || '').toLowerCase().includes(q) ||
      (l.notes || '').toLowerCase().includes(q)
    );
  });

  const websiteEnquiryCount = leads.filter((l) => (l.source || '').toUpperCase() === 'WEBSITE').length;

  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const pendingFollowups = followups.filter((f) => (f.status || '').toLowerCase() !== 'completed');
  const todayFollowups = pendingFollowups.filter((f) => (f.followup_datetime || f.date || '').slice(0, 10) === todayStr);
  const overdueFollowups = pendingFollowups.filter((f) => {
    const dt = f.followup_datetime ? new Date(f.followup_datetime) : null;
    return dt && dt < now && (f.followup_datetime || '').slice(0, 10) !== todayStr;
  });
  const upcomingFollowups = pendingFollowups.filter((f) => {
    const dt = f.followup_datetime ? new Date(f.followup_datetime) : null;
    return dt && dt > now && (f.followup_datetime || '').slice(0, 10) !== todayStr;
  });

  const displayedFollowups =
    followupTab === 'TODAY'
      ? todayFollowups
      : followupTab === 'OVERDUE'
      ? overdueFollowups
      : followupTab === 'UPCOMING'
      ? upcomingFollowups
      : followupTab === 'COMPLETED'
      ? completedFollowups
      : followups;

  const hotCount = leads.filter((l) => (l.score_category || l.score || '').toUpperCase() === 'HOT').length;
  const siteVisitCount = leads.filter((l) => (l.status || '').toUpperCase().includes('SITE_VISIT')).length;
  const interestedCount = leads.filter((l) => (l.status || '').toUpperCase() === 'INTERESTED').length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Leads & Follow-ups CRM</h1>
          <p className="text-sm text-slate-500">Franchise territory inquiries, lead scoring, follow-up scheduler & conversion</p>
        </div>

        <div className="flex items-center space-x-2">
          <button
            onClick={fetchAll}
            className="inline-flex items-center space-x-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin text-sky-600' : 'text-slate-500'}`} />
            <span>Refresh</span>
          </button>

          {hasPermission('customers', 'create') && (
            <button
              onClick={() => setIsAddLeadOpen(true)}
              className="inline-flex items-center space-x-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-sky-700 cursor-pointer"
            >
              <UserPlus className="h-4 w-4" />
              <span>Add New Lead</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Switcher */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          onClick={() => setActiveTab('leads')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold cursor-pointer ${
            activeTab === 'leads' ? 'bg-slate-900 text-white shadow-sm' : 'bg-white border border-slate-200 text-slate-600'
          }`}
        >
          <Target className="h-4 w-4" />
          <span>Leads Pipeline ({leads.length})</span>
        </button>
        <button
          onClick={() => setActiveTab('followups')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold cursor-pointer ${
            activeTab === 'followups' ? 'bg-slate-900 text-white shadow-sm' : 'bg-white border border-slate-200 text-slate-600'
          }`}
        >
          <CalendarClock className="h-4 w-4" />
          <span>Follow-ups Schedule ({pendingFollowups.length} pending)</span>
        </button>
        <button
          onClick={() => setActiveTab('refills')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold cursor-pointer ${
            activeTab === 'refills' ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white border border-slate-200 text-slate-600'
          }`}
        >
          <Clock className="h-4 w-4" />
          <span>Upcoming Refills (10-Day: {refillCounts.total_due_10d || refillReminders.length})</span>
        </button>
      </div>

      {activeTab === 'leads' ? (
        <>
          {/* 4 KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard title="Total Leads" value={String(stats.total_leads ?? leads.length)} subtitle="All tracked prospects" icon={Target} color="sky" />
            <MetricCard title="Hot Leads" value={String(hotCount)} subtitle="High priority conversion" icon={Flame} color="rose" />
            <MetricCard title="Interested" value={String(interestedCount)} subtitle="Qualified prospects" icon={CheckCircle2} color="emerald" />
            <MetricCard title="Site Visits" value={String(siteVisitCount)} subtitle="Field inspection stage" icon={MapPin} color="amber" />
          </div>

          {/* Search & Dropdown Filters */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm grid grid-cols-1 md:grid-cols-5 gap-3">
            <div className="relative md:col-span-2">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search leads, messages, mobile, city..."
                className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs bg-white font-semibold text-slate-700"
            >
              <option value="ALL">All Sources</option>
              <option value="WEBSITE">Website Enquiries ({websiteEnquiryCount})</option>
              <option value="PUBLIC_CHATBOT">Public Chatbot</option>
              <option value="DIRECT">Direct Call / Inquiry</option>
              <option value="WHATSAPP">WhatsApp</option>
              <option value="REFERRAL">Referral</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs bg-white font-semibold text-slate-700"
            >
              <option value="ALL">All Statuses</option>
              {LEAD_STATUS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
            <select
              value={scoreFilter}
              onChange={(e) => setScoreFilter(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs bg-white font-semibold text-slate-700"
            >
              <option value="ALL">All Lead Scores</option>
              <option value="HOT">Hot</option>
              <option value="WARM">Warm</option>
              <option value="COLD">Cold</option>
            </select>
          </div>

          {/* Leads Table */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 text-slate-500 font-semibold uppercase">
                  <tr>
                    <th className="pb-3">Lead & Business</th>
                    <th className="pb-3">Contact & City</th>
                    <th className="pb-3">Score & Source</th>
                    <th className="pb-3">Pipeline Stage</th>
                    <th className="pb-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLeads.length === 0 ? (
                    <tr>
                      <td colSpan="5" className="py-12 text-center text-slate-400">No leads matching criteria.</td>
                    </tr>
                  ) : (
                    filteredLeads.map((l) => (
                      <tr key={l.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3.5">
                          <div className="font-bold text-slate-900">{l.name}</div>
                          {l.business_name && <div className="text-[11px] text-slate-500">{l.business_name}</div>}
                          {l.investment_budget && <div className="text-[10px] text-emerald-700 font-semibold">Budget: {l.investment_budget}</div>}
                        </td>
                        <td className="py-3.5">
                          <div className="font-mono text-slate-800 flex items-center gap-1"><Phone className="h-3 w-3 text-slate-400" /> {l.phone}</div>
                          <div className="text-[11px] text-slate-500">{l.city || l.preferred_location || l.email || '—'}</div>
                        </td>
                        <td className="py-3.5">
                          <span
                            className={`inline-flex rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                              (l.score_category || l.score || '').toUpperCase() === 'HOT'
                                ? 'bg-rose-100 text-rose-700'
                                : (l.score_category || l.score || '').toUpperCase() === 'COLD'
                                ? 'bg-slate-100 text-slate-600'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {l.score_category || l.score || 'WARM'}
                          </span>
                          {(l.source || '').toUpperCase() === 'WEBSITE' ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 border border-indigo-200 px-2 py-0.5 text-[10px] font-bold text-indigo-800 mt-1">
                              <Globe className="h-2.5 w-2.5" /> Website Enquiry
                            </span>
                          ) : (
                            <span className="block text-[10px] text-slate-400 mt-0.5">{l.source || 'DIRECT'}</span>
                          )}
                        </td>
                        <td className="py-3.5">
                          <select
                            value={l.status || 'NEW'}
                            onChange={(e) => handleLeadStatusChange(l.id, e.target.value)}
                            className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold bg-white text-slate-700"
                          >
                            {LEAD_STATUS_OPTIONS.map((o) => (
                              <option key={o.value} value={o.value}>{o.label}</option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              onClick={() => setDetailLead(l)}
                              className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100 cursor-pointer"
                            >
                              <Eye className="h-3 w-3" />
                              <span>View</span>
                            </button>
                            <button
                              onClick={() => {
                                setFollowupModalLead(l);
                                setFollowupDateTime('');
                              }}
                              className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                            >
                              <CalendarClock className="h-3 w-3" />
                              <span>Follow-up</span>
                            </button>
                            <button
                              onClick={() => setSelectedLead(l)}
                              className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
                            >
                              <MessageSquare className="h-3 w-3" />
                              <span>Log</span>
                            </button>
                            {(l.status || '').toUpperCase() !== 'CONVERTED' && hasPermission('customers', 'edit') && (
                              <button
                                onClick={() => handleConvertLead(l.id)}
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 cursor-pointer"
                              >
                                <ArrowRightCircle className="h-3 w-3" />
                                <span>Convert</span>
                              </button>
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
        </>
      ) : activeTab === 'followups' ? (
        /* FOLLOW-UPS WORKSPACE */
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <MetricCard title="Today" value={String(todayFollowups.length)} subtitle="Due today" icon={Clock} color="sky" />
            <MetricCard title="Overdue" value={String(overdueFollowups.length)} subtitle="Needs urgent call" icon={Flame} color="rose" />
            <MetricCard title="Upcoming" value={String(upcomingFollowups.length)} subtitle="Scheduled ahead" icon={CalendarClock} color="indigo" />
            <MetricCard title="Completed" value={String(completedFollowups.length)} subtitle="Closed follow-ups" icon={CheckCircle2} color="emerald" />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap gap-1.5">
              {['ALL', 'TODAY', 'OVERDUE', 'UPCOMING', 'COMPLETED'].map((ft) => (
                <button
                  key={ft}
                  onClick={() => setFollowupTab(ft)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                    followupTab === ft ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {ft}
                </button>
              ))}
            </div>
            {followupTab === 'COMPLETED' && (
              <div className="flex gap-1.5">
                {[
                  ['all', 'All'],
                  ['today', 'Today'],
                  ['yesterday', 'Yesterday'],
                  ['week', 'This Week'],
                  ['month', 'This Month'],
                ].map(([val, label]) => (
                  <button
                    key={val}
                    onClick={() => setCompletedWindow(val)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                      completedWindow === val ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            {displayedFollowups.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">No follow-ups in this view.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {displayedFollowups.map((f) => (
                  <div key={f.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">{f.lead?.name || f.customer_or_franchise || 'Lead Prospect'}</span>
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">{f.type || f.followup_type || 'Call'}</span>
                        <StatusBadge status={f.status || 'Pending'} />
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {f.phone || 'No phone'} • Scheduled: <strong>{f.date} {f.time}</strong>
                        {f.executive && ` • Exec: ${f.executive}`}
                      </p>
                      {(f.outcome_notes || f.notes) && (
                        <p className="text-[11px] text-slate-600 mt-1 italic">"{f.outcome_notes || f.notes}"</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {(f.status || '').toLowerCase() !== 'completed' && (
                        <button
                          onClick={() => {
                            setCompletingFollowup(f);
                            setCompleteOutcome('');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700 cursor-pointer"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Complete</span>
                        </button>
                      )}
                      <button
                        onClick={() => handleDeleteFollowup(f.id)}
                        className="inline-flex items-center rounded-lg bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100 cursor-pointer"
                        title="Delete Follow-up"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4">
            <div>
              <h3 className="text-sm font-bold text-indigo-950">10-Day Automatic Customer Refill Reminders</h3>
              <p className="text-xs text-indigo-700">Customers whose stock cycle ends within 10 days. Send reminders, track follow-ups, or create 1-click refill orders.</p>
            </div>
            <button
              onClick={handleTrigger10DayReminders}
              className="rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
            >
              Run 10-Day Reminder Sweep
            </button>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 text-slate-500 font-semibold uppercase">
                <tr>
                  <th className="pb-3">Customer</th>
                  <th className="pb-3">Product &amp; Qty</th>
                  <th className="pb-3">Expected End</th>
                  <th className="pb-3">Days Left</th>
                  <th className="pb-3">Follow-up Status</th>
                  <th className="pb-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {refillReminders.length === 0 ? (
                  <tr><td colSpan="6" className="py-10 text-center text-slate-400">No customers due for refill within 10 days.</td></tr>
                ) : refillReminders.map((r) => (
                  <tr key={r.cycle_id} className="hover:bg-slate-50">
                    <td className="py-3">
                      <div className="font-bold text-slate-900">{r.customer_name}</div>
                      <div className="text-[11px] text-slate-500">{r.customer_phone || r.customer_email || '—'}</div>
                    </td>
                    <td className="py-3">
                      <div className="font-semibold text-slate-800">{r.product_name}</div>
                      <div className="text-[11px] text-slate-500">Qty: {r.quantity} • {r.serving_franchise_name}</div>
                    </td>
                    <td className="py-3 text-slate-700">{r.expected_end_date}</td>
                    <td className="py-3">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${r.days_remaining <= 3 ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'}`}>
                        {r.days_remaining}d left
                      </span>
                    </td>
                    <td className="py-3">
                      <select
                        value={r.refill_followup_status}
                        onChange={(e) => handleUpdateRefillStatus(r.cycle_id, e.target.value)}
                        className="rounded-lg border border-slate-200 px-2 py-1 text-xs bg-white font-semibold"
                      >
                        <option value="PENDING">Pending Reminder</option>
                        <option value="REMINDER_SENT">10-Day Reminder Sent</option>
                        <option value="FOLLOWED_UP">CRM Followed Up</option>
                        <option value="RENEWED">Refill Order Placed / Renewed</option>
                        <option value="CANCELLED">Declined / Cancelled</option>
                      </select>
                    </td>
                    <td className="py-3 text-right">
                      {r.refill_order_code ? (
                        <span className="inline-flex items-center rounded-md bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
                          {r.refill_order_code}
                        </span>
                      ) : (
                        <button
                          onClick={() => handleCreateRefillOrder(r)}
                          disabled={refillCreatingId === r.cycle_id}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
                        >
                          {refillCreatingId === r.cycle_id ? 'Creating...' : '1-Click Refill Order'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ADD LEAD MODAL */}
      <Modal isOpen={isAddLeadOpen} onClose={() => setIsAddLeadOpen(false)} title="Register New Franchise / CRM Lead" maxWidth="max-w-2xl">
        <form onSubmit={handleAddLead} className="space-y-3 text-xs">
          {leadError && <div className="rounded-lg bg-rose-50 border border-rose-200 p-2.5 text-rose-700">{leadError}</div>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Full Name *</label>
              <input required value={leadForm.name} onChange={(e) => setLeadForm({ ...leadForm, name: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Phone *</label>
              <input required value={leadForm.phone} onChange={(e) => setLeadForm({ ...leadForm, phone: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Email</label>
              <input type="email" value={leadForm.email} onChange={(e) => setLeadForm({ ...leadForm, email: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Existing Business Name</label>
              <input value={leadForm.business_name} onChange={(e) => setLeadForm({ ...leadForm, business_name: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">City / Preferred Location *</label>
              <input required value={leadForm.city} onChange={(e) => setLeadForm({ ...leadForm, city: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Investment Budget (₹)</label>
              <input value={leadForm.investment_budget} onChange={(e) => setLeadForm({ ...leadForm, investment_budget: e.target.value })} placeholder="e.g. ₹5L - ₹10L" className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Lead Score</label>
              <select value={leadForm.score} onChange={(e) => setLeadForm({ ...leadForm, score: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white">
                <option value="HOT">Hot</option>
                <option value="WARM">Warm</option>
                <option value="COLD">Cold</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Lead Source</label>
              <select value={leadForm.source} onChange={(e) => setLeadForm({ ...leadForm, source: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white">
                <option value="DIRECT">Direct Call / Inquiry</option>
                <option value="WHATSAPP">WhatsApp / Chatbot</option>
                <option value="REFERRAL">Franchise Referral</option>
                <option value="WEBSITE">Website Portal</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Notes & Experience</label>
            <textarea rows={2} value={leadForm.notes} onChange={(e) => setLeadForm({ ...leadForm, notes: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={() => setIsAddLeadOpen(false)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600">Cancel</button>
            <button type="submit" disabled={isSubmittingLead} className="rounded-lg bg-sky-600 px-5 py-2 font-bold text-white hover:bg-sky-700 disabled:opacity-50">
              {isSubmittingLead ? 'Saving...' : 'Create Lead'}
            </button>
          </div>
        </form>
      </Modal>

      {/* LOG ACTIVITY MODAL */}
      <Modal isOpen={!!selectedLead} onClose={() => setSelectedLead(null)} title={`Log CRM Activity — ${selectedLead?.name || ''}`}>
        <form onSubmit={handleLogActivity} className="space-y-3 text-xs">
          <select value={activityType} onChange={(e) => setActivityType(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white">
            <option value="CALL">Phone Call</option>
            <option value="MEETING">Meeting / Site Visit</option>
            <option value="WHATSAPP">WhatsApp Follow-up</option>
            <option value="EMAIL">Email Sent</option>
          </select>
          <textarea
            required
            rows={3}
            value={activityNote}
            onChange={(e) => setActivityNote(e.target.value)}
            placeholder="Record summary of conversation..."
            className="w-full rounded-lg border border-slate-200 px-3 py-2"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setSelectedLead(null)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600">Cancel</button>
            <button type="submit" disabled={isLoggingActivity} className="rounded-lg bg-slate-900 px-4 py-2 font-bold text-white">Save Log</button>
          </div>
        </form>
      </Modal>

      {/* SCHEDULE FOLLOWUP MODAL */}
      <Modal isOpen={!!followupModalLead} onClose={() => setFollowupModalLead(null)} title={`Schedule Follow-up — ${followupModalLead?.name || ''}`}>
        <form onSubmit={handleCreateFollowup} className="space-y-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Date & Time *</label>
            <input required type="datetime-local" value={followupDateTime} onChange={(e) => setFollowupDateTime(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Follow-up Type</label>
            <select value={followupType} onChange={(e) => setFollowupType(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white">
              <option value="Call">Call</option>
              <option value="Visit">Site Visit</option>
              <option value="WhatsApp">WhatsApp</option>
              <option value="Meeting">Meeting</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Agenda / Notes</label>
            <textarea rows={2} value={followupNotes} onChange={(e) => setFollowupNotes(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setFollowupModalLead(null)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600">Cancel</button>
            <button type="submit" className="rounded-lg bg-indigo-600 px-4 py-2 font-bold text-white hover:bg-indigo-700">Schedule Follow-up</button>
          </div>
        </form>
      </Modal>

      {/* COMPLETE FOLLOWUP MODAL */}
      <Modal isOpen={!!completingFollowup} onClose={() => setCompletingFollowup(null)} title="Complete Follow-up">
        <form onSubmit={handleCompleteFollowup} className="space-y-3 text-xs">
          <p className="text-slate-600">Record outcome summary for <strong>{completingFollowup?.lead?.name || completingFollowup?.customer_or_franchise}</strong>:</p>
          <textarea required rows={3} value={completeOutcome} onChange={(e) => setCompleteOutcome(e.target.value)} placeholder="Outcome summary..." className="w-full rounded-lg border border-slate-200 px-3 py-2" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCompletingFollowup(null)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600">Cancel</button>
            <button type="submit" className="rounded-lg bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-700">Mark Completed</button>
          </div>
        </form>
      </Modal>

      {/* LEAD / WEBSITE ENQUIRY DETAIL MODAL */}
      <Modal isOpen={!!detailLead} onClose={() => setDetailLead(null)} title={`Enquiry Details — ${detailLead?.name || ''}`}>
        {detailLead && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <p className="text-sm font-bold text-slate-900">{detailLead.name}</p>
                <p className="text-[11px] text-slate-500">
                  Ref: {detailLead.lead_number || `#${detailLead.id}`} • {detailLead.city || 'Raipur'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {(detailLead.source || '').toUpperCase() === 'WEBSITE' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 border border-indigo-200 px-2.5 py-0.5 text-[10px] font-bold text-indigo-800">
                    <Globe className="h-3 w-3" /> Website Enquiry
                  </span>
                )}
                <StatusBadge status={detailLead.status || 'NEW'} />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 border border-slate-100">
              <div>
                <span className="block text-[10px] font-semibold uppercase text-slate-400">Mobile</span>
                <span className="font-mono font-bold text-slate-800">{detailLead.phone}</span>
              </div>
              <div>
                <span className="block text-[10px] font-semibold uppercase text-slate-400">Email</span>
                <span className="text-slate-700">{detailLead.email || '—'}</span>
              </div>
            </div>

            <div>
              <span className="block text-[10px] font-semibold uppercase text-slate-400 mb-1">Enquiry Message & Notes</span>
              <div className="rounded-xl border border-slate-200 bg-white p-3 text-slate-700 whitespace-pre-wrap max-h-52 overflow-y-auto leading-relaxed">
                {detailLead.notes || 'No notes recorded.'}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap gap-2">
                {detailLead.phone && (
                  <>
                    <a
                      href={`tel:${detailLead.phone}`}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-200"
                    >
                      <Phone className="h-3.5 w-3.5" /> Call
                    </a>
                    <a
                      href={`https://wa.me/91${String(detailLead.phone).replace(/\D/g, '').slice(-10)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-3 py-1.5 font-semibold text-emerald-700 hover:bg-emerald-100"
                    >
                      <MessageSquare className="h-3.5 w-3.5" /> WhatsApp
                    </a>
                  </>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {hasPermission('billing', 'edit') && (
                  <button
                    type="button"
                    onClick={() => {
                      const q = new URLSearchParams({
                        lead_id: String(detailLead.id),
                        name: detailLead.name || '',
                        phone: detailLead.phone || '',
                        email: detailLead.email || '',
                        city: detailLead.city || '',
                        source: detailLead.source || 'WEBSITE',
                      });
                      setDetailLead(null);
                      navigate(`/quotations?${q.toString()}`);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 font-bold text-white hover:bg-sky-700 cursor-pointer"
                  >
                    <FileText className="h-3.5 w-3.5" /> Create Quotation
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDetailLead(null)}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-600"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
