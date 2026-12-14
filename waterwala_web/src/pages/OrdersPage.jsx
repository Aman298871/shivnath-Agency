import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PackageCheck, ChevronRight } from 'lucide-react';
import { storeApi } from '../services/storeApi';

export default function OrdersPage() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    storeApi
      .getOrders()
      .then((list) => {
        if (active) setOrders(list);
      })
      .catch(() => {
        if (active) setOrders([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <h1 className="text-2xl font-extrabold text-slate-900 sm:text-3xl">My Orders</h1>
      <p className="mt-1 text-sm text-slate-500">
        Track live status, payment details, and download GST invoices.
      </p>

      {loading ? (
        <div className="mt-6 space-y-4">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-24 animate-pulse rounded-2xl bg-slate-200" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <PackageCheck className="mx-auto h-10 w-10 text-slate-400" />
          <p className="mt-3 font-bold text-slate-800">You have not placed any orders yet.</p>
          <Link
            to="/products"
            className="mt-4 inline-flex min-h-[44px] items-center rounded-xl bg-brand-600 px-5 py-2 text-sm font-bold text-white"
          >
            Start Shopping
          </Link>
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          {orders.map((ord) => (
            <Link
              key={ord.id}
              to={`/orders/${ord.id}`}
              className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-brand-500 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-extrabold text-slate-900">
                    #{ord.order_code || `ORD-${ord.id}`}
                  </span>
                  <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-bold uppercase text-brand-800">
                    {String(ord.status || '').replace(/_/g, ' ')}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold uppercase text-slate-700">
                    Payment: {ord.payment_status || 'pending'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {ord.created_at ? new Date(ord.created_at).toLocaleString('en-IN') : ''}
                  {ord.delivery_address ? ` • ${ord.delivery_address}` : ''}
                </p>
              </div>

              <div className="flex items-center gap-3">
                <span className="text-lg font-extrabold text-slate-900">
                  ₹
                  {Number(ord.grand_total ?? ord.total_amount ?? ord.amount ?? 0).toLocaleString(
                    'en-IN',
                    { minimumFractionDigits: 2 }
                  )}
                </span>
                <ChevronRight className="h-5 w-5 text-slate-400" />
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
