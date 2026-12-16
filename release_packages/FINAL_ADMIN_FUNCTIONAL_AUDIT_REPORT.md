# FINAL ADMIN FUNCTIONAL AUDIT & REGRESSION REPORT — SHIVNATH AGENCIES (WATER WALA)

**Date:** 2026-12-06  
**Constraint Compliance:** No production deployment, no live database edits, no Git commit/push performed.

---

## 1. Root-Cause Fixes Applied & Verified

1. **Batch Stock Adjustment (`SUBTRACT` Error on `/plant-stock`):**
   - **Root Cause:** `PlantStock.jsx` submitted `SUBTRACT` / `ADD` while `adjust_production_batch_atomic` (`inventory/services.py`) only accepted `DAMAGE`, `RETURN`, `EXPIRY`, `AUDIT_ADJUSTMENT`.
   - **Fix:** Updated `adjust_production_batch_atomic` to support `WASTAGE`, `SUBTRACT`, `DAMAGE`, `EXPIRY`, `RETURN` (held as pending QC via `quantity_returned` and `BATCH_RETURN_PENDING_QC`), `ADD`, and `AUDIT_ADJUSTMENT`, preventing negative stock and writing `InventoryTransactionLedger`. Updated `PlantStock.jsx` modal options and remaining units/Peti display.
   - **Verification:** `inventory.test_custom_crm_expiry_refill_e2e` (including `test_batch_adjustment_types_and_daily_business_register`) — **PASS**.

2. **Franchise Document Access & Preview (Web Admin, Backend & Mobile):**
   - **Root Cause:** `FSSAIVerificationReview.jsx` used `isPdfUrl(previewDocUrl)` on `/api/accounts/dealers/documents/<id>/view/` (which does not end in `.pdf`), causing PDFs to render inside `<img>`, and both `FSSAIVerificationReview.jsx` and `Franchises.jsx` exposed `?token=<JWT>` in `href`/`src` URLs.
   - **Fix:** Updated `Franchises.jsx` and `FSSAIVerificationReview.jsx` to fetch protected files as authenticated `blob` responses via `apiClient.get(..., { responseType: 'blob' })` (`Authorization: Bearer` header + auto-refresh), detect MIME type from `Content-Type`, and trigger blob previews/downloads without `?token=` in URLs. Documented persistent Hostinger `MEDIA_ROOT` and backup/restore in `HOSTINGER_BACKEND_DEPLOYMENT_GUIDE.md`.
   - **Verification:** `accounts.test_franchise_document_e2e` — **PASS** (tested PDF, JPG, PNG, WEBP upload, DB/storage persistence, authenticated `/view/` & `/download/` byte-for-byte parity, and negative 401/403/404/400 checks).

3. **Order Status Updates & On Hold / Resume:**
   - **Root Cause:** `OrderHoldView` and `OrderResumeView` (`orders/views.py`) lacked `transaction.atomic()` + `select_for_update()`, lacked `ValidationError` handling (causing 500 on invalid hold such as holding a `delivered` order), lacked `orders:edit` permission checks, and `OrderResumeView` + `Orders.jsx` hardcoded `plant_approval` instead of restoring the order's actual pre-hold status from `OrderStatusHistory`. `ALLOWED_ORDER_TRANSITIONS['on_hold']` and Flutter `admin_orders_screen.dart` were also missing `out_for_delivery` and full transition parity.
   - **Fix:** Updated `orders/services.py`, `orders/views.py`, `Orders.jsx`, and `admin_orders_screen.dart`.
   - **Verification:** `orders.test_order_status_hold_resume_e2e` — **PASS** (tested multi-hold/resume to exact previous stage, full lifecycle, 400 on holding delivered / resuming non-held / invalid transitions, and 403 on restricted/customer roles).

4. **Daily Business Register & Daily Closing:**
   - **Fix:** Added `GET /api/inventory/daily-register/` (`inventory/views.py`) with `Daily Business Register` & Closing Summary UI in `Reports.jsx`. Fixed `InventoryTransactionLedger.timestamp` and `orders_booked` during test verification.
   - **Verification:** `inventory.test_custom_crm_expiry_refill_e2e` — **PASS**.

5. **Official Bottle Branding (`SHIVNATH AGENCIES`):**
   - **Fix:** Updated 24 standard product bottle label images (`shv_200`, `shv_250`, `shv_500`, `shv_1l` `.jpg`/`.png`) across `media/products/`, `shivnath_web_admin/public/products/`, and `shivnath_agency/assets/images/products/` to display `SHIVNATH AGENCIES` (`PACKED & MARKETED BY: SHIVNATH AGENCIES, RAIPUR (C.G.)`). Updated invoice/ledger/serializer/placeholder defaults (`billing/franchise_ledger_services.py`, `billing/invoice_pdf_services.py`, `billing/serializers.py`, `Products.jsx`), while preserving custom client branding (`branding_requirement`).

---

## 2. Module-Wise Status Summary

| Area | Status | Evidence |
| --- | --- | --- |
| Backend Checks & Migrations | **PASS** | `manage.py check` (0 issues), `makemigrations --check --dry-run` (No changes detected) |
| Backend E2E Suites (6 modules) | **PASS** | `orders.test_order_status_hold_resume_e2e` (1/1 OK), `accounts.test_franchise_document_e2e` (1/1 OK), plus 35/35 OK across `inventory.test_custom_crm_expiry_refill_e2e`, `billing.test_urgent_workflows`, `billing.test_invoice_pricing_and_gst_reconciliation`, `accounts.test_rbac_matrix_verification` |
| React Web Admin Build | **PASS** | `npm run build` (`vite v6.4.6`) exited 0 (`dist/assets/index-Bh4AdeIl.js`) |
| Release ZIP Integrity & Extracted Check | **PASS** | All 5 ZIPs `testzip() == None`, 0 forbidden files, extracted backend `manage.py check` OK |
| Live Browser UI Click-Through (Chrome DevTools) | **BLOCKED** | Chrome DevTools MCP `DevToolsActivePort` not connected in this host environment |
| Flutter CLI (`flutter analyze` / `flutter test`) & Physical Device Mobile UI | **BLOCKED / UNVERIFIED** | `flutter`/`dart analyze` commands timed out in this Windows shell environment; no physical Android/iOS device connected |
