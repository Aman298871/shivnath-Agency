# Test Evidence Report — SHIVNATH AGENCIES (Water Wala)

## 1. Automated Django Backend Test Suite (Isolated SQLite Test DB)
- **Command:** `.\venv\Scripts\python.exe manage.py test inventory.test_custom_crm_expiry_refill_e2e billing.test_urgent_workflows accounts.test_rbac_matrix_verification`
- **Result:** **Ran 23 tests in 119.316s — OK** (0 failures, 0 errors)
- **Django System Check:** `manage.py check` → `System check identified no issues (0 silenced).`
- **Migration Drift Check:** `manage.py makemigrations --check --dry-run` → `No changes detected`

### Key Scenarios Verified in `inventory/test_custom_crm_expiry_refill_e2e.py`:
1. `test_custom_batch_quotation_order_and_reports_e2e`: Custom batch creation (`100` boxes × `24` = `2,400` units), `POST /api/inventory/production-batches/<pk>/create-quotation/` (`201`), idempotent `POST /api/chat/quotations/<pk>/convert-to-order/` (`201` then `200 already_converted`), `GET /api/inventory/daily-reports/?period=today` (`customer_orders`, `custom_package_sales`, `customer_wise_sales`, `expected_profit`).
2. `test_real_life_peti_custom_order_partial_collection_and_expiry_e2e`:
   - Customer custom order for `5 Peti` (`POST /api/orders/custom-order/` -> `201`, `is_custom_order=True`, `amount=750.00`, `tax_amount=135.00`, `grand_total=885.00`).
   - Custom batch `SHV-PETI-5` (`5 Peti` @ `₹118.00/Peti` = `₹590.00`).
   - Partial collection of `3 Peti` (`POST /api/inventory/production-batches/<pk>/collection/` with `peti_collected=3` -> `peti_dispatched=3`, `peti_remaining=2`, `quantity_remaining_company=48`, order not marked `delivered`).
   - Batch expiry alert sweep (`POST /api/inventory/near-expiry-stock/` -> `AdminNotification` containing `"2 Peti remaining"`).
   - CRM Segmentation (`GET /api/auth/admin/customers/?segment=new` -> `200`) & Integrated Dashboard (`GET /api/auth/admin/dashboard-stats/?period=this_month` -> `200` with `crm`, `erp`, `finance` blocks).
   - Stock In (`+10 Peti`) & Stock Out (`-2 Peti`) via `POST /api/inventory/stock-movement/` and negative stock rejection (`400`).
3. `test_near_expiry_and_clearance_audit_trail`: Mandatory reason enforcement (`400` on blank), authorized `WRITE_OFF_EXPIRED` deducting stock and writing `InventoryTransactionLedger`.
4. `test_10_day_refill_reminder_and_crm_order`: 10-day `CustomerStockCycle` alert trigger, same-day deduplication, and 1-click Refill Order (`POST /api/accounts/refill-reminders/<id>/create-order/` -> `RENEWED`).
5. `test_security_rbac_health_applinks_and_cancellation`: `/api/health/` (`200`), `/.well-known/assetlinks.json` (`com.shivnath.waterwala`), RBAC `403` for customer on admin endpoints, pre-dispatch cancellation (`200`) vs post-dispatch block (`400`).

## 2. React Web Admin Production Build
- **Command:** `npm run build` (`vite v6.4.6`)
- **Result:** `✓ 2135 modules transformed`, `✓ built in 2m 9s` (exit code `0`).

## 3. Flutter Static Analysis & Device Testing
- `flutter analyze` / `flutter test --no-pub` in `shivnath_agency` timed out / did not return cleanly on this Windows host, and physical Android device / Play Store App Links testing requires an attached physical device and live Play Store listing (`BLOCKED`).
