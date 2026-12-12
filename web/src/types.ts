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
  | 'eczema'
  | 'psoriasis'
  | 'fragrance_allergy'
  | 'sulfate_intolerance';

export interface UserProfile {
  id: number;
  user_id: number;
  age_group: string;
  dietary_preference: string;
  custom_avoid_ingredients: string[];
  diabetes: boolean;
  celiac: boolean;
  hypertension: boolean;
  nut_allergy: boolean;
  lactose_intolerance: boolean;
  eczema: boolean;
  psoriasis: boolean;
  fragrance_allergy: boolean;
  sulfate_intolerance: boolean;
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
