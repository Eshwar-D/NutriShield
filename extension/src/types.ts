import type { RegulatoryMatch } from './data/regulatoryDb';
import type { LabReportRecord } from './data/labReportsDb';

export type RiskSeverity = 'safe' | 'moderate' | 'high';

export type PopupTab = 'profile' | 'ocr';

export type DrawerTab = 'items' | 'checkout';

export type AdditiveClass = 'benzoate' | 'sulfite' | 'colorant' | 'paraben';

export type ExtractionTier = 'local-store' | 'amazon' | 'amazon-cart' | 'universal' | 'demo';

export type CheckoutVerdictLevel = 'recommended' | 'caution' | 'high_risk';

export type ProfileConditionKey =
  | 'diabetes'
  | 'celiac'
  | 'hypertension'
  | 'nut_allergy'
  | 'lactose_intolerance'
  | 'eczema'
  | 'psoriasis'
  | 'fragrance_allergy'
  | 'sulfate_intolerance';

export interface HealthProfile {
  diabetes: boolean;
  celiac: boolean;
  hypertension: boolean;
  nut_allergy: boolean;
  lactose_intolerance: boolean;
  eczema: boolean;
  psoriasis: boolean;
  fragrance_allergy: boolean;
  sulfate_intolerance: boolean;
  custom_avoid_ingredients: string[];
  syncedAt?: string;
}

export interface StoredUser {
  email?: string;
  name?: string;
}

export interface CartItemInput {
  id: string;
  name: string;
  brand?: string;
  category: string;
  price_inr: number;
  qty?: number;
  claims: string[];
  ingredients: string;
  asin?: string;
  productUrl?: string;
  product_url?: string;
  image_url?: string;
  imageUrls?: string[];
  rating?: number;
  reviewCount?: number;
}

export interface ScrapedProduct {
  id: string;
  name: string;
  brand?: string;
  category?: string;
  price: number;
  claims: string[];
  ingredients: string;
  qty?: number;
}

export interface AuditFlag {
  compound: string;
  canonicalName: string;
  insCode?: string;
  severity: RiskSeverity;
  rationale: string;
  isProfileTrigger?: boolean;
}

export interface GreenwashingAlert {
  claim: string;
  contradictedBy: string;
  rationale: string;
}

export interface AuditResult {
  source: 'backend' | 'local-fallback';
  overallSeverity: RiskSeverity;
  cleanLabelScore: number;
  disqualified: boolean;
  honestyIssues: string[];
  labReport: LabReportRecord | null;
  regulatoryAlerts: RegulatoryMatch[];
  normalizedTokens: string[];
  riskFlags: AuditFlag[];
  greenwashingAlerts: GreenwashingAlert[];
}

export interface SubstituteOption {
  id: string;
  name: string;
  brand?: string;
  category: string;
  price_inr: number;
  price_delta_pct: number;
  claims: string[];
  ingredients: string;
  asin?: string;
  url?: string;
  product_url?: string;
  image_url?: string;
  safetyBadge?: string;
  cleanLabelScore: number;
  labReport: LabReportRecord | null;
  rating?: number;
  reviewCount?: number;
}

export interface CumulativeAdditiveAlert {
  additiveClass: AdditiveClass;
  label: string;
  itemCount: number;
  itemNames: string[];
  severity: 'moderate' | 'high';
  rationale: string;
}

export interface ItemAuditSummary {
  item: CartItemInput;
  overallSeverity: RiskSeverity;
  cleanLabelScore: number;
  disqualified: boolean;
  honestyIssues: string[];
  labReport: LabReportRecord | null;
  regulatoryAlerts: RegulatoryMatch[];
  normalizedTokens: string[];
  riskFlags: AuditFlag[];
  greenwashingAlerts: GreenwashingAlert[];
  substitutes: SubstituteOption[];
  isFlagged: boolean;
}

export interface CartAuditResponse {
  source: 'backend' | 'local-fallback';
  totalRisks: number;
  originalTotalInr: number;
  optimizedTotalInr: number;
  budgetDeltaPct: number;
  averageCleanLabelScore: number;
  cumulativeAlerts: CumulativeAdditiveAlert[];
  itemAudits: ItemAuditSummary[];
}

export interface CheckoutSummaryResponse {
  source: 'backend' | 'local-fallback';
  verdictLevel: CheckoutVerdictLevel;
  verdictLabel: string;
  summaryText: string;
  cumulativeLoadSummary: string;
  bannedAdditivesFound: string[];
  brandHonestyIssues: string[];
  currentAvgScore: number;
  projectedAvgScore: number;
  originalTotalInr: number;
  optimizedTotalInr: number;
  potentialSavingsInr: number;
  swappableCount: number;
}

export interface OcrExtractResponse {
  raw_text?: string;
  normalized_tokens?: string[];
  extracted_tokens?: string[];
}

export type ExtensionMessage =
  | { type: 'NUTRISHIELD_PING' }
  | { type: 'NUTRISHIELD_GET_STATUS' }
  | { type: 'NUTRISHIELD_SYNC_PROFILE'; token: string }
  | { type: 'NUTRISHIELD_INJECT_ACTIVE_TAB' }
  | {
      type: 'NUTRISHIELD_OCR_URL';
      imageUrl: string;
      token?: string | null;
    }
  | {
      type: 'NUTRISHIELD_FETCH_HTML';
      url: string;
    };

export interface ExtensionStatusResponse {
  ok: boolean;
  version?: string;
  backendBaseUrl?: string;
  profile?: HealthProfile;
  html?: string;
  status?: number;
  ocr?: OcrExtractResponse;
  error?: string;
}
