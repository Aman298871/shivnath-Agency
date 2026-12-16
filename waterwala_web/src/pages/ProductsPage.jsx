import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { storeApi } from '../services/storeApi';
import ProductCard from '../components/ProductCard';

export default function ProductsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchInput, setSearchInput] = useState(searchParams.get('search') || '');
  const requestSeqRef = useRef(0);

  const activeCategoryId = searchParams.get('category_id') || '';
  const activeSearch = searchParams.get('search') || '';

  useEffect(() => {
    setSearchInput(activeSearch);
  }, [activeSearch]);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === activeSearch.trim()) return;
    const timer = setTimeout(() => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (trimmed) next.set('search', trimmed);
          else next.delete('search');
          return next;
        },
        { replace: true }
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput, activeSearch, setSearchParams]);

  useEffect(() => {
    storeApi.getCategories().then(setCategories).catch(() => {});
  }, []);

  useEffect(() => {
    const reqId = ++requestSeqRef.current;
    setLoading(true);
    const params = {};
    if (activeCategoryId) params.category_id = activeCategoryId;
    if (activeSearch) params.search = activeSearch;

    storeApi
      .getProducts(params)
      .then((list) => {
        if (reqId === requestSeqRef.current) setProducts(list);
      })
      .catch(() => {
        if (reqId === requestSeqRef.current) setProducts([]);
      })
      .finally(() => {
        if (reqId === requestSeqRef.current) setLoading(false);
      });
  }, [activeCategoryId, activeSearch]);

  const handleFilterSubmit = (e) => {
    e.preventDefault();
    const trimmed = searchInput.trim();
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (trimmed) next.set('search', trimmed);
      else next.delete('search');
      return next;
    });
  };

  const selectCategory = (catId) => {
    const trimmed = searchInput.trim();
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (catId) next.set('category_id', String(catId));
      else next.delete('category_id');
      if (trimmed) next.set('search', trimmed);
      else next.delete('search');
      return next;
    });
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-extrabold text-slate-900">Water Wala Catalogue</h1>
          <p className="mt-1 text-sm text-slate-500">
            Select bottles, jars, or bulk packaging synced live from our backend.
          </p>
        </div>

        <search className="w-full sm:w-auto">
          <form onSubmit={handleFilterSubmit} className="flex w-full items-center gap-2 sm:w-auto">
            <label htmlFor="catalogue-search" className="sr-only">
              Search products
            </label>
            <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-initial">
              <input
                id="catalogue-search"
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search bottles, 20L jar..."
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-4 pr-16 text-sm"
              />
              {searchInput && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearchInput('');
                    const next = new URLSearchParams(searchParams);
                    next.delete('search');
                    setSearchParams(next);
                  }}
                  className="absolute right-9 top-2.5 inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              <Search className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-slate-400" />
            </div>
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
            >
              Search
            </button>
          </form>
        </search>
      </div>

      {/* Category Filter Pills */}
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 mr-2">
          <SlidersHorizontal className="h-3.5 w-3.5" />
          Categories:
        </span>
        <button
          type="button"
          onClick={() => selectCategory('')}
          className={`min-h-[38px] rounded-full px-4 py-1.5 text-xs font-semibold transition ${
            !activeCategoryId
              ? 'bg-brand-600 text-white'
              : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
          }`}
        >
          All Products
        </button>
        {categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => selectCategory(cat.id)}
            className={`min-h-[38px] rounded-full px-4 py-1.5 text-xs font-semibold transition ${
              String(activeCategoryId) === String(cat.id)
                ? 'bg-brand-600 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            {cat.name}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <div key={n} className="h-72 animate-pulse rounded-2xl bg-slate-200" />
          ))}
        </div>
      ) : products.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <p className="text-base font-semibold text-slate-800">No matching products found.</p>
          <p className="mt-1 text-sm text-slate-500">
            Try clearing your search or selecting another category.
          </p>
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {products.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}
    </div>
  );
}
