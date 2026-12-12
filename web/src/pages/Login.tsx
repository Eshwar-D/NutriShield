import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { API_BASE_URL, syncAuthToExtension } from '../lib/authBridge';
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
        setError('Unable to reach backend API at http://localhost:8000.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to sign in.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-6 py-12">
      <div className="rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-7">
        <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#14532D]">
          NutriShield Portal
        </div>
        <h1 className="mt-1.5 text-xl font-semibold tracking-[-0.01em] text-[#111827]">
          Sign in to your account
        </h1>
        <p className="mt-1 text-sm text-[#4B5563]">
          Sync your metabolic and dermatological sensitivities directly with the
          NutriShield Chrome extension.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-xs font-medium text-[#111827]">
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
              className="mt-1.5 w-full rounded-md border border-[#E5E7EB] bg-[#FAF9F6] px-3 py-2 text-sm text-[#111827] placeholder-[#9CA3AF] focus:border-[#14532D] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-xs font-medium text-[#111827]"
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
              className="mt-1.5 w-full rounded-md border border-[#E5E7EB] bg-[#FAF9F6] px-3 py-2 text-sm text-[#111827] placeholder-[#9CA3AF] focus:border-[#14532D] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          {error && (
            <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs font-medium text-[#B91C1C]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-md bg-[#14532D] px-4 py-2.5 text-sm font-semibold text-[#FFFFFF] transition-colors hover:bg-[#166534] disabled:opacity-60"
          >
            {loading ? 'Signing In...' : 'Sign In'}
          </button>
        </form>

        <p className="mt-5 border-t border-[#E5E7EB] pt-4 text-center text-xs text-[#4B5563]">
          New to NutriShield?{' '}
          <Link to="/register" className="font-semibold text-[#14532D] hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
};
