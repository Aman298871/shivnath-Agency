import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, Check, Trash2, RefreshCw, ExternalLink } from 'lucide-react';
import apiClient from '../api/client';
import MetricCard from '../components/common/MetricCard';
import { useRealTime } from '../context/RealTimeContext';

export default function Notifications() {
  const navigate = useNavigate();
  const { refreshNotifications, notifications: rtNotifications } = useRealTime();
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState('ALL'); // ALL | UNREAD | READ
  const [isLoading, setIsLoading] = useState(true);

  const loadNotifications = useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await apiClient.get('/api/notifications/notifications/?limit=100');
      setItems(res.data?.notifications || []);
    } catch (err) {
      console.warn('Notifications load error:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  // Keep feed synced automatically whenever RealTimeContext receives new alerts
  useEffect(() => {
    if (Array.isArray(rtNotifications) && rtNotifications.length > 0) {
      loadNotifications();
    }
  }, [rtNotifications.length, loadNotifications]);

  const markRead = async (id = null) => {
    try {
      await apiClient.post('/api/notifications/notifications/', id ? { id } : {});
      await loadNotifications();
      refreshNotifications?.();
    } catch (err) {
      console.warn('Mark read failed:', err);
    }
  };

  const deleteNotification = async (id) => {
    try {
      await apiClient.delete(`/api/notifications/notifications/?id=${id}`);
      setItems((prev) => prev.filter((n) => n.id !== id));
      refreshNotifications?.();
    } catch (err) {
      console.warn('Delete notification failed:', err);
    }
  };

  const handleTapToView = (n) => {
    if (!n.is_read) markRead(n.id);
    const t = `${n.notification_type || ''} ${n.title || ''}`.toLowerCase();
    const refId = n.reference_id;
    if (t.includes('stock_alert') || t.includes('stock_request') || t.includes('stock request') || t.includes('dealer_stock')) {
      navigate(refId ? `/plant-stock?tab=requests&requestId=${encodeURIComponent(refId)}` : '/plant-stock?tab=requests');
    } else if (t.includes('franchise') || t.includes('dealer') || t.includes('kyc')) {
      navigate(refId ? `/franchises?franchiseId=${encodeURIComponent(refId)}` : '/franchises');
    } else if (t.includes('payment') || t.includes('invoice')) {
      navigate('/billing');
    } else if (t.includes('order')) {
      navigate(refId ? `/orders?orderId=${encodeURIComponent(refId)}` : '/orders');
    } else if (t.includes('lead') || t.includes('followup')) {
      navigate('/leads');
    }
  };

  const unreadCount = items.filter((i) => !i.is_read).length;
  const readCount = items.filter((i) => i.is_read).length;
  const displayed = items.filter((i) => (filter === 'UNREAD' ? !i.is_read : filter === 'READ' ? i.is_read : true));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Notifications & Alert Feed</h1>
          <p className="text-sm text-slate-500">Franchise applications, stock requests, customer orders & compliance events</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={loadNotifications} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin text-sky-600' : 'text-slate-500'}`} />
            <span>Refresh</span>
          </button>
          {unreadCount > 0 && (
            <button onClick={() => markRead(null)} className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-sky-700 cursor-pointer">
              <CheckCheck className="h-4 w-4" />
              <span>Mark All Read</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MetricCard title="Total Alerts" value={String(items.length)} subtitle="Recent operational feed" icon={Bell} color="sky" />
        <MetricCard title="Unread" value={String(unreadCount)} subtitle="Pending inspection" icon={Bell} color="rose" />
        <MetricCard title="Read" value={String(readCount)} subtitle="Reviewed alerts" icon={Check} color="emerald" />
      </div>

      <div className="flex gap-2">
        {['ALL', 'UNREAD', 'READ'].map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${filter === f ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'}`}>
            {f}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {displayed.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-xs text-slate-400">
            No notifications in this filter.
          </div>
        ) : (
          displayed.map((n) => (
            <div
              key={n.id}
              className={`rounded-2xl border p-4 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs ${
                n.is_read ? 'bg-white border-slate-200' : 'bg-sky-50/60 border-sky-200'
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  {!n.is_read && <span className="h-2 w-2 rounded-full bg-sky-600" />}
                  <span className="font-bold text-slate-900 text-sm">{n.title}</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-mono text-slate-600">{n.notification_type}</span>
                </div>
                <p className="text-slate-600">{n.message}</p>
                <p className="text-[10px] text-slate-400">{n.created_at}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => handleTapToView(n)}
                  className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 font-bold text-white hover:bg-sky-700 cursor-pointer"
                >
                  <span>Tap to View</span>
                  <ExternalLink className="h-3 w-3" />
                </button>
                {!n.is_read && (
                  <button
                    onClick={() => markRead(n.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Mark Read</span>
                  </button>
                )}
                <button
                  onClick={() => deleteNotification(n.id)}
                  className="rounded-lg bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100 cursor-pointer"
                  title="Delete"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
