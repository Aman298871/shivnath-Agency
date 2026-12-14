import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, CreditCard, ShieldCheck, Truck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getProductEffectivePrice, resolveProductMoqInfo, useCart } from '../context/CartContext';
import { extractApiError } from '../services/api';
import { storeApi } from '../services/storeApi';

export default function CheckoutPage() {
  const { user } = useAuth();
  const { items, packagingRules, subtotal, totalItems, clearCart } = useCart();
  const navigate = useNavigate();

  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('Raipur');
  const [address, setAddress] = useState('');
  const [suggestions, setSuggestions] = useState([]);

  const [franchises, setFranchises] = useState([]);
  const [selectedFranchiseId, setSelectedFranchiseId] = useState('');
  const [paymentMode, setPaymentMode] = useState('RAZORPAY');
  const [razorpayStatus, setRazorpayStatus] = useState(null);
  const [companyProfile, setCompanyProfile] = useState(null);

  const [deliveryInfo, setDeliveryInfo] = useState({ delivery_charge: 0, distance_km: null });
  const [isUrgent, setIsUrgent] = useState(false);
  const [urgentInfo, setUrgentInfo] = useState(null);

  const [idempotencyKey] = useState(() =>
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `web_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
  );

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  // Pre-fill customer profile
  useEffect(() => {
    if (!user) return;
    setCustomerName(user.first_name || user.name || user.username || '');
    setPhone(user.profile?.phone || user.phone || '');
    setCity(user.profile?.city || user.city || 'Raipur');
    setAddress(user.profile?.address || user.address || '');
  }, [user]);

  // Load company GST config, Razorpay status, and zone-eligible franchises
  useEffect(() => {
    storeApi.getCompanyProfile().then(setCompanyProfile).catch(() => {});
    storeApi.getRazorpayStatus().then(setRazorpayStatus).catch(() => {});
  }, []);

  useEffect(() => {
    if (!user) return;
    const tInfo = user.territory_info || {};
    storeApi
      .getEligibleFranchises({
        territory_id: tInfo.territory_id || user.territory_id || '',
        zone_id: tInfo.zone_id || user.zone_id || '',
        district: tInfo.district || user.district || '',
        city: city || user.profile?.city || 'Raipur',
      })
      .then((res) => {
        const list = Array.isArray(res?.franchises) ? res.franchises : [];
        setFranchises(list);
        if (list.length > 0 && !selectedFranchiseId) {
          // Keep Direct/Razorpay default unless user picks Franchise Pay on Delivery
        }
      })
      .catch(() => setFranchises([]));
  }, [user, city, selectedFranchiseId]);

  // Calculate delivery fee from backend
  useEffect(() => {
    if (!address.trim() && !city.trim()) return;
    const timer = setTimeout(() => {
      storeApi
        .calculateDelivery({
          address: address.trim(),
          city_hint: city.trim() || 'Raipur',
        })
        .then((res) => {
          setDeliveryInfo({
            delivery_charge: Number(res?.delivery_charge ?? res?.fee ?? 0),
            distance_km: res?.distance_km ?? null,
          });
        })
        .catch(() => {});
    }, 350);
    return () => clearTimeout(timer);
  }, [address, city]);

  // Urgent delivery preview
  useEffect(() => {
    if (!isUrgent) {
      setUrgentInfo(null);
      return;
    }
    storeApi
      .previewUrgentDelivery({ order_amount: subtotal })
      .then(setUrgentInfo)
      .catch(() => setUrgentInfo(null));
  }, [isUrgent, subtotal]);

  const handleAddressChange = (val) => {
    setAddress(val);
    if (val.trim().length >= 3) {
      storeApi
        .getAddressSuggestions(val.trim(), city)
        .then((res) => {
          const list = Array.isArray(res?.suggestions) ? res.suggestions : Array.isArray(res) ? res : [];
          setSuggestions(list.slice(0, 5));
        })
        .catch(() => setSuggestions([]));
    } else {
      setSuggestions([]);
    }
  };

  const totals = useMemo(() => {
    const deliveryFee = Number(deliveryInfo.delivery_charge || 0);
    const urgentFee = isUrgent ? Number(urgentInfo?.urgent_fee ?? urgentInfo?.surcharge ?? 0) : 0;
    const gstRate = Number(companyProfile?.default_gst_rate ?? 0);
    const isInclusive = companyProfile?.is_price_inclusive_gst !== false;
    const isDeliveryTaxable = Boolean(companyProfile?.is_delivery_taxable);

    let gstAmount = 0;
    if (!isInclusive && gstRate > 0) {
      const taxableBase = subtotal + (isDeliveryTaxable ? deliveryFee + urgentFee : 0);
      gstAmount = Number(((taxableBase * gstRate) / 100).toFixed(2));
    }
    const grandTotal = Number((subtotal + deliveryFee + urgentFee + gstAmount).toFixed(2));
    return { deliveryFee, urgentFee, gstAmount, grandTotal };
  }, [subtotal, deliveryInfo, isUrgent, urgentInfo, companyProfile]);

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <h1 className="text-2xl font-extrabold text-slate-900">Your cart is empty</h1>
        <Link to="/products" className="mt-4 inline-block text-sm font-bold text-brand-700">
          ← Browse Water Wala Products
        </Link>
      </div>
    );
  }

  const handlePlaceOrder = async (e) => {
    e.preventDefault();
    setError('');
    setStatusMsg('');

    if (!customerName.trim() || !phone.trim() || !address.trim()) {
      setError('Please enter your name, mobile number, and full delivery address.');
      return;
    }

    if (paymentMode === 'FRANCHISE_COLLECTION' && !selectedFranchiseId) {
      setError('Please select a serviceable franchise partner for Pay on Delivery.');
      return;
    }

    for (const item of items) {
      const info = resolveProductMoqInfo(item.product, packagingRules);
      if (item.quantity < info.required_min_units) {
        setError(`Minimum order quantity not met for ${item.product.name}. ${info.moq_display_text}`);
        return;
      }
    }

    setSubmitting(true);
    try {
      const isFranchiseCollection = paymentMode === 'FRANCHISE_COLLECTION';
      const selectedFranchise = franchises.find(
        (f) => String(f.id) === String(selectedFranchiseId)
      );

      const orderPayload = {
        customer_name: customerName.trim(),
        phone: phone.trim(),
        city: city.trim() || 'Raipur',
        delivery_address: address.trim(),
        items: totalItems,
        order_items: items.map(({ product, quantity }) => ({
          product_id: product.id,
          quantity,
          price: getProductEffectivePrice(product),
        })),
        amount: subtotal,
        delivery_charges: totals.deliveryFee + totals.urgentFee,
        grand_total: totals.grandTotal,
        is_urgent: isUrgent,
        idempotency_key: idempotencyKey,
        status: 'order_placement',
        payment: 'pending',
        payment_mode: paymentMode,
        serving_franchise_id: isFranchiseCollection ? Number(selectedFranchiseId) : null,
        franchise: isFranchiseCollection
          ? selectedFranchise?.business_name || 'Franchise Partner'
          : 'Water Wala Website (waterwala.com)',
      };

      const created = await storeApi.createOrder(orderPayload);
      const orderId = created?.id || created?.order?.id;

      if (!orderId) {
        throw new Error('Order created but order ID was missing from server response.');
      }

      if (paymentMode === 'RAZORPAY') {
        if (!window.Razorpay) {
          throw new Error('Razorpay checkout script failed to load. Please refresh and try again.');
        }
        setStatusMsg('Initializing secure Razorpay payment...');
        const payableAmount = Number(created?.order?.grand_total ?? totals.grandTotal);
        const rzpInit = await storeApi.createRazorpayOrder({
          order_id: orderId,
          amount: payableAmount,
        });

        await new Promise((resolve, reject) => {
          const rzp = new window.Razorpay({
            key: rzpInit.key_id,
            amount: rzpInit.amount_in_paise,
            currency: rzpInit.currency || 'INR',
            name: 'Water Wala (Shivnath Agencies)',
            description: `Order #${created.order_code || orderId}`,
            order_id: rzpInit.razorpay_order_id,
            prefill: {
              name: customerName.trim(),
              contact: phone.trim(),
              email: user?.email || '',
            },
            handler: async (response) => {
              try {
                await storeApi.verifyRazorpayPayment({
                  order_id: orderId,
                  razorpay_order_id: response.razorpay_order_id,
                  razorpay_payment_id: response.razorpay_payment_id,
                  razorpay_signature: response.razorpay_signature,
                });
                resolve();
              } catch (verErr) {
                reject(verErr);
              }
            },
            modal: {
              ondismiss: async () => {
                try {
                  await storeApi.cancelRazorpayPayment({
                    order_id: orderId,
                    razorpay_order_id: rzpInit.razorpay_order_id,
                    reason: 'Customer dismissed Razorpay checkout',
                  });
                } catch {
                  // ignore cancel error
                }
                reject(new Error('Payment was cancelled. Order was not confirmed.'));
              },
            },
          });
          rzp.on('payment.failed', async (resp) => {
            try {
              await storeApi.cancelRazorpayPayment({
                order_id: orderId,
                razorpay_order_id: rzpInit.razorpay_order_id,
                reason: resp?.error?.description || 'Payment failed',
              });
            } catch {
              // ignore
            }
            reject(new Error(resp?.error?.description || 'Razorpay payment failed.'));
          });
          rzp.open();
        });
      }

      clearCart();
      navigate(`/orders/${orderId}`, { replace: true, state: { justPlaced: true } });
    } catch (err) {
      setError(extractApiError(err, 'Could not complete order. Please try again.'));
    } finally {
      setSubmitting(false);
      setStatusMsg('');
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <h1 className="text-2xl font-extrabold text-slate-900 sm:text-3xl">Checkout</h1>
      <p className="mt-1 text-sm text-slate-500">
        Order via waterwala.com • All prices &amp; stock validated by Shivnath Agencies ERP.
      </p>

      {error && (
        <div
          role="alert"
          aria-live="polite"
          className="mt-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {statusMsg && (
        <div
          role="status"
          aria-live="polite"
          className="mt-5 flex items-center gap-2.5 rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm text-brand-900"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-brand-600" />
          <span>{statusMsg}</span>
        </div>
      )}

      <form onSubmit={handlePlaceOrder} className="mt-6 grid gap-8 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          {/* Delivery Details */}
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-900">
              <Truck className="h-5 w-5 text-brand-600" />
              Delivery Details
            </h2>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="chk-name" className="block text-sm font-semibold text-slate-800">
                  Full Name *
                </label>
                <input
                  id="chk-name"
                  name="customer_name"
                  type="text"
                  autoComplete="name"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="mt-1 w-full min-h-[48px] rounded-xl border border-slate-300 px-3.5"
                />
              </div>
              <div>
                <label htmlFor="chk-phone" className="block text-sm font-semibold text-slate-800">
                  Mobile Number *
                </label>
                <input
                  id="chk-phone"
                  name="phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="mt-1 w-full min-h-[48px] rounded-xl border border-slate-300 px-3.5"
                />
              </div>
            </div>

            <div>
              <label htmlFor="chk-city" className="block text-sm font-semibold text-slate-800">
                City *
              </label>
              <input
                id="chk-city"
                name="city"
                type="text"
                autoComplete="address-level2"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="mt-1 w-full min-h-[48px] rounded-xl border border-slate-300 px-3.5"
              />
            </div>

            <div>
              <label htmlFor="chk-address" className="block text-sm font-semibold text-slate-800">
                Full Delivery Address *
              </label>
              <textarea
                id="chk-address"
                name="delivery_address"
                rows={3}
                autoComplete="street-address"
                required
                value={address}
                onChange={(e) => handleAddressChange(e.target.value)}
                placeholder="House/Shop No., Street, Landmark, Area..."
                className="mt-1 w-full rounded-xl border border-slate-300 p-3.5"
              />
              {suggestions.length > 0 && (
                <ul className="mt-1 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50 text-xs">
                  {suggestions.map((s, idx) => {
                    const label = typeof s === 'string' ? s : s.description || s.label || s.address;
                    return (
                      <li key={idx}>
                        <button
                          type="button"
                          onClick={() => {
                            setAddress(label);
                            setSuggestions([]);
                          }}
                          className="w-full px-3 py-2 text-left hover:bg-brand-50"
                        >
                          {label}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="flex items-center gap-3 pt-1">
              <input
                id="chk-urgent"
                type="checkbox"
                checked={isUrgent}
                onChange={(e) => setIsUrgent(e.target.checked)}
                className="h-5 w-5 rounded border-slate-300 text-brand-600"
              />
              <label htmlFor="chk-urgent" className="text-sm font-semibold text-slate-800">
                Request Urgent / Priority Delivery
              </label>
            </div>
          </section>

          {/* Payment Method */}
          <fieldset className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-3">
            <legend className="px-1 text-lg font-extrabold text-slate-900">Payment Method</legend>

            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-4 hover:bg-slate-50">
              <input
                type="radio"
                name="payment_mode"
                value="RAZORPAY"
                checked={paymentMode === 'RAZORPAY'}
                onChange={() => setPaymentMode('RAZORPAY')}
                className="mt-1 h-4 w-4"
              />
              <div className="flex-1">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <CreditCard className="h-4 w-4 text-brand-600" />
                  Pay Online (UPI, Cards, NetBanking via Razorpay)
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  {razorpayStatus?.configured === false
                    ? 'Razorpay gateway is currently not configured on this environment.'
                    : 'Secure server-verified online payment.'}
                </p>
              </div>
            </label>

            {franchises.length > 0 && (
              <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="radio"
                    name="payment_mode"
                    value="FRANCHISE_COLLECTION"
                    checked={paymentMode === 'FRANCHISE_COLLECTION'}
                    onChange={() => {
                      setPaymentMode('FRANCHISE_COLLECTION');
                      if (!selectedFranchiseId && franchises[0]) {
                        setSelectedFranchiseId(String(franchises[0].id));
                      }
                    }}
                    className="mt-1 h-4 w-4"
                  />
                  <div className="flex-1">
                    <div className="font-bold text-slate-900">
                      Pay on Delivery to Local Franchise Partner
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Available only when fulfilled by a serviceable franchise in your zone.
                    </p>
                  </div>
                </label>

                {paymentMode === 'FRANCHISE_COLLECTION' && (
                  <div>
                    <label
                      htmlFor="chk-franchise"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Select Serviceable Franchise
                    </label>
                    <select
                      id="chk-franchise"
                      value={selectedFranchiseId}
                      onChange={(e) => setSelectedFranchiseId(e.target.value)}
                      className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                    >
                      {franchises.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.business_name} {f.city ? `(${f.city})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}
          </fieldset>
        </div>

        {/* Summary */}
        <aside className="lg:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-extrabold text-slate-900">Order Summary</h2>
            <ul className="mt-4 divide-y divide-slate-100 text-sm">
              {items.map(({ product, quantity }) => (
                <li key={product.id} className="flex justify-between py-2.5">
                  <span className="text-slate-700">
                    {product.name} × <strong>{quantity}</strong>
                  </span>
                  <span className="font-semibold text-slate-900">
                    ₹{(getProductEffectivePrice(product) * quantity).toLocaleString('en-IN', {
                      minimumFractionDigits: 2,
                    })}
                  </span>
                </li>
              ))}
            </ul>

            <div className="mt-4 space-y-2 border-t border-slate-200 pt-4 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span>₹{subtotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Delivery Charge</span>
                <span>₹{totals.deliveryFee.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
              </div>
              {totals.urgentFee > 0 && (
                <div className="flex justify-between text-amber-700">
                  <span>Urgent Surcharge</span>
                  <span>₹{totals.urgentFee.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                </div>
              )}
              {totals.gstAmount > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>GST</span>
                  <span>₹{totals.gstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-3 text-base font-extrabold text-slate-900">
                <span>Total Payable</span>
                <span>₹{totals.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="mt-6 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-sm font-bold text-white shadow-sm hover:bg-brand-700 disabled:opacity-60"
            >
              <ShieldCheck className="h-4 w-4" />
              {submitting
                ? 'Processing...'
                : paymentMode === 'RAZORPAY'
                  ? `Pay ₹${totals.grandTotal.toLocaleString('en-IN')} Online`
                  : `Confirm Order (₹${totals.grandTotal.toLocaleString('en-IN')})`}
            </button>
          </div>
        </aside>
      </form>
    </div>
  );
}
