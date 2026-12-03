import React, { useState, useEffect, useCallback } from 'react';
import { MessageSquare, RefreshCw, Phone, Mail, Eye } from 'lucide-react';
import apiClient from '../api/client';
import Modal from '../components/common/Modal';
import StatusBadge from '../components/common/StatusBadge';

export default function CustomerInquiries() {
  const [conversations, setConversations] = useState([]);
  const [channelFilter, setChannelFilter] = useState('ALL'); // ALL | customer | franchise
  const [isLoading, setIsLoading] = useState(true);

  const [selectedSession, setSelectedSession] = useState(null);
  const [sessionLoading, setSessionLoading] = useState(false);

  const fetchConversations = useCallback(async () => {
    try {
      setIsLoading(true);
      const params = channelFilter !== 'ALL' ? { app_type: channelFilter } : {};
      const res = await apiClient.get('/api/chat/admin/conversations/', { params });
      setConversations(res.data?.conversations || []);
    } catch (err) {
      console.warn('Inquiries fetch error:', err);
    } finally {
      setIsLoading(false);
    }
  }, [channelFilter]);

  useEffect(() => {
    fetchConversations();
  }, [fetchConversations]);

  const openTranscript = async (conv) => {
    setSelectedSession({ ...conv, messages: [] });
    setSessionLoading(true);
    try {
      const res = await apiClient.get(`/api/chat/admin/conversations/${conv.id}/`);
      if (res.data?.session) {
        setSelectedSession(res.data.session);
      }
    } catch (err) {
      console.warn('Transcript load error:', err);
    } finally {
      setSessionLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Customer Inquiries & Chat Log</h1>
          <p className="text-sm text-slate-500">Review support & chatbot transcripts from Customer and Franchise apps</p>
        </div>
        <button onClick={fetchConversations} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
          <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin text-sky-600' : 'text-slate-500'}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm flex gap-2">
        {[
          ['ALL', 'All Channels'],
          ['customer', 'Customer App'],
          ['franchise', 'Franchise App'],
        ].map(([id, label]) => (
          <button key={id} onClick={() => setChannelFilter(id)} className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${channelFilter === id ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-600'}`}>
            {label}
          </button>
        ))}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-100 text-slate-500 uppercase font-semibold">
            <tr>
              <th className="pb-3">User / Channel</th>
              <th className="pb-3">Last Message Preview</th>
              <th className="pb-3">Messages</th>
              <th className="pb-3">Updated</th>
              <th className="pb-3 text-right">Transcript</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {conversations.length === 0 ? (
              <tr><td colSpan="5" className="py-12 text-center text-slate-400">No chat inquiries recorded yet.</td></tr>
            ) : (
              conversations.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/80">
                  <td className="py-3.5">
                    <div className="font-bold text-slate-900">{c.customer_name}</div>
                    <div className="text-[10px] uppercase font-bold text-sky-600">{c.app_type || 'customer'} app</div>
                  </td>
                  <td className="py-3.5 text-slate-600 max-w-md truncate">{c.last_message || '—'}</td>
                  <td className="py-3.5 font-semibold">{c.message_count} msgs</td>
                  <td className="py-3.5 text-slate-500">{c.updated_at}</td>
                  <td className="py-3.5 text-right">
                    <button onClick={() => openTranscript(c)} className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2.5 py-1 font-semibold text-sky-700 hover:bg-sky-100 cursor-pointer">
                      <Eye className="h-3.5 w-3.5" />
                      <span>Open Chat</span>
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {selectedSession && (
        <Modal isOpen={true} onClose={() => setSelectedSession(null)} title={`Transcript — ${selectedSession.customer_name}`} maxWidth="max-w-2xl">
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap gap-3 rounded-xl bg-slate-50 border border-slate-200 p-3 text-[11px]">
              {selectedSession.customer_phone && <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" /> {selectedSession.customer_phone}</span>}
              {selectedSession.customer_email && <span className="inline-flex items-center gap-1"><Mail className="h-3 w-3" /> {selectedSession.customer_email}</span>}
              <StatusBadge status={selectedSession.app_type || 'customer'} />
            </div>

            {sessionLoading ? (
              <p className="py-8 text-center text-slate-400">Loading conversation history...</p>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto p-2 bg-slate-50 rounded-xl border border-slate-200">
                {(selectedSession.messages || []).length === 0 ? (
                  <p className="py-8 text-center text-slate-400">No messages in this session.</p>
                ) : (
                  selectedSession.messages.map((m) => (
                    <div
                      key={m.id}
                      className={`rounded-xl p-3 max-w-[85%] ${
                        m.role === 'user' ? 'bg-sky-600 text-white ml-auto' : 'bg-white border border-slate-200 text-slate-800'
                      }`}
                    >
                      <div className="text-[10px] opacity-75 mb-1 uppercase font-bold">{m.role} • {m.timestamp}</div>
                      <p className="whitespace-pre-wrap">{m.content}</p>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
