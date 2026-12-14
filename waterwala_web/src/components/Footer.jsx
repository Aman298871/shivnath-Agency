import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, Truck, PhoneCall, Smartphone, ExternalLink } from 'lucide-react';
import QRCode from 'qrcode';

const OFFICIAL_APP_LINK_URL = 'https://api.shivnathagencies.com/app';

export default function Footer() {
  const qrCanvasRef = useRef(null);
  const [qrReady, setQrReady] = useState(false);

  useEffect(() => {
    if (!qrCanvasRef.current) return;
    QRCode.toCanvas(
      qrCanvasRef.current,
      OFFICIAL_APP_LINK_URL,
      {
        width: 112,
        margin: 1,
        color: { dark: '#003351', light: '#FFFFFF' },
      },
      (err) => {
        if (!err) setQrReady(true);
      }
    );
  }, []);

  return (
    <footer className="mt-16 border-t border-slate-200 bg-slate-900 text-slate-300">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:grid-cols-2 lg:grid-cols-5 sm:px-6">
        <div>
          <div className="flex items-center gap-2.5 text-white">
            <img
              src="/images/waterwala-logo.png"
              alt="Waterwala official logo"
              className="h-10 w-10 rounded-lg bg-white object-contain p-0.5 shrink-0"
            />
            <div>
              <p className="font-display text-lg font-bold tracking-tight leading-none">
                Waterwala
              </p>
              <p className="text-[11px] text-[#93CCFF]">waterwala.com</p>
            </div>
          </div>
          <p className="mt-3 text-sm text-slate-400 leading-relaxed">
            Pure, hygienically packaged drinking water jars and bottles delivered reliably by
            Shivnath Agencies.
          </p>
          <p className="mt-2 text-xs font-semibold text-[#93CCFF]">
            पानी चाहिए? तो Waterwala बुलाइए!
          </p>
        </div>

        <div>
          <h3 className="text-sm font-bold uppercase tracking-wider text-white">Quick Links</h3>
          <ul className="mt-3 space-y-2 text-sm">
            <li>
              <Link to="/products" className="hover:text-white">
                Product Catalogue
              </Link>
            </li>
            <li>
              <Link to="/cart" className="hover:text-white">
                Shopping Cart
              </Link>
            </li>
            <li>
              <Link to="/orders" className="hover:text-white">
                Track My Orders
              </Link>
            </li>
            <li>
              <Link to="/login" className="hover:text-white">
                Customer Login
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-sm font-bold uppercase tracking-wider text-white">
            Service &amp; Quality
          </h3>
          <ul className="mt-3 space-y-2.5 text-sm text-slate-400">
            <li className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#93CCFF] shrink-0" />
              BIS &amp; FSSAI Compliant Plant
            </li>
            <li className="flex items-center gap-2">
              <Truck className="h-4 w-4 text-[#93CCFF] shrink-0" />
              Zone-Aware Doorstep Delivery
            </li>
          </ul>
          <p className="mt-4 flex items-center gap-2 text-sm text-slate-300">
            <PhoneCall className="h-4 w-4 text-[#93CCFF] shrink-0" />
            Shivnath Agencies, Raipur (C.G.)
          </p>
        </div>

        <div className="sm:col-span-2 rounded-2xl border border-slate-800 bg-slate-800/60 p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <img
                  src="/images/waterwala-logo.png"
                  alt="Waterwala App Logo"
                  className="h-12 w-12 rounded-xl bg-white object-contain p-1 shadow-sm shrink-0"
                />
                <div>
                  <h3 className="text-base font-extrabold text-white">Download Our App</h3>
                  <p className="text-xs text-slate-300">
                    Order your favourite water products easily through the Waterwala mobile app.
                  </p>
                </div>
              </div>
              <div>
                <a
                  href={OFFICIAL_APP_LINK_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center gap-2.5 rounded-xl border border-[#93CCFF]/40 bg-[#006194] px-4 py-2 text-left text-xs text-white shadow-sm transition hover:bg-[#007BB9]"
                >
                  <Smartphone className="h-4 w-4 text-[#93CCFF] shrink-0" />
                  <span>
                    <span className="block text-[10px] uppercase tracking-wider text-[#C1E0FF]">
                      Official Waterwala App
                    </span>
                    <span className="font-bold text-white">Open App Download Link</span>
                  </span>
                  <ExternalLink className="h-3.5 w-3.5 text-[#C1E0FF] shrink-0" />
                </a>
              </div>
            </div>

            <div className="flex flex-col items-center justify-center rounded-xl bg-white p-2.5 text-center shadow-sm shrink-0">
              <canvas
                ref={qrCanvasRef}
                aria-label="QR code to download Waterwala app"
                className="rounded-md"
              />
              <span className="mt-1.5 text-[11px] font-bold text-[#003351]">
                {qrReady ? 'Scan to Download' : 'Loading QR...'}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="border-t border-slate-800 py-4 text-center text-xs text-slate-500">
        © {new Date().getFullYear()} Shivnath Agencies — Waterwala (waterwala.com). All rights
        reserved.
      </div>
    </footer>
  );
}
