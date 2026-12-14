import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Check, Droplets } from 'lucide-react';
import { resolveMediaUrl } from '../services/api';
import { getProductEffectivePrice, resolveProductMoqInfo, useCart } from '../context/CartContext';

export default function ProductCard({ product }) {
  const { requestAddToCart, packagingRules } = useCart();
  const [added, setAdded] = useState(false);

  const price = getProductEffectivePrice(product);
  const moqInfo = resolveProductMoqInfo(product, packagingRules);
  const moq = Number(moqInfo.required_min_units || 1);
  const stock = Number(product.central_stock_quantity ?? product.stock_quantity ?? product.available_stock ?? 999);
  const outOfStock = stock <= 0 || product.is_available === false;
  const imgUrl = resolveMediaUrl(product.image_url || product.image);

  const handleAdd = () => {
    if (outOfStock) return;
    requestAddToCart(product, 1, {
      onAdded: () => {
        setAdded(true);
        setTimeout(() => setAdded(false), 1400);
      },
    });
  };

  return (
    <article className="group flex flex-col justify-between rounded-xl border border-[#BFC7D2]/70 bg-white p-4 shadow-sm transition hover:border-[#006194] hover:shadow-md">
      <div>
        <Link
          to={`/products/${product.id}`}
          className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-lg bg-[#F1F4FA] p-3"
        >
          {imgUrl ? (
            <img
              src={imgUrl}
              alt={product.name}
              loading="lazy"
              className="max-h-full max-w-full object-contain transition duration-300 group-hover:scale-105"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-[#93CCFF]">
              <Droplets className="h-12 w-12" />
            </div>
          )}
          {product.bottle_size && (
            <span className="absolute left-2.5 top-2.5 rounded-full bg-white/95 px-2.5 py-0.5 text-[11px] font-semibold text-[#006194] shadow-sm">
              {product.bottle_size}
            </span>
          )}
          {outOfStock && (
            <span className="absolute right-2.5 top-2.5 rounded-full bg-[#BA1A1A] px-2.5 py-0.5 text-[11px] font-bold text-white">
              Out of Stock
            </span>
          )}
        </Link>

        <div className="mt-3">
          {product.category_name && (
            <span className="inline-block rounded bg-[#C1E0FF]/60 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#006194]">
              {product.category_name}
            </span>
          )}
          <Link to={`/products/${product.id}`} className="mt-1.5 block">
            <h3 className="line-clamp-2 text-[15px] font-semibold leading-snug text-[#181C20] group-hover:text-[#006194]">
              {product.name}
            </h3>
          </Link>
          <p className="mt-1 text-xs text-[#3F4850]">
            {moqInfo.sales_unit === 'CARTON' && moqInfo.units_per_carton > 1
              ? `Min: ${moqInfo.min_order_quantity} boxes (${moq} bottles)`
              : moq > 1
                ? `Min order: ${moq} ${moqInfo.sales_unit === 'JAR' ? 'jars' : 'units'}`
                : product.packaging_type || 'Ready to order'}
          </p>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#E5E8EE] pt-3">
        <div>
          <p className="font-display text-xl font-bold tabular-nums text-[#181C20]">
            ₹{price.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </p>
          {product.mrp && Number(product.mrp) > price && (
            <p className="text-[11px] text-slate-400 line-through tabular-nums">
              ₹{Number(product.mrp).toLocaleString('en-IN')}
            </p>
          )}
        </div>

        <button
          type="button"
          disabled={outOfStock}
          onClick={handleAdd}
          className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
            outOfStock
              ? 'cursor-not-allowed bg-slate-100 text-slate-400'
              : added
                ? 'bg-emerald-600 text-white'
                : 'border border-[#006194] text-[#006194] hover:bg-[#006194] hover:text-white'
          }`}
        >
          {added ? (
            <>
              <Check className="h-3.5 w-3.5" />
              Added
            </>
          ) : (
            <>
              <Plus className="h-3.5 w-3.5" />
              Add
            </>
          )}
        </button>
      </div>
    </article>
  );
}
