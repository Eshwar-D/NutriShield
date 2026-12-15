import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_BASE_URL } from '../config/api';
import { getStoredToken, syncAuthToExtension } from '../lib/authBridge';
import type { ConditionKey, ProfileMeResponse, User, UserProfile } from '../types';

const AGE_GROUPS = ['18-25', '26-35', '36-45', '46-60', '60+'];
const DIETARY_PREFERENCES = ['Vegetarian', 'Vegan', 'Eggetarian', 'Non-Vegetarian'];
const SKIN_TYPES = ['Normal', 'Dry', 'Oily', 'Combination', 'Sensitive'];
const SCALP_TYPES = ['Normal', 'Dry & Flaky', 'Oily', 'Sensitive / Dandruff-Prone'];
const SUGAR_LEVELS = [
  { value: 'standard', label: 'Standard (Balance)' },
  { value: 'low_gi', label: 'Low GI (Flag Maltodextrin & HFCS)' },
  { value: 'strict_sugar_free', label: 'Strict Sugar-Free (Flag All Added Sugar)' },
];
const SODIUM_LEVELS = [
  { value: 'standard', label: 'Standard Intake' },
  { value: 'low_sodium', label: 'Low Sodium (Flag Added Salts & MSG)' },
];

interface ConditionMeta {
  key: ConditionKey;
  label: string;
  description: string;
}

