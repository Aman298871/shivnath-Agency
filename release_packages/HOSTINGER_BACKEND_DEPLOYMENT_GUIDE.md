# Hostinger Backend Deployment Guide (Django + PostgreSQL)

1. **Extract Release Package**:
   Extract `water_wala_hostinger_backend_release.zip` into your Hostinger Python app directory (e.g. `/home/uXXXXXXX/shivnath_backend`).
2. **Create Virtual Environment & Install Dependencies**:
   ```bash
   python3 -m venv venv
   source venv/bin/activate
   pip install -r requirements.txt
   ```
3. **Configure Environment Variables**:
   Copy `.env.example` to `.env` and populate `DJANGO_SECRET_KEY`, `DATABASE_URL` (PostgreSQL), `CORS_ALLOWED_ORIGINS`, `RAZORPAY_*`, `ANDROID_SHA256_CERT_FINGERPRINT`, and persistent `MEDIA_ROOT`.
4. **Database Migrations & Static Files**:
   ```bash
   python manage.py migrate --noinput
   python manage.py collectstatic --noinput
   ```
5. **Provision Production Super Admin (Never store plaintext passwords in repo)**:
   ```bash
   python manage.py createsuperuser --username ShivnathAgency --email admin@shivnathagencies.com
   ```
6. **Scheduled Backend Jobs (Cron)**:
   Configure Hostinger cron to run daily at 08:00 AM IST for 10-day subscription refill reminders and batch-wise expiry alerts:
   ```bash
   0 8 * * * /home/uXXXXXXX/shivnath_backend/venv/bin/python /home/uXXXXXXX/shivnath_backend/manage.py shell -c "from accounts.services import trigger_daily_low_stock_alerts; from inventory.services import evaluate_and_dispatch_batch_expiry_alerts; trigger_daily_low_stock_alerts(); evaluate_and_dispatch_batch_expiry_alerts()"
   ```
7. **Verify Health & App Links**:
   - `GET https://api.shivnathagencies.com/api/health/` -> `200 OK`
   - `GET https://api.shivnathagencies.com/.well-known/assetlinks.json` -> returns `com.shivnath.waterwala`
   - `GET https://api.shivnathagencies.com/app` -> redirects/opens app or Play Store.
8. **Persistent Media Storage & Backup / Restore (Hostinger)**:
   - Always point `MEDIA_ROOT` in `.env` to a persistent directory **outside** the extracted release folder (e.g. `/home/uXXXXXXX/shivnath_media`) so re-extracting a new release ZIP or restarting Gunicorn/Passenger never deletes uploaded `dealer_documents/` (KYC & FSSAI), quotations, or invoices.
   - Ensure the app user owns `MEDIA_ROOT` (`chmod 750 /home/uXXXXXXX/shivnath_media`) and do **not** serve `/media/dealer_documents/` directly via Nginx/Apache without Django `ProtectedDealerDocumentView` auth.
   - **Daily Media & DB Backup**:
     ```bash
     tar -czf /home/uXXXXXXX/backups/media_$(date +%F).tar.gz -C /home/uXXXXXXX/shivnath_media .
     pg_dump "$DATABASE_URL" > /home/uXXXXXXX/backups/db_$(date +%F).sql
     ```
   - **Restore Procedure**:
     ```bash
     tar -xzf /home/uXXXXXXX/backups/media_YYYY-MM-DD.tar.gz -C /home/uXXXXXXX/shivnath_media
     psql "$DATABASE_URL" < /home/uXXXXXXX/backups/db_YYYY-MM-DD.sql
     ```
