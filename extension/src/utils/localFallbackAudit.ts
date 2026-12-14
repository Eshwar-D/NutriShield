import type {
  AdditiveClass,
  AuditFlag,
  AuditResult,
  CartAuditResponse,
  CartItemInput,
  CumulativeAdditiveAlert,
  GreenwashingAlert,
  HealthProfile,
  ItemAuditSummary,
  ProfileConditionKey,
  RiskSeverity,
  SubstituteOption,
} from '../types';
import { evaluateRegulatoryBans } from '../data/regulatoryDb';
import { findIndependentLabReport, type LabReportRecord } from '../data/labReportsDb';
import { scoreCleanLabelAndHonesty } from './cleanLabelScorer';

type VirtualTriggerKey =
  | 'barrier_sensitive'
  | 'skin_oily_comedogenic'
  | 'scalp_buildup_prone';

interface ChemicalRule {
  id: string;
  patterns: RegExp[];
  canonicalName: string;
  insCode?: string;
  additiveClass?: AdditiveClass;
  defaultSeverity: RiskSeverity;
  profileTriggers?: Array<ProfileConditionKey | VirtualTriggerKey>;
  profileSeverity?: RiskSeverity;
  profileRationale?: string;
  generalRationale: string;
  contradictsClaims?: Array<{
    claimPattern: RegExp;
    label: string;
  }>;
}

