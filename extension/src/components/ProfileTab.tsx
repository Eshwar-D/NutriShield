import React, { useState } from 'react';
import type { HealthProfile, ProfileConditionKey, StoredUser } from '../types';
import {
  API_BASE_URL,
  DERM_CONDITIONS,
  METABOLIC_CONDITIONS,
  PROFILE_PRESETS,
  decodeJwtUser,
  extractUserFromPayload,
  fetchCloudProfile,
  profilesMatchPreset,
} from '../utils/profileStorage';

interface ProfileTabProps {
  token: string | null;
  user: StoredUser | null;
  profile: HealthProfile;
  onUpdateProfile: (next: HealthProfile) => void;
  onAuthSuccess: (token: string, profile: HealthProfile, user: StoredUser | null) => void;
  onSignOut: () => void;
}

export const ProfileTab: React.FC<ProfileTabProps> = ({
  token,
  user,
  profile,
  onUpdateProfile,
  onAuthSuccess,
  onSignOut,
}) => {
  const [authExpanded, setAuthExpanded] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [customInput, setCustomInput] = useState('');

  const handleToggleCondition = (key: ProfileConditionKey) => {
    onUpdateProfile({
      ...profile,
      [key]: !profile[key],
    });
  };

  const handleApplyPreset = (presetProfile: HealthProfile) => {
    onUpdateProfile({
      ...presetProfile,
      custom_avoid_ingredients: [...(presetProfile.custom_avoid_ingredients ?? [])],
    });
  };

  const handleAddCustomIngredient = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = customInput.trim();
    if (!trimmed) return;

    const existing = profile.custom_avoid_ingredients ?? [];
    const alreadyExists = existing.some((item) => item.toLowerCase() === trimmed.toLowerCase());
    if (alreadyExists) {
      setCustomInput('');
      return;
    }

    onUpdateProfile({
      ...profile,
      custom_avoid_ingredients: [...existing, trimmed],
    });
    setCustomInput('');
  };

  const handleRemoveCustomIngredient = (ingredient: string) => {
    const existing = profile.custom_avoid_ingredients ?? [];
    onUpdateProfile({
      ...profile,
      custom_avoid_ingredients: existing.filter((item) => item !== ingredient),
    });
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setAuthError('Enter both email and password.');
      return;
    }

    setAuthLoading(true);
    try {
      const loginRes = await fetch(`${API_BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: trimmedEmail,
          password,
        }),
      });

      if (!loginRes.ok) {
        let detail = `Sign in failed (${loginRes.status})`;
        try {
          const errBody = (await loginRes.json()) as { detail?: string; message?: string };
          if (typeof errBody.detail === 'string') detail = errBody.detail;
          else if (typeof errBody.message === 'string') detail = errBody.message;
        } catch {
          // Use default HTTP status message
        }
        throw new Error(detail);
      }

      const loginData = (await loginRes.json()) as Record<string, unknown>;
      const accessToken =
        typeof loginData.access_token === 'string'
          ? loginData.access_token
          : typeof loginData.token === 'string'
            ? loginData.token
            : typeof loginData.jwt === 'string'
              ? loginData.jwt
              : null;

      if (!accessToken) {
        throw new Error('Authentication response did not include an access token.');
      }

      const loginUser = extractUserFromPayload(loginData) ?? decodeJwtUser(accessToken) ?? { email: trimmedEmail };

      try {
        const synced = await fetchCloudProfile(accessToken);
        onAuthSuccess(accessToken, synced.profile, synced.user ?? loginUser);
      } catch {
        onAuthSuccess(accessToken, profile, loginUser);
      }

      setPassword('');
      setAuthExpanded(false);
    } catch (err: unknown) {
      if (err instanceof TypeError) {
        setAuthError('Cannot reach http://localhost:8000. Standalone local mode remains active.');
      } else {
        setAuthError(err instanceof Error ? err.message : 'Unable to sign in.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Account & Sync Section */}
      <section className="rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-3.5">
        {token ? (
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="ns-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-[#14532D]">
                Cloud Profile Linked
              </div>
              <div className="truncate text-[12px] font-semibold text-[#111827]">
                {user?.name || user?.email || 'Authenticated User'}
              </div>
              {user?.name && user?.email && (
                <div className="ns-mono truncate text-[11px] text-[#4B5563]">
                  {user.email}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onSignOut}
              className="shrink-0 rounded border border-[#E5E7EB] bg-[#FAF9F6] px-2.5 py-1.5 text-[11px] font-semibold text-[#111827] transition-colors hover:border-[#B91C1C] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
            >
              Sign Out
            </button>
          </div>
        ) : (
          <div>
            <button
              type="button"
              onClick={() => setAuthExpanded((prev) => !prev)}
              aria-expanded={authExpanded}
              className="flex w-full items-center justify-between text-left"
            >
              <div>
                <div className="text-[12px] font-semibold text-[#111827]">
                  Sign in to Sync Profile
                </div>
                <div className="text-[11px] text-[#4B5563]">
                  Optional cloud sync via localhost:8000
                </div>
              </div>
              <svg
                width="14"
                height="14"
                viewBox="0 0 14 14"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className={`text-[#4B5563] transition-transform ${authExpanded ? 'rotate-180' : ''}`}
                aria-hidden="true"
              >
                <path
                  d="M3.5 5.25L7 8.75L10.5 5.25"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>

            {authExpanded && (
              <form onSubmit={handleSignIn} className="mt-3 space-y-2 border-t border-[#E5E7EB] pt-3">
                <div>
                  <label
                    htmlFor="ns-login-email"
                    className="block text-[11px] font-medium text-[#4B5563]"
                  >
                    Email
                  </label>
                  <input
                    id="ns-login-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="shopper@example.com"
                    className="mt-1 w-full rounded border border-[#E5E7EB] bg-[#FAF9F6] px-2.5 py-1.5 text-[12px] text-[#111827] placeholder-[#9CA3AF] focus:border-[#14532D] focus:bg-[#FFFFFF] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="ns-login-password"
                    className="block text-[11px] font-medium text-[#4B5563]"
                  >
                    Password
                  </label>
                  <input
                    id="ns-login-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="mt-1 w-full rounded border border-[#E5E7EB] bg-[#FAF9F6] px-2.5 py-1.5 text-[12px] text-[#111827] placeholder-[#9CA3AF] focus:border-[#14532D] focus:bg-[#FFFFFF] focus:outline-none"
                  />
                </div>

                {authError && (
                  <div className="rounded border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-1.5 text-[11px] text-[#B91C1C]">
                    {authError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full rounded bg-[#14532D] px-3 py-1.5 text-[12px] font-semibold text-[#FFFFFF] transition-colors hover:bg-[#166534] disabled:opacity-60"
                >
                  {authLoading ? 'Signing In...' : 'Sign In'}
                </button>
              </form>
            )}
          </div>
        )}
      </section>

      {/* One-Click Demo Presets */}
      <section className="rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-3.5">
        <div className="flex items-center justify-between">
          <h2 className="text-[12px] font-semibold text-[#111827]">
            One-Click Demo Presets
          </h2>
          <span className="ns-mono text-[10px] font-medium uppercase text-[#4B5563]">
            Quick Switch
          </span>
        </div>
        <div className="mt-2.5 grid grid-cols-2 gap-1.5">
          {(PROFILE_PRESETS ?? []).map((preset) => {
            const isActive = profilesMatchPreset(profile, preset.profile);
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleApplyPreset(preset.profile)}
                className={`rounded border px-2.5 py-1.5 text-left text-[11px] font-medium transition-colors ${
                  isActive
                    ? 'border-[#14532D] bg-[#F0FDF4] font-semibold text-[#14532D]'
                    : 'border-[#E5E7EB] bg-[#FAF9F6] text-[#111827] hover:border-[#14532D]/50'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Metabolic & Dietary Toggles */}
      <section className="rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-3.5">
        <h2 className="text-[12px] font-semibold text-[#111827]">
          Metabolic &amp; Dietary
        </h2>
        <div className="mt-2 divide-y divide-[#E5E7EB]">
          {(METABOLIC_CONDITIONS ?? []).map((cond) => {
            const checked = Boolean(profile[cond.key]);
            return (
              <label
                key={cond.key}
                className="flex cursor-pointer items-center justify-between gap-2 py-2 first:pt-1 last:pb-0"
              >
                <div className="min-w-0">
                  <div className="text-[12px] font-medium text-[#111827]">
                    {cond.label}
                  </div>
                  <div className="truncate text-[10px] text-[#4B5563]">
                    {cond.hint}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => handleToggleCondition(cond.key)}
                  className="h-4 w-4 shrink-0 cursor-pointer accent-[#14532D]"
                />
              </label>
            );
          })}
        </div>
      </section>

      {/* Dermatological & Topical Toggles */}
      <section className="rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-3.5">
        <h2 className="text-[12px] font-semibold text-[#111827]">
          Dermatological &amp; Topical
        </h2>
        <div className="mt-2 divide-y divide-[#E5E7EB]">
          {(DERM_CONDITIONS ?? []).map((cond) => {
            const checked = Boolean(profile[cond.key]);
            return (
              <label
                key={cond.key}
                className="flex cursor-pointer items-center justify-between gap-2 py-2 first:pt-1 last:pb-0"
              >
                <div className="min-w-0">
                  <div className="text-[12px] font-medium text-[#111827]">
                    {cond.label}
                  </div>
                  <div className="truncate text-[10px] text-[#4B5563]">
                    {cond.hint}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => handleToggleCondition(cond.key)}
                  className="h-4 w-4 shrink-0 cursor-pointer accent-[#14532D]"
                />
              </label>
            );
          })}
        </div>
      </section>

      {/* Custom Avoid Ingredients */}
      <section className="rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-3.5">
        <h2 className="text-[12px] font-semibold text-[#111827]">
          Custom Avoid Ingredients
        </h2>
        <form onSubmit={handleAddCustomIngredient} className="mt-2 flex gap-1.5">
          <input
            type="text"
            value={customInput}
            onChange={(e) => setCustomInput(e.target.value)}
            placeholder="e.g. Aspartame, INS 211"
            className="min-w-0 flex-1 rounded border border-[#E5E7EB] bg-[#FAF9F6] px-2.5 py-1.5 text-[12px] text-[#111827] placeholder-[#9CA3AF] focus:border-[#14532D] focus:bg-[#FFFFFF] focus:outline-none"
          />
          <button
            type="submit"
            className="shrink-0 rounded bg-[#14532D] px-3 py-1.5 text-[11px] font-semibold text-[#FFFFFF] transition-colors hover:bg-[#166534]"
          >
            Add
          </button>
        </form>

        {(profile.custom_avoid_ingredients ?? []).length > 0 ? (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {(profile.custom_avoid_ingredients ?? []).map((ingredient) => (
              <span
                key={ingredient}
                className="ns-mono inline-flex items-center gap-1 rounded border border-[#E5E7EB] bg-[#FAF9F6] px-2 py-0.5 text-[11px] text-[#111827]"
              >
                <span>{ingredient}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveCustomIngredient(ingredient)}
                  aria-label={`Remove ${ingredient}`}
                  className="ml-0.5 text-[#4B5563] hover:text-[#B91C1C]"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-[11px] text-[#4B5563]">
            No custom avoided compounds added.
          </p>
        )}
      </section>
    </div>
  );
};
