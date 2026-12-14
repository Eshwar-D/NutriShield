export interface User {
  id: number;
  full_name: string;
  email: string;
  created_at: string;
}

export type ConditionKey =
  | 'diabetes'
  | 'celiac'
  | 'hypertension'
  | 'nut_allergy'
  | 'lactose_intolerance'
  | 'soy_allergy'
  | 'histamine_intolerance'
  | 'fructose_malabsorption'
  | 'sulfite_sensitivity'
  | 'artificial_additive_sensitivity'
  | 'eczema'
  | 'psoriasis'
  | 'fragrance_allergy'
  | 'sulfate_intolerance'
  | 'paraben_sensitivity'
  | 'acne_comedogenic_prone'
  | 'rosacea_sensitivity'
  | 'silicone_sensitivity';

export interface UserProfile {
  id: number;
  user_id: number;
  age_group: string;
  dietary_preference: string;
  skin_type: string;
  scalp_type: string;
  sugar_sensitivity: string;
  sodium_sensitivity: string;
  custom_avoid_ingredients: string[];

  // 10 Metabolic & Ingested flags
  diabetes: boolean;
  celiac: boolean;
  hypertension: boolean;
  nut_allergy: boolean;
  lactose_intolerance: boolean;
  soy_allergy: boolean;
  histamine_intolerance: boolean;
  fructose_malabsorption: boolean;
  sulfite_sensitivity: boolean;
  artificial_additive_sensitivity: boolean;

  // 8 Dermatological & Cosmetic flags
  eczema: boolean;
  psoriasis: boolean;
  fragrance_allergy: boolean;
  sulfate_intolerance: boolean;
  paraben_sensitivity: boolean;
  acne_comedogenic_prone: boolean;
  rosacea_sensitivity: boolean;
  silicone_sensitivity: boolean;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface ProfileMeResponse {
  user: User;
  profile: UserProfile;
}
