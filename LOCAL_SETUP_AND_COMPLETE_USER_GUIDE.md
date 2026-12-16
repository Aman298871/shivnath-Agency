# Shivnath Agencies / Water Wala — Local Setup & Complete User Guide

> **Environment Scope:** Isolated Local Development ONLY (`127.0.0.1:8022` + `stage1_1_e2e.sqlite3`). Never point local tests at production (`api.shivnathagencies.com`).

---

## Quick-Start (Run Everything in 4 Terminals on Windows 11)

1. **Terminal 1 — Isolated Django Backend (`8022`):**
   ```powershell
   python "C:\Users\Lenovo\.gemini\antigravity\brain\d25e4c13-5148-4796-94ea-82783e30c950\scratch\run_stage1_1_django.py"
   ```
   Verify: `http://127.0.0.1:8022/api/products/?active_only=true`
2. **Terminal 2 — React Web Admin (`5173`):**
   ```powershell
   cd "d:\flutter\Shivnath project\shivnath_web_admin"
   $env:VITE_API_BASE_URL="http://127.0.0.1:8022"
   npm run dev -- --port 5173 --host 127.0.0.1
   ```
   Open: `http://127.0.0.1:5173`
3. **Terminal 3 — Waterwala Customer Website (`5174`):**
   ```powershell
   cd "d:\flutter\Shivnath project\waterwala_web"
   npm run dev -- --port 5174 --host 127.0.0.1
   ```
   Open: `http://127.0.0.1:5174`
4. **Terminal 4 — Physical Android (Samsung SM-A146B `RZCW40F1ZFA`):**
   ```powershell
   adb -s RZCW40F1ZFA reverse tcp:8022 tcp:8022
   cd "d:\flutter\Shivnath project\shivnath_agency"
   flutter run --dart-define=API_BASE_URL=http://127.0.0.1:8022
   ```
   *Why `adb reverse`?* On a physical phone, `127.0.0.1` refers to the phone itself, not your Windows PC. `adb reverse tcp:8022 tcp:8022` forwards phone port `8022` over USB to your PC's `127.0.0.1:8022`.

---

## 1. Local Development Test Accounts (`stage1_1_e2e.sqlite3`)

| Role | Username / Email | Password | Status | Where to Use |
|---|---|---|---|---|
| **Flutter Admin** | `admin@gmail.com` | `shivnath12` | Active, Super Admin | Flutter Admin App |
| **Web Admin** | `Shivnath Agency` | `Yogya@1322` | Active, Super Admin | React Web Admin (`5173`) |
| **Franchise (Test)** | `local_test_franchise@example.com` | `TestPass@123` | Active, `franchise` | Flutter Franchise App |
| **Customer (Test)** | `local_test_customer@example.com` | `TestPass@123` | Active, `customer` | Flutter Customer App / Waterwala Web (`5174`) |

---

## 2. Admin Panel Module-by-Module Guide (`shivnath_web_admin`)

All 23 sidebar modules in `shivnath_web_admin/src/components/layout/Sidebar.jsx`:
1. **Dashboard (`/`)** — KPI summary cards, order/revenue overview, new website/franchise order popups.
2. **Live Orders (`/orders`)** — Customer, Franchise, Website (`waterwala.com`), and `CUSTOM • X Peti` orders; status updates, payment status, order details.
3. **Customers CRM (`/customers`)** — Customer list, profiles, order history.
4. **Leads & Follow-ups (`/leads`)** — Website enquiries (`source=WEBSITE`), follow-up scheduling, quotation creation, order conversion.
5. **Franchise Dealers (`/franchises`)** — Dealer list, approval/suspension, territory assignment.
6. **FSSAI Review Queue (`/fssai-review`)** — Franchise document & FSSAI verification/approval.
7. **User Directory (`/users`)** — All user accounts and roles.
8. **Master Catalog (`/products`)** — Products, SKU, MRP, GST%, carton/peti config.
9. **BOM & Recipe Master (`/bom-recipes`)** — Raw material recipes per SKU.
10. **Suppliers (`/suppliers`)** — Raw material suppliers & purchase orders.
11. **Plant Stock & Dispatch (`/plant-stock`)** — Raw materials, Stock In/Out, Production Batches, Custom Batch pricing, Dispatch.
12. **Quotations (`/quotations`)** — CRM/Lead & Custom Batch quotations (`chat.Quotation`), PDF export.
13. **Custom Pack Requests (`/custom-pack-requests`)** — Customer Custom Branded Pack requests, 9-component costing, Margin/Markup, GST, Draft/Send, version history.
14. **MOQ & Delivery Slabs (`/moq-delivery`)** — Minimum order quantity & distance-based delivery charges.
15. **Billing & Payments (`/billing`)** — Invoices, payment collection, customer outstanding balances.
16. **Reports & Daily P&L (`/reports`)** — Daily Business Register, Stock Movement, Custom Peti counts, CSV exports (`/api/reports/export/stock_movement/`).
17. **Staff Governance (`/employees`)** — Staff roles & module permissions.
18. **Staff Performance (`/staff-performance`)** — Staff activity & sales metrics.
19. **Chatbot Builder (`/chatbot-builder`)** — Automated inquiry flows.
20. **Customer Inquiries (`/inquiries`)** — Support/chat threads.
21. **Notifications (`/notifications`)** — Admin notification inbox.
22. **System Activity Logs (`/activity`)** — Audit trail.
23. **Settings (`/settings`)** — Company billing profile, GST%, App Download QR Code.

