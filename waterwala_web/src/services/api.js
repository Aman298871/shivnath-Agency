import axios from 'axios';

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'https://api.shivnathagencies.com'
).replace(/\/+$/, '');

export const SITE_DOMAIN = import.meta.env.VITE_SITE_DOMAIN || 'waterwala.com';

const TOKEN_STORAGE_KEY = 'waterwala_tokens';

export function getStoredTokens() {
  try {
    const raw = localStorage.getItem(TOKEN_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setStoredTokens(tokens) {
  if (!tokens) {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    return;
  }
  localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(tokens));
}

export function resolveMediaUrl(url) {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  return `${API_BASE_URL}${url.startsWith('/') ? '' : '/'}${url}`;
}

export function extractApiError(err, fallback = 'Something went wrong. Please try again.') {
  const data = err?.response?.data;
  if (!data) return err?.message || fallback;
  if (typeof data === 'string') return data;
  if (data.message) return data.message;
  if (data.detail) return data.detail;
  if (data.error) return data.error;
  if (typeof data === 'object') {
    for (const key of Object.keys(data)) {
      const val = data[key];
      if (Array.isArray(val) && val.length > 0) return String(val[0]);
      if (typeof val === 'string' && val.trim()) return val;
    }
  }
  return fallback;
}

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  timeout: 20000,
});

api.interceptors.request.use((config) => {
  const tokens = getStoredTokens();
  if (tokens?.access) {
    config.headers.Authorization = `Bearer ${tokens.access}`;
  }
  return config;
});

let refreshingPromise = null;

api.interceptors.response.use(
  (res) => res,
  async (err) => {
    const original = err.config;
    if (err?.response?.status === 401 && original && !original._retry) {
      const tokens = getStoredTokens();
      if (tokens?.refresh && !original.url?.includes('/api/auth/login/')) {
        original._retry = true;
        try {
          if (!refreshingPromise) {
            refreshingPromise = axios
              .post(`${API_BASE_URL}/api/auth/token/refresh/`, { refresh: tokens.refresh })
              .finally(() => {
                refreshingPromise = null;
              });
          }
          const refreshRes = await refreshingPromise;
          const nextTokens = {
            access: refreshRes.data.access,
            refresh: refreshRes.data.refresh || tokens.refresh,
          };
          setStoredTokens(nextTokens);
          original.headers.Authorization = `Bearer ${nextTokens.access}`;
          return api(original);
        } catch {
          setStoredTokens(null);
        }
      }
    }
    return Promise.reject(err);
  }
);

export default api;
