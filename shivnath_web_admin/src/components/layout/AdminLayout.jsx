import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import Sidebar from './Sidebar';
import Header from './Header';
import { useRealTime } from '../../context/RealTimeContext';
import {
  NewOrderAlertModal,
  NewStockRequestAlertModal,
  NewFranchiseRequestAlertModal,
} from '../common/OperationalAlertModals';
import apiClient from '../../api/client';

export default function AdminLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { subscribe, notifications, refreshNotifications } = useRealTime();
  const navigate = useNavigate();

  // Queued alert modal states so multiple incoming orders/requests never overwrite each other
  const [orderAlertQueue, setOrderAlertQueue] = useState([]);
  const [franchiseAlertQueue, setFranchiseAlertQueue] = useState([]);
  const [stockAlertQueue, setStockAlertQueue] = useState([]);

  const activeNewOrder = orderAlertQueue[0] || null;
  const activeFranchiseRequest = franchiseAlertQueue[0] || null;
  const activeStockRequest = stockAlertQueue[0] || null;

  // Deduplication tracking
  const seenOrderIdsRef = useRef(new Set());
  const seenFranchiseIdsRef = useRef(new Set());
  const seenStockReqIdsRef = useRef(new Set());
  const seenCustomPackIdsRef = useRef(new Set());
  const lastKnownOrderIdRef = useRef(0);
  const lastKnownStockReqIdRef = useRef(0);
  const lastKnownCustomPackIdRef = useRef(0);
  const isBaselineLoadedRef = useRef(false);

  const enqueueOrderAlert = useCallback((orderObj) => {
    const oid = Number(orderObj?.id || orderObj?.order_id || 0);
    if (!oid) return;
    setOrderAlertQueue((prev) => {
      if (prev.some((x) => Number(x.id || x.order_id) === oid)) return prev;
      const isWeb = String(orderObj?.order_source || '').toUpperCase() === 'WEBSITE';
      return isWeb ? [orderObj, ...prev] : [...prev, orderObj];
    });
  }, []);

  const enqueueFranchiseAlert = useCallback((franObj) => {
    const fid = Number(franObj?.franchise_id || franObj?.id || 0);
    if (!fid) return;
    setFranchiseAlertQueue((prev) => {
      if (prev.some((x) => Number(x.franchise_id || x.id) === fid)) return prev;
      return [...prev, franObj];
    });
  }, []);

  const enqueueStockAlert = useCallback((reqObj) => {
    const rid = Number(reqObj?.id || reqObj?.request_id || 0);
    if (!rid) return;
    setStockAlertQueue((prev) => {
      if (prev.some((x) => Number(x.id || x.request_id) === rid)) return prev;
      return [...prev, reqObj];
    });
  }, []);

  const markNotificationRead = useCallback(
    async (notifId) => {
      const numId = Number(notifId);
      if (Number.isFinite(numId) && numId > 0) {
        try {
          await apiClient.post('/api/notifications/notifications/', { id: numId });
          refreshNotifications?.();
        } catch {
          // ignore transient network failure
        }
      }
    },
    [refreshNotifications]
  );

  // 1. Hydrate unread persistent AdminNotifications (Website Orders + Franchise Registrations) on mount/refresh/login
  const inFlightOrderIdsRef = useRef(new Set());
  const inFlightFranchiseIdsRef = useRef(new Set());
  const inFlightCustomPackIdsRef = useRef(new Set());

  useEffect(() => {
    if (!Array.isArray(notifications) || notifications.length === 0) return;

    const hydrateUnreadPopups = async () => {
      const unread = notifications.filter((n) => !n.read);
      for (const n of unread) {
        const nType = String(n.type || n.notification_type || '').toLowerCase();
        const refId = Number(n.payload?.reference_id || n.reference_id || 0);
        if (!refId) continue;

        if (nType === 'order_placed' && !seenOrderIdsRef.current.has(refId) && !inFlightOrderIdsRef.current.has(refId)) {
          inFlightOrderIdsRef.current.add(refId);
          try {
            const res = await apiClient.get(`/api/orders/${refId}/`);
            const ord = res.data?.order || res.data;
            if (ord && (ord.id || ord.order_id)) {
              const isWebsite = String(ord.order_source || '').toUpperCase() === 'WEBSITE';
              const isNewWebsiteNotif = String(n.title || '').toLowerCase().includes('website');
              seenOrderIdsRef.current.add(refId);
              if (isWebsite || isNewWebsiteNotif) {
                enqueueOrderAlert({ ...ord, _notificationId: n.id });
              }
            }
          } catch {
            seenOrderIdsRef.current.add(refId);
            if (String(n.title || '').toLowerCase().includes('website')) {
              enqueueOrderAlert({
                id: refId,
                order_code: refId,
                order_source: 'WEBSITE',
                customer_name: n.title,
                created_at: n.timestamp,
                _notificationId: n.id,
              });
            }
          } finally {
            inFlightOrderIdsRef.current.delete(refId);
          }
        } else if (
          nType === 'custom_pack_request' &&
          !seenCustomPackIdsRef.current.has(refId) &&
          !inFlightCustomPackIdsRef.current.has(refId)
        ) {
          inFlightCustomPackIdsRef.current.add(refId);
          seenCustomPackIdsRef.current.add(refId);
          try {
            const res = await apiClient.get(`/api/orders/custom-requests/${refId}/`);
            const reqObj = res.data?.request || res.data?.data || res.data || {};
            enqueueOrderAlert({
              id: 9000000 + refId,
              _isCustomPack: true,
              _customRequestId: refId,
              _notificationId: n.id,
              order_code: `CPR-${refId}`,
              order_source: 'CUSTOM_PACK',
              customer_name: reqObj.customer_name || reqObj.client_name || n.title || `Custom Pack #${refId}`,
              items_summary: `${reqObj.bottle_size || ''} ${reqObj.bottle_type || ''} • ${reqObj.quantity || 0} units (Quotation Required)`.trim(),
              grand_total: 0,
              created_at: reqObj.created_at || n.timestamp,
            });
          } catch {
            enqueueOrderAlert({
              id: 9000000 + refId,
              _isCustomPack: true,
              _customRequestId: refId,
              _notificationId: n.id,
              order_code: `CPR-${refId}`,
              order_source: 'CUSTOM_PACK',
              customer_name: n.title || `Custom Pack Request #${refId}`,
              items_summary: n.message || 'Custom Package Request • Quotation Required',
              grand_total: 0,
              created_at: n.timestamp,
            });
          } finally {
            inFlightCustomPackIdsRef.current.delete(refId);
          }
        } else if (
          nType === 'franchise_registration' &&
          !seenFranchiseIdsRef.current.has(refId) &&
          !inFlightFranchiseIdsRef.current.has(refId)
        ) {
          inFlightFranchiseIdsRef.current.add(refId);
          try {
            const res = await apiClient.get('/api/accounts/dealers/onboarding/');
            const list = res.data?.applications || res.data?.dealers || res.data?.franchises || res.data?.results || [];
            const match = Array.isArray(list) ? list.find((f) => Number(f.id) === refId) : null;
            seenFranchiseIdsRef.current.add(refId);
            enqueueFranchiseAlert(
              match
                ? { ...match, franchise_id: match.id, _notificationId: n.id }
                : {
                    id: refId,
                    franchise_id: refId,
                    business_name: (n.title || '').replace(/^New Franchise Registration:\s*/i, '') || `Franchise #${refId}`,
                    status: 'pending',
                    created_at: n.timestamp,
                    _notificationId: n.id,
                  }
            );
          } catch {
            seenFranchiseIdsRef.current.add(refId);
            enqueueFranchiseAlert({
              id: refId,
              franchise_id: refId,
              business_name: (n.title || '').replace(/^New Franchise Registration:\s*/i, '') || `Franchise #${refId}`,
              status: 'pending',
              created_at: n.timestamp,
              _notificationId: n.id,
            });
          } finally {
            inFlightFranchiseIdsRef.current.delete(refId);
          }
        }
      }
    };

    hydrateUnreadPopups();
  }, [notifications, enqueueOrderAlert, enqueueFranchiseAlert]);

  // 2. Subscribe to Real-Time SSE Events
  useEffect(() => {
    const isRecentEvent = (ev) => {
      const ts = ev?.timestamp || ev?.payload?.created_at;
      if (!ts) return true;
      const ageMs = Date.now() - new Date(ts).getTime();
      return Number.isNaN(ageMs) || ageMs < 5 * 60 * 1000;
    };

    const unsubOrder = subscribe('order.created', (event) => {
      if (event?.payload && isRecentEvent(event)) {
        const oid = Number(event.payload.order_id || event.payload.id || 0);
        if (oid) seenOrderIdsRef.current.add(oid);
        enqueueOrderAlert(event.payload);
      }
    });

    const unsubFranchise = subscribe('franchise.registered', (event) => {
      if (event?.payload && isRecentEvent(event)) {
        const fid = Number(event.payload.franchise_id || event.payload.id || 0);
        if (fid) seenFranchiseIdsRef.current.add(fid);
        enqueueFranchiseAlert(event.payload);
      }
    });

    const unsubStock = subscribe('stock.requested', (event) => {
      if (event?.payload && isRecentEvent(event)) {
        const rid = Number(event.payload.id || event.payload.request_id || 0);
        if (rid) seenStockReqIdsRef.current.add(rid);
        enqueueStockAlert(event.payload);
      }
    });

    const unsubCustomPack = subscribe('custom_pack.requested', (event) => {
      if (event?.payload && isRecentEvent(event)) {
        const cid = Number(event.payload.request_id || event.payload.id || 0);
        if (cid && !seenCustomPackIdsRef.current.has(cid)) {
          seenCustomPackIdsRef.current.add(cid);
          enqueueOrderAlert({
            id: 9000000 + cid,
            _isCustomPack: true,
            _customRequestId: cid,
            order_code: `CPR-${cid}`,
            order_source: 'CUSTOM_PACK',
            customer_name: event.payload.customer_name || event.payload.client_name || `Custom Pack #${cid}`,
            items_summary: `${event.payload.bottle_size || ''} • ${event.payload.quantity || 0} units (Quotation Required)`.trim(),
            grand_total: 0,
            created_at: event.timestamp,
          });
        }
      }
    });

    return () => {
      unsubOrder();
      unsubFranchise();
      unsubStock();
      unsubCustomPack();
    };
  }, [subscribe, enqueueOrderAlert, enqueueFranchiseAlert, enqueueStockAlert]);

  // 3. Fallback Active Operational Poller (matches Flutter Admin's background monitor)
  useEffect(() => {
    let isCancelled = false;

    const pollOperationalEvents = async () => {
      try {
        // Poll orders
        const ordersRes = await apiClient.get('/api/orders/?limit=10');
        const orders = ordersRes.data?.results || ordersRes.data?.orders || ordersRes.data?.data || (Array.isArray(ordersRes.data) ? ordersRes.data : []);

        if (Array.isArray(orders) && orders.length > 0) {
          const maxId = Math.max(...orders.map((o) => Number(o.id) || 0));

          if (!isBaselineLoadedRef.current) {
            lastKnownOrderIdRef.current = maxId;
          } else if (maxId > lastKnownOrderIdRef.current) {
            const newOrders = orders.filter((o) => Number(o.id) > lastKnownOrderIdRef.current);
            lastKnownOrderIdRef.current = maxId;
            for (const ord of newOrders) {
              const oid = Number(ord.id);
              if (oid && !seenOrderIdsRef.current.has(oid) && !isCancelled) {
                seenOrderIdsRef.current.add(oid);
                enqueueOrderAlert(ord);
              }
            }
          }
        }

        // Poll franchise stock requests
        const stockRes = await apiClient.get('/api/inventory/dealer-stock-requests/?limit=10');
        const requests = stockRes.data?.results || stockRes.data?.requests || stockRes.data?.data || (Array.isArray(stockRes.data) ? stockRes.data : []);

        if (Array.isArray(requests) && requests.length > 0) {
          const maxReqId = Math.max(...requests.map((r) => Number(r.id) || 0));

          if (!isBaselineLoadedRef.current) {
            lastKnownStockReqIdRef.current = maxReqId;
          } else if (maxReqId > lastKnownStockReqIdRef.current) {
            const newReqs = requests.filter((r) => Number(r.id) > lastKnownStockReqIdRef.current);
            lastKnownStockReqIdRef.current = maxReqId;
            for (const req of newReqs) {
              const rid = Number(req.id);
              if (rid && !seenStockReqIdsRef.current.has(rid) && !isCancelled) {
                seenStockReqIdsRef.current.add(rid);
                enqueueStockAlert(req);
              }
            }
          }
        }

        // Poll custom package requests
        const cpRes = await apiClient.get('/api/orders/custom-requests/');
        const cpList = cpRes.data?.requests || cpRes.data?.results || cpRes.data?.data || (Array.isArray(cpRes.data) ? cpRes.data : []);
        if (Array.isArray(cpList) && cpList.length > 0) {
          const maxCpId = Math.max(...cpList.map((r) => Number(r.id) || 0));
          if (!isBaselineLoadedRef.current) {
            lastKnownCustomPackIdRef.current = maxCpId;
          } else if (maxCpId > lastKnownCustomPackIdRef.current) {
            const newCps = cpList.filter((r) => Number(r.id) > lastKnownCustomPackIdRef.current);
            lastKnownCustomPackIdRef.current = maxCpId;
            for (const cp of newCps) {
              const cid = Number(cp.id);
              if (cid && !seenCustomPackIdsRef.current.has(cid) && !isCancelled) {
                seenCustomPackIdsRef.current.add(cid);
                enqueueOrderAlert({
                  id: 9000000 + cid,
                  _isCustomPack: true,
                  _customRequestId: cid,
                  order_code: `CPR-${cid}`,
                  order_source: 'CUSTOM_PACK',
                  customer_name: cp.customer_name || cp.client_name || `Custom Pack #${cid}`,
                  items_summary: `${cp.bottle_size || ''} ${cp.bottle_type || ''} • ${cp.quantity || 0} units (Quotation Required)`.trim(),
                  grand_total: 0,
                  created_at: cp.created_at,
                });
              }
            }
          }
        }

        isBaselineLoadedRef.current = true;
      } catch {
        // Gracefully ignore background network polling jitter
      }
    };

    pollOperationalEvents();
    const interval = setInterval(pollOperationalEvents, 15000);

    return () => {
      isCancelled = true;
      clearInterval(interval);
    };
  }, [enqueueOrderAlert, enqueueStockAlert]);

  const dismissCurrentOrderAlert = async (order) => {
    if (order?._notificationId) {
      await markNotificationRead(order._notificationId);
    } else if (order?.id || order?.order_id) {
      const oid = Number(order.id || order.order_id);
      const matching = (notifications || []).find(
        (n) => !n.read && String(n.type || '').toLowerCase() === 'order_placed' && Number(n.payload?.reference_id) === oid
      );
      if (matching?.id) await markNotificationRead(matching.id);
    }
    setOrderAlertQueue((prev) => prev.slice(1));
  };

  const dismissCurrentFranchiseAlert = async (req) => {
    if (req?._notificationId) {
      await markNotificationRead(req._notificationId);
    } else if (req?.franchise_id || req?.id) {
      const fid = Number(req.franchise_id || req.id);
      const matching = (notifications || []).find(
        (n) => !n.read && String(n.type || '').toLowerCase() === 'franchise_registration' && Number(n.payload?.reference_id) === fid
      );
      if (matching?.id) await markNotificationRead(matching.id);
    }
    setFranchiseAlertQueue((prev) => prev.slice(1));
  };

  return (
    <div className="flex h-screen bg-slate-100 overflow-hidden">
      {/* Mobile sidebar overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-sm lg:hidden transition-opacity"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Main Sidebar */}
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      {/* Content wrapper */}
      <div className="flex flex-1 flex-col overflow-hidden">
        <Header onMenuToggle={() => setSidebarOpen((prev) => !prev)} />

        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>

      {/* Real-Time Actionable Operational Popups (Queued + Persistent Review) */}
      <NewOrderAlertModal
        order={activeNewOrder}
        isOpen={Boolean(activeNewOrder)}
        queueCount={orderAlertQueue.length}
        onClose={() => dismissCurrentOrderAlert(activeNewOrder)}
        onOpenOrder={async (order) => {
          if (order?._isCustomPack) {
            await dismissCurrentOrderAlert(order);
            const cid = order._customRequestId;
            navigate(cid ? `/custom-pack-requests?requestId=${encodeURIComponent(cid)}` : '/custom-pack-requests');
            return;
          }
          const oid = order.id || order.order_id;
          await dismissCurrentOrderAlert(order);
          navigate(oid ? `/orders?orderId=${encodeURIComponent(oid)}` : '/orders');
        }}
      />

      <NewFranchiseRequestAlertModal
        request={activeFranchiseRequest}
        isOpen={Boolean(activeFranchiseRequest) && !activeNewOrder}
        queueCount={franchiseAlertQueue.length}
        onClose={() => dismissCurrentFranchiseAlert(activeFranchiseRequest)}
        onOpenApplication={async (req) => {
          const fid = req.franchise_id || req.id;
          await dismissCurrentFranchiseAlert(req);
          navigate(fid ? `/franchises?franchiseId=${encodeURIComponent(fid)}` : '/franchises');
        }}
      />

      <NewStockRequestAlertModal
        request={activeStockRequest}
        isOpen={Boolean(activeStockRequest) && !activeNewOrder && !activeFranchiseRequest}
        onClose={() => setStockAlertQueue((prev) => prev.slice(1))}
        onOpenRequest={(req) => {
          const rid = req.id || req.request_id;
          setStockAlertQueue((prev) => prev.slice(1));
          navigate(rid ? `/plant-stock?tab=requests&requestId=${encodeURIComponent(rid)}` : '/plant-stock?tab=requests');
        }}
      />
    </div>
  );
}
