# Flutter Build and Release Guide (Customer, Franchise & Admin Mobile)

## Unified Multi-Role Architecture
All three personas (**Customer App**, **Franchise App**, and **Admin Mobile Panel**) are built from the unified Flutter codebase (`shivnath_agency`, package ID `com.shivnath.waterwala`) with strict role-based routing after login:
- `customer` -> `CustomerMainScreen` (Catalog, Cart, Custom Branded Package Peti Order, Orders with `CUSTOM` badge, Urgent Delivery, Water Wallet)
- `franchise` -> `FranchiseMainScreen` (Franchise Dashboard, Retail Orders, Central Plant Stock Requests, KYC/FSSAI)
- `admin` / `super_admin` / `stock_manager` / `sales_executive` -> `AdminMainScreen` (Employee Daily Tasks, Stock In/Out `Product Aaya / Gaya`, Production Batches, Near Expiry & 10-Day Refill CRM, Orders, Reports)

## Build Release APK / AppBundle
```bash
cd shivnath_agency
flutter pub get
flutter build appbundle --release --dart-define=API_BASE_URL=https://api.shivnathagencies.com --dart-define=APP_ENV=production
```
(Or `flutter build apk --release --dart-define=API_BASE_URL=https://api.shivnathagencies.com --dart-define=APP_ENV=production` for direct APK testing.)

## Signing & Play Store / App Links Checklist
1. Configure `android/key.properties` and release keystore (never commit keystore passwords).
2. Copy the release keystore SHA-256 fingerprint into backend `.env` (`ANDROID_SHA256_CERT_FINGERPRINT`) so `/.well-known/assetlinks.json` verifies `https://api.shivnathagencies.com/app`.
3. Upload the `.aab` to Google Play Console under package `com.shivnath.waterwala`.
