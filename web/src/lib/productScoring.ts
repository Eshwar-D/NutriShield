export interface StoreProduct {
  id: number | string;
  main_category: string;
  subcategory: string;
  category: string;
  name: string;
  brand: string;
  source_store: string;
  price_inr: number;
  mrp_inr: number;
  rating: number;
  review_count: number;
  image_url: string;
  store_url: string;
  claims: string[];
  raw_ingredients: string;
  lab_report_source: string | null;
  source?: 'catalog' | 'live';
  is_external_web?: boolean;
  web_source?: string;
  clean_label_score?: number;
  estimated_clean_label_score?: number;
  amazon_url?: string;
  flipkart_url?: string;
  ingredient_source?: string;
}

export interface AuditFlagItem {
  compound: string;
  canonicalName?: string;
  insCode?: string | null;
  severity: 'safe' | 'moderate' | 'high';
  rationale: string;
  isProfileTrigger?: boolean;
}

export interface RegulatoryAlertItem {
  id: string;
  canonicalName: string;
  codeLabel: string;
  banLevel: 'banned_restricted' | 'scrutiny';
  badgeText: string;
  jurisdictions: string[];
  rationale: string;
}

export interface GreenwashingAlertItem {
  claim: string;
  contradictedBy: string;
  rationale: string;
}

export interface SubstituteOptionItem {
  id: string;
  name: string;
  brand?: string;
  main_category?: string;
  subcategory?: string;
  category: string;
  source_store?: string;
  price_inr: number;
  mrp_inr?: number;
  price_delta_pct: number;
  claims: string[];
  ingredients: string;
  image_url?: string;
  store_url?: string;
  product_url?: string;
  safetyBadge?: string;
  cleanLabelScore: number;
  labReport?: {
    brand: string;
    reportSource: string;
    verifiedMetrics: string[];
  } | null;
  rating?: number;
  reviewCount?: number;
}

export interface ProductDetailResponse extends StoreProduct {
  audit: {
    overallSeverity: 'safe' | 'moderate' | 'high';
    cleanLabelScore: number;
    disqualified: boolean;
    honestyIssues: string[];
    labReport: {
      brand: string;
      reportSource: string;
      verifiedMetrics: string[];
    } | null;
    regulatoryAlerts: RegulatoryAlertItem[];
    normalizedTokens: string[];
    riskFlags: AuditFlagItem[];
    greenwashingAlerts: GreenwashingAlertItem[];
    isFlagged: boolean;
  };
  substitutes: SubstituteOptionItem[];
}

export function formatInr(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function getDiscountPct(priceInr: number, mrpInr: number): number {
  if (!Number.isFinite(mrpInr) || mrpInr <= priceInr || mrpInr <= 0) return 0;
  return Math.round(((mrpInr - priceInr) / mrpInr) * 100);
}

export function isFlipkartStore(sourceStore?: string): boolean {
  return Boolean(sourceStore && sourceStore.toLowerCase().includes('flipkart'));
}

export function getStoreBuyLabel(sourceStore: string): string {
  return isFlipkartStore(sourceStore) ? 'Buy on Flipkart' : 'Buy on Amazon';
}

export function getStoreButtonClasses(sourceStore?: string): string {
  if (isFlipkartStore(sourceStore)) {
    return 'bg-[#2874F0] hover:bg-[#1E60D5] text-[#FFFFFF] font-semibold border border-[#1E60D5]';
  }
  return 'bg-[#FF9900] hover:bg-[#E47911] text-[#FFFFFF] font-semibold border border-[#E47911]';
}

export function getStoreSearchUrl(p: {
  name: string;
  source_store?: string;
  store_url?: string;
}): string {
  if (p.store_url && p.store_url.trim().length > 0) return p.store_url;
  const q = encodeURIComponent(p.name);
  return p.source_store === 'Flipkart'
    ? `https://www.flipkart.com/search?q=${q}`
    : `https://www.amazon.in/s?k=${q}`;
}

const BANNED_PATTERNS = [
  /\bins[\s-]*171\b|\btitanium\s+dioxide\b/i,
  /\bins[\s-]*102\b|\btartrazine\b/i,
  /\bins[\s-]*110\b|\bsunset\s+yellow\b/i,
  /\bins[\s-]*122\b|\bcarmoisine\b/i,
  /\bins[\s-]*129\b|\ballura\s+red\b/i,
  /\bins[\s-]*32[01]\b|\bbha\b|\bbht\b/i,
  /\bpropylparaben\b|\bbutylparaben\b|\btriclosan\b/i,
];

const SCRUTINY_PATTERNS = [
  /\bmaltodextrin\b/i,
  /\bpalmolein\b|\bpalm\s+oil\b/i,
  /\bhfcs\b|\bhigh[\s-]*fructose\s+corn\s+syrup\b/i,
  /\bsodium\s+laur(?:yl|eth)\s+sulfate\b|\bsls\b|\bsles\b/i,
  /\bartificial\s+.*flavou?r|\bparfum\b/i,
];

export function estimateCleanLabelScore(
  p: Pick<
    StoreProduct,
    'raw_ingredients' | 'claims' | 'lab_report_source' | 'clean_label_score' | 'estimated_clean_label_score'
  >,
): number {
  const ing = p.raw_ingredients || '';
  if (!ing.trim()) {
    if (typeof p.clean_label_score === 'number') return p.clean_label_score;
    if (typeof p.estimated_clean_label_score === 'number') return p.estimated_clean_label_score;
  }
  if (BANNED_PATTERNS.some((re) => re.test(ing))) {
    return 0;
  }

  let score = 92;
  const claimsText = (p.claims ?? []).join(' ').toLowerCase();
  if ((claimsText.includes('sugar-free') || claimsText.includes('no added sugar')) && /maltodextrin|sugar|dextrose|hfcs/i.test(ing)) {
    score -= 28;
  }
  if (claimsText.includes('100% natural') && /ins\s*\d+|artificial|sls|sles|paraben|parfum/i.test(ing)) {
    score -= 28;
  }
  if (claimsText.includes('no maida') && /maida|refined wheat flour/i.test(ing)) {
    score -= 28;
  }
  if (claimsText.includes('no palm oil') && /palm/i.test(ing)) {
    score -= 28;
  }

  const insCount = (ing.match(/\b(?:ins|e)[\s-]*\d{3,4}[a-z]?\b/gi) ?? []).length;
  if (insCount > 0) score -= Math.min(24, insCount * 8);

  for (const pat of SCRUTINY_PATTERNS) {
    if (pat.test(ing)) score -= 14;
  }

  if (/\(\s*\d+(?:\.\d+)?%\s*\)|\b100%\b/i.test(ing) && insCount === 0) {
    score += 4;
  }
  if (p.lab_report_source) {
    score += 4;
  }

  return Math.max(0, Math.min(100, Math.round(score)));
}

export function getScorePillClasses(score: number): string {
  if (score >= 80) return 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]';
  if (score >= 60) return 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]';
  return 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]';
}
