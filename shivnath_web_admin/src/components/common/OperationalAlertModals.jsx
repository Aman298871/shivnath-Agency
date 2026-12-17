import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Package, Truck, AlertCircle, ArrowRight, X, Clock, Phone, Globe, Building2, Mail, MapPin } from 'lucide-react';
import Modal from '../common/Modal';

export const NewOrderAlertModal = ({ order, isOpen, onClose, onOpenOrder, queueCount = 1 }) => {
  const navigate = useNavigate();
  if (!isOpen || !order) return null;

  const orderId = order.id || order.order_id;
  const orderNum = order.order_code || orderId || 'NEW';
  const customerName = order.client_name || order.customer_name || order.customer || 'Customer';
  const customerPhone = order.phone || order.customer_phone || order.mobile || '';
  const totalAmount = order.grand_total ?? order.total_amount ?? order.amount ?? 0;
  const items = Array.isArray(order.items) ? order.items : [];
  const orderSource = String(order.order_source || 'DIRECT_COMPANY').toUpperCase();
  const isCustomPack = Boolean(order._isCustomPack) || orderSource === 'CUSTOM_PACK';
  const isWebsite = !isCustomPack && orderSource === 'WEBSITE';
  const sourceDomain = order.source_domain || (order.source_channel === 'WATERWALA_WEBSITE' ? 'waterwala.com' : '');
  const fulfillmentType = isCustomPack
    ? (order.items_summary || 'Custom Branded Pack • Quotation Required')
    : isWebsite
    ? (sourceDomain ? `Website — ${sourceDomain}` : 'Public Website Order (Awaiting Admin Confirmation)')
    : (order.fulfillment_type || order.fulfillment || order.serving_franchise_name || 'Shivnath Agency (Central Fulfillment)');

  const handleAction = () => {
    if (onOpenOrder) {
      onOpenOrder(order);
    } else {
      onClose?.();
      navigate(orderId ? `/orders?orderId=${encodeURIComponent(orderId)}` : '/orders');
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        isCustomPack
          ? '📦 New Custom Package Request Received!'
          : isWebsite
          ? (sourceDomain ? `🌐 New Website Order — ${sourceDomain}` : '🌐 New Website Order Received!')
          : '🚨 New Customer Order Awaiting Fulfillment!'
      }
      size="md"
    >
      <div className="space-y-4">
        <div className={`flex items-center justify-between rounded-xl border p-3.5 ${isWebsite ? 'bg-indigo-50 border-indigo-200' : 'bg-amber-50 border-amber-200'}`}>
          <div className="flex items-center space-x-3">
            <div className={`flex h-10 w-10 items-center justify-center rounded-xl text-white shadow-sm ${isWebsite ? 'bg-indigo-600' : 'bg-amber-500'}`}>
              {isWebsite ? <Globe className="h-5 w-5" /> : <Package className="h-5 w-5" />}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-sm font-bold text-slate-900">Order #{orderNum}</p>
                <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${isWebsite ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-700'}`}>
                  {isWebsite && sourceDomain ? `WEBSITE • ${sourceDomain}` : orderSource}
                </span>
                {queueCount > 1 && (
                  <span className="text-[10px] font-semibold bg-white/80 text-slate-700 px-2 py-0.5 rounded-full border border-slate-200">
                    1 of {queueCount} pending
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-700 font-medium mt-0.5">{customerName}</p>
              {customerPhone && (
                <p className="text-xs text-slate-600 font-mono mt-0.5">Mobile: {customerPhone}</p>
              )}
              <p className="text-[11px] text-slate-500 mt-0.5">{fulfillmentType}</p>
            </div>
          </div>
          <div className="text-right">
            <span className="text-base font-extrabold text-sky-700">
              {isCustomPack ? 'Quotation Req.' : `₹${Number(totalAmount).toFixed(2)}`}
            </span>
            <span className="block text-[10px] font-semibold uppercase text-amber-700 bg-amber-100/80 px-2 py-0.5 rounded-full mt-0.5">
              Action Required
            </span>
          </div>
        </div>

        {items.length > 0 && (
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">Order Items ({items.length})</p>
            <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
              {items.map((item, idx) => (
                <div key={idx} className="flex justify-between items-center text-xs bg-white p-2 rounded-lg border border-slate-200/60 shadow-2xs">
                  <span className="font-medium text-slate-800">{item.product_name || item.name || 'Water Bottle'}</span>
                  <span className="text-slate-600 font-semibold">{item.quantity} units</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center text-xs text-slate-500 space-x-1.5">
          <Clock className="h-3.5 w-3.5 text-slate-400" />
          <span>Received at {new Date(order.created_at || Date.now()).toLocaleString()}</span>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
          {customerPhone && (
            <a
              href={`tel:${customerPhone}`}
              className="inline-flex items-center space-x-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
            >
              <Phone className="h-3.5 w-3.5" />
              <span>Call Customer</span>
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Mark as Reviewed / Dismiss
          </button>
          <button
            type="button"
            onClick={handleAction}
            className="inline-flex items-center space-x-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-sky-500 transition-colors"
          >
            <span>{isCustomPack ? 'Review Request' : 'View Order'}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </Modal>
  );
};

export const NewStockRequestAlertModal = ({ request, isOpen, onClose, onOpenRequest }) => {
  const navigate = useNavigate();
  if (!isOpen || !request) return null;

  const reqNum = request.id || request.request_id || request.code || 'REQ';
  const franchiseName = request.franchise_name || request.franchise || request.dealer_name || 'Authorized Franchise';
  const totalUnits = request.total_units || request.quantity || request.requested_quantity || 'Bulk';
  const items = Array.isArray(request.items) ? request.items : [];

  const handleAction = () => {
    onClose();
    if (onOpenRequest) {
      onOpenRequest(request);
    } else {
      navigate('/plant-stock');
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="📦 Franchise Stock Request Received!"
      size="md"
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between rounded-xl bg-sky-50 border border-sky-200 p-3.5">
          <div className="flex items-center space-x-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-600 text-white shadow-sm">
              <Truck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900">{franchiseName}</p>
              <p className="text-xs text-slate-600">Request #{reqNum} • Central Stock Allocation</p>
            </div>
          </div>
          <div className="text-right">
            <span className="text-sm font-extrabold text-sky-800">{totalUnits} units</span>
            <span className="block text-[10px] font-semibold uppercase text-sky-700 bg-sky-100 px-2 py-0.5 rounded-full mt-0.5">
              Needs Review
            </span>
          </div>
        </div>

        {items.length > 0 && (
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">Requested Inventory</p>
            <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
              {items.map((item, idx) => (
                <div key={idx} className="flex justify-between items-center text-xs bg-white p-2 rounded-lg border border-slate-200/60 shadow-2xs">
                  <span className="font-medium text-slate-800">{item.product_name || item.name || 'Stock Item'}</span>
                  <span className="text-sky-700 font-bold">{item.quantity} boxes / units</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center text-xs text-slate-500 space-x-1.5">
          <AlertCircle className="h-3.5 w-3.5 text-sky-500" />
          <span>Central inventory will be allocated upon approval and dispatch.</span>
        </div>

        <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Dismiss
          </button>
          <button
            type="button"
            onClick={handleAction}
            className="inline-flex items-center space-x-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-sky-500 transition-colors"
          >
            <span>Review & Allocate Stock</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </Modal>
  );
};

export const NewFranchiseRequestAlertModal = ({ request, isOpen, onClose, onOpenApplication, queueCount = 1 }) => {
  const navigate = useNavigate();
  if (!isOpen || !request) return null;

  const franchiseId = request.franchise_id || request.id;
  const applicantName = request.business_name || request.applicant_name || request.owner_name || 'New Franchise Applicant';
  const phone = request.phone || request.mobile || '';
  const email = request.email || '';
  const location = [request.city, request.address].filter(Boolean).join(' — ') || 'Location not specified';
  const reqStatus = String(request.status || 'pending').toUpperCase();

  const handleAction = () => {
    if (onOpenApplication) {
      onOpenApplication(request);
    } else {
      onClose?.();
      navigate(franchiseId ? `/franchises?franchiseId=${encodeURIComponent(franchiseId)}` : '/franchises');
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="🏢 New Franchise Registration Request Received!"
      size="md"
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between rounded-xl bg-emerald-50 border border-emerald-200 p-3.5">
          <div className="flex items-center space-x-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-sm font-bold text-slate-900">{applicantName}</p>
                {queueCount > 1 && (
                  <span className="text-[10px] font-semibold bg-white text-slate-700 px-2 py-0.5 rounded-full border border-slate-200">
                    1 of {queueCount} pending
                  </span>
                )}
              </div>
              {request.applicant_name && request.business_name && request.applicant_name !== request.business_name && (
                <p className="text-xs text-slate-600">Applicant: {request.applicant_name}</p>
              )}
              <p className="text-[11px] text-slate-500 mt-0.5">Application ID: #{franchiseId || 'NEW'}</p>
            </div>
          </div>
          <span className="text-[10px] font-bold uppercase text-amber-800 bg-amber-100 px-2.5 py-1 rounded-full">
            {reqStatus}
          </span>
        </div>

        <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 space-y-1.5 text-xs text-slate-700">
          {phone && (
            <div className="flex items-center gap-2">
              <Phone className="h-3.5 w-3.5 text-slate-400" />
              <span className="font-mono font-semibold">{phone}</span>
            </div>
          )}
          {email && (
            <div className="flex items-center gap-2">
              <Mail className="h-3.5 w-3.5 text-slate-400" />
              <span>{email}</span>
            </div>
          )}
          <div className="flex items-center gap-2">
            <MapPin className="h-3.5 w-3.5 text-slate-400" />
            <span>{location}</span>
          </div>
          <div className="flex items-center gap-2 text-slate-500">
            <Clock className="h-3.5 w-3.5 text-slate-400" />
            <span>Submitted {new Date(request.created_at || Date.now()).toLocaleString()}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
          {phone && (
            <a
              href={`tel:${phone}`}
              className="inline-flex items-center space-x-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
            >
              <Phone className="h-3.5 w-3.5" />
              <span>Call Applicant</span>
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Review / Dismiss
          </button>
          <button
            type="button"
            onClick={handleAction}
            className="inline-flex items-center space-x-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500 transition-colors"
          >
            <span>View Application</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </Modal>
  );
};
