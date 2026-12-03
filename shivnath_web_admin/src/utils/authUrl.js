import { API_BASE_URL } from '../api/client';

/**
 * Append JWT access token query param for browser-opened authenticated endpoints
 * (e.g. ProtectedDealerDocumentView or protected PDF downloads) and normalize relative paths.
 */
export function normalizeApiResourceUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  let resolved = rawUrl.trim();
  if (!resolved) return '';

  // Route any backend /api/ URL (including legacy hosts or localhost:8019) through configured API_BASE_URL
  // so Axios/iframe/downloads avoid CORS, Mixed Content, or stale Render URLs.
  const apiIdx = resolved.indexOf('/api/');
  if (apiIdx !== -1) {
    const apiPathAndQuery = resolved.slice(apiIdx);
    const base = API_BASE_URL.replace(/\/$/, '');
    return base ? `${base}${apiPathAndQuery}` : apiPathAndQuery;
  }

  if (resolved.startsWith('/')) {
    return `${API_BASE_URL.replace(/\/$/, '')}${resolved}`;
  }
  return resolved;
}

export function buildAuthenticatedUrl(rawUrl) {
  const resolved = normalizeApiResourceUrl(rawUrl);
  if (!resolved) return '';

  const token = localStorage.getItem('ww_access_token');
  if (!token) return resolved;

  try {
    const u = new URL(resolved, window.location.origin);
    if (!u.searchParams.has('token')) {
      u.searchParams.set('token', token);
    }
    return u.toString();
  } catch {
    const sep = resolved.includes('?') ? '&' : '?';
    return resolved.includes('token=') ? resolved : `${resolved}${sep}token=${encodeURIComponent(token)}`;
  }
}

export function formatINR(val, decimals = 0) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return '₹0';
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}
