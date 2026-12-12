import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { API_BASE_URL, syncAuthToExtension } from '../lib/authBridge';
import type { AuthResponse } from '../types';

export const Register: React.FC = () => {
  const navigate = useNavigate();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!fullName.trim() || !email.trim() || password.length < 6) {
      setError('Enter your full name, a valid email, and a password of at least 6 characters.');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full_name: fullName.trim(),
          email: email.trim(),
          password,
        }),
      });

      if (!response.ok) {
        let message = `Registration failed (${response.status})`;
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
        setError(err instanceof Error ? err.message : 'Unable to register account.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-6 py-12">
      <div className="rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-7">
        <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#14532D]">
          New Health Account
        </div>
        <h1 className="mt-1.5 text-xl font-semibold tracking-[-0.01em] text-[#111827]">
          Create your NutriShield profile
        </h1>
        <p className="mt-1 text-sm text-[#4B5563]">
          Set up your biological constraints once and audit every storefront tab in real
          time.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="reg-name" className="block text-xs font-medium text-[#111827]">
              Full Name
            </label>
            <input
              id="reg-name"
              type="text"
              required
              autoComplete="name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Aarav Sharma"
              className="mt-1.5 w-full rounded-md border border-[#E5E7EB] bg-[#FAF9F6] px-3 py-2 text-sm text-[#111827] placeholder-[#9CA3AF] focus:border-[#14532D] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="reg-email" className="block text-xs font-medium text-[#111827]">
              Email Address
            </label>
            <input
              id="reg-email"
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
            <label htmlFor="reg-password" className="block text-xs font-medium text-[#111827]">
              Password
            </label>
            <input
              id="reg-password"
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 6 characters"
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
            {loading ? 'Creating Account...' : 'Create Account'}
          </button>
        </form>

        <p className="mt-5 border-t border-[#E5E7EB] pt-4 text-center text-xs text-[#4B5563]">
          Already registered?{' '}
          <Link to="/login" className="font-semibold text-[#14532D] hover:underline">
            Sign in instead
          </Link>
        </p>
      </div>
    </div>
  );
};
