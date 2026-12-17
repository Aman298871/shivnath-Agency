# Full System Deployment Dependency Checklist

> [!WARNING]
> **Website `contact.php` alone is NOT a complete release.**
> Deploying `contact.php` without deploying the matching Django backend and Web Admin updates will cause `source=WEBSITE` handling, optional email support, `order_source='WEBSITE'` conversion, and Web Admin `Website Enquiries` UI to be missing on production.

---

## 1. Django Backend (`https://api.shivnathagencies.com`)
- **Changed Files:**
  - `leads/views.py` (`PublicLeadCaptureView`: `source='WEBSITE'`, `+91` phone normalization, optional email for `WEBSITE`, honeypot `website_hp`, per-phone/IP rate limiting, `idempotency_key` replay protection, `AdminNotification` creation)
  - `orders/models.py` + `orders/migrations/0020_alter_order_order_source.py` (`ORDER_SOURCE_CHOICES` `'WEBSITE'`)
  - `chat/views.py` (`QuotationListCreateView`, `QuotationConvertToOrderView` preserving `lead_id` & `order_source='WEBSITE'`)
  - `inventory/models.py`, `inventory/serializers.py`, `inventory/services.py` + `inventory/migrations/0017_productionbatch_entered_price_and_more.py` (`pricing_basis` & `entered_price` for Custom Batch)
- **Required Commands on Backend Server (after backup):**
  - `python manage.py migrate` (applies `orders.0020` and `inventory.0017`; non-destructive)
  - Restart Gunicorn / WSGI service
- **Required Environment Variables:**
  - `CORS_ALLOWED_ORIGINS` must include `https://shivnathagencies.com`, `https://www.shivnathagencies.com`, and `https://admin.shivnathagencies.com`
  - `FIREBASE_SERVICE_ACCOUNT_JSON` (or `FIREBASE_CREDENTIALS_PATH` / `FIREBASE_PROJECT_ID` + `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY`)

## 2. React Web Admin (`https://admin.shivnathagencies.com/`)
- **Changed Modules:**
  - `src/pages/LeadsFollowups.jsx` (`Website Enquiries` filter, `Website Enquiry` badge, Enquiry Details modal, `Create Quotation` link)
  - `src/pages/Quotations.jsx` (`lead_id` / `lead_source` prefill)
  - `src/pages/Orders.jsx` (`Website Enquiry` badge for `order_source='WEBSITE'`)
  - `src/pages/PlantStock.jsx` (`PER_UNIT` / `PER_BOX` Pricing Basis selector & `entered_price` in Create & Edit Batch Costing)
- **Build Requirement:**
  - `VITE_API_BASE_URL=https://api.shivnathagencies.com npm run build` and deploy `dist/`

## 3. Public Website (`https://shivnathagencies.com`)
- **Changed File:** `release_packages/hostinger_website_lead_integration/contact.php`
- **API URL:** `https://api.shivnathagencies.com/api/leads/public/` (or `SHIVNATH_CRM_API_URL`)

## 4. Flutter Admin App (Mobile APK / AAB)
- **Changed Files:**
  - `lib/core/services/notification_service.dart` (lead notification deep-link priority fix)
  - `lib/routes/app_routes.dart` (`AppRoutes.adminLeads`)
  - `lib/features/admin/leads/admin_leads_screen.dart` (`initialLeadId` auto-open)
  - `lib/features/admin/inventory/custom_batch_pricing.dart`, `lib/features/admin/inventory/central_plant_inventory_screen.dart`, `lib/features/admin/dashboard/admin_dashboard_screen.dart`, `lib/features/admin/inventory/admin_stock_movement_screen.dart`
- **Release Requirement:** Build a new production APK/AAB (`--dart-define=API_BASE_URL=https://api.shivnathagencies.com --dart-define=APP_ENV=PROD`) matching the production `google-services.json` Firebase project.

## 5. Post-Deployment Acceptance Tests
1. Submit a test enquiry on `https://shivnathagencies.com/contact.php`.
2. Verify confirmation message (`Ref: LD-...`) + optional WhatsApp button.
3. Verify Lead (`source=WEBSITE`) appears in `https://admin.shivnathagencies.com/` → **Leads & Follow-ups → Website Enquiries**.
4. Verify **0 orders created** and **0 stock deducted** on enquiry submit.
5. Verify Flutter Admin push notification arrives and opens the Lead.
6. Create Quotation from the Lead → confirm → Convert to Order → verify `order_source=WEBSITE` in Orders.
