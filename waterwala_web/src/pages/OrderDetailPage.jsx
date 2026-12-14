import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Download, XCircle, AlertCircle } from 'lucide-react';
import { storeApi } from '../services/storeApi';
import { extractApiError } from '../services/api';

const CANCELLABLE_STATUSES = ['order_placement', 'pending', 'confirmed', 'order_confirmed'];

export default function OrderDetailPage() {
  const { id } = useParams();
  const location = useLocation();
  const justPlaced = Boolean(location.state?.justPlaced);

  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState('');

  const loadOrder = useCallback(() => {
    setLoading(true);
    storeApi
      .getOrder(id)
      .then(setOrder)
      .catch(() => setOrder(null))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    loadOrder();
  }, [loadOrder]);

  const handleDownloadInvoice = async () => {
    try {
      const blob = await storeApi.downloadOrderInvoice(id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `invoice_${order?.order_code || id}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(extractApiError(err, 'Invoice is not available yet for this order.'));
    }
  };

  const handleCancel = async (e) => {
    e.preventDefault();
    if (!cancelReason.trim()) {
      setError('Please provide a reason for cancellation.');
      return;
    }
    setCancelling(true);
    setError('');
    try {
      await storeApi.cancelOrder(id, cancelReason.trim());
      setCancelReason('');
      loadOrder();
    } catch (err) {
      setError(extractApiError(err, 'Order cannot be cancelled at this stage.'));
    } finally {
      setCancelling(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12">
        <div className="h-72 animate-pulse rounded-2xl bg-slate-200" />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <h1 className="text-2xl font-bold text-slate-900">Order not found</h1>
        <Link to="/orders" className="mt-4 inline-block text-sm font-bold text-brand-700">
          ← Back to My Orders
        </Link>
      </div>
    );
  }

  const canCancel = CANCELLABLE_STATUSES.includes(String(order.status || '').toLowerCase());

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 space-y-6">
      <Link
        to="/orders"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-brand-700"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to My Orders
      </Link>

      {justPlaced && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900"
        >
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
          <div>
            <p className="font-bold">Order Confirmed on waterwala.com!</p>
            <p className="text-sm text-emerald-800">
              Your order #{order.order_code || order.id} has been received by Shivnath Agencies ERP.
            </p>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900">
              Order #{order.order_code || `ORD-${order.id}`}
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              Placed on {order.created_at ? new Date(order.created_at).toLocaleString('en-IN') : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-bold uppercase text-brand-800">
              {String(order.status || '').replace(/_/g, ' ')}
            </span>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold uppercase text-slate-700">
              Payment: {order.payment_status || 'pending'} ({order.payment_mode || 'N/A'})
            </span>
            <button
              type="button"
              onClick={handleDownloadInvoice}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Invoice PDF
            </button>
          </div>
        </div>

        <div className="grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs font-bold uppercase text-slate-400">Delivery Address</p>
            <p className="mt-1 font-medium text-slate-800">{order.delivery_address || '—'}</p>
            <p className="text-xs text-slate-500">{order.city}</p>
          </div>
          <div>
            <p className="text-xs font-bold uppercase text-slate-400">Order Total</p>
            <p className="mt-1 text-xl font-extrabold text-slate-900">
              ₹
              {Number(order.grand_total ?? order.total_amount ?? order.amount ?? 0).toLocaleString(
                'en-IN',
                { minimumFractionDigits: 2 }
              )}
            </p>
          </div>
        </div>

        {Array.isArray(order.items) && order.items.length > 0 && (
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">Items</h2>
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {order.items.map((it, idx) => (
                <li key={idx} className="flex justify-between py-2.5">
                  <span className="text-slate-800">
                    {it.product_name || it.size || 'Water Product'} × <strong>{it.quantity}</strong>
                  </span>
                  <span className="font-semibold text-slate-900">
                    ₹
                    {Number(it.total_price ?? Number(it.unit_price || 0) * it.quantity).toLocaleString(
                      'en-IN',
                      { minimumFractionDigits: 2 }
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {canCancel && (
          <form onSubmit={handleCancel} className="border-t border-slate-200 pt-4 space-y-3">
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-red-700">
              <XCircle className="h-4 w-4" />
              Cancel Order (Pre-Dispatch)
            </h2>
            <div className="flex flex-col gap-2 sm:flex-row">
              <label htmlFor="cancel-reason" className="sr-only">
                Cancellation reason
              </label>
              <input
                id="cancel-reason"
                type="text"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Reason for cancellation..."
                className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3.5 text-sm"
              />
              <button
                type="submit"
                disabled={cancelling}
                className="min-h-[44px] rounded-xl bg-red-600 px-5 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {cancelling ? 'Cancelling...' : 'Cancel Order'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