const CHEMICAL_RULES: ChemicalRule[] = [
  {
    id: 'maltodextrin',
    patterns: [/\bmaltodextrin\b/i],
    canonicalName: 'Maltodextrin',
    defaultSeverity: 'moderate',
    profileTriggers: ['diabetes', 'artificial_additive_sensitivity'],
    profileSeverity: 'high',
    profileRationale:
      'Contains Maltodextrin (Glycemic Index: 110), inducing faster blood glucose spikes than standard table sugar.',
    generalRationale:
      'High-glycemic refined starch (GI: 110) that rapidly elevates post-meal blood glucose.',
    contradictsClaims: [
      {
        claimPattern: /sugar[-\s]?free|no\s+added\s+sugar|zero\s+sugar/i,
        label: 'Sugar-Free / No Added Sugar',
      },
    ],
  },
  {
    id: 'high_gi_sweeteners',
    patterns: [
      /\bdextrose\b/i,
      /\bhigh[-\s]?fructose\s+corn\s+syrup\b/i,
      /\bhfcs\b/i,
      /\binvert\s+syrup\b/i,
      /\bconcentrated\s+fruit\s+puree\b/i,
      /\bhoney\b/i,
      /\bagave\b/i,
    ],
    canonicalName: 'High-GI / Free Fructose Sweetener',
    defaultSeverity: 'moderate',
    profileTriggers: ['diabetes', 'fructose_malabsorption'],
    profileSeverity: 'high',
    profileRationale:
      'Contains high-glycemic simple sugars (Dextrose / HFCS / Invert Syrup) that cause rapid blood glucose spikes.',
    generalRationale: 'Refined high-glycemic sweetener.',
    contradictsClaims: [
      {
        claimPattern: /sugar[-\s]?free|no\s+added\s+sugar|zero\s+sugar/i,
        label: 'Sugar-Free / No Added Sugar',
      },
    ],
  },
  {
    id: 'sodium_benzoate',
    patterns: [/\bins[\s-]*211\b/i, /\be[\s-]*211\b/i, /\bsodium\s+benzoate\b/i, /\bbenzoic\s+acid\b/i],
    canonicalName: 'Sodium Benzoate',
    insCode: 'INS 211',
    additiveClass: 'benzoate',
    defaultSeverity: 'moderate',
    profileTriggers: ['hypertension', 'histamine_intolerance', 'artificial_additive_sensitivity'],
    profileSeverity: 'moderate',
    profileRationale:
      'Contains Sodium Benzoate (INS 211), a synthetic sodium-based preservative adding to cumulative preservative and sodium load.',
    generalRationale:
      'Synthetic benzoate preservative (INS 211 / E211); overlapping intake across basket items increases cumulative toxicity risk.',
    contradictsClaims: [
      {
        claimPattern: /100%\s*natural|all\s*natural|chemical[-\s]?free|preservative[-\s]?free/i,
        label: '100% Natural / Chemical-Free',
      },
    ],
  },
  {
    id: 'sulfites',
    patterns: [
      /\bins[\s-]*22[0-8]\b/i,
      /\be[\s-]*22[0-8]\b/i,
      /\bsodium\s+metabisulfite\b/i,
      /\bsulfites?\b/i,
      /\bsulphites?\b/i,
    ],
    canonicalName: 'Sulfite Preservative',
    insCode: 'INS 220/223',
    additiveClass: 'sulfite',
    defaultSeverity: 'moderate',
    profileTriggers: ['hypertension', 'sulfite_sensitivity', 'histamine_intolerance', 'artificial_additive_sensitivity'],
    profileSeverity: 'high',
    profileRationale:
      'Contains Sulfite preservatives linked to respiratory sensitivity and cumulative additive load.',
    generalRationale: 'Synthetic sulfite preservative flagged in cumulative basket monitoring.',
    contradictsClaims: [
      {
        claimPattern: /100%\s*natural|all\s*natural|chemical[-\s]?free|preservative[-\s]?free/i,
        label: '100% Natural / Chemical-Free',
      },
    ],
  },
  {
    id: 'azo_dyes',
    patterns: [
      /\bins[\s-]*102\b/i,
      /\be[\s-]*102\b/i,
      /\btartrazine\b/i,
      /\bfd&c\s+yellow\s*#?5\b/i,
      /\bins[\s-]*110\b/i,
      /\be[\s-]*110\b/i,
      /\bsunset\s+yellow\b/i,
      /\bins[\s-]*122\b/i,
      /\be[\s-]*122\b/i,
      /\bcarmoisine\b/i,
      /\bins[\s-]*129\b/i,
      /\be[\s-]*129\b/i,
      /\ballura\s+red\b/i,
    ],
    canonicalName: 'Synthetic Azo Colorant (INS 102 / 110 / 122 / 129)',
    insCode: 'INS 102/110/129',
    additiveClass: 'colorant',
    defaultSeverity: 'moderate',
    profileTriggers: ['eczema', 'psoriasis', 'histamine_intolerance', 'artificial_additive_sensitivity'],
    profileSeverity: 'high',
    profileRationale:
      'Contains synthetic azo dyes (Tartrazine / Sunset Yellow / Carmoisine / Allura Red) associated with hypersensitivity and inflammatory flare-ups.',
    generalRationale:
      'Synthetic azo food colorant requiring EU child attention warnings and flagged in cumulative additive tracking.',
    contradictsClaims: [
      {
        claimPattern: /100%\s*natural|all\s*natural|chemical[-\s]?free|no\s+artificial\s+colou?rs/i,
        label: '100% Natural / Chemical-Free',
      },
    ],
  },
  {
    id: 'parabens',
    patterns: [/\bmethylparaben\b/i, /\bpropylparaben\b/i, /\bbutylparaben\b/i, /\bparabens?\b/i],
    canonicalName: 'Parabens',
    additiveClass: 'paraben',
    defaultSeverity: 'moderate',
    profileTriggers: ['eczema', 'psoriasis', 'paraben_sensitivity'],
    profileSeverity: 'high',
    profileRationale:
      'Contains Paraben preservatives associated with endocrine disruption concerns and contact sensitization in compromised skin.',
    generalRationale: 'Synthetic paraben preservative tracked under cumulative additive load.',
    contradictsClaims: [
      {
        claimPattern: /100%\s*natural|all\s*natural|chemical[-\s]?free|paraben[-\s]?free|hypoallergenic/i,
        label: '100% Natural / Hypoallergenic',
      },
    ],
  },
  {
    id: 'sls',
    patterns: [
      /\bsodium\s+lauryl\s+sulfate\b/i,
      /\bsodium\s+laureth\s+sulfate\b/i,
      /\bsls\b/i,
      /\bsles\b/i,
    ],
    canonicalName: 'Sodium Lauryl Sulfate (SLS)',
    defaultSeverity: 'moderate',
    profileTriggers: [
      'eczema',
      'psoriasis',
      'sulfate_intolerance',
      'rosacea_sensitivity',
      'barrier_sensitive',
      'scalp_buildup_prone',
    ],
    profileSeverity: 'high',
    profileRationale:
      'Contains Sodium Lauryl Sulfate (SLS), an aggressive anionic surfactant known to degrade epidermal barrier lipids and induce contact dermatitis.',
    generalRationale:
      'Aggressive anionic sulfate surfactant that can strip protective skin barrier lipids.',
    contradictsClaims: [
      {
        claimPattern: /gentle|hypoallergenic|sulfate[-\s]?free/i,
        label: 'Gentle / Hypoallergenic',
      },
      {
        claimPattern: /100%\s*natural|all\s*natural|chemical[-\s]?free/i,
        label: '100% Natural / Chemical-Free',
      },
    ],
  },
  {
    id: 'parfum',
    patterns: [/\bparfum\b/i, /\bfragrance\b/i, /\bartificial\s+flavou?r/i, /\bnature[-\s]*identical\s+flavou?r/i],
    canonicalName: 'Synthetic Parfum / Flavour',
    defaultSeverity: 'moderate',
    profileTriggers: [
      'fragrance_allergy',
      'eczema',
      'psoriasis',
      'rosacea_sensitivity',
      'artificial_additive_sensitivity',
      'barrier_sensitive',
    ],
    profileSeverity: 'high',
    profileRationale:
      'Contains undisclosed Synthetic Parfum / Fragrance compounds known to trigger allergic contact dermatitis and barrier irritation.',
    generalRationale:
      'Synthetic fragrance or artificial flavouring compound masking undisclosed chemical constituents.',
    contradictsClaims: [
      {
        claimPattern: /gentle|hypoallergenic|fragrance[-\s]?free/i,
        label: 'Gentle / Hypoallergenic',
      },
      {
        claimPattern: /100%\s*natural|all\s*natural|chemical[-\s]?free/i,
        label: '100% Natural / Chemical-Free',
      },
      {
        claimPattern: /real\s+fruit/i,
        label: 'Real Fruit',
      },
    ],
  },
  {
    id: 'soy_derivatives',
    patterns: [/\b(?:soy|soya|soy\s+lecithin|soy\s+protein)\b/i],
    canonicalName: 'Soy Derivatives',
    defaultSeverity: 'safe',
    profileTriggers: ['soy_allergy'],
    profileSeverity: 'high',
    profileRationale: 'Contains soy-derived proteins or lecithin flagged by your Soy Allergy profile.',
    generalRationale: 'Contains soy ingredient.',
  },
  {
    id: 'glutamate_msg',
    patterns: [/\b(?:monosodium\s+glutamate|msg|ins[\s-]*621|ins[\s-]*635)\b/i],
    canonicalName: 'Glutamate / Ribonucleotide Flavour Enhancer',
    insCode: 'INS 621 / 635',
    defaultSeverity: 'moderate',
    profileTriggers: ['histamine_intolerance', 'artificial_additive_sensitivity', 'hypertension'],
    profileSeverity: 'high',
    profileRationale:
      'Contains MSG / INS 635 sodium glutamate enhancers that trigger histamine sensitivity and elevate dietary sodium.',
    generalRationale: 'Synthetic umami flavour enhancer.',
  },
  {
    id: 'comedogenic_petrolatum',
    patterns: [/\b(?:paraffinum\s+liquidum|mineral\s+oil|petrolatum|isopropyl\s+myristate)\b/i],
    canonicalName: 'Mineral Oil / Comedogenic Petrolatum',
    defaultSeverity: 'moderate',
    profileTriggers: ['acne_comedogenic_prone', 'skin_oily_comedogenic'],
    profileSeverity: 'high',
    profileRationale:
      'Contains occlusive petrochemical emollients (Mineral Oil / Petrolatum / Isopropyl Myristate) flagged for Oily / Acne-Prone skin.',
    generalRationale: 'Petroleum-derived occlusive emollient.',
  },
  {
    id: 'synthetic_silicones',
    patterns: [/\b(?:dimethicone|dimethiconol|cyclopentasiloxane|amodimethicone)\b/i],
    canonicalName: 'Synthetic Silicones',
    defaultSeverity: 'safe',
    profileTriggers: ['silicone_sensitivity', 'scalp_buildup_prone'],
    profileSeverity: 'high',
    profileRationale:
      'Contains film-forming synthetic silicones (Dimethicone / Cyclopentasiloxane) flagged for Oily / Dandruff-Prone scalp buildup or Silicone Sensitivity.',
    generalRationale: 'Contains synthetic silicone polymer.',
  },
  {
    id: 'alcohol_denat',
    patterns: [/\b(?:alcohol\s+denat|denatured\s+alcohol)\b/i],
    canonicalName: 'Denatured Alcohol',
    defaultSeverity: 'moderate',
    profileTriggers: ['rosacea_sensitivity', 'eczema', 'psoriasis', 'barrier_sensitive'],
    profileSeverity: 'high',
    profileRationale:
      'Contains drying Alcohol Denat capable of compromising the skin barrier and triggering rosacea flushing.',
    generalRationale: 'Volatile denatured alcohol solvent.',
  },
  {
    id: 'wheat_gluten',
    patterns: [/\bwheat\s+gluten\b/i, /\bgluten\b/i, /\bwheat\s+flour\b/i, /\bbarley\b/i, /\brye\b/i],
    canonicalName: 'Wheat Gluten',
    defaultSeverity: 'safe',
    profileTriggers: ['celiac'],
    profileSeverity: 'high',
    profileRationale:
      'Contains Wheat Gluten proteins capable of triggering autoimmune intestinal inflammation in Celiac Disease.',
    generalRationale: 'Contains cereal gluten protein.',
  },
  {
    id: 'nuts',
    patterns: [/\bpeanuts?\b/i, /\balmonds?\b/i, /\bcashews?\b/i, /\bhazelnuts?\b/i, /\btree\s+nuts?\b/i],
    canonicalName: 'Peanuts / Tree Nuts',
    defaultSeverity: 'safe',
    profileTriggers: ['nut_allergy'],
    profileSeverity: 'high',
    profileRationale: 'Contains nut allergen proteins flagged by your Nut Allergy sensitivity.',
    generalRationale: 'Contains nut ingredients.',
  },
  {
    id: 'lactose',
    patterns: [/\blactose\b/i, /\bmilk\s+solids\b/i, /\bwhey\b/i, /\bskimmed\s+milk\b/i],
    canonicalName: 'Dairy / Lactose',
    defaultSeverity: 'safe',
    profileTriggers: ['lactose_intolerance'],
    profileSeverity: 'high',
    profileRationale: 'Contains dairy lactose / milk solids flagged by your Lactose Intolerance profile.',
    generalRationale: 'Contains dairy-derived lactose.',
  },
];

