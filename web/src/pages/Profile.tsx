import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_BASE_URL, getStoredToken, syncAuthToExtension } from '../lib/authBridge';
import type { ConditionKey, ProfileMeResponse, User, UserProfile } from '../types';

const AGE_GROUPS = ['18-25', '26-35', '36-45', '46-60', '60+'];
const DIETARY_PREFERENCES = ['Vegetarian', 'Vegan', 'Non-Vegetarian', 'Eggetarian'];

interface ConditionMeta {
  key: ConditionKey;
  label: string;
  description: string;
}

const METABOLIC_ITEMS: ConditionMeta[] = [
  {
    key: 'diabetes',
    label: 'Type-2 Diabetes',
    description: 'Flags Maltodextrin (GI: 110), Dextrose, HFCS, and Invert Syrup.',
  },
  {
    key: 'celiac',
    label: 'Celiac Disease',
    description: 'Flags gluten, wheat flour, barley, and rye proteins.',
  },
  {
    key: 'hypertension',
    label: 'Hypertension',
    description: 'Flags high-sodium additives including Sodium Benzoate (INS 211).',
  },
  {
    key: 'nut_allergy',
    label: 'Nut Allergy',
    description: 'Flags peanuts, almonds, cashews, and tree nut derivatives.',
  },
  {
    key: 'lactose_intolerance',
    label: 'Lactose Intolerance',
    description: 'Flags dairy lactose, whey protein, and milk solids.',
  },
];

const DERMATOLOGICAL_ITEMS: ConditionMeta[] = [
  {
    key: 'eczema',
    label: 'Atopic Eczema',
    description: 'Flags barrier-stripping surfactants (SLS/SLES) and synthetic dyes.',
  },
  {
    key: 'psoriasis',
    label: 'Psoriasis',
    description: 'Flags harsh detergents, synthetic fragrances, and irritating preservatives.',
  },
  {
    key: 'fragrance_allergy',
    label: 'Fragrance / Parfum Allergy',
    description: 'Flags undisclosed Synthetic Parfum, Fragrance, and essential oils.',
  },
  {
    key: 'sulfate_intolerance',
    label: 'Sulfate Intolerance',
    description: 'Flags Sodium Lauryl Sulfate (SLS) and Sodium Laureth Sulfate (SLES).',
  },
];

