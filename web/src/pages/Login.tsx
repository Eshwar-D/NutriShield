import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { NutriShieldLogo } from '../components/NutriShieldLogo';
import { API_BASE_URL } from '../config/api';
import { syncAuthToExtension } from '../lib/authBridge';
import type { AuthResponse } from '../types';

export const Login: React.FC = () => {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError('Please enter both your email address and password.');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password,
        }),
      });

      if (!response.ok) {
        let message = `Sign in failed (${response.status})`;
        try {
          const errData = (await response.json()) as { detail?: string };
          if (typeof errData.detail === 'string') {
            message = errData.detail;
          }
        } catch {
          // Keep HTTP fallback message
        }
        throw new Error(message);
      }

      const data = (await response.json()) as AuthResponse;
      syncAuthToExtension(data.access_token, data.user);
      navigate('/profile');
    } catch (err: unknown) {
      if (err instanceof TypeError) {
        setError(`Unable to reach backend API at ${API_BASE_URL}.`);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to sign in.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-6 py-14">
      <div className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-8 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <NutriShieldLogo size="md" subtitle="Portal" />
        <h1 className="font-display mt-4 text-2xl font-bold tracking-tight text-[#0F172A]">
          Sign in to your account
        </h1>
        <p className="mt-2 text-[15px] leading-relaxed text-[#475569]">
          Sync your metabolic and dermatological sensitivities directly with the
          NutriShield Chrome extension.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-sm font-medium text-[#0F172A]">
              Email Address
            </label>
            <input
              id="login-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="mt-1.5 w-full rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3.5 py-2.5 text-[15px] text-[#0F172A] placeholder-[#94A3B8] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-sm font-medium text-[#0F172A]"
            >
              Password
            </label>
            <input
              id="login-password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="mt-1.5 w-full rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3.5 py-2.5 text-[15px] text-[#0F172A] placeholder-[#94A3B8] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm font-medium text-[#B91C1C]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-[#134E2A] px-4 py-3 text-[15px] font-semibold text-[#FFFFFF] transition-colors hover:bg-[#166534] disabled:opacity-60"
          >
            {loading ? 'Signing In...' : 'Sign In'}
          </button>
        </form>

        <p className="mt-6 border-t border-[#E2E0D8] pt-4 text-center text-sm text-[#475569]">
          New to NutriShield?{' '}
          <Link to="/register" className="font-semibold text-[#134E2A] hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
};