const ADDITIVE_CLASS_LABELS: Record<AdditiveClass, string> = {
  benzoate: 'Benzoates (INS 211 / E211)',
  sulfite: 'Sulfites (INS 220–228)',
  colorant: 'Synthetic Colorants (INS 102/110/122/129)',
  paraben: 'Parabens',
};

const LOW_FRUIT_PULP_RE =
  /(?:fruit|mango|apple|orange|strawberry|berry|pulp|juice\s+concentrate)[^,;]*\(\s*[0-4](?:\.\d+)?\s*%\s*\)/i;

interface SubstituteCatalogEntry {
  id: string;
  name: string;
  brand: string;
  category: string;
  price_inr: number;
  rating: number;
  reviewCount: number;
  claims: string[];
  ingredients: string;
}

const FALLBACK_SUBSTITUTE_CATALOG: SubstituteCatalogEntry[] = [
  {
    id: 'sub-oats-truegrain',
    name: 'TrueGrain 100% Pure Steel-Cut Rolled Oats',
    brand: 'TrueGrain',
    category: 'Breakfast Oats',
    price_inr: 255,
    rating: 4.6,
    reviewCount: 1420,
    claims: ['Whole Grain', 'Zero Additives'],
    ingredients: 'Rolled Oats (100%)',
  },
  {
    id: 'sub-oats-wholetruth',
    name: 'The Whole Truth Clean Rolled Oats & Seeds',
    brand: 'The Whole Truth',
    category: 'Breakfast Oats',
    price_inr: 268,
    rating: 4.7,
    reviewCount: 2150,
    claims: ['No Added Sugar', '100% Clean Label'],
    ingredients: 'Rolled Oats (72%), Pumpkin Seeds (12%), Chia Seeds (8%), Raw Dates (8%)',
  },
  {
    id: 'sub-oats-24mantra',
    name: '24 Mantra Organic Wholegrain Oats',
    brand: '24 Mantra Organic',
    category: 'Breakfast Oats',
    price_inr: 230,
    rating: 4.5,
    reviewCount: 980,
    claims: ['Organic', 'Zero Additives'],
    ingredients: 'Certified Organic Rolled Oats (100%)',
  },
  {
    id: 'sub-oats-milletcraft',
    name: 'MilletCraft Unsweetened Oats & Chia',
    brand: 'MilletCraft',
    category: 'Breakfast Oats',
    price_inr: 225,
    rating: 4.3,
    reviewCount: 540,
    claims: ['No Added Sugar'],
    ingredients: 'Wholegrain Oats (88%), Chia Seeds (10%), Cinnamon (2%)',
  },
  {
    id: 'sub-ketchup-pureharvest',
    name: 'PureHarvest Classic Tomato Sauce',
    brand: 'PureHarvest',
    category: 'Sauces & Condiments',
    price_inr: 149,
    rating: 4.5,
    reviewCount: 790,
    claims: ['Preservative-Free'],
    ingredients: 'Vine-Ripened Tomatoes (78%), Cane Jaggery (12%), Apple Cider Vinegar, Rock Salt, Spices',
  },
  {
    id: 'sub-ketchup-organicindia',
    name: 'Organic India Heritage Spiced Tomato Relish',
    brand: 'Organic India',
    category: 'Sauces & Condiments',
    price_inr: 158,
    rating: 4.6,
    reviewCount: 615,
    claims: ['Preservative-Free', 'No Artificial Colors'],
    ingredients: 'Organic Tomatoes (75%), Organic Jaggery (14%), Ginger, Garlic, Rock Salt, Vinegar',
  },
  {
    id: 'sub-ketchup-farmstead',
    name: 'Farmstead Spiced Tomato Dip',
    brand: 'Farmstead',
    category: 'Sauces & Condiments',
    price_inr: 132,
    rating: 4.3,
    reviewCount: 410,
    claims: ['No Artificial Colors'],
    ingredients: 'Tomato Puree (74%), Date Syrup (15%), Garlic, Onion, Vinegar, Sea Salt',
  },
  {
    id: 'sub-ketchup-wholetruth',
    name: 'The Whole Truth No-Nasties Tomato Ketchup',
    brand: 'The Whole Truth',
    category: 'Sauces & Condiments',
    price_inr: 165,
    rating: 4.7,
    reviewCount: 1180,
    claims: ['Preservative-Free', 'No Refined Sugar'],
    ingredients: 'Tomatoes (76%), Dates (16%), Apple Cider Vinegar, Onion, Garlic, Pink Salt, Spices',
  },
  {
    id: 'sub-shampoo-dermacalm',
    name: 'DermaCalm Sulfate-Free Oat Cleanser',
    brand: 'DermaCalm',
    category: 'Personal Care',
    price_inr: 345,
    rating: 4.6,
    reviewCount: 860,
    claims: ['Sulfate-Free', 'Fragrance-Free'],
    ingredients: 'Aqua, Coco-Glucoside, Colloidal Oatmeal (5%), Vegetable Glycerin, Panthenol, Citric Acid',
  },
  {
    id: 'sub-shampoo-botanipure',
    name: 'BotaniPure Mild Coco Daily Shampoo',
    brand: 'BotaniPure',
    category: 'Personal Care',
    price_inr: 298,
    rating: 4.4,
    reviewCount: 620,
    claims: ['Paraben-Free', 'Sulfate-Free'],
    ingredients: 'Aqua, Decyl Glucoside, Sodium Cocoyl Isethionate, Aloe Vera Juice (10%), Vitamin E',
  },
  {
    id: 'sub-shampoo-organicindia',
    name: 'Organic India Gentle Botanical Wash',
    brand: 'Organic India',
    category: 'Personal Care',
    price_inr: 355,
    rating: 4.5,
    reviewCount: 470,
    claims: ['Sulfate-Free', 'Paraben-Free'],
    ingredients: 'Aqua, Reetha Extract (12%), Shikakai Extract (8%), Aloe Vera, Coco-Glucoside, Glycerin',
  },
  {
    id: 'sub-shampoo-purecocoon',
    name: 'PureCocoon Barrier-Safe Mild Hair Cleanser',
    brand: 'PureCocoon',
    category: 'Personal Care',
    price_inr: 310,
    rating: 4.3,
    reviewCount: 330,
    claims: ['Fragrance-Free', 'Sulfate-Free'],
    ingredients: 'Aqua, Lauryl Glucoside, Panthenol, Oat Amino Acids, Tocopherol',
  },
  {
    id: 'sub-snack-seedbite',
    name: 'SeedBite Roasted Makhana & Sea Salt',
    brand: 'SeedBite',
    category: 'Snacks',
    price_inr: 115,
    rating: 4.5,
    reviewCount: 510,
    claims: ['Gluten-Free'],
    ingredients: 'Foxnuts (Makhana) (86%), Cold-Pressed Olive Oil (10%), Pink Himalayan Salt, Black Pepper',
  },
  {
    id: 'sub-bev-sundrop',
    name: 'SunDrop Pure Tender Coconut Water',
    brand: 'SunDrop',
    category: 'Beverages',
    price_inr: 60,
    rating: 4.5,
    reviewCount: 920,
    claims: ['No Added Sugar'],
    ingredients: 'Tender Coconut Water (100%)',
  },
  {
    id: 'sub-bev-organicindia',
    name: 'Organic India Tulsi Pure Green Infusion',
    brand: 'Organic India',
    category: 'Beverages',
    price_inr: 68,
    rating: 4.7,
    reviewCount: 1840,
    claims: ['Organic', 'Zero Additives'],
    ingredients: 'Organic Rama Tulsi (35%), Krishna Tulsi (30%), Vana Tulsi (20%), Organic Green Tea (15%)',
  },
];