const METABOLIC_ITEMS: ConditionMeta[] = [
  {
    key: 'diabetes',
    label: 'Type-2 Diabetes',
    description: 'Flags Maltodextrin (GI: 110), Dextrose, HFCS, and refined sugars.',
  },
  {
    key: 'celiac',
    label: 'Celiac Disease / Gluten-Free',
    description: 'Flags wheat gluten, Maida, barley, and rye proteins.',
  },
  {
    key: 'hypertension',
    label: 'Hypertension',
    description: 'Flags high-sodium salts, MSG, and Sodium Benzoate (INS 211).',
  },
  {
    key: 'nut_allergy',
    label: 'Nut Allergy',
    description: 'Flags peanuts, almonds, cashews, and tree nut derivatives.',
  },
  {
    key: 'lactose_intolerance',
    label: 'Lactose Intolerance',
    description: 'Flags dairy lactose, whey protein, and skimmed milk solids.',
  },
  {
    key: 'soy_allergy',
    label: 'Soy Allergy',
    description: 'Flags soy protein isolate, soya flour, and soy lecithin.',
  },
  {
    key: 'histamine_intolerance',
    label: 'Histamine Intolerance',
    description: 'Flags MSG (INS 621), azo dyes, benzoates, and sulfites.',
  },
  {
    key: 'fructose_malabsorption',
    label: 'Fructose Malabsorption',
    description: 'Flags High-Fructose Corn Syrup (HFCS), honey, and agave.',
  },
  {
    key: 'sulfite_sensitivity',
    label: 'Sulfite Sensitivity',
    description: 'Flags INS 220–228 sulfites and sodium metabisulfite preservatives.',
  },
  {
    key: 'artificial_additive_sensitivity',
    label: 'Artificial Additive Sensitivity',
    description: 'Flags synthetic INS food dyes, artificial flavours, and TBHQ/BHA.',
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
    description: 'Flags harsh detergents, denatured alcohol, and irritating preservatives.',
  },
  {
    key: 'fragrance_allergy',
    label: 'Fragrance / Parfum Allergy',
    description: 'Flags undisclosed Synthetic Parfum, Fragrance, and aroma chemicals.',
  },
  {
    key: 'sulfate_intolerance',
    label: 'Sulfate Intolerance',
    description: 'Flags Sodium Lauryl Sulfate (SLS) and Sodium Laureth Sulfate (SLES).',
  },
  {
    key: 'paraben_sensitivity',
    label: 'Paraben Sensitivity',
    description: 'Flags Methylparaben, Propylparaben, and Butylparaben preservatives.',
  },
  {
    key: 'acne_comedogenic_prone',
    label: 'Acne / Comedogenic-Prone',
    description: 'Flags pore-clogging Mineral Oil, Paraffinum Liquidum, and Petrolatum.',
  },
  {
    key: 'rosacea_sensitivity',
    label: 'Rosacea Sensitivity',
    description: 'Flags flushing triggers like Alcohol Denat, Fragrance, and SLS.',
  },
  {
    key: 'silicone_sensitivity',
    label: 'Silicone Sensitivity',
    description: 'Flags Dimethicone, Dimethiconol, and Cyclopentasiloxane.',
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
              ? `Unable to reach backend API at ${API_BASE_URL}.`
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
          skin_type: profile.skin_type || 'Normal',
          scalp_type: profile.scalp_type || 'Normal',
          sugar_sensitivity: profile.sugar_sensitivity,
          sodium_sensitivity: profile.sodium_sensitivity,
          custom_avoid_ingredients: profile.custom_avoid_ingredients ?? [],
          diabetes: profile.diabetes,
          celiac: profile.celiac,
          hypertension: profile.hypertension,
          nut_allergy: profile.nut_allergy,
          lactose_intolerance: profile.lactose_intolerance,
          soy_allergy: profile.soy_allergy,
          histamine_intolerance: profile.histamine_intolerance,
          fructose_malabsorption: profile.fructose_malabsorption,
          sulfite_sensitivity: profile.sulfite_sensitivity,
          artificial_additive_sensitivity: profile.artificial_additive_sensitivity,
          eczema: profile.eczema,
          psoriasis: profile.psoriasis,
          fragrance_allergy: profile.fragrance_allergy,
          sulfate_intolerance: profile.sulfate_intolerance,
          paraben_sensitivity: profile.paraben_sensitivity,
          acne_comedogenic_prone: profile.acne_comedogenic_prone,
          rosacea_sensitivity: profile.rosacea_sensitivity,
          silicone_sensitivity: profile.silicone_sensitivity,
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
          ? `Unable to reach backend API at ${API_BASE_URL}.`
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
        <div className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-6 text-[15px] text-[#475569]">
          Loading your NutriShield health profile...
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-6 py-10 space-y-6">
      {/* Profile Header & Save Action */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-7 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div>
          <div className="font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#134E2A]">
            Persistent Health &amp; Vulnerability Engine (18 Clinical Rules)
          </div>
          <h1 className="font-display mt-1.5 text-[26px] font-bold tracking-tight text-[#0F172A]">
            {user?.full_name || 'Health Profile'}
          </h1>
          <p className="font-mono mt-0.5 text-sm text-[#475569]">{user?.email}</p>
        </div>

        <button
          type="button"
          onClick={() => void handleSaveProfile()}
          disabled={saving || !profile}
          className="rounded-lg bg-[#134E2A] px-6 py-3 text-[15px] font-semibold text-[#FFFFFF] transition-colors hover:bg-[#166534] disabled:opacity-60"
        >
          {saving ? 'Saving...' : 'Save Health Profile'}
        </button>
      </section>

      {savedBanner && (
        <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3.5 text-[15px] font-semibold text-[#15803D]">
          Profile Saved &amp; Synced to Extension
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3.5 text-[15px] font-medium text-[#B91C1C]">
          {error}
        </div>
      )}

      {profile && (
        <>
          {/* Demographics, Dietary, Sugar & Sodium Preferences */}
          <section className="grid gap-5 rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:grid-cols-2">
            <div>
              <label
                htmlFor="profile-age-group"
                className="block text-[13px] font-semibold uppercase tracking-[0.04em] text-[#475569]"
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
                className="mt-2 w-full rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3.5 py-2.5 text-[15px] text-[#0F172A] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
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
                className="block text-[13px] font-semibold uppercase tracking-[0.04em] text-[#475569]"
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
                className="mt-2 w-full rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3.5 py-2.5 text-[15px] text-[#0F172A] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
              >
                {DIETARY_PREFERENCES.map((pref) => (
                  <option key={pref} value={pref}>
                    {pref}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="profile-skin-type"
                className="block text-[13px] font-semibold uppercase tracking-[0.04em] text-[#475569]"
              >
                Skin Type
              </label>
              <select
                id="profile-skin-type"
                value={profile.skin_type || 'Normal'}
                onChange={(e) => {
                  setSavedBanner(false);
                  setProfile({ ...profile, skin_type: e.target.value });
                }}
                className="mt-2 w-full rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3.5 py-2.5 text-[15px] text-[#0F172A] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
              >
                {SKIN_TYPES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-[#475569]">
                Dry/Sensitive flags barrier-stripping sulfates &amp; alcohol; Oily/Combination flags
                comedogenic occlusives.
              </p>
            </div>

            <div>
              <label
                htmlFor="profile-scalp-type"
                className="block text-[13px] font-semibold uppercase tracking-[0.04em] text-[#475569]"
              >
                Scalp Type
              </label>
              <select
                id="profile-scalp-type"
                value={profile.scalp_type || 'Normal'}
                onChange={(e) => {
                  setSavedBanner(false);
                  setProfile({ ...profile, scalp_type: e.target.value });
                }}
                className="mt-2 w-full rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3.5 py-2.5 text-[15px] text-[#0F172A] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
              >
                {SCALP_TYPES.map((sc) => (
                  <option key={sc} value={sc}>
                    {sc}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-[#475569]">
                Dry/Sensitive flags SLS &amp; parfum; Oily/Dandruff-Prone flags heavy buildup
                silicones.
              </p>
            </div>

            <div>
              <label
                htmlFor="profile-sugar-sensitivity"
                className="block text-[13px] font-semibold uppercase tracking-[0.04em] text-[#475569]"
              >
                Sugar &amp; Glycemic Sensitivity
              </label>
              <select
                id="profile-sugar-sensitivity"
                value={profile.sugar_sensitivity || 'standard'}
                onChange={(e) => {
                  setSavedBanner(false);
                  setProfile({ ...profile, sugar_sensitivity: e.target.value });
                }}
                className="mt-2 w-full rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3.5 py-2.5 text-[15px] text-[#0F172A] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
              >
                {SUGAR_LEVELS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="profile-sodium-sensitivity"
                className="block text-[13px] font-semibold uppercase tracking-[0.04em] text-[#475569]"
              >
                Sodium Sensitivity
              </label>
              <select
                id="profile-sodium-sensitivity"
                value={profile.sodium_sensitivity || 'standard'}
                onChange={(e) => {
                  setSavedBanner(false);
                  setProfile({ ...profile, sodium_sensitivity: e.target.value });
                }}
                className="mt-2 w-full rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3.5 py-2.5 text-[15px] text-[#0F172A] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
              >
                {SODIUM_LEVELS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </section>

          {/* Metabolic, Ingested & Allergen Conditions (10 booleans) */}
          <section className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-[22px] font-bold text-[#0F172A]">
                Metabolic, Ingested &amp; Allergen Conditions
              </h2>
              <span className="font-mono text-[13px] font-medium text-[#475569]">10 Rules</span>
            </div>
            <p className="mt-1.5 text-[15px] text-[#475569]">
              Ingested compounds triggering deterministic glycemic, gluten, sodium, allergen,
              and food-additive flags.
            </p>

            <div className="mt-5 grid gap-3.5 sm:grid-cols-2">
              {METABOLIC_ITEMS.map((item) => {
                const active = Boolean(profile[item.key]);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleToggleCondition(item.key)}
                    aria-pressed={active}
                    className={`flex items-start justify-between gap-3 rounded-xl border p-4 text-left transition-colors ${
                      active
                        ? 'border-[#134E2A] bg-[#ECFDF5]'
                        : 'border-[#E2E0D8] bg-[#F8F7F4] hover:border-[#134E2A]/60'
                    }`}
                  >
                    <div>
                      <div className="text-[16px] font-semibold text-[#0F172A]">
                        {item.label}
                      </div>
                      <div className="mt-1 text-sm leading-relaxed text-[#475569]">
                        {item.description}
                      </div>
                    </div>
                    <span
                      className={`font-mono shrink-0 rounded-md border px-2.5 py-0.5 text-xs font-semibold uppercase ${
                        active
                          ? 'border-[#134E2A] bg-[#134E2A] text-[#FFFFFF]'
                          : 'border-[#E2E0D8] bg-[#FFFFFF] text-[#475569]'
                      }`}
                    >
                      {active ? 'Active' : 'Off'}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Dermatological & Cosmetic Sensitivities (8 booleans) */}
          <section className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-[22px] font-bold text-[#0F172A]">
                Dermatological &amp; Cosmetic Sensitivities
              </h2>
              <span className="font-mono text-[13px] font-medium text-[#475569]">8 Rules</span>
            </div>
            <p className="mt-1.5 text-[15px] text-[#475569]">
              Topical surfactants, fragrances, comedogenic oils, silicones, and preservatives
              checked across personal care products.
            </p>

            <div className="mt-5 grid gap-3.5 sm:grid-cols-2">
              {DERMATOLOGICAL_ITEMS.map((item) => {
                const active = Boolean(profile[item.key]);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleToggleCondition(item.key)}
                    aria-pressed={active}
                    className={`flex items-start justify-between gap-3 rounded-xl border p-4 text-left transition-colors ${
                      active
                        ? 'border-[#134E2A] bg-[#ECFDF5]'
                        : 'border-[#E2E0D8] bg-[#F8F7F4] hover:border-[#134E2A]/60'
                    }`}
                  >
                    <div>
                      <div className="text-[16px] font-semibold text-[#0F172A]">
                        {item.label}
                      </div>
                      <div className="mt-1 text-sm leading-relaxed text-[#475569]">
                        {item.description}
                      </div>
                    </div>
                    <span
                      className={`font-mono shrink-0 rounded-md border px-2.5 py-0.5 text-xs font-semibold uppercase ${
                        active
                          ? 'border-[#134E2A] bg-[#134E2A] text-[#FFFFFF]'
                          : 'border-[#E2E0D8] bg-[#FFFFFF] text-[#475569]'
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
          <section className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <h2 className="font-display text-[22px] font-bold text-[#0F172A]">
              Custom Avoided Ingredients / INS Codes
            </h2>
            <p className="mt-1.5 text-[15px] text-[#475569]">
              Add specific chemical aliases or FSSAI INS/E-numbers (e.g.,{' '}
              <span className="font-mono text-[#0F172A]">INS 211</span>,{' '}
              <span className="font-mono text-[#0F172A]">Aspartame</span>,{' '}
              <span className="font-mono text-[#0F172A]">E102</span>).
            </p>

            <form onSubmit={handleAddCustomIngredient} className="mt-4 flex gap-2.5">
              <input
                type="text"
                value={customInput}
                onChange={(e) => setCustomInput(e.target.value)}
                placeholder="Type ingredient or INS code and press Add"
                className="min-w-0 flex-1 rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3.5 py-2.5 text-[15px] text-[#0F172A] placeholder-[#94A3B8] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
              />
              <button
                type="submit"
                className="shrink-0 rounded-lg bg-[#134E2A] px-5 py-2.5 text-[15px] font-semibold text-[#FFFFFF] transition-colors hover:bg-[#166534]"
              >
                Add
              </button>
            </form>

            {(profile.custom_avoid_ingredients ?? []).length > 0 ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {(profile.custom_avoid_ingredients ?? []).map((ingredient) => (
                  <span
                    key={ingredient}
                    className="font-mono inline-flex items-center gap-2 rounded-md border border-[#E2E0D8] bg-[#F2EFE9] px-3 py-1 text-[13px] font-medium text-[#0F172A]"
                  >
                    <span>{ingredient}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveCustomIngredient(ingredient)}
                      aria-label={`Remove ${ingredient}`}
                      className="text-[#475569] hover:text-[#B91C1C]"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-sm text-[#475569]">
                No custom avoided ingredients added yet.
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
};
