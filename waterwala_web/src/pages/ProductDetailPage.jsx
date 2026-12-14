import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Droplets, Minus, Plus, ShoppingCart } from 'lucide-react';
import { resolveMediaUrl } from '../services/api';
import { storeApi } from '../services/storeApi';
import { getProductEffectivePrice, resolveProductMoqInfo, useCart } from '../context/CartContext';

export default function ProductDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { requestAddToCart, packagingRules } = useCart();

  const [product, setProduct] = useState(null);
  const [loading, setLoading] = useState(true);
  const [qty, setQty] = useState(1);
  const [addedMsg, setAddedMsg] = useState('');
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setImgError(false);
    storeApi
      .getProduct(id)
      .then((data) => {
        if (!active) return;
        setProduct(data);
        setQty(1);
      })
      .catch(() => {
        if (active) setProduct(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12">
        <div className="h-96 animate-pulse rounded-2xl bg-slate-200" />
      </div>
    );
  }

  if (!product) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <h1 className="text-2xl font-bold text-slate-900">Product not found</h1>
        <Link to="/products" className="mt-4 inline-block text-sm font-semibold text-brand-700">
          ← Back to Products
        </Link>
      </div>
    );
  }

  const price = getProductEffectivePrice(product);
  const moqInfo = resolveProductMoqInfo(product, packagingRules);
  const moq = Number(moqInfo.required_min_units || 1);
  const stock = Number(product.central_stock_quantity ?? product.stock_quantity ?? product.available_stock ?? 999);
  const outOfStock = stock <= 0 || product.is_available === false;
  const imgUrl = resolveMediaUrl(product.image_url || product.image);

  const handleAddAndGo = (goToCart) => {
    requestAddToCart(product, qty, {
      onAdded: (addedQty) => {
        setQty(addedQty);
        setAddedMsg(`Added ${addedQty} units to cart.`);
        setTimeout(() => setAddedMsg(''), 2500);
        if (goToCart) navigate('/cart');
      },
    });
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <Link
        to="/products"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-brand-700"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Catalogue
      </Link>

      <div className="mt-6 grid gap-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-2 md:p-8">
        <div className="flex aspect-square items-center justify-center rounded-2xl bg-slate-50 p-6">
          {imgUrl && !imgError ? (
            <img
              src={imgUrl}
              alt={product.name}
              onError={() => setImgError(true)}
              className="max-h-full max-w-full object-contain"
            />
          ) : (
            <Droplets className="h-24 w-24 text-brand-300" />
          )}
        </div>

        <div className="flex flex-col">
          {product.category_name && (
            <span className="text-xs font-bold uppercase tracking-wider text-brand-700">
              {product.category_name}
            </span>
          )}
          <h1 className="mt-1 text-2xl font-extrabold text-slate-900 sm:text-3xl">
            {product.name}
          </h1>

          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs font-semibold">
            {product.bottle_size && (
              <span className="rounded-lg bg-brand-50 px-3 py-1 text-brand-900">
                Size: {product.bottle_size}
              </span>
            )}
            {product.packaging_type && (
              <span className="rounded-lg bg-slate-100 px-3 py-1 text-slate-700">
                Packaging: {product.packaging_type}
              </span>
            )}
            <span
              className={`rounded-lg px-3 py-1 ${
                outOfStock ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'
              }`}
            >
              {outOfStock ? 'Out of Stock' : 'In Stock'}
            </span>
          </div>

          <p className="mt-5 text-3xl font-extrabold text-slate-900">
            ₹{price.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </p>
          {moq > 1 && (
            <p className="mt-1 text-xs font-medium text-amber-700">
              {moqInfo.moq_display_text}
            </p>
          )}

          {product.description && (
            <p className="mt-4 text-sm leading-relaxed text-slate-600">{product.description}</p>
          )}

          <div className="mt-6 flex items-center gap-4">
            <span className="text-sm font-semibold text-slate-700">Quantity:</span>
            <div className="inline-flex items-center rounded-xl border border-slate-300">
              <button
                type="button"
                aria-label="Decrease quantity"
                onClick={() => setQty((q) => Math.max(1, q - 1))}
                className="flex h-11 w-11 items-center justify-center text-slate-700 hover:bg-slate-100"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="min-w-[3rem] text-center text-base font-bold">{qty}</span>
              <button
                type="button"
                aria-label="Increase quantity"
                onClick={() => setQty((q) => q + 1)}
                className="flex h-11 w-11 items-center justify-center text-slate-700 hover:bg-slate-100"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>

          {addedMsg && (
            <p role="status" className="mt-3 text-sm font-semibold text-emerald-700">
              {addedMsg}
            </p>
          )}

          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              disabled={outOfStock}
              onClick={() => handleAddAndGo(false)}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl border border-brand-600 bg-white px-5 py-3 text-sm font-bold text-brand-700 hover:bg-brand-50 disabled:opacity-50"
            >
              <ShoppingCart className="h-4 w-4" />
              Add to Cart
            </button>
            <button
              type="button"
              disabled={outOfStock}
              onClick={() => handleAddAndGo(true)}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-sm font-bold text-white shadow-sm hover:bg-brand-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              Buy Now
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
