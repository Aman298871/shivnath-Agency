# Hostinger Web Admin Deployment Guide (React + Vite)

1. **Extract Release Package**:
   Extract `water_wala_web_admin_hostinger_release.zip` into the target domain `public_html/` directory (e.g. `admin.shivnathagencies.com/public_html`).
2. **Production Build**:
   The release ZIP includes both the `dist/` production bundle and source files (`src/`, `package.json`, `vite.config.js`).
   If rebuilding on another machine:
   ```bash
   npm install
   VITE_API_BASE_URL=https://api.shivnathagencies.com npm run build
   ```
3. **SPA Routing (`.htaccess`)**:
   Ensure `.htaccess` rewrites all non-file routes to `index.html` so React Router deep links (`/plant-stock?tab=near_expiry`, `/leads-followups?tab=refills`, `/reports`) work on refresh.
4. **Verify**:
   - Open `https://admin.shivnathagencies.com`
   - Sign in with the provisioned production Admin account (`ShivnathAgency`)
   - Verify Dashboard KPIs, Stock In/Out, Peti Custom Production, Near Expiry, and Reports load over HTTPS from `https://api.shivnathagencies.com`.