---

## 3. Daily Stock Register & Reconciliation

- **Endpoint:** `GET /api/inventory/daily-register/?start_date=YYYY-MM-DD&end_date=YYYY-MM-DD`
- **CSV Export:** `GET /api/reports/export/stock_movement/`
- **Equation:** `Opening Stock + Stock In + Production In - Stock Out - Production Consumption - Dispatch - Wastage ± Adjustments = Closing Stock`
- **Important:** Raw materials (`RM-WAT-RAW`, `RM-PRF-200`, `RM-CAP-28MM`, `RM-LBL-200`, `RM-BOX-24`) are tracked separately from finished goods (`SHV-200`, `BH-500ML`, `STOCK-JAR-20L`) in `InventoryTransactionLedger` with `balance_after` on every row.

---

## 4. Custom Pack Workflow & Complete Option Lists

### Live API Options (`GET /api/orders/custom-package-options/`)
- **Base Approved Package (`packages`):** `Bhoomi 500ml Bottle` (30/Peti), `SHIVNATH AGENCIES 1L Stage1.1` (12/Peti), `SHIVNATH AGENCIES 20L Purity Jar` (24/Peti), `SHIVNATH AGENCIES 200ml Event Bottle` (24/Peti), `SHIVNATH AGENCIES 250ml Mini Bottle` (24/Peti), `SHIVNATH AGENCIES 500ml Travel Bottle` (24/Peti), `SHIVNATH AGENCIES 1 Litre Premium Mineral Bottle` (12/Peti), `SHIVNATH AGENCIES 20 Litre Dispenser Jar` (1/Peti). All currently have `peti_price: null` (quotation required).
- **Bottle Sizes (`bottle_sizes`):** `200ml`, `250ml`, `500ml`, `1000ml (1L)`, `2000ml (2L)`, `20L Jar`.
- **Bottle Types (`bottle_types`):** `Standard PET`, `Premium Clear PET`, `Embossed Custom PET`, `Matte Finish Bottle`.
- **Label Options (`label_options`):** `Waterproof Glossy Sticker`, `Matte Transparent Label`, `Shrink Sleeve Full Wrap`, `No Label (Plain)`.
- **Packaging Preferences (`packaging_options`):** `Shrink Wrap Pack`, `Corrugated Master Carton (Peti)`, `Heavy Duty Export Box`.

### End-to-End Flow
1. **Customer App:** Home -> **Custom Branded Package (Peti Order)** -> fill Brand Name, Base Package, Size, Bottle Type, Label, Packaging, Peti Qty, Printing/Notes, optional Artwork -> **Submit Custom Pack Request** (creates `CustomBrandedOrderRequest`, **no ₹0 Order**). Track in **My Custom Pack Requests**.
2. **Admin (Web Admin `/custom-pack-requests` or Flutter Admin -> Custom Pack Requests):** Open request -> enter 8 internal costs + `other_charges` + `MARGIN`/`MARKUP` % + `GST %` + Validity + Payment/Delivery terms -> **Save Draft** or **Send Quotation to Customer**.
3. **Customer Review:** Open quotation -> **Accept & Place Order** (atomically creates 1 `Order` with `is_custom_order=True`, `order_source='DIRECT_COMPANY'`), **Request Revision** (with reason), or **Reject**. Expired quotations (`valid_until < today`) are blocked.

---

## 5. Franchise App & Permissions
- Log in with `local_test_franchise@example.com` / `TestPass@123`.
- Can view/manage only its own franchise orders, stock, and documents.
- **Strictly blocked (`403 Forbidden`)** from `/api/orders/custom-requests/` and all Custom Pack quotation endpoints.

---

## 6. Notifications & Troubleshooting
- **Notifications:** `AdminNotification`, `CustomerNotification`, and `NotificationOutbox` rows are created on request, quotation send, revision, accept, reject, and expiry. Outbox logs `FAILED` if no active FCM token is registered for the recipient without failing the transaction.
- **Port Occupied:** `netstat -ano | findstr :8022` then `taskkill /PID <pid> /F`.
- **Phone Connection Refused:** Re-run `adb -s RZCW40F1ZFA reverse tcp:8022 tcp:8022`.
- **Flutter Hung in Sandbox:** Run `flutter analyze --no-pub` / `flutter test --no-pub` outside sandboxed network restrictions.
