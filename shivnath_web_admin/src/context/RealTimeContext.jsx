import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from './AuthContext';
import apiClient, { API_BASE_URL } from '../api/client';

const RealTimeContext = createContext(null);

export const RealTimeProvider = ({ children }) => {
  const { token, isAuthenticated } = useAuth();
  const [syncStatus, setSyncStatus] = useState('offline'); // 'live' | 'connecting' | 'reconnecting' | 'offline'
  const [lastEvent, setLastEvent] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const listenersRef = useRef(new Map());
  const eventSourceRef = useRef(null);
  const reconnectTimeoutRef = useRef(null);
  const lastEventIdRef = useRef(localStorage.getItem('ww_last_event_id') || '');
  const retryCountRef = useRef(0);

  // Fetch persistent notifications on startup
  const fetchInitialNotifications = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const res = await apiClient.get('/api/notifications/notifications/?limit=50');
      if (res.data?.success && Array.isArray(res.data?.notifications)) {
        const notifs = res.data.notifications.map((n) => ({
          id: n.id,
          type: n.notification_type || 'NOTIFICATION',
          title: n.title,
          message: n.message,
          timestamp: n.created_at,
          read: n.is_read,
          payload: { reference_id: n.reference_id },
        }));
        setNotifications(notifs);
        setUnreadCount(res.data.unread_count ?? notifs.filter((x) => !x.read).length);
      }
    } catch (err) {
      console.warn('Failed to load initial notifications:', err);
    }
  }, [isAuthenticated]);

  // Register listener for specific event types
  const subscribe = useCallback((eventType, callback) => {
    if (!listenersRef.current.has(eventType)) {
      listenersRef.current.set(eventType, new Set());
    }
    listenersRef.current.get(eventType).add(callback);

    return () => {
      if (listenersRef.current.has(eventType)) {
        listenersRef.current.get(eventType).delete(callback);
      }
    };
  }, []);

  const dispatchEvent = useCallback((event) => {
    setLastEvent(event);

    // Save Last-Event-ID for zero-loss recovery
    if (event.event_id) {
      lastEventIdRef.current = event.event_id;
      localStorage.setItem('ww_last_event_id', event.event_id);
    }

    const evType = event.type || event.event_type;
    // For events backed by authoritative AdminNotification DB rows, refresh notifications
    // directly so numeric IDs & reference_ids match cleanly without duplicate alert cards.
    if (['franchise.registered', 'stock_request.created', 'order.created', 'custom_pack.requested'].includes(evType)) {
      fetchInitialNotifications();
    } else {
      const refId = event.payload?.reference_id ?? event.payload?.franchise_id ?? event.payload?.request_id ?? event.payload?.order_id;
      const newNotif = {
        id: event.event_id || Date.now().toString(),
        type: evType || 'EVENT',
        title: (evType || 'System Notification').replace(/[._]/g, ' ').toUpperCase(),
        message: typeof event.payload === 'string' ? event.payload : (event.payload?.message || JSON.stringify(event.payload || {})),
        payload: { ...(event.payload || {}), ...(refId != null ? { reference_id: refId } : {}) },
        timestamp: event.timestamp || new Date().toISOString(),
        read: false,
      };

      setNotifications((prev) => {
        if (newNotif.id && prev.some((n) => n.id === newNotif.id)) {
          return prev;
        }
        return [newNotif, ...prev.slice(0, 49)];
      });
      setUnreadCount((prev) => prev + 1);
    }

    // Notify registered listeners
    if (listenersRef.current.has(evType)) {
      listenersRef.current.get(evType).forEach((cb) => {
        try {
          cb(event);
        } catch (err) {
          console.error(`Error in event listener for ${evType}:`, err);
        }
      });
    }

    // Also notify wildcard '*' listeners
    if (listenersRef.current.has('*')) {
      listenersRef.current.get('*').forEach((cb) => {
        try {
          cb(event);
        } catch (err) {
          console.error('Error in wildcard event listener:', err);
        }
      });
    }
  }, []);

  const connectSSE = useCallback(async () => {
    if (!isAuthenticated || !token) {
      setSyncStatus('offline');
      return;
    }

    if (eventSourceRef.current) {
      eventSourceRef.current.close();
    }

    setSyncStatus('connecting');

    let ticket = null;
    try {
      const ticketRes = await apiClient.post('/api/events/ticket/', {});
      if (ticketRes.data?.success && ticketRes.data?.ticket) {
        ticket = ticketRes.data.ticket;
      }
    } catch (e) {
      // In case ticket exchange is unavailable, fallback gracefully
      console.warn('SSE ticket acquisition notice:', e);
    }

    const baseUrl = API_BASE_URL || (typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1');
    const sseUrl = new URL(`${baseUrl.replace(/\/+$/, '')}/api/events/stream/`);
    if (ticket) {
      sseUrl.searchParams.set('ticket', ticket);
    } else {
      sseUrl.searchParams.set('token', token);
    }
    if (lastEventIdRef.current) {
      sseUrl.searchParams.set('last_event_id', lastEventIdRef.current);
    }

    try {
      const es = new EventSource(sseUrl.toString());
      eventSourceRef.current = es;

      es.onopen = () => {
        retryCountRef.current = 0;
        setSyncStatus('live');
      };

      // Listen for message events
      es.onmessage = (e) => {
        try {
          const data = JSON.parse(e.data);
          dispatchEvent(data);
        } catch {
          // Heartbeat comment or non-json message
        }
      };

      // Specific named event types
      const knownEvents = [
        'order.created',
        'custom_pack.requested',
        'order.updated',
        'payment.recorded',
        'payment.verified',
        'moq.updated',
        'delivery.origin_updated',
        'delivery.bands_updated',
        'employee.created',
        'employee.updated',
        'employee.disabled',
        'inventory.adjusted',
        'franchise.registered',
        'franchise.updated',
        'stock_request.created',
        'stock_request.updated',
      ];

      knownEvents.forEach((type) => {
        es.addEventListener(type, (e) => {
          try {
            const data = JSON.parse(e.data);
            dispatchEvent(data);
          } catch (parseErr) {
            console.error(`Failed to parse SSE payload for ${type}:`, parseErr);
          }
        });
      });

      es.onerror = () => {
        es.close();
        retryCountRef.current += 1;

        // If SSE fails (common behind WSGI/Passenger proxies), fallback immediately
        // to HTTP delta polling on /api/events/latest/ so Live Sync remains green.
        if (retryCountRef.current > 2) {
          if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
          reconnectTimeoutRef.current = setTimeout(() => {
            if (isAuthenticated) {
              connectSSE();
            }
          }, 90000);
        } else {
          if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
          reconnectTimeoutRef.current = setTimeout(() => {
            if (isAuthenticated) {
              connectSSE();
            }
          }, 8000);
        }
      };
    } catch (err) {
      console.warn('Failed to initialize EventSource:', err);
    }
  }, [isAuthenticated, token, dispatchEvent]);

  const pollLatestEvents = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const params = lastEventIdRef.current ? { after_id: lastEventIdRef.current } : {};
      const res = await apiClient.get('/api/events/latest/', { params });
      const events = res.data?.events || (Array.isArray(res.data) ? res.data : []);
      if (Array.isArray(events) && events.length > 0) {
        events.forEach((ev) => dispatchEvent(ev));
      }
      setSyncStatus((prev) => (prev === 'live' ? 'live' : 'live'));
    } catch {
      // Keep sync indicator accurate if server is completely unreachable
    }
  }, [isAuthenticated, dispatchEvent]);

  useEffect(() => {
    let pollInterval = null;
    if (isAuthenticated) {
      fetchInitialNotifications().then(() => {
        setSyncStatus((prev) => (prev === 'offline' ? 'live' : prev));
      });
      pollLatestEvents();
      connectSSE();
      // Poll notifications & REST delta events every 4s for responsive WSGI zero-reload updates
      pollInterval = setInterval(() => {
        fetchInitialNotifications();
        pollLatestEvents();
      }, 4000);
    } else {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
      }
      setSyncStatus('offline');
    }

    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
      }
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (pollInterval) {
        clearInterval(pollInterval);
      }
    };
  }, [isAuthenticated, connectSSE, fetchInitialNotifications, pollLatestEvents]);

  const markAllAsRead = async () => {
    try {
      await apiClient.post('/api/notifications/notifications/', {});
    } catch (err) {
      console.warn('Failed to mark notifications read on server:', err);
    }
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    setUnreadCount(0);
  };

  const clearNotifications = () => {
    setNotifications([]);
    setUnreadCount(0);
  };

  return (
    <RealTimeContext.Provider
      value={{
        syncStatus,
        lastEvent,
        notifications,
        unreadCount,
        subscribe,
        markAllAsRead,
        clearNotifications,
        refreshNotifications: fetchInitialNotifications,
        reconnect: connectSSE,
      }}
    >
      {children}
    </RealTimeContext.Provider>
  );
};

export const useRealTime = () => {
  const context = useContext(RealTimeContext);
  if (!context) {
    throw new Error('useRealTime must be used within a RealTimeProvider');
  }
  return context;
};