export function tokenizeIngredients(rawText: string): string[] {
  if (!rawText.trim()) return [];

  const cleaned = rawText.replace(/\b\d+(?:\.\d+)?\s*%/g, '');
  const parts = cleaned
    .split(/[,;\n]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  const tokens: string[] = [];
  for (const part of parts) {
    tokens.push(part);
    const parenMatch = part.match(/\(([^)]+)\)/);
    if (parenMatch && parenMatch[1]) {
      const inner = parenMatch[1].trim();
      if (inner && !tokens.includes(inner)) {
        tokens.push(inner);
      }
    }
  }

  return Array.from(new Set(tokens));
}

export function computeCompositeAlternativeRank(params: {
  cleanLabelScore: number;
  labReport: LabReportRecord | null;
  rating?: number;
}): number {
  const { cleanLabelScore, labReport, rating } = params;
  // Rank by Clean-Label & Brand Honesty Score (descending), prioritizing independent lab reports and >=4.0★ ratings
  const labBonus = labReport ? 15 : 0;
  const ratingVal = typeof rating === 'number' && rating > 0 ? rating : 3.5;
  const ratingBonus = ratingVal >= 4.0 ? ratingVal * 3.5 : ratingVal * 1.5;
  return cleanLabelScore * 10 + labBonus + ratingBonus;
}

