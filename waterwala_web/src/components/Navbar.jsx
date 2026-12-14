import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Search, ShoppingCart, User, PackageCheck, Menu, X, LogOut, MapPin } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';

export default function Navbar() {
  const { user, logout } = useAuth();
  const { totalItems, subtotal } = useCart();
  const [query, setQuery] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const handleSearch = (e) => {
    e.preventDefault();
    const q = query.trim();
    const currentParams = location.pathname === '/products' ? new URLSearchParams(location.search) : new URLSearchParams();
    if (q) currentParams.set('search', q);
    else currentParams.delete('search');
    const qs = currentParams.toString();
    navigate(qs ? `/products?${qs}` : '/products');
    setMobileOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#BFC7D2]/60 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2.5 sm:gap-4 sm:px-6 sm:py-3">
        <div className="flex min-w-0 items-center gap-4 lg:gap-6">
          <Link to="/" className="flex min-w-0 items-center gap-2 sm:gap-2.5">
            <img
              src="/images/waterwala-logo.png"
              alt="Waterwala official logo"
              className="h-9 w-9 shrink-0 rounded-xl border border-[#BFC7D2]/60 bg-white object-contain p-0.5 shadow-sm sm:h-10 sm:w-10"
            />
            <div className="min-w-0">
              <span className="block truncate font-display text-lg font-bold tracking-tight text-[#006194] leading-none sm:text-xl">
                Waterwala
              </span>
              <span className="block truncate text-[10px] font-medium text-[#3F4850] sm:text-[11px]">
                Shivnath Agencies • waterwala.com
              </span>
            </div>
          </Link>

          <nav aria-label="Editorial links" className="hidden items-center gap-5 lg:flex">
            <Link to="/" className="text-sm font-semibold text-[#181C20] hover:text-[#006194]">
              Home
            </Link>
            <Link to="/products" className="text-sm font-semibold text-[#3F4850] hover:text-[#006194]">
              Shop
            </Link>
            <a href="/#categories" className="text-sm font-semibold text-[#3F4850] hover:text-[#006194]">
              Categories
            </a>
            <a href="/#bulk" className="text-sm font-semibold text-[#3F4850] hover:text-[#006194]">
              Bulk Orders
            </a>
            {user && (
              <Link
                to="/orders"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#3F4850] hover:text-[#006194]"
              >
                <PackageCheck className="h-4 w-4" />
                My Orders
              </Link>
            )}
          </nav>
        </div>

        <search className="hidden flex-1 max-w-sm md:block">
          <form onSubmit={handleSearch} className="relative flex items-center">
            <label htmlFor="nav-search" className="sr-only">
              Search water bottles, jars, or sizes
            </label>
            <input
              id="nav-search"
              name="q"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search 20L jar, 1L bottle, 500ml..."
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              className="w-full rounded-full border border-[#BFC7D2] bg-[#F7F9FF] py-2 pl-4 pr-11 text-sm text-[#181C20] placeholder:text-[#3F4850]/70 focus:border-[#006194] focus:bg-white"
            />
            <button
              type="submit"
              aria-label="Search products"
              className="absolute right-1.5 inline-flex h-8 w-8 items-center justify-center rounded-full text-[#3F4850] hover:bg-[#EBEEF4] hover:text-[#006194]"
            >
              <Search className="h-4 w-4" />
            </button>
          </form>
        </search>

        <nav aria-label="Primary actions" className="hidden items-center gap-3 md:flex">
          <Link to="/products" className="text-sm font-semibold text-[#3F4850] hover:text-[#006194] lg:hidden">
            Shop
          </Link>
          {user && (
            <Link
              to="/orders"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#3F4850] hover:text-[#006194] lg:hidden"
            >
              <PackageCheck className="h-4 w-4" />
              Orders
            </Link>
          )}
          <div className="hidden xl:flex items-center gap-1 rounded-full bg-[#F1F4FA] px-3 py-1.5 text-xs font-medium text-[#3F4850]">
            <MapPin className="h-3.5 w-3.5 text-[#006194]" />
            <span>Raipur</span>
          </div>
          {user ? (
            <div className="flex items-center gap-2">
              <Link
                to="/profile"
                className="inline-flex items-center gap-1.5 rounded-full bg-[#C1E0FF]/50 px-3.5 py-2 text-sm font-semibold text-[#004971] hover:bg-[#C1E0FF]"
              >
                <User className="h-4 w-4" />
                <span className="max-w-[110px] truncate">
                  {user.first_name || user.name || user.username || 'Account'}
                </span>
              </Link>
              <button
                type="button"
                onClick={() => {
                  logout();
                  navigate('/');
                }}
                title="Logout"
                aria-label="Logout"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#BFC7D2]/70 text-[#3F4850] hover:bg-red-50 hover:text-red-600"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#BFC7D2] bg-white px-4 py-2 text-sm font-semibold text-[#181C20] hover:border-[#006194] hover:text-[#006194]"
            >
              <User className="h-4 w-4" />
              Login
            </Link>
          )}
          <Link
            to="/cart"
            className="relative inline-flex items-center gap-2 rounded-full bg-[#006194] px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-[#00517D]"
          >
            <ShoppingCart className="h-4 w-4" />
            <span>Cart</span>
            {totalItems > 0 && (
              <span className="inline-flex items-center rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-bold tabular-nums text-white">
                {totalItems} • ₹{subtotal.toLocaleString('en-IN')}
              </span>
            )}
          </Link>
        </nav>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2 md:hidden">
          <Link
            to="/cart"
            aria-label="Shopping cart"
            className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-800 sm:h-11 sm:w-11"
          >
            <ShoppingCart className="h-5 w-5" />
            {totalItems > 0 && (
              <span className="absolute -right-1 -top-1 inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-brand-600 px-1 text-[11px] font-bold text-white">
                {totalItems}
              </span>
            )}
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-expanded={mobileOpen}
            aria-label="Toggle menu"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-700 sm:h-11 sm:w-11"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-slate-200 bg-white px-4 py-4 md:hidden space-y-3">
          <search>
            <form onSubmit={handleSearch} className="relative flex items-center">
              <label htmlFor="mobile-nav-search" className="sr-only">
                Search products
              </label>
              <input
                id="mobile-nav-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search water bottles, jars..."
                className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pl-4 pr-11 text-sm"
              />
              <button
                type="submit"
                aria-label="Search"
                className="absolute right-2 inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600"
              >
                <Search className="h-4 w-4" />
              </button>
            </form>
          </search>
          <div className="flex flex-col gap-2">
            <Link
              to="/products"
              onClick={() => setMobileOpen(false)}
              className="rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-100"
            >
              Shop All Products
            </Link>
            {user ? (
              <>
                <Link
                  to="/orders"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-100"
                >
                  My Orders
                </Link>
                <Link
                  to="/profile"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-100"
                >
                  My Profile
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    setMobileOpen(false);
                    navigate('/');
                  }}
                  className="rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-red-600 hover:bg-red-50"
                >
                  Logout
                </button>
              </>
            ) : (
              <Link
                to="/login"
                onClick={() => setMobileOpen(false)}
                className="rounded-xl bg-brand-600 px-3 py-2.5 text-center text-sm font-semibold text-white"
              >
                Customer Login / Register
              </Link>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
