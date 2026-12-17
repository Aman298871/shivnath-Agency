# SHIVNATH AGENCIES — Water Wala Final Release Manifest

**Release Date:** 2026-12-06  
**Architecture Note (Flutter):** The 3 Flutter release ZIPs are packaged from a single role-based Flutter application (`shivnath_agency`, `com.shivnath.waterwala`, `lib/main.dart`) that routes users by authenticated role (`customer`, `franchise`, `admin` / `super_admin`) after login.

## Verified Release Packages (`release_packages/`)

| Package | Files | Size (Bytes) | SHA-256 | Integrity (`testzip`) |
| --- | ---: | ---: | --- | --- |
| `water_wala_hostinger_backend_release.zip` | 441 | 5,282,373 | `1e7e1197a00102d861206d4ebc34c8800a67ff6139da262030f477fa971a7229` | PASS (0 forbidden files, extracted `manage.py check` OK) |
| `water_wala_web_admin_hostinger_release.zip` | 88 | 9,932,673 | `0a3ce5cd5fc85f65c01b4b93ca2ac6a40375c7e034e80459fdeb78f39ea4f3ef` | PASS (0 forbidden files, includes freshly built `dist/`) |
| `water_wala_flutter_customer_release.zip` | 366 | 7,394,928 | `e1c01b962d7014eb8d1122dc1a3bd78e45101ffd1d2174b59b1c94bea6ec77f3` | PASS (0 forbidden files) |
| `water_wala_flutter_franchise_release.zip` | 366 | 7,394,928 | `e1c01b962d7014eb8d1122dc1a3bd78e45101ffd1d2174b59b1c94bea6ec77f3` | PASS (0 forbidden files) |
| `water_wala_flutter_admin_release.zip` | 366 | 7,394,928 | `e1c01b962d7014eb8d1122dc1a3bd78e45101ffd1d2174b59b1c94bea6ec77f3` | PASS (0 forbidden files) |