export function runLocalFallbackAudit(
  ingredientsText: string,
  claimsList: string[],
  profile: HealthProfile,
  preNormalizedTokens?: string[],
  meta?: { productName?: string; brand?: string },
): AuditResult {
  const tokens =
    preNormalizedTokens && preNormalizedTokens.length > 0
      ? preNormalizedTokens
      : tokenizeIngredients(ingredientsText);

  const combinedText = [ingredientsText, ...tokens].join(', ');
  const claimsJoined = (Array.isArray(claimsList) ? claimsList : []).join(' | ');

  const riskFlags: AuditFlag[] = [];
  const greenwashingAlerts: GreenwashingAlert[] = [];
  const seenRuleIds = new Set<string>();
  let hasActiveProfileTrigger = false;

  const skinType = (profile.skin_type || 'Normal').trim();
  const scalpType = (profile.scalp_type || 'Normal').trim();
  const virtualTriggers: Record<VirtualTriggerKey, boolean> = {
    barrier_sensitive:
      skinType === 'Dry' ||
      skinType === 'Sensitive' ||
      scalpType === 'Dry & Flaky' ||
      scalpType === 'Sensitive / Dandruff-Prone',
    skin_oily_comedogenic:
      skinType === 'Oily' || skinType === 'Combination' || Boolean(profile.acne_comedogenic_prone),
    scalp_buildup_prone: scalpType === 'Oily' || scalpType === 'Sensitive / Dandruff-Prone',
  };

  // Conditional face-product check for Coconut Oil on Oily / Acne-Prone Skin
  const isFaceOrSkinCosmetic =
    /\b(?:face\s*wash|facial|cleanser|moistur|cream|lotion|serum|sunscreen|spf|aqua)\b/i.test(
      `${meta?.productName ?? ''} ${combinedText}`,
    );
  if (
    virtualTriggers.skin_oily_comedogenic &&
    isFaceOrSkinCosmetic &&
    /\b(?:coconut\s+oil|cocos\s+nucifera(?:\s*\(coconut\))?(?:\s+seed)?\s+oil)\b/i.test(combinedText)
  ) {
    hasActiveProfileTrigger = true;
    riskFlags.push({
      compound: 'Coconut Oil (Comedogenic)',
      canonicalName: 'Coconut Oil',
      severity: 'high',
      rationale:
        'Contains Coconut Oil (high comedogenic rating ~4) inside a face/skin formulation, which can clog pores for Oily / Acne-Prone skin.',
      isProfileTrigger: true,
    });
  }

  for (const rule of CHEMICAL_RULES) {
    const matched = rule.patterns.some((re) => re.test(combinedText));
    if (!matched) continue;

    if (!seenRuleIds.has(rule.id)) {
      seenRuleIds.add(rule.id);
      const profileTriggered = (rule.profileTriggers ?? []).some((key) =>
        key in virtualTriggers
          ? virtualTriggers[key as VirtualTriggerKey]
          : Boolean(profile[key as ProfileConditionKey]),
      );
      if (profileTriggered) {
        hasActiveProfileTrigger = true;
      }

      const severity: RiskSeverity = profileTriggered
        ? rule.profileSeverity ?? 'high'
        : rule.defaultSeverity;

      if (severity !== 'safe') {
        riskFlags.push({
          compound: rule.insCode ? `${rule.canonicalName} (${rule.insCode})` : rule.canonicalName,
          canonicalName: rule.canonicalName,
          insCode: rule.insCode,
          severity,
          rationale: profileTriggered
            ? rule.profileRationale ?? rule.generalRationale
            : rule.generalRationale,
          isProfileTrigger: profileTriggered,
        });
      }
    }

    if (claimsJoined.trim().length > 0 && rule.contradictsClaims) {
      for (const claimCheck of rule.contradictsClaims) {
        if (claimCheck.claimPattern.test(claimsJoined)) {
          greenwashingAlerts.push({
            claim: claimCheck.label,
            contradictedBy: rule.insCode
              ? `${rule.canonicalName} (${rule.insCode})`
              : rule.canonicalName,
            rationale: `Front-of-pack claim "${claimCheck.label}" is contradicted by ${rule.canonicalName} in the ingredient list.`,
          });
        }
      }
    }
  }

  // Check "Real Fruit" claim contradicted by <5% fruit pulp
  if (/real\s+fruit/i.test(claimsJoined) && LOW_FRUIT_PULP_RE.test(ingredientsText)) {
    const alreadyAdded = greenwashingAlerts.some((g) => g.claim === 'Real Fruit');
    if (!alreadyAdded) {
      greenwashingAlerts.push({
        claim: 'Real Fruit',
        contradictedBy: '<5% Fruit Pulp',
        rationale:
          'Front-of-pack "Real Fruit" claim is contradicted by minimal (<5%) fruit pulp concentration.',
      });
    }
  }

  for (const custom of profile.custom_avoid_ingredients ?? []) {
    const needle = custom.trim();
    if (!needle) continue;
    if (combinedText.toLowerCase().includes(needle.toLowerCase())) {
      hasActiveProfileTrigger = true;
      riskFlags.push({
        compound: needle,
        canonicalName: needle,
        severity: 'high',
        rationale: `Matches custom avoided ingredient "${needle}" from your active Health Profile.`,
        isProfileTrigger: true,
      });
    }
  }

  const { matches: regulatoryAlerts } = evaluateRegulatoryBans(combinedText);
  const labReport = findIndependentLabReport(meta?.productName ?? '', meta?.brand);

  const scoreDetails = scoreCleanLabelAndHonesty({
    ingredientsText: combinedText,
    normalizedTokens: tokens,
    riskFlags,
    greenwashingAlerts,
    regulatoryAlerts,
    labReport,
    hasActiveProfileTrigger,
  });

  let overallSeverity: RiskSeverity = 'safe';
  const hasBan = regulatoryAlerts.some((r) => r.banLevel === 'banned_restricted');
  if (
    hasActiveProfileTrigger ||
    riskFlags.some((f) => f.severity === 'high') ||
    greenwashingAlerts.length > 0 ||
    hasBan ||
    scoreDetails.disqualified
  ) {
    overallSeverity = 'high';
  } else if (
    riskFlags.some((f) => f.severity === 'moderate') ||
    regulatoryAlerts.length > 0 ||
    scoreDetails.score < 75
  ) {
    overallSeverity = 'moderate';
  }

  return {
    source: 'local-fallback',
    overallSeverity,
    cleanLabelScore: scoreDetails.score,
    disqualified: scoreDetails.disqualified,
    honestyIssues: scoreDetails.honestyIssues,
    labReport,
    regulatoryAlerts,
    normalizedTokens: tokens,
    riskFlags,
    greenwashingAlerts,
  };
}

