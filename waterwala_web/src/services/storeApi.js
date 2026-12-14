import api, { SITE_DOMAIN } from './api';

const CACHE_TTL_MS = 60_000;
const _cache = new Map();
const _inflight = new Map();

function cachedFetch(key, fetcher) {
  const hit = _cache.get(key);
  if (hit && Date.now() - hit.ts < CACHE_TTL_MS) {
    return Promise.resolve(hit.data);
  }
  if (_inflight.has(key)) {
    return _inflight.get(key);
  }
  const promise = fetcher()
    .then((data) => {
      _cache.set(key, { ts: Date.now(), data });
      return data;
    })
    .finally(() => {
      _inflight.delete(key);
    });
  _inflight.set(key, promise);
  return promise;
}

export const storeApi = {
  // Catalog
  async getProducts(params = {}) {
    const cleanParams = { active_only: 'true', ...params };
    const key = `products:${JSON.stringify(Object.entries(cleanParams).sort())}`;
    return cachedFetch(key, async () => {
      const res = await api.get('/api/products/', { params: cleanParams });
      return Array.isArray(res.data)
        ? res.data
        : res.data?.products || res.data?.results || [];
    });
  },

  async getProduct(id) {
    const key = `product:${id}`;
    return cachedFetch(key, async () => {
      const res = await api.get(`/api/products/${id}/`);
      return res.data?.product || res.data;
    });
  },

  async getCategories() {
    return cachedFetch('categories:active', async () => {
      const res = await api.get('/api/products/categories/', {
        params: { active_only: 'true', has_active_products: 'true' },
      });
      const raw = Array.isArray(res.data)
        ? res.data
        : res.data?.categories || res.data?.results || [];
      const seen = new Map();
      for (const cat of raw) {
        const key = String(cat?.name || '').trim().toLowerCase();
        if (!key) continue;
        const existing = seen.get(key);
        if (!existing || (!existing.slug && cat.slug)) {
          seen.set(key, cat);
        }
      }
      return Array.from(seen.values());
    });
  },

  async getPackagingRules() {
    return cachedFetch('packaging_rules:CUSTOMER', async () => {
      const res = await api.get('/api/products/packaging-rules/', {
        params: { channel: 'CUSTOMER' },
      });
      return Array.isArray(res.data)
        ? res.data
        : res.data?.rules || res.data?.packaging_rules || res.data?.results || [];
    });
  },

  // Auth & Profile
  async login({ email, password }) {
    const res = await api.post('/api/auth/login/', {
      email: email.trim(),
      password,
      role: 'customer',
    });
    return res.data;
  },

  async registerCustomer(payload) {
    const res = await api.post('/api/auth/register/customer/', payload);
    return res.data;
  },

  async getMe() {
    const res = await api.get('/api/auth/me/');
    return res.data;
  },

  async updateMe(payload) {
    const res = await api.patch('/api/accounts/me/', payload);
    return res.data;
  },

  // Delivery, Zones, GST & Payments
  async getEligibleFranchises(params = {}) {
    const res = await api.get('/api/auth/eligible-franchises/', { params });
    return res.data;
  },

  async getAddressSuggestions(q, city = '') {
    const res = await api.get('/api/billing/delivery/address-suggestions/', {
      params: { q, city },
    });
    return res.data;
  },

  async calculateDelivery(payload) {
    const res = await api.post('/api/billing/delivery/calculate/', {
      channel: 'CUSTOMER',
      ...payload,
    });
    return res.data;
  },

  async previewUrgentDelivery(payload) {
    const res = await api.post('/api/billing/delivery/urgent-preview/', payload);
    return res.data;
  },

  async getCompanyProfile() {
    const res = await api.get('/api/billing/company-profile/');
    return res.data;
  },

  async getRazorpayStatus() {
    const res = await api.get('/api/orders/razorpay/status/');
    return res.data;
  },

  // Orders
  async createOrder(payload) {
    const res = await api.post('/api/orders/', {
      ...payload,
      order_source: 'WEBSITE',
      source_channel: 'WATERWALA_WEBSITE',
      source_domain: SITE_DOMAIN,
    });
    return res.data;
  },

  async createRazorpayOrder(payload) {
    const res = await api.post('/api/orders/razorpay/create-order/', payload);
    return res.data;
  },

  async verifyRazorpayPayment(payload) {
    const res = await api.post('/api/orders/razorpay/verify-payment/', payload);
    return res.data;
  },

  async cancelRazorpayPayment(payload) {
    const res = await api.post('/api/orders/razorpay/cancel-payment/', payload);
    return res.data;
  },

  async getOrders(params = {}) {
    const res = await api.get('/api/orders/', { params });
    return Array.isArray(res.data)
      ? res.data
      : res.data?.orders || res.data?.results || [];
  },

  async getOrder(id) {
    const res = await api.get(`/api/orders/${id}/`);
    return res.data?.order || res.data;
  },

  async cancelOrder(id, reason) {
    const res = await api.post(`/api/orders/${id}/cancel/`, { reason });
    return res.data;
  },

  async downloadOrderInvoice(orderId) {
    const res = await api.get(`/api/billing/orders/${orderId}/invoice/download/`, {
      responseType: 'blob',
    });
    return res.data;
  },
};
