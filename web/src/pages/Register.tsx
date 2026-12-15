import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { NutriShieldLogo } from '../components/NutriShieldLogo';
import { API_BASE_URL } from '../config/api';
import { syncAuthToExtension } from '../lib/authBridge';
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
        setError(`Unable to reach backend API at ${API_BASE_URL}.`);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to register account.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-6 py-14">
      <div className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-8 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <NutriShieldLogo size="md" subtitle="New Health Account" />
        <h1 className="font-display mt-4 text-2xl font-bold tracking-tight text-[#0F172A]">
          Create your NutriShield profile
        </h1>
        <p className="mt-2 text-[15px] leading-relaxed text-[#475569]">
          Set up your biological constraints once and audit every storefront tab in real
          time.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="reg-name" className="block text-sm font-medium text-[#0F172A]">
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
              className="mt-1.5 w-full rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3.5 py-2.5 text-[15px] text-[#0F172A] placeholder-[#94A3B8] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="reg-email" className="block text-sm font-medium text-[#0F172A]">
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
              className="mt-1.5 w-full rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3.5 py-2.5 text-[15px] text-[#0F172A] placeholder-[#94A3B8] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="reg-password" className="block text-sm font-medium text-[#0F172A]">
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
            {loading ? 'Creating Account...' : 'Create Account'}
          </button>
        </form>

        <p className="mt-6 border-t border-[#E2E0D8] pt-4 text-center text-sm text-[#475569]">
          Already registered?{' '}
          <Link to="/login" className="font-semibold text-[#134E2A] hover:underline">
            Sign in instead
          </Link>
        </p>
      </div>
    </div>
  );
};