function detectAdditiveClasses(ingredientsText: string): AdditiveClass[] {
  const classes = new Set<AdditiveClass>();
  for (const rule of CHEMICAL_RULES) {
    if (!rule.additiveClass) continue;
    if (rule.patterns.some((re) => re.test(ingredientsText))) {
      classes.add(rule.additiveClass);
    }
  }
  return Array.from(classes);
}

export function getLocalBest4ForItem(
  item: CartItemInput,
  profile: HealthProfile,
): SubstituteOption[] {
  const itemCategory = item.category.trim().toLowerCase();
  const hasPrice = item.price_inr > 0;
  const minPrice = item.price_inr * 0.75;
  const maxPrice = item.price_inr * 1.25;

  const evaluateCandidates = (enforceCategory: boolean, enforceBudget: boolean) => {
    const out: Array<SubstituteOption & { _rank: number }> = [];

    for (const candidate of FALLBACK_SUBSTITUTE_CATALOG) {
      if (candidate.id === item.id) continue;
      if (enforceCategory && candidate.category.trim().toLowerCase() !== itemCategory) {
        continue;
      }
      if (enforceBudget && hasPrice && (candidate.price_inr < minPrice || candidate.price_inr > maxPrice)) {
        continue;
      }

      const candidateAudit = runLocalFallbackAudit(
        candidate.ingredients,
        candidate.claims,
        profile,
        undefined,
        { productName: candidate.name, brand: candidate.brand },
      );

      if (
        !candidateAudit.disqualified &&
        candidateAudit.riskFlags.length === 0 &&
        candidateAudit.greenwashingAlerts.length === 0 &&
        candidateAudit.regulatoryAlerts.length === 0
      ) {
        const deltaPct = hasPrice
          ? Math.round(((candidate.price_inr - item.price_inr) / item.price_inr) * 1000) / 10
          : 0;

        const rank = computeCompositeAlternativeRank({
          cleanLabelScore: candidateAudit.cleanLabelScore,
          labReport: candidateAudit.labReport,
          rating: candidate.rating,
        });

        out.push({
          id: candidate.id,
          name: candidate.name,
          brand: candidate.brand,
          category: candidate.category,
          price_inr: candidate.price_inr,
          price_delta_pct: deltaPct,
          claims: candidate.claims,
          ingredients: candidate.ingredients,
          product_url: `http://localhost:5173/store#product-${encodeURIComponent(candidate.id)}`,
          safetyBadge: 'Passes Clean-Label Audit',
          cleanLabelScore: candidateAudit.cleanLabelScore,
          labReport: candidateAudit.labReport,
          rating: candidate.rating,
          reviewCount: candidate.reviewCount,
          _rank: rank,
        });
      }
    }

    return out
      .sort((a, b) => b._rank - a._rank)
      .slice(0, 4)
      .map(({ _rank: _unused, ...rest }) => rest);
  };

  const withinBudgetSameCat = evaluateCandidates(true, true);
  if (withinBudgetSameCat.length > 0) {
    return withinBudgetSameCat;
  }

  return evaluateCandidates(false, true);
}

