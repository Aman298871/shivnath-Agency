import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Minus, Plus, Trash2, ShoppingBag, ArrowRight, Droplets } from 'lucide-react';
import { resolveMediaUrl } from '../services/api';
import { getProductEffectivePrice, resolveProductMoqInfo, useCart } from '../context/CartContext';

export default function CartPage() {
  const { items, packagingRules, updateQuantity, removeItem, totalItems, subtotal } = useCart();
  const navigate = useNavigate();

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
          <ShoppingBag className="h-8 w-8" />
        </div>
        <h1 className="mt-4 text-2xl font-extrabold text-slate-900">Your cart is empty</h1>
        <p className="mt-2 text-sm text-slate-500">
          Add packaged drinking water bottles or 20L water jars to begin your order.
        </p>
        <Link
          to="/products"
          className="mt-6 inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-brand-600 px-6 py-3 text-sm font-bold text-white hover:bg-brand-700"
        >
          Browse Products
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <h1 className="text-2xl font-extrabold text-slate-900 sm:text-3xl">
        Shopping Cart ({totalItems} items)
      </h1>

      <div className="mt-6 grid gap-8 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-8">
          {items.map(({ product, quantity }) => {
            const unitPrice = getProductEffectivePrice(product);
            const moqInfo = resolveProductMoqInfo(product, packagingRules);
            const moq = Number(moqInfo.required_min_units || 1);
            const isCartonStrict = moqInfo.sales_unit === 'CARTON' && moqInfo.allow_partial_carton === false && moqInfo.units_per_carton > 1;
            const step = isCartonStrict ? Number(moqInfo.units_per_carton) : 1;
            const boxCount = moqInfo.units_per_carton > 1 ? Math.floor(quantity / moqInfo.units_per_carton) : 0;
            const imgUrl = resolveMediaUrl(product.image_url || product.image);

            return (
              <div
                key={product.id}
                className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-center gap-4">
                  <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-slate-50 p-2">
                    {imgUrl ? (
                      <img src={imgUrl} alt={product.name} className="max-h-full object-contain" />
                    ) : (
                      <Droplets className="h-8 w-8 text-brand-300" />
                    )}
                  </div>
                  <div>
                    <Link
                      to={`/products/${product.id}`}
                      className="font-bold text-slate-900 hover:text-brand-700"
                    >
                      {product.name}
                    </Link>
                    <p className="mt-0.5 text-xs text-slate-500">
                      ₹{unitPrice.toLocaleString('en-IN', { minimumFractionDigits: 2 })} per unit
                      {isCartonStrict ? ` • ${boxCount} Boxes (${quantity} Bottles)` : ''}
                      {moq > 1 ? ` • Min: ${moq}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4 sm:justify-end">
                  <div className="inline-flex items-center rounded-xl border border-slate-300">
                    <button
                      type="button"
                      aria-label={`Decrease quantity of ${product.name}`}
                      disabled={quantity <= moq}
                      onClick={() => updateQuantity(product.id, quantity - step)}
                      className="flex h-10 w-10 items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="min-w-[2.5rem] text-center text-sm font-bold">{quantity}</span>
                    <button
                      type="button"
                      aria-label={`Increase quantity of ${product.name}`}
                      onClick={() => updateQuantity(product.id, quantity + step)}
                      className="flex h-10 w-10 items-center justify-center text-slate-700 hover:bg-slate-100"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>

                  <p className="min-w-[5.5rem] text-right font-extrabold text-slate-900">
                    ₹{(unitPrice * quantity).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </p>

                  <button
                    type="button"
                    aria-label={`Remove ${product.name}`}
                    onClick={() => removeItem(product.id)}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <aside className="lg:col-span-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-extrabold text-slate-900">Order Summary</h2>
            <div className="mt-4 space-y-2.5 border-b border-slate-200 pb-4 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>Items Subtotal</span>
                <span className="font-semibold text-slate-900">
                  ₹{subtotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>Delivery & GST</span>
                <span>Calculated at checkout</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate('/checkout')}
              className="mt-5 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-sm font-bold text-white shadow-sm hover:bg-brand-700"
            >
              Proceed to Checkout
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
