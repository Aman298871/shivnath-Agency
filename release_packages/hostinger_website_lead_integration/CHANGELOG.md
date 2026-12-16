# Changelog — Hostinger Website Lead Integration (`contact.php`)

## Compared to Original `contact.php` (from `files.zip`)

### Added
- Configurable `$crm_api_url` reading `getenv('SHIVNATH_CRM_API_URL')` and defaulting to `https://api.shivnathagencies.com/api/leads/public/`.
- Client-side `fetch()` JSON POST to `/api/leads/public/` with `source: 'WEBSITE'`, `website_page: 'contact.php'`, and per-session `idempotency_key` to prevent duplicate submissions.
- Server-side PHP cURL (with `file_get_contents` fallback) posting to `$crm_api_url` when JavaScript is disabled.
- Hidden `website_hp` honeypot field for spam protection.
- Genuine backend success banner displaying Lead Reference (`Ref: LD-...`) and genuine error banner (`#crmFeedbackArea`) when the API returns an error or is unreachable.

### Preserved
- Exact HTML structure, CSS classes, Google Maps iframe, contact info cards, and form fields (`name`, `email`, `phone`, `inquiry`, `msg`).
- Original WhatsApp enquiry option (`Optional: Also Chat on WhatsApp` button linking to `https://wa.me/918966925257?text=...` with pre-filled details) in both JS and PHP fallback flows, without forcing an immediate redirect away from the confirmation message.
