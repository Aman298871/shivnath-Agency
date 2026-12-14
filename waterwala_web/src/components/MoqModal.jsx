import React from 'react';
import { PackageCheck, X } from 'lucide-react';

export default function MoqModal({ prompt, onAgree, onCancel }) {
  if (!prompt) return null;

  const { product, info } = prompt;
  const salesUnit = String(info?.sales_unit || 'PIECE').toUpperCase();
  const minQty = Number(info?.min_order_quantity || info?.min_order_qty || 1);
  const upc = Number(info?.units_per_carton || product?.units_per_case || 1);
  const totalRequired = Number(info?.required_min_units || minQty);
  const isCarton = salesUnit === 'CARTON' && upc > 1;
  const isJar = salesUnit === 'JAR';

  let hindiPrompt = '';
  if (isCarton) {
    hindiPrompt = `Is product ko order karne ke liye minimum ${minQty} ${minQty === 1 ? 'box' : 'boxes'} (${totalRequired} bottles) order karna zaroori hai. Kya aap agree karte hain?`;
  } else if (isJar) {
    hindiPrompt = `Is product ko order karne ke liye minimum ${totalRequired} water ${totalRequired === 1 ? 'jar' : 'jars'} order karna zaroori hai. Kya aap agree karte hain?`;
  } else {
    hindiPrompt = `Is product ko order karne ke liye minimum ${totalRequired} ${totalRequired === 1 ? 'bottle' : 'bottles'} order karna zaroori hai. Kya aap agree karte hain?`;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="moq-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
              <PackageCheck className="h-6 w-6" />
            </div>
            <div>
              <h2 id="moq-modal-title" className="text-lg font-extrabold text-slate-900">
                Minimum Order Quantity Required
              </h2>
              <p className="text-xs font-semibold text-brand-700">{product?.name}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close modal"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-800 space-y-1.5">
          <p className="font-bold text-slate-900">Minimum order:</p>
          {isCarton ? (
            <ul className="list-disc pl-5 space-y-1 text-slate-700">
              <li>
                <strong>{minQty}</strong> {minQty === 1 ? 'Box' : 'Boxes'}
              </li>
              <li>
                <strong>{upc}</strong> Bottles per Box
              </li>
              <li>
                Total: <strong>{totalRequired} Bottles</strong>
              </li>
            </ul>
          ) : (
            <ul className="list-disc pl-5 space-y-1 text-slate-700">
              <li>
                Total: <strong>{totalRequired}</strong> {isJar ? 'Water Jars' : 'Bottles'}
              </li>
            </ul>
          )}
        </div>

        <p className="mt-4 text-sm leading-relaxed text-slate-700">{hindiPrompt}</p>

        <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[46px] rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onAgree}
            className="min-h-[46px] rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-brand-700"
          >
            Agree &amp; Add to Cart
          </button>
        </div>
      </div>
    </div>
  );
}
