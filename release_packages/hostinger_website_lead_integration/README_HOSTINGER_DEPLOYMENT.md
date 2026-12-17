# Hostinger Website Lead Integration — Step-by-Step Deployment Guide

This package contains **only** the public website `contact.php` update for `https://shivnathagencies.com`.

> [!IMPORTANT]
> **Full System Dependency:** Updating `contact.php` alone is **not** sufficient unless the updated **Django backend** (`https://api.shivnathagencies.com`) and **React Web Admin** (`https://admin.shivnathagencies.com/`) are also deployed. See [DEPLOYMENT_CHECKLIST.md](DEPLOYMENT_CHECKLIST.md) before going live.

---

## Step 1: Open Hostinger hPanel
1. Log in to your Hostinger account at `https://hpanel.hostinger.com`.
2. Go to **Websites** in the left sidebar and locate **shivnathagencies.com**.
3. Click **Manage** next to `shivnathagencies.com`.

## Step 2: Confirm the Correct Document Root (`public_html`)
Do **not** assume the folder path if multiple websites are hosted on the same VPS/account:
1. In hPanel for `shivnathagencies.com`, open **Hosting → Domains** (or **Files → File Manager**).
2. Confirm the exact document root path assigned to `shivnathagencies.com` (typically `domains/shivnathagencies.com/public_html` or `public_html`).
3. Open **File Manager** and navigate to that exact document root.

## Step 3: Locate the Existing `contact.php`
1. Inside the confirmed `public_html` directory, verify you see your website files (`index.php`, `header.php`, `footer.php`, `about.php`, `service.php`, `gallery.php`, `contact.php`).
2. Confirm the existing `contact.php` is present.

## Step 4: Download a Backup Before Replacing
1. Right-click the existing `contact.php` in File Manager → **Download**.
2. Save it safely on your computer as `contact.php.backup_YYYYMMDD` (see [BACKUP_AND_ROLLBACK.md](BACKUP_AND_ROLLBACK.md)).

## Step 5: Upload the Updated `contact.php`
1. In the same `public_html` folder, click **Upload** (top-right in File Manager) → **File**.
2. Select the `contact.php` from `release_packages/hostinger_website_lead_integration/contact.php`.
3. Confirm overwrite when prompted.
4. Ensure file permissions remain `0644`.

## Step 6: Configure `SHIVNATH_CRM_API_URL` (Optional / Recommended)
By default, `contact.php` reads the environment variable `SHIVNATH_CRM_API_URL` and falls back to:
```
https://api.shivnathagencies.com/api/leads/public/
```
If you ever need to point to a staging or alternate API URL without editing PHP code, set `SHIVNATH_CRM_API_URL` in your Hostinger `.htaccess` or PHP environment:
```apache
SetEnv SHIVNATH_CRM_API_URL "https://api.shivnathagencies.com/api/leads/public/"
```
*(No secrets or API keys are required in `contact.php` — `/api/leads/public/` is a public, rate-limited, honeypot-protected lead capture endpoint.)*

## Step 7: Test the Contact Form on the Live Website
1. Open `https://shivnathagencies.com/contact.php` in your browser.
2. Submit a clearly identifiable test enquiry (e.g., Name: `Website Live Test`, Phone: your test 10-digit number, Inquiry Type: `Bulk Order`, Message: `Testing live enquiry integration`).
3. Verify the page displays:
   - `"Thank you! Your enquiry has been sent to our team (Ref: LD-...)"`

## Step 8: Verify in Web Admin
1. Open `https://admin.shivnathagencies.com/` → **Leads & Follow-ups**.
2. Filter by **Website Enquiries**.
3. Confirm `Website Live Test` appears with the **`Website Enquiry`** badge and all submitted details.
4. Confirm **no Order was auto-created** and **no stock was deducted**.

## Step 9: Verify Existing WhatsApp Option Still Works
1. On the confirmation banner shown after submitting `contact.php`, click **Optional: Also Chat on WhatsApp**.
2. Confirm it opens `https://wa.me/918966925257?text=...` with the pre-filled enquiry details.

## Step 10: Restore Original File Immediately if Needed
If any issue occurs, follow [BACKUP_AND_ROLLBACK.md](BACKUP_AND_ROLLBACK.md) to re-upload your downloaded `contact.php.backup_YYYYMMDD` as `contact.php` in under 1 minute.