export const Profile: React.FC = () => {
  const navigate = useNavigate();
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [customInput, setCustomInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState(false);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      navigate('/login');
      return;
    }

    let cancelled = false;

    const loadProfile = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`${API_BASE_URL}/api/profile/me`, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (res.status === 401) {
          syncAuthToExtension(null);
          if (!cancelled) navigate('/login');
          return;
        }

        if (!res.ok) {
          throw new Error(`Failed to fetch profile (${res.status})`);
        }

        const data = (await res.json()) as ProfileMeResponse;
        if (!cancelled) {
          setUser(data.user);
          setProfile(data.profile);
          syncAuthToExtension(token, data.user, data.profile);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(
            err instanceof TypeError
              ? 'Unable to reach backend API at http://localhost:8000.'
              : err instanceof Error
                ? err.message
                : 'Unable to load profile.',
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadProfile();

    return () => {
      cancelled = true;
    };
  }, [navigate]);

  const handleToggleCondition = (key: ConditionKey) => {
    setSavedBanner(false);
    setProfile((prev) => (prev ? { ...prev, [key]: !prev[key] } : prev));
  };

  const handleAddCustomIngredient = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = customInput.trim();
    if (!trimmed || !profile) return;

    const existing = profile.custom_avoid_ingredients ?? [];
    if (existing.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
      setCustomInput('');
      return;
    }

    setSavedBanner(false);
    setProfile({
      ...profile,
      custom_avoid_ingredients: [...existing, trimmed],
    });
    setCustomInput('');
  };

  const handleRemoveCustomIngredient = (ingredient: string) => {
    if (!profile) return;
    setSavedBanner(false);
    setProfile({
      ...profile,
      custom_avoid_ingredients: (profile.custom_avoid_ingredients ?? []).filter(
        (item) => item !== ingredient,
      ),
    });
  };

  const handleSaveProfile = async () => {
    if (!profile) return;
    const token = getStoredToken();
    if (!token) {
      navigate('/login');
      return;
    }

    setSaving(true);
    setError(null);
    setSavedBanner(false);

    try {
      const res = await fetch(`${API_BASE_URL}/api/profile/me`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          age_group: profile.age_group,
          dietary_preference: profile.dietary_preference,
          custom_avoid_ingredients: profile.custom_avoid_ingredients ?? [],
          diabetes: profile.diabetes,
          celiac: profile.celiac,
          hypertension: profile.hypertension,
          nut_allergy: profile.nut_allergy,
          lactose_intolerance: profile.lactose_intolerance,
          eczema: profile.eczema,
          psoriasis: profile.psoriasis,
          fragrance_allergy: profile.fragrance_allergy,
          sulfate_intolerance: profile.sulfate_intolerance,
        }),
      });

      if (res.status === 401) {
        syncAuthToExtension(null);
        navigate('/login');
        return;
      }

      if (!res.ok) {
        throw new Error(`Unable to save profile (${res.status})`);
      }

      const data = (await res.json()) as ProfileMeResponse;
      setUser(data.user);
      setProfile(data.profile);
      syncAuthToExtension(token, data.user, data.profile);
      setSavedBanner(true);
    } catch (err: unknown) {
      setError(
        err instanceof TypeError
          ? 'Unable to reach backend API at http://localhost:8000.'
          : err instanceof Error
            ? err.message
            : 'Unable to save health profile.',
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-6 py-10">
        <div className="rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-6 text-sm text-[#4B5563]">
          Loading your NutriShield health profile...
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-6 py-8 space-y-6">
      {/* Profile Header & User Info */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-6">
        <div>
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#14532D]">
            Persistent Health &amp; Vulnerability Engine
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-[-0.015em] text-[#111827]">
            {user?.full_name || 'Health Profile'}
          </h1>
          <p className="font-mono mt-0.5 text-xs text-[#4B5563]">{user?.email}</p>
        </div>

        <button
          type="button"
          onClick={() => void handleSaveProfile()}
          disabled={saving || !profile}
          className="rounded-md bg-[#14532D] px-5 py-2.5 text-sm font-semibold text-[#FFFFFF] transition-colors hover:bg-[#166534] disabled:opacity-60"
        >
          {saving ? 'Saving...' : 'Save Health Profile'}
        </button>
      </section>

      {savedBanner && (
        <div className="rounded-lg border border-[#14532D]/25 bg-[#F0FDF4] px-4 py-3 text-sm font-semibold text-[#14532D]">
          Profile Saved &amp; Synced to Extension
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm font-medium text-[#B91C1C]">
          {error}
        </div>
      )}

      {profile && (
        <>
          {/* Demographics & Dietary Preference */}
          <section className="grid gap-4 rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-6 sm:grid-cols-2">
            <div>
              <label
                htmlFor="profile-age-group"
                className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#4B5563]"
              >
                Age Group
              </label>
              <select
                id="profile-age-group"
                value={profile.age_group}
                onChange={(e) => {
                  setSavedBanner(false);
                  setProfile({ ...profile, age_group: e.target.value });
                }}
                className="mt-2 w-full rounded-md border border-[#E5E7EB] bg-[#FAF9F6] px-3 py-2 text-sm text-[#111827] focus:border-[#14532D] focus:bg-[#FFFFFF] focus:outline-none"
              >
                {AGE_GROUPS.map((group) => (
                  <option key={group} value={group}>
                    {group}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="profile-dietary-pref"
                className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#4B5563]"
              >
                Dietary Preference
              </label>
              <select
                id="profile-dietary-pref"
                value={profile.dietary_preference}
                onChange={(e) => {
                  setSavedBanner(false);
                  setProfile({ ...profile, dietary_preference: e.target.value });
                }}
                className="mt-2 w-full rounded-md border border-[#E5E7EB] bg-[#FAF9F6] px-3 py-2 text-sm text-[#111827] focus:border-[#14532D] focus:bg-[#FFFFFF] focus:outline-none"
              >
                {DIETARY_PREFERENCES.map((pref) => (
                  <option key={pref} value={pref}>
                    {pref}
                  </option>
                ))}
              </select>
            </div>
          </section>

          {/* Metabolic & Dietary Conditions */}
          <section className="rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-6">
            <h2 className="text-base font-semibold text-[#111827]">
              Metabolic &amp; Dietary Conditions
            </h2>
            <p className="mt-1 text-xs text-[#4B5563]">
              Ingested compounds triggering deterministic blood-sugar, gluten, sodium, or
              allergen flags.
            </p>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {METABOLIC_ITEMS.map((item) => {
                const active = Boolean(profile[item.key]);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleToggleCondition(item.key)}
                    aria-pressed={active}
                    className={`flex items-start justify-between gap-3 rounded-md border p-4 text-left transition-colors ${
                      active
                        ? 'border-[#14532D] bg-[#F0FDF4]'
                        : 'border-[#E5E7EB] bg-[#FAF9F6] hover:border-[#14532D]/50'
                    }`}
                  >
                    <div>
                      <div className="text-sm font-semibold text-[#111827]">
                        {item.label}
                      </div>
                      <div className="mt-1 text-xs leading-relaxed text-[#4B5563]">
                        {item.description}
                      </div>
                    </div>
                    <span
                      className={`font-mono shrink-0 rounded border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        active
                          ? 'border-[#14532D] bg-[#14532D] text-[#FFFFFF]'
                          : 'border-[#E5E7EB] bg-[#FFFFFF] text-[#4B5563]'
                      }`}
                    >
                      {active ? 'Active' : 'Off'}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Dermatological & Topical Sensitivities */}
          <section className="rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-6">
            <h2 className="text-base font-semibold text-[#111827]">
              Dermatological &amp; Topical Sensitivities
            </h2>
            <p className="mt-1 text-xs text-[#4B5563]">
              Topical surfactants, fragrances, and preservatives checked across personal care
              products.
            </p>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {DERMATOLOGICAL_ITEMS.map((item) => {
                const active = Boolean(profile[item.key]);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleToggleCondition(item.key)}
                    aria-pressed={active}
                    className={`flex items-start justify-between gap-3 rounded-md border p-4 text-left transition-colors ${
                      active
                        ? 'border-[#14532D] bg-[#F0FDF4]'
                        : 'border-[#E5E7EB] bg-[#FAF9F6] hover:border-[#14532D]/50'
                    }`}
                  >
                    <div>
                      <div className="text-sm font-semibold text-[#111827]">
                        {item.label}
                      </div>
                      <div className="mt-1 text-xs leading-relaxed text-[#4B5563]">
                        {item.description}
                      </div>
                    </div>
                    <span
                      className={`font-mono shrink-0 rounded border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        active
                          ? 'border-[#14532D] bg-[#14532D] text-[#FFFFFF]'
                          : 'border-[#E5E7EB] bg-[#FFFFFF] text-[#4B5563]'
                      }`}
                    >
                      {active ? 'Active' : 'Off'}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Custom Avoided Ingredients / INS Codes */}
          <section className="rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-6">
            <h2 className="text-base font-semibold text-[#111827]">
              Custom Avoided Ingredients / INS Codes
            </h2>
            <p className="mt-1 text-xs text-[#4B5563]">
              Add specific chemical aliases or FSSAI INS/E-numbers (e.g.,{' '}
              <span className="font-mono text-[#111827]">INS 211</span>,{' '}
              <span className="font-mono text-[#111827]">Aspartame</span>,{' '}
              <span className="font-mono text-[#111827]">E102</span>).
            </p>

            <form onSubmit={handleAddCustomIngredient} className="mt-4 flex gap-2">
              <input
                type="text"
                value={customInput}
                onChange={(e) => setCustomInput(e.target.value)}
                placeholder="Type ingredient or INS code and press Add"
                className="min-w-0 flex-1 rounded-md border border-[#E5E7EB] bg-[#FAF9F6] px-3 py-2 text-sm text-[#111827] placeholder-[#9CA3AF] focus:border-[#14532D] focus:bg-[#FFFFFF] focus:outline-none"
              />
              <button
                type="submit"
                className="shrink-0 rounded-md bg-[#14532D] px-4 py-2 text-sm font-semibold text-[#FFFFFF] transition-colors hover:bg-[#166534]"
              >
                Add
              </button>
            </form>

            {(profile.custom_avoid_ingredients ?? []).length > 0 ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {(profile.custom_avoid_ingredients ?? []).map((ingredient) => (
                  <span
                    key={ingredient}
                    className="font-mono inline-flex items-center gap-1.5 rounded border border-[#E5E7EB] bg-[#FAF9F6] px-2.5 py-1 text-xs font-medium text-[#111827]"
                  >
                    <span>{ingredient}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveCustomIngredient(ingredient)}
                      aria-label={`Remove ${ingredient}`}
                      className="text-[#4B5563] hover:text-[#B91C1C]"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-xs text-[#4B5563]">
                No custom avoided ingredients added yet.
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
};
