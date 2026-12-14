import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { storeApi } from '../services/storeApi';
import { extractApiError } from '../services/api';

export default function ProfilePage() {
  const { user, refreshUser } = useAuth();
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) return;
    setPhone(user.profile?.phone || user.phone || '');
    setCity(user.profile?.city || user.city || '');
    setAddress(user.profile?.address || user.address || '');
  }, [user]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMsg('');
    setError('');
    try {
      await storeApi.updateMe({ phone, city, address });
      await refreshUser();
      setMsg('Profile updated successfully.');
    } catch (err) {
      setError(extractApiError(err, 'Failed to update profile.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
      <h1 className="text-2xl font-extrabold text-slate-900">My Profile &amp; Saved Address</h1>
      <p className="mt-1 text-sm text-slate-500">
        {user?.email} • Role: Customer
      </p>

      {msg && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          <CheckCircle2 className="h-4 w-4" />
          <span>{msg}</span>
        </div>
      )}
      {error && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <AlertCircle className="h-4 w-4" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="mt-6 space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div>
          <label htmlFor="prof-phone" className="block text-sm font-semibold text-slate-800">
            Mobile Number
          </label>
          <input
            id="prof-phone"
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="mt-1 w-full min-h-[48px] rounded-xl border border-slate-300 px-3.5"
          />
        </div>
        <div>
          <label htmlFor="prof-city" className="block text-sm font-semibold text-slate-800">
            City
          </label>
          <input
            id="prof-city"
            type="text"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="mt-1 w-full min-h-[48px] rounded-xl border border-slate-300 px-3.5"
          />
        </div>
        <div>
          <label htmlFor="prof-address" className="block text-sm font-semibold text-slate-800">
            Default Delivery Address
          </label>
          <textarea
            id="prof-address"
            rows={3}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 p-3.5"
          />
        </div>
        <button
          type="submit"
          disabled={saving}
          className="min-h-[48px] rounded-xl bg-brand-600 px-6 py-3 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-60"
        >
          {saving ? 'Saving...' : 'Save Profile'}
        </button>
      </form>
    </div>
  );
}
