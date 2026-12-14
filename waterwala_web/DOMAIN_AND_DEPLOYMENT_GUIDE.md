# Water Wala E-Commerce Website (`waterwala.com`) — Domain & Deployment Checklist

> **Status:** Prepared in local development only. Do **not** deploy to production or modify live DNS/VPS without explicit approval.

---

## 1. Architecture Summary
- **Storefront:** Standalone React 18 + Vite + Tailwind CSS static SPA (`waterwala_web/`).
- **Shared Backend:** Connects directly to the existing Shivnath Agencies Django ERP API (`https://api.shivnathagencies.com`).
- **Single Admin Panel:** No separate website admin panel is created. All `waterwala.com` orders appear in the existing React Web Admin (`admin.shivnathagencies.com` -> Orders) with source badge **`Website — waterwala.com`**.

## 2. Production Environment Variables (Frontend)
Copy `.env.example` to `.env.production` before building `dist/` for production:

```env
VITE_API_BASE_URL=https://api.shivnathagencies.com
VITE_SITE_DOMAIN=waterwala.com
```

Build command:
```bash
npm install
npm run build
```
Upload the generated `dist/` contents to the static hosting root for `waterwala.com` (and configure SPA fallback to `index.html` for client-side routes `/products`, `/cart`, `/checkout`, `/orders`, `/login`, `/register`).

## 3. Domain & DNS Configuration (`waterwala.com`)
When the domain `waterwala.com` is purchased:
1. Point `A` record (`@`) and `CNAME` (`www`) to your static hosting / VPS IP or CDN.
2. Enable **HTTPS / SSL** (Let's Encrypt or Hostinger SSL) for both `https://waterwala.com` and `https://www.waterwala.com`.
3. Add an Nginx / `.htaccess` SPA rewrite rule so all non-file routes serve `/index.html`.

## 4. Backend CORS, Migration & Payment Configuration
1. **CORS (`config/settings.py`):** Already updated to include `https://waterwala.com` and `https://www.waterwala.com` in `CORS_ALLOWED_ORIGINS`.
2. **Additive Migration:** Run `python manage.py migrate orders` on production after backing up the database to apply `orders.0021_order_source_channel_and_domain` (purely additive `source_channel` and `source_domain` fields).
3. **Razorpay Web Checkout:** Reuses `/api/orders/razorpay/status/`, `/api/orders/razorpay/create-order/`, `/api/orders/razorpay/verify-payment/`, and `/api/orders/razorpay/cancel-payment/`. Ensure Razorpay Live/Test keys are configured in the backend `.env` and webhook URL points to `https://api.shivnathagencies.com/api/orders/razorpay/webhook/`.
4. **Web Admin Update:** Rebuild and deploy `shivnath_web_admin/dist/` so Orders and Alert Modals display `Website — waterwala.com`.

## 5. Rollback Plan
- **Frontend (`waterwala.com`):** Restore the previous static `dist/` folder backup.
- **Backend:** Keep the additive `orders.0021` schema columns in place (safe & backwards-compatible with existing Flutter apps) and roll back code only if needed.
