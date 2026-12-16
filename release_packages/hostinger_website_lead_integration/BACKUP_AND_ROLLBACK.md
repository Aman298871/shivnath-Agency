# Backup and Rollback Guide — `contact.php`

## 1. Pre-Deployment Backup (Mandatory)
Before uploading the new `contact.php`:
1. Open Hostinger hPanel → **File Manager** → confirmed `public_html` directory for `shivnathagencies.com`.
2. Right-click `contact.php` → **Download** and store it locally as `contact.php.backup_YYYYMMDD`.
3. Optionally, also copy it inside File Manager as `contact.php.bak` (do not delete until live testing passes).

## 2. Immediate Rollback Procedure
If the contact form shows an error or unexpected behavior after upload:
1. Open Hostinger hPanel → **File Manager** → confirmed `public_html` directory.
2. Delete or rename the new `contact.php` to `contact.php.failed`.
3. Upload your saved `contact.php.backup_YYYYMMDD` and rename it back to `contact.php` (or rename `contact.php.bak` → `contact.php`).
4. Hard-refresh `https://shivnathagencies.com/contact.php` (`Ctrl + F5`) and confirm the original WhatsApp-only form works immediately.
