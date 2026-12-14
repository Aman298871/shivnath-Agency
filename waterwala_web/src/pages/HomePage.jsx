import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  Sparkles,
  Hand,
  Truck,
  Smile,
  Droplets,
} from 'lucide-react';
import { storeApi } from '../services/storeApi';
import ProductCard from '../components/ProductCard';

export default function HomePage() {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([storeApi.getProducts(), storeApi.getCategories()])
      .then(([prodList, catList]) => {
        if (!active) return;
        setProducts(prodList);
        setCategories(catList);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const featured = products.slice(0, 8);

  return (
    <div className="bg-[#F7F9FF]">
      {/* 1. Top Hero Banner — Exact Concept 06 (Family & Home Hydration) */}
      <section className="mx-auto max-w-7xl px-4 pt-6 sm:px-6">
        <div className="grid grid-cols-1 items-center overflow-hidden rounded-2xl bg-[#C1E0FF] shadow-sm lg:grid-cols-12">
          <div className="flex flex-col items-start gap-4 p-6 sm:p-10 lg:col-span-6 lg:p-12">
            <span className="inline-block rounded-full bg-white px-4 py-1 text-xs font-bold tracking-wide text-[#006194] shadow-sm">
              पानी चाहिए? तो Waterwala बुलाइए!
            </span>
            <h1 className="font-display text-[clamp(1.85rem,1.35rem+2vw,2.75rem)] font-bold leading-tight tracking-tight text-[#001E30]">
              Clean, Safe Hydration for Every Indian Home.
            </h1>
            <p className="max-w-prose text-base leading-relaxed text-[#001E30]/85">
              Easy jar ordering for families and sealed bottle packs for guests &amp; travel.
              Reliable doorstep delivery with Razorpay checkout.
            </p>
            <Link
              to="/products"
              className="mt-1 inline-flex min-h-[46px] items-center justify-center rounded-full bg-[#006194] px-7 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#00517D]"
            >
              Shop Home &amp; Family Packs
            </Link>
          </div>

          <div className="h-full lg:col-span-6">
            <picture>
              <source srcSet="/images/hero-family-hydration.webp" type="image/webp" />
              <img
                src="/images/hero-family-hydration.jpg"
                alt="Happy family pouring clean drinking water in sunlit kitchen"
                width={3840}
                height={2560}
                fetchPriority="high"
                decoding="async"
                className="h-64 w-full object-cover object-top sm:h-80 lg:h-[420px]"
              />
            </picture>
          </div>
        </div>
      </section>

      {/* 2. Concept 02 Aqua Wave Divider + Combined Concept 01 & 02 Categories */}
      <div className="mt-6 overflow-hidden leading-none text-[#F1F4FA]" aria-hidden="true">
        <svg viewBox="0 0 1440 56" preserveAspectRatio="none" className="h-8 w-full sm:h-12">
          <path
            fill="currentColor"
            d="M0,28 C280,62 560,0 860,26 C1120,48 1300,14 1440,28 L1440,56 L0,56 Z"
          />
        </svg>
      </div>

      <section id="categories" className="border-b border-[#BFC7D2]/50 bg-[#F1F4FA] pb-10 pt-4">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#181C20]">
                Shop by Category &amp; Size
              </h2>
              <p className="text-sm text-[#3F4850]">
                Pick a jar or bottle pack size tailored to your home or event.
              </p>
            </div>
            <Link to="/products" className="text-sm font-semibold text-[#006194] hover:underline">
              View all →
            </Link>
          </div>

          {categories.length > 0 ? (
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
              {categories.map((cat) => (
                <Link
                  key={cat.id}
                  to={`/products?category_id=${cat.id}`}
                  className="group flex flex-col items-center rounded-xl border border-[#BFC7D2]/70 bg-white p-4 text-center shadow-sm transition hover:border-[#006194] hover:shadow-md"
                >
                  <div className="mb-2.5 flex h-12 w-12 items-center justify-center rounded-full bg-[#C1E0FF]/55 text-[#006194] transition group-hover:bg-[#006194] group-hover:text-white">
                    <Droplets className="h-5 w-5" />
                  </div>
                  <span className="text-xs font-semibold leading-tight text-[#181C20]">
                    {cat.name}
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            !loading && (
              <p className="mt-3 text-sm text-[#3F4850]">
                Browse all active Waterwala products in our catalogue.
              </p>
            )
          )}
        </div>
      </section>

      {/* 3. Concept 01 Featured Products & Best Sellers */}
      <section id="products" className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#181C20]">
              Featured Products &amp; Best Sellers
            </h2>
            <p className="mt-1 text-sm text-[#3F4850]">
              Live catalogue synced directly with Shivnath Agencies ERP.
            </p>
          </div>
          <Link to="/products" className="text-sm font-semibold text-[#006194] hover:underline">
            See full catalogue →
          </Link>
        </div>

        {loading ? (
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-72 animate-pulse rounded-xl bg-[#EBEEF4]" />
            ))}
          </div>
        ) : featured.length > 0 ? (
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {featured.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        ) : (
          <div className="mt-6 rounded-xl border border-dashed border-[#BFC7D2] bg-white p-8 text-center text-[#3F4850]">
            No active products available right now. Please check back shortly.
          </div>
        )}
      </section>

      {/* 4. Concept 01 + 02 Promotional & Bulk Order Section */}
      <section id="bulk" className="relative border-y border-[#BFC7D2]/60 bg-[#F1F4FA]">
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-12 sm:px-6 md:grid-cols-2">
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-[#BFC7D2]/70 bg-white p-6 sm:p-8 shadow-sm">
            <div>
              <span className="inline-block rounded-full bg-[#C1E0FF]/60 px-3 py-1 text-xs font-bold text-[#004971]">
                Special Offers
              </span>
              <h3 className="mt-3 font-display text-xl font-bold text-[#181C20]">
                Recurring Home &amp; Office Jar Plans
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#3F4850]">
                Order 20L Purity and Dispenser Jars in transparent minimum sets with clear per-jar
                pricing and fast Razorpay checkout.
              </p>
            </div>
            <Link
              to="/products"
              className="self-start text-sm font-semibold text-[#006194] hover:underline"
            >
              Explore Jar Pricing →
            </Link>
          </div>

          <div className="flex flex-col justify-between gap-4 rounded-xl border border-[#BFC7D2]/70 bg-white p-6 sm:p-8 shadow-sm">
            <div>
              <span className="inline-block rounded-full bg-[#C1E0FF]/60 px-3 py-1 text-xs font-bold text-[#004971]">
                Bulk Orders
              </span>
              <h3 className="mt-3 font-display text-xl font-bold text-[#181C20]">
                Events, Hospitality &amp; Corporate Cases
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#3F4850]">
                200ml, 250ml, 500ml, and 1L sealed cases packed for weddings, conferences, and
                retail counters with GST invoices.
              </p>
            </div>
            <Link
              to="/products"
              className="self-start text-sm font-semibold text-[#006194] hover:underline"
            >
              Order Bulk Cases →
            </Link>
          </div>
        </div>
      </section>

      {/* 5. Exact Concept 01 "Why Choose Waterwala?" Section */}
      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <h2 className="font-display text-2xl font-bold text-[#181C20] mb-8">
          Why Choose Waterwala?
        </h2>
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-5">
          <div className="border-t-2 border-[#006194] pt-4">
            <ShieldCheck className="h-6 w-6 text-[#006194]" aria-hidden="true" />
            <h3 className="mt-2.5 text-base font-bold text-[#181C20]">Quality</h3>
            <p className="mt-1 text-sm text-[#3F4850]">
              Consistent drinking water sourced and bottled with care.
            </p>
          </div>

          <div className="border-t-2 border-[#006194] pt-4">
            <Sparkles className="h-6 w-6 text-[#006194]" aria-hidden="true" />
            <h3 className="mt-2.5 text-base font-bold text-[#181C20]">Hygiene</h3>
            <p className="mt-1 text-sm text-[#3F4850]">
              Tamper-evident seals on every jar and PET bottle.
            </p>
          </div>

          <div className="border-t-2 border-[#006194] pt-4">
            <Hand className="h-6 w-6 text-[#006194]" aria-hidden="true" />
            <h3 className="mt-2.5 text-base font-bold text-[#181C20]">Convenient Ordering</h3>
            <p className="mt-1 text-sm text-[#3F4850]">
              Clear MOQ rules, quick cart, and Razorpay payment.
            </p>
          </div>

          <div className="border-t-2 border-[#006194] pt-4">
            <Truck className="h-6 w-6 text-[#006194]" aria-hidden="true" />
            <h3 className="mt-2.5 text-base font-bold text-[#181C20]">Reliable Delivery</h3>
            <p className="mt-1 text-sm text-[#3F4850]">
              Zone-aware doorstep dispatch and live order tracking.
            </p>
          </div>

          <div className="border-t-2 border-[#006194] pt-4">
            <Smile className="h-6 w-6 text-[#006194]" aria-hidden="true" />
            <h3 className="mt-2.5 text-base font-bold text-[#181C20]">Customer Satisfaction</h3>
            <p className="mt-1 text-sm text-[#3F4850]">
              Responsive support and clear order history for every customer.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
