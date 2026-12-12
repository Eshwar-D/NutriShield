import type { HealthProfile, ProfileConditionKey, StoredUser } from '../types';

export const API_BASE_URL = 'http://localhost:8000';
export const STORE_URL = 'http://localhost:5173/store';

export const STORAGE_KEYS = {
  TOKEN: 'nutrishield_token',
  PROFILE: 'nutrishield_profile',
  USER: 'nutrishield_user',
} as const;

export const DEFAULT_HEALTH_PROFILE: HealthProfile = {
  diabetes: false,
  celiac: false,
  hypertension: false,
  nut_allergy: false,
  lactose_intolerance: false,
  eczema: false,
  psoriasis: false,
  fragrance_allergy: false,
  sulfate_intolerance: false,
  custom_avoid_ingredients: [],
};

export interface ConditionOption {
  key: ProfileConditionKey;
  label: string;
  hint: string;
}

export const METABOLIC_CONDITIONS: ConditionOption[] = [
  { key: 'diabetes', label: 'Type-2 Diabetes', hint: 'High-GI sweeteners (Maltodextrin, HFCS)' },
  { key: 'celiac', label: 'Celiac Disease', hint: 'Gluten, wheat, barley & rye proteins' },
  { key: 'hypertension', label: 'Hypertension', hint: 'Excess sodium & benzoate salts' },
  { key: 'nut_allergy', label: 'Nut Allergy', hint: 'Peanuts & tree nut derivatives' },
  { key: 'lactose_intolerance', label: 'Lactose Intolerance', hint: 'Dairy solids, whey & lactose' },
];

export const DERM_CONDITIONS: ConditionOption[] = [
  { key: 'eczema', label: 'Atopic Eczema', hint: 'Harsh surfactants & barrier irritants' },
  { key: 'psoriasis', label: 'Psoriasis', hint: 'Sulfates, synthetic dyes & fragrances' },
  { key: 'fragrance_allergy', label: 'Fragrance Allergy', hint: 'Synthetic parfum & essential oils' },
  { key: 'sulfate_intolerance', label: 'Sulfate Intolerance', hint: 'SLS, SLES & anionic cleansers' },
];

export interface ProfilePreset {
  id: string;
  label: string;
  profile: HealthProfile;
}

export const PROFILE_PRESETS: ProfilePreset[] = [
  {
    id: 'healthy',
    label: 'Healthy Baseline',
    profile: { ...DEFAULT_HEALTH_PROFILE },
  },
  {
    id: 'diabetic',
    label: 'Type-2 Diabetic',
    profile: {
      ...DEFAULT_HEALTH_PROFILE,
      diabetes: true,
    },
  },
  {
    id: 'eczema',
    label: 'Eczema & Sensitive',
    profile: {
      ...DEFAULT_HEALTH_PROFILE,
      eczema: true,
      fragrance_allergy: true,
      sulfate_intolerance: true,
    },
  },
  {
    id: 'celiac_nut',
    label: 'Celiac + Nut Allergy',
    profile: {
      ...DEFAULT_HEALTH_PROFILE,
      celiac: true,
      nut_allergy: true,
    },
  },
];

const CONDITION_KEYS: ProfileConditionKey[] = [
  'diabetes',
  'celiac',
  'hypertension',
  'nut_allergy',
  'lactose_intolerance',
  'eczema',
  'psoriasis',
  'fragrance_allergy',
  'sulfate_intolerance',
];

