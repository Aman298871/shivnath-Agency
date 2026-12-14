import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { storeApi } from '../services/storeApi';
import MoqModal from '../components/MoqModal';

const CART_STORAGE_KEY = 'waterwala_cart_v1';
const CartContext = createContext(null);

export function getProductEffectivePrice(product) {
  return Number(product?.customer_price ?? product?.selling_price ?? product?.price ?? 0);
}

export function resolveProductMoqInfo(product, rules = []) {
  if (!product) {
    return {
      sales_unit: 'PIECE',
      min_order_quantity: 1,
      units_per_carton: 1,
      required_min_units: 1,
      allow_partial_carton: true,
      moq_display_text: 'Minimum order: 1 unit',
    };
  }

  if (product.moq_info && Number(product.moq_info.required_min_units) > 0) {
    return product.moq_info;
  }

  const match = rules.find(
    (r) =>
      r.is_active !== false &&
      (Number(r.product) === Number(product.id) ||
        (r.bottle_size && product.bottle_size && r.bottle_size === product.bottle_size))
  );
  if (match) {
    const salesUnit = String(match.sales_unit || 'BOTTLE').toUpperCase();
    const minQty = Number(match.min_order_quantity || match.min_quantity || match.moq || 1);
    const upc = Number(match.units_per_carton || product.units_per_case || 24);
    const requiredUnits = salesUnit === 'CARTON' ? minQty * upc : minQty;
    return {
      sales_unit: salesUnit,
      min_order_quantity: minQty,
      units_per_carton: upc,
      required_min_units: requiredUnits,
      allow_partial_carton: Boolean(match.allow_partial_carton),
      moq_display_text:
        salesUnit === 'CARTON'
          ? `Minimum order: ${minQty} boxes (${requiredUnits} bottles)`
          : `Minimum order: ${requiredUnits}`,
    };
  }

  const pkgType = String(product.package_type || 'BOTTLE').toUpperCase();
  const nameUpper = String(product.name || '').toUpperCase();
  const isJar = pkgType === 'JAR' || nameUpper.includes('JAR') || nameUpper.includes('20L');
  const isBottle =
    pkgType === 'BOTTLE' ||
    nameUpper.includes('BOTTLE') ||
    nameUpper.includes('MINERAL') ||
    nameUpper.includes('WATER');
  const upc = Number(product.units_per_case || product.units_per_carton || 24);

  if (isJar) {
    return {
      sales_unit: 'JAR',
      min_order_quantity: 5,
      units_per_carton: 1,
      required_min_units: 5,
      allow_partial_carton: true,
      moq_display_text: 'Minimum order: 5 water jars',
    };
  }
  if (isBottle) {
    return {
      sales_unit: 'CARTON',
      min_order_quantity: 5,
      units_per_carton: upc,
      required_min_units: 5 * upc,
      allow_partial_carton: false,
      moq_display_text: `Minimum order: 5 bottle boxes (${5 * upc} bottles)`,
    };
  }
  return {
    sales_unit: 'PIECE',
    min_order_quantity: 1,
    units_per_carton: 1,
    required_min_units: 1,
    allow_partial_carton: true,
    moq_display_text: 'Minimum order: 1 unit',
  };
}

export function resolveMoqForProduct(product, rules = []) {
  return Number(resolveProductMoqInfo(product, rules).required_min_units || 1);
}

export function CartProvider({ children }) {
  const [items, setItems] = useState(() => {
    try {
      const raw = localStorage.getItem(CART_STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [packagingRules, setPackagingRules] = useState([]);
  const [pendingMoqPrompt, setPendingMoqPrompt] = useState(null);

  useEffect(() => {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
  }, [items]);

  useEffect(() => {
    storeApi
      .getPackagingRules()
      .then((rules) => setPackagingRules(rules))
      .catch(() => {});
  }, []);

  const setItemQuantityDirect = (product, qty, info) => {
    setItems((prev) => {
      const idx = prev.findIndex((i) => Number(i.product.id) === Number(product.id));
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], product, quantity: qty, moq: info.required_min_units, moqInfo: info };
        return next;
      }
      return [...prev, { product, quantity: qty, moq: info.required_min_units, moqInfo: info }];
    });
  };

  const requestAddToCart = (product, requestedQty = 1, { onAdded } = {}) => {
    const info = resolveProductMoqInfo(product, packagingRules);
    const minReq = Number(info.required_min_units || 1);
    const isCartonStrict = info.sales_unit === 'CARTON' && info.allow_partial_carton === false && info.units_per_carton > 1;
    const step = isCartonStrict ? Number(info.units_per_carton) : 1;

    const existing = items.find((i) => Number(i.product.id) === Number(product.id));
    const existingQty = existing ? Number(existing.quantity || 0) : 0;

    if (existingQty >= minReq) {
      const increment = requestedQty > 0 ? Math.max(step, requestedQty) : step;
      const snappedInc = isCartonStrict ? Math.ceil(increment / step) * step : increment;
      const nextQty = existingQty + snappedInc;
      setItemQuantityDirect(product, nextQty, info);
      onAdded?.(nextQty, info);
      return true;
    }

    if (existingQty + requestedQty < minReq) {
      setPendingMoqPrompt({ product, info, onAdded });
      return false;
    }

    const snappedTotal = isCartonStrict ? Math.ceil((existingQty + requestedQty) / step) * step : existingQty + requestedQty;
    const finalQty = Math.max(minReq, snappedTotal);
    setItemQuantityDirect(product, finalQty, info);
    onAdded?.(finalQty, info);
    return true;
  };

  const addItem = (product, quantity = null) => {
    const info = resolveProductMoqInfo(product, packagingRules);
    const qty = quantity && quantity > 0 ? quantity : info.required_min_units;
    setItemQuantityDirect(product, Math.max(info.required_min_units, qty), info);
  };

  const updateQuantity = (productId, nextQty) => {
    setItems((prev) =>
      prev
        .map((item) => {
          if (Number(item.product.id) !== Number(productId)) return item;
          const info = resolveProductMoqInfo(item.product, packagingRules);
          const minReq = Number(info.required_min_units || 1);
          const qty = Math.max(minReq, Number(nextQty) || minReq);
          return { ...item, quantity: qty, moq: minReq, moqInfo: info };
        })
        .filter((i) => i.quantity > 0)
    );
  };

  const removeItem = (productId) => {
    setItems((prev) => prev.filter((i) => Number(i.product.id) !== Number(productId)));
  };

  const clearCart = () => setItems([]);

  const handleMoqAgree = () => {
    if (!pendingMoqPrompt) return;
    const { product, info, onAdded } = pendingMoqPrompt;
    const minReq = Number(info.required_min_units || 1);
    setItemQuantityDirect(product, minReq, info);
    setPendingMoqPrompt(null);
    onAdded?.(minReq, info);
  };

  const handleMoqCancel = () => {
    setPendingMoqPrompt(null);
  };

  const summary = useMemo(() => {
    const totalItems = items.reduce((sum, i) => sum + i.quantity, 0);
    const subtotal = items.reduce(
      (sum, i) => sum + getProductEffectivePrice(i.product) * i.quantity,
      0
    );
    return { totalItems, subtotal };
  }, [items]);

  return (
    <CartContext.Provider
      value={{
        items,
        packagingRules,
        requestAddToCart,
        addItem,
        updateQuantity,
        removeItem,
        clearCart,
        totalItems: summary.totalItems,
        subtotal: summary.subtotal,
      }}
    >
      {children}
      <MoqModal prompt={pendingMoqPrompt} onAgree={handleMoqAgree} onCancel={handleMoqCancel} />
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
