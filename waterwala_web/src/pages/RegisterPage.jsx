import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Droplets, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { extractApiError } from '../services/api';

export default function RegisterPage() {
  const { register, login } = useAuth();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    name: '',
    phone: '',
    email: '',
    city: 'Raipur',
    password: '',
    confirm_password: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const updateField = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (error) setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    if (!form.name.trim() || !form.phone.trim() || !form.email.trim() || !form.password) {
      setError('Please fill in all required fields.');
      return;
    }
    if (form.password !== form.confirm_password) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await register({
        name: form.name.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        city: form.city.trim() || 'Raipur',
        password: form.password,
        confirm_password: form.confirm_password,
      });
      setSuccessMsg('Account created successfully! Signing you in...');
      await login(form.email.trim(), form.password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(extractApiError(err, 'Registration failed. Please check your details.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[80vh] max-w-lg items-center px-4 py-10">
      <div className="w-full rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 text-white">
            <Droplets className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold text-slate-900">Create Customer Account</h1>
            <p className="text-xs text-slate-500">Register on Water Wala (waterwala.com)</p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            aria-live="polite"
            className="mt-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div
            role="status"
            aria-live="polite"
            className="mt-5 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
          <div>
            <label htmlFor="reg-name" className="block text-sm font-semibold text-slate-800">
              Full Name <span aria-hidden="true">*</span>
            </label>
            <input
              id="reg-name"
              name="name"
              type="text"
              autoComplete="name"
              required
              value={form.name}
              onChange={(e) => updateField('name', e.target.value)}
              className="mt-1 w-full min-h-[48px] rounded-xl border border-slate-300 px-3.5"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="reg-phone" className="block text-sm font-semibold text-slate-800">
                Mobile Number <span aria-hidden="true">*</span>
              </label>
              <input
                id="reg-phone"
                name="phone"
                type="tel"
                inputMode="numeric"
                autoComplete="tel"
                required
                value={form.phone}
                onChange={(e) => updateField('phone', e.target.value)}
                placeholder="10-digit mobile"
                className="mt-1 w-full min-h-[48px] rounded-xl border border-slate-300 px-3.5"
              />
            </div>
            <div>
              <label htmlFor="reg-city" className="block text-sm font-semibold text-slate-800">
                City
              </label>
              <input
                id="reg-city"
                name="city"
                type="text"
                autoComplete="address-level2"
                value={form.city}
                onChange={(e) => updateField('city', e.target.value)}
                className="mt-1 w-full min-h-[48px] rounded-xl border border-slate-300 px-3.5"
              />
            </div>
          </div>

          <div>
            <label htmlFor="reg-email" className="block text-sm font-semibold text-slate-800">
              Email Address <span aria-hidden="true">*</span>
            </label>
            <input
              id="reg-email"
              name="email"
              type="email"
              autoComplete="email"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={form.email}
              onChange={(e) => updateField('email', e.target.value)}
              className="mt-1 w-full min-h-[48px] rounded-xl border border-slate-300 px-3.5"
            />
          </div>

          <div>
            <label htmlFor="reg-password" className="block text-sm font-semibold text-slate-800">
              Password <span aria-hidden="true">*</span>
            </label>
            <div className="relative mt-1">
              <input
                id="reg-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                minLength={6}
                required
                value={form.password}
                onChange={(e) => updateField('password', e.target.value)}
                className="w-full min-h-[48px] rounded-xl border border-slate-300 pl-3.5 pr-12"
              />
              <button
                type="button"
                aria-pressed={showPassword}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-2 top-1.5 inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="reg-confirm" className="block text-sm font-semibold text-slate-800">
              Confirm Password <span aria-hidden="true">*</span>
            </label>
            <input
              id="reg-confirm"
              name="confirm_password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              value={form.confirm_password}
              onChange={(e) => updateField('confirm_password', e.target.value)}
              className="mt-1 w-full min-h-[48px] rounded-xl border border-slate-300 px-3.5"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[48px] rounded-xl bg-brand-600 px-5 py-3 text-sm font-bold text-white shadow-sm hover:bg-brand-700 disabled:opacity-60"
          >
            {submitting ? 'Creating Account...' : 'Create Account'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-600">
          Already registered?{' '}
          <Link to="/login" className="font-bold text-brand-700 hover:underline">
            Login here
          </Link>
        </p>
      </div>
    </div>
  );
}