export function normalizeProfile(raw: unknown): HealthProfile {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_HEALTH_PROFILE };
  }

  const obj = raw as Record<string, unknown>;
  const source =
    obj.profile && typeof obj.profile === 'object'
      ? (obj.profile as Record<string, unknown>)
      : obj;

  const next: HealthProfile = {
    ...DEFAULT_HEALTH_PROFILE,
    custom_avoid_ingredients: [],
  };

  // Support flat boolean flags
  for (const key of CONDITION_KEYS) {
    if (typeof source[key] === 'boolean') {
      next[key] = source[key] as boolean;
    }
  }

  // Also support array-style payloads if backend or legacy storage returns arrays
  const arrayBuckets = [
    ...(Array.isArray(source.metabolic) ? source.metabolic : []),
    ...(Array.isArray(source.dermatological) ? source.dermatological : []),
    ...(Array.isArray(source.allergens) ? source.allergens : []),
    ...(Array.isArray(source.conditions) ? source.conditions : []),
  ];

  for (const item of arrayBuckets) {
    if (typeof item === 'string' && CONDITION_KEYS.includes(item as ProfileConditionKey)) {
      next[item as ProfileConditionKey] = true;
    }
  }

  if (Array.isArray(source.custom_avoid_ingredients)) {
    next.custom_avoid_ingredients = source.custom_avoid_ingredients
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim());
  }

  if (typeof source.syncedAt === 'string') {
    next.syncedAt = source.syncedAt;
  }

  return next;
}

export function extractUserFromPayload(raw: unknown): StoredUser | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const userObj =
    obj.user && typeof obj.user === 'object' ? (obj.user as Record<string, unknown>) : obj;

  const email = typeof userObj.email === 'string' ? userObj.email : undefined;
  const name =
    typeof userObj.full_name === 'string'
      ? userObj.full_name
      : typeof userObj.name === 'string'
        ? userObj.name
        : undefined;

  if (!email && !name) return null;
  return { email, name };
}

export function decodeJwtUser(token: string): StoredUser | null {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(base64);
    const payload = JSON.parse(json) as Record<string, unknown>;
    const email =
      typeof payload.email === 'string'
        ? payload.email
        : typeof payload.sub === 'string' && payload.sub.includes('@')
          ? payload.sub
          : undefined;
    const name = typeof payload.name === 'string' ? payload.name : undefined;
    return email || name ? { email, name } : null;
  } catch {
    return null;
  }
}

export function countActiveConditions(profile: HealthProfile): number {
  let count = 0;
  for (const key of CONDITION_KEYS) {
    if (profile[key]) count += 1;
  }
  return count + (profile.custom_avoid_ingredients?.length ?? 0);
}

export function profilesMatchPreset(a: HealthProfile, b: HealthProfile): boolean {
  for (const key of CONDITION_KEYS) {
    if (Boolean(a[key]) !== Boolean(b[key])) return false;
  }
  return (a.custom_avoid_ingredients?.length ?? 0) === (b.custom_avoid_ingredients?.length ?? 0);
}

export async function fetchCloudProfile(token: string): Promise<{
  profile: HealthProfile;
  user: StoredUser | null;
}> {
  const response = await fetch(`${API_BASE_URL}/api/profile/me`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!response.ok) {
    throw new Error(`Profile sync failed (${response.status})`);
  }

  const data: unknown = await response.json();
  const profile = normalizeProfile(data);
  profile.syncedAt = new Date().toISOString();
  const user = extractUserFromPayload(data) ?? decodeJwtUser(token);
  return { profile, user };
}

export async function pushCloudProfile(token: string, profile: HealthProfile): Promise<void> {
  try {
    await fetch(`${API_BASE_URL}/api/profile/me`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        diabetes: profile.diabetes,
        celiac: profile.celiac,
        hypertension: profile.hypertension,
        nut_allergy: profile.nut_allergy,
        lactose_intolerance: profile.lactose_intolerance,
        eczema: profile.eczema,
        psoriasis: profile.psoriasis,
        fragrance_allergy: profile.fragrance_allergy,
        sulfate_intolerance: profile.sulfate_intolerance,
        custom_avoid_ingredients: profile.custom_avoid_ingredients ?? [],
      }),
    });
  } catch {
    // Fail silently when backend is offline so standalone local mode always works
  }
}
