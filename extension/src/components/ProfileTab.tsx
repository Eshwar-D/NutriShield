import React, { useState } from 'react';
import type { HealthProfile, ProfileConditionKey, StoredUser } from '../types';
import {
  API_BASE_URL,
  DERM_CONDITIONS,
  METABOLIC_CONDITIONS,
  PROFILE_PRESETS,
  SCALP_TYPES,
  SKIN_TYPES,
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
    <div className="space-y-3.5">
      {/* Account & Sync Section */}
      <section className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        {token ? (
          <div className="flex items-center justify-between gap-2.5">
            <div className="min-w-0">
              <div className="ns-mono text-[11px] font-semibold uppercase tracking-[0.05em] text-[#15803D]">
                Cloud Profile Linked
              </div>
              <div className="truncate text-[15px] font-semibold text-[#0F172A]">
                {user?.name || user?.email || 'Authenticated User'}
              </div>
              {user?.name && user?.email && (
                <div className="ns-mono truncate text-[13px] text-[#475569]">
                  {user.email}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onSignOut}
              className="shrink-0 rounded-lg border border-[#E2E0D8] bg-[#F2EFE9] px-3 py-1.5 text-[13px] font-semibold text-[#0F172A] transition-colors hover:border-[#FECACA] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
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
                <div className="text-[15px] font-semibold text-[#0F172A]">
                  Sign in to Sync Profile
                </div>
                <div className="text-[13px] text-[#475569]">
                  Optional cloud sync via localhost:8000
                </div>
              </div>
              <svg
                width="16"
                height="16"
                viewBox="0 0 14 14"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className={`text-[#475569] transition-transform ${authExpanded ? 'rotate-180' : ''}`}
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
              <form onSubmit={handleSignIn} className="mt-3 space-y-2.5 border-t border-[#E2E0D8] pt-3">
                <div>
                  <label
                    htmlFor="ns-login-email"
                    className="block text-[13px] font-medium text-[#475569]"
                  >
                    Email
                  </label>
                  <input
                    id="ns-login-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="shopper@example.com"
                    className="mt-1 w-full rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3 py-2 text-[14px] text-[#0F172A] placeholder-[#94A3B8] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="ns-login-password"
                    className="block text-[13px] font-medium text-[#475569]"
                  >
                    Password
                  </label>
                  <input
                    id="ns-login-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="mt-1 w-full rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3 py-2 text-[14px] text-[#0F172A] placeholder-[#94A3B8] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
                  />
                </div>

                {authError && (
                  <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[13px] text-[#B91C1C]">
                    {authError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full rounded-lg bg-[#134E2A] px-3.5 py-2 text-[14px] font-semibold text-[#FFFFFF] transition-colors hover:bg-[#166534] disabled:opacity-60"
                >
                  {authLoading ? 'Signing In...' : 'Sign In'}
                </button>
              </form>
            )}
          </div>
        )}
      </section>

      {/* Skin Type & Scalp Type Selectors */}
      <section className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <h2 className="ns-display text-[15px] font-bold text-[#0F172A]">
          Skin &amp; Scalp Profile
        </h2>
        <div className="mt-2.5 grid grid-cols-2 gap-2.5">
          <div>
            <label
              htmlFor="ns-ext-skin-type"
              className="block text-[11px] font-semibold uppercase tracking-[0.04em] text-[#475569]"
            >
              Skin Type
            </label>
            <select
              id="ns-ext-skin-type"
              value={profile.skin_type || 'Normal'}
              onChange={(e) => onUpdateProfile({ ...profile, skin_type: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-2.5 py-1.5 text-[13px] font-medium text-[#0F172A] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
            >
              {SKIN_TYPES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="ns-ext-scalp-type"
              className="block text-[11px] font-semibold uppercase tracking-[0.04em] text-[#475569]"
            >
              Scalp Type
            </label>
            <select
              id="ns-ext-scalp-type"
              value={profile.scalp_type || 'Normal'}
              onChange={(e) => onUpdateProfile({ ...profile, scalp_type: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-2.5 py-1.5 text-[13px] font-medium text-[#0F172A] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
            >
              {SCALP_TYPES.map((sc) => (
                <option key={sc} value={sc}>
                  {sc}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Quick Profile Presets */}
      <section className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="flex items-center justify-between">
          <h2 className="ns-display text-[15px] font-bold text-[#0F172A]">
            Profile Presets
          </h2>
          <span className="ns-mono text-[11px] font-medium uppercase text-[#475569]">
            Quick Switch
          </span>
        </div>
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          {(PROFILE_PRESETS ?? []).map((preset) => {
            const isActive = profilesMatchPreset(profile, preset.profile);
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleApplyPreset(preset.profile)}
                className={`rounded-lg border px-3 py-2 text-left text-[13px] font-medium transition-colors ${
                  isActive
                    ? 'border-[#134E2A] bg-[#ECFDF5] font-semibold text-[#134E2A]'
                    : 'border-[#E2E0D8] bg-[#F8F7F4] text-[#0F172A] hover:border-[#134E2A]/60'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Metabolic & Dietary Toggles */}
      <section className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <h2 className="ns-display text-[15px] font-bold text-[#0F172A]">
          Metabolic &amp; Dietary ({METABOLIC_CONDITIONS.length})
        </h2>
        <div className="mt-2 divide-y divide-[#E2E0D8]">
          {(METABOLIC_CONDITIONS ?? []).map((cond) => {
            const checked = Boolean(profile[cond.key]);
            return (
              <label
                key={cond.key}
                className="flex cursor-pointer items-center justify-between gap-2.5 py-2.5 first:pt-1 last:pb-0"
              >
                <div className="min-w-0">
                  <div className="text-[14px] font-medium text-[#0F172A]">
                    {cond.label}
                  </div>
                  <div className="truncate text-[12px] text-[#475569]">
                    {cond.hint}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => handleToggleCondition(cond.key)}
                  className="h-4 w-4 shrink-0 cursor-pointer accent-[#134E2A]"
                />
              </label>
            );
          })}
        </div>
      </section>

      {/* Dermatological & Topical Toggles */}
      <section className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <h2 className="ns-display text-[15px] font-bold text-[#0F172A]">
          Dermatological &amp; Topical ({DERM_CONDITIONS.length})
        </h2>
        <div className="mt-2 divide-y divide-[#E2E0D8]">
          {(DERM_CONDITIONS ?? []).map((cond) => {
            const checked = Boolean(profile[cond.key]);
            return (
              <label
                key={cond.key}
                className="flex cursor-pointer items-center justify-between gap-2.5 py-2.5 first:pt-1 last:pb-0"
              >
                <div className="min-w-0">
                  <div className="text-[14px] font-medium text-[#0F172A]">
                    {cond.label}
                  </div>
                  <div className="truncate text-[12px] text-[#475569]">
                    {cond.hint}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => handleToggleCondition(cond.key)}
                  className="h-4 w-4 shrink-0 cursor-pointer accent-[#134E2A]"
                />
              </label>
            );
          })}
        </div>
      </section>

      {/* Custom Avoid Ingredients */}
      <section className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <h2 className="ns-display text-[15px] font-bold text-[#0F172A]">
          Custom Avoid Ingredients
        </h2>
        <form onSubmit={handleAddCustomIngredient} className="mt-2.5 flex gap-2">
          <input
            type="text"
            value={customInput}
            onChange={(e) => setCustomInput(e.target.value)}
            placeholder="e.g. Aspartame, INS 211"
            className="min-w-0 flex-1 rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3 py-2 text-[14px] text-[#0F172A] placeholder-[#94A3B8] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
          />
          <button
            type="submit"
            className="shrink-0 rounded-lg bg-[#134E2A] px-3.5 py-2 text-[13px] font-semibold text-[#FFFFFF] transition-colors hover:bg-[#166534]"
          >
            Add
          </button>
        </form>

        {(profile.custom_avoid_ingredients ?? []).length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {(profile.custom_avoid_ingredients ?? []).map((ingredient) => (
              <span
                key={ingredient}
                className="ns-mono inline-flex items-center gap-1.5 rounded-md border border-[#E2E0D8] bg-[#F2EFE9] px-2.5 py-1 text-[12px] text-[#0F172A]"
              >
                <span>{ingredient}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveCustomIngredient(ingredient)}
                  aria-label={`Remove ${ingredient}`}
                  className="ml-0.5 text-[#475569] hover:text-[#B91C1C]"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        ) : (
          <p className="mt-2.5 text-[13px] text-[#475569]">
            No custom avoided compounds added.
          </p>
        )}
      </section>
    </div>
  );
};