export function runLocalCartAudit(
  items: CartItemInput[],
  profile: HealthProfile,
): CartAuditResponse {
  const safeItems = Array.isArray(items) ? items : [];
  if (safeItems.length === 0) {
    return {
      source: 'local-fallback',
      totalRisks: 0,
      originalTotalInr: 0,
      optimizedTotalInr: 0,
      budgetDeltaPct: 0,
      averageCleanLabelScore: 100,
      cumulativeAlerts: [],
      itemAudits: [],
    };
  }

  const classMap = new Map<AdditiveClass, Set<string>>();
  const itemAudits: ItemAuditSummary[] = [];

  let originalTotalInr = 0;
  let optimizedTotalInr = 0;
  let totalRisks = 0;
  let scoreSum = 0;

  for (const item of safeItems) {
    const qty = item.qty && item.qty > 0 ? item.qty : 1;
    const itemAudit = runLocalFallbackAudit(
      item.ingredients,
      item.claims,
      profile,
      undefined,
      { productName: item.name, brand: item.brand },
    );

    const hasIssues =
      itemAudit.disqualified ||
      itemAudit.riskFlags.length > 0 ||
      itemAudit.greenwashingAlerts.length > 0 ||
      itemAudit.regulatoryAlerts.length > 0 ||
      itemAudit.cleanLabelScore < 75;

    const substitutes = hasIssues ? getLocalBest4ForItem(item, profile) : [];

    totalRisks +=
      itemAudit.riskFlags.length +
      itemAudit.greenwashingAlerts.length +
      itemAudit.regulatoryAlerts.filter((r) => r.banLevel === 'banned_restricted').length;

    scoreSum += itemAudit.cleanLabelScore;

    const lineOriginal = item.price_inr * qty;
    originalTotalInr += lineOriginal;
    optimizedTotalInr +=
      hasIssues && substitutes.length > 0 ? substitutes[0].price_inr * qty : lineOriginal;

    for (const cls of detectAdditiveClasses(item.ingredients)) {
      if (!classMap.has(cls)) {
        classMap.set(cls, new Set<string>());
      }
      classMap.get(cls)?.add(item.name);
    }

    itemAudits.push({
      item,
      overallSeverity: itemAudit.overallSeverity,
      cleanLabelScore: itemAudit.cleanLabelScore,
      disqualified: itemAudit.disqualified,
      honestyIssues: itemAudit.honestyIssues,
      labReport: itemAudit.labReport,
      regulatoryAlerts: itemAudit.regulatoryAlerts,
      normalizedTokens: itemAudit.normalizedTokens,
      riskFlags: itemAudit.riskFlags,
      greenwashingAlerts: itemAudit.greenwashingAlerts,
      substitutes,
      isFlagged: hasIssues,
    });
  }

  const cumulativeAlerts: CumulativeAdditiveAlert[] = [];
  for (const [additiveClass, itemNameSet] of classMap.entries()) {
    const itemNames = Array.from(itemNameSet);
    if (itemNames.length >= 2) {
      const severity = itemNames.length >= 3 ? 'high' : 'moderate';
      const label = ADDITIVE_CLASS_LABELS[additiveClass];
      cumulativeAlerts.push({
        additiveClass,
        label,
        itemCount: itemNames.length,
        itemNames,
        severity,
        rationale:
          severity === 'high'
            ? `High cumulative toxicity alert: ${itemNames.length} cart items share ${label}, pushing combined intake past safe daily margins.`
            : `Moderate cumulative warning: ${itemNames.length} cart items contain overlapping ${label}.`,
      });
    }
  }

  totalRisks += cumulativeAlerts.length;

  const budgetDeltaPct =
    originalTotalInr > 0
      ? Math.round(((optimizedTotalInr - originalTotalInr) / originalTotalInr) * 1000) / 10
      : 0;

  return {
    source: 'local-fallback',
    totalRisks,
    originalTotalInr: Math.round(originalTotalInr * 100) / 100,
    optimizedTotalInr: Math.round(optimizedTotalInr * 100) / 100,
    budgetDeltaPct,
    averageCleanLabelScore: Math.round(scoreSum / safeItems.length),
    cumulativeAlerts,
    itemAudits,
  };
}
