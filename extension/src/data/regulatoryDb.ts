export type RegulatoryBanLevel = 'banned_restricted' | 'scrutiny';

export interface RegulatoryEntry {
  id: string;
  canonicalName: string;
  codes: string[];
  patterns: RegExp[];
  banLevel: RegulatoryBanLevel;
  badgeText: string;
  jurisdictions: string[];
  rationale: string;
  scorePenalty: number;
}

export interface RegulatoryMatch {
  id: string;
  canonicalName: string;
  codeLabel: string;
  banLevel: RegulatoryBanLevel;
  badgeText: string;
  jurisdictions: string[];
  rationale: string;
}

export const REGULATORY_DATABASE: RegulatoryEntry[] = [
  {
    id: 'titanium_dioxide',
    canonicalName: 'Titanium Dioxide',
    codes: ['INS 171', 'E171'],
    patterns: [/\bins[\s-]*171\b/i, /\be[\s-]*171\b/i, /\btitanium\s+dioxide\b/i, /\bci\s*77891\b/i],
    banLevel: 'banned_restricted',
    badgeText: 'BANNED IN EU / US RESTRICTED',
    jurisdictions: ['EU (EFSA)', 'France', 'Switzerland'],
    rationale:
      'Banned as a food additive in the EU (EFSA 2021) because genotoxicity and nanoparticle DNA damage concerns could not be ruled out.',
    scorePenalty: 28,
  },
  {
    id: 'potassium_bromate',
    canonicalName: 'Potassium Bromate',
    codes: ['INS 924', 'E924'],
    patterns: [/\bins[\s-]*924\b/i, /\be[\s-]*924\b/i, /\bpotassium\s+bromate\b/i],
    banLevel: 'banned_restricted',
    badgeText: 'BANNED IN EU / US RESTRICTED',
    jurisdictions: ['EU', 'UK', 'Canada', 'Brazil', 'China'],
    rationale:
      'Classified as a possible human carcinogen (IARC Group 2B) causing renal and thyroid tumors in animal bioassays; banned across EU, UK, and Canada.',
    scorePenalty: 32,
  },
  {
    id: 'tartrazine',
    canonicalName: 'Tartrazine',
    codes: ['INS 102', 'E102'],
    patterns: [/\bins[\s-]*102\b/i, /\be[\s-]*102\b/i, /\btartrazine\b/i, /\bfd&c\s+yellow\s*#?5\b/i],
    banLevel: 'banned_restricted',
    badgeText: 'BANNED IN EU / US RESTRICTED',
    jurisdictions: ['EU (Mandatory Warning)', 'Norway', 'Austria'],
    rationale:
      'Requires mandatory EU warning ("may have an adverse effect on activity and attention in children"); linked to hyperactivity and histamine sensitivity.',
    scorePenalty: 22,
  },
  {
    id: 'sunset_yellow',
    canonicalName: 'Sunset Yellow FCF',
    codes: ['INS 110', 'E110'],
    patterns: [/\bins[\s-]*110\b/i, /\be[\s-]*110\b/i, /\bsunset\s+yellow\b/i, /\bfd&c\s+yellow\s*#?6\b/i],
    banLevel: 'banned_restricted',
    badgeText: 'BANNED IN EU / US RESTRICTED',
    jurisdictions: ['EU (Mandatory Warning)', 'Norway', 'Finland'],
    rationale:
      'Carries mandatory EU child neurobehavioral warning label and faces strict national restrictions in Nordic countries.',
    scorePenalty: 22,
  },
  {
    id: 'carmoisine',
    canonicalName: 'Carmoisine (Azorubine)',
    codes: ['INS 122', 'E122'],
    patterns: [/\bins[\s-]*122\b/i, /\be[\s-]*122\b/i, /\bcarmoisine\b/i, /\bazorubine\b/i],
    banLevel: 'banned_restricted',
    badgeText: 'BANNED IN EU / US RESTRICTED',
    jurisdictions: ['US (FDA Unapproved)', 'EU (Mandatory Warning)', 'Japan', 'Norway'],
    rationale:
      'Not approved for food use by the US FDA and Japan; carries mandatory EU child hyperactivity warning labeling.',
    scorePenalty: 24,
  },
  {
    id: 'allura_red',
    canonicalName: 'Allura Red AC',
    codes: ['INS 129', 'E129'],
    patterns: [/\bins[\s-]*129\b/i, /\be[\s-]*129\b/i, /\ballura\s+red\b/i, /\bfd&c\s+red\s*#?40\b/i],
    banLevel: 'banned_restricted',
    badgeText: 'BANNED IN EU / US RESTRICTED',
    jurisdictions: ['EU (Mandatory Warning)', 'Denmark', 'Belgium', 'Switzerland'],
    rationale:
      'Carries mandatory EU warning for adverse effects on children’s attention and activity; restricted in multiple European member states.',
    scorePenalty: 22,
  },
  {
    id: 'bha_bht',
    canonicalName: 'BHA / BHT Antioxidants',
    codes: ['INS 320', 'INS 321', 'E320', 'E321'],
    patterns: [
      /\bins[\s-]*320\b/i,
      /\be[\s-]*320\b/i,
      /\bins[\s-]*321\b/i,
      /\be[\s-]*321\b/i,
      /\bbutylated\s+hydroxyanisole\b/i,
      /\bbutylated\s+hydroxytoluene\b/i,
      /\bbha\b/i,
      /\bbht\b/i,
    ],
    banLevel: 'banned_restricted',
    badgeText: 'BANNED IN EU / US RESTRICTED',
    jurisdictions: ['EU (Restricted)', 'California Prop 65', 'Japan'],
    rationale:
      'Listed under California Prop 65 for carcinogenicity (BHA) and flagged in EU evaluations for endocrine-disrupting potential.',
    scorePenalty: 25,
  },
  {
    id: 'bvo',
    canonicalName: 'Brominated Vegetable Oil (BVO)',
    codes: ['INS 443', 'E443'],
    patterns: [/\bbrominated\s+vegetable\s+oil\b/i, /\bbvo\b/i, /\bins[\s-]*443\b/i, /\be[\s-]*443\b/i],
    banLevel: 'banned_restricted',
    badgeText: 'BANNED IN EU / US RESTRICTED',
    jurisdictions: ['US (FDA Revoked)', 'EU', 'UK', 'Japan'],
    rationale:
      'Revoked by the US FDA and banned in the EU and Japan due to bromine bioaccumulation and thyroid/neurological toxicity.',
    scorePenalty: 30,
  },
  {
    id: 'propyl_butyl_paraben',
    canonicalName: 'Propylparaben / Butylparaben',
    codes: ['E216', 'INS 216'],
    patterns: [
      /\bpropylparaben\b/i,
      /\bbutylparaben\b/i,
      /\bisobutylparaben\b/i,
      /\bisopropylparaben\b/i,
      /\bins[\s-]*216\b/i,
      /\be[\s-]*216\b/i,
    ],
    banLevel: 'banned_restricted',
    badgeText: 'BANNED IN EU / US RESTRICTED',
    jurisdictions: ['EU (Food Banned / Cosmetics Restricted)', 'Denmark'],
    rationale:
      'Propylparaben was removed from EU food use (E216) and long-chain parabens are banned/strictly capped in EU cosmetics over endocrine disruption.',
    scorePenalty: 26,
  },
  {
    id: 'triclosan',
    canonicalName: 'Triclosan',
    codes: ['TCS'],
    patterns: [/\btriclosan\b/i],
    banLevel: 'banned_restricted',
    badgeText: 'BANNED IN EU / US RESTRICTED',
    jurisdictions: ['US (FDA Consumer Wash Ban)', 'EU (Restricted)'],
    rationale:
      'Banned by the US FDA in OTC consumer antiseptic washes and restricted in the EU due to thyroid hormone disruption and antimicrobial resistance.',
    scorePenalty: 28,
  },
  {
    id: 'hydrogenated_oil',
    canonicalName: 'Hydrogenated Vegetable Oil (Trans Fats)',
    codes: ['Trans Fat'],
    patterns: [
      /\bpartially\s+hydrogenated\b/i,
      /\bhydrogenated\s+vegetable\s+oil\b/i,
      /\bvanaspati\b/i,
      /\btrans\s*fats?\b/i,
    ],
    banLevel: 'banned_restricted',
    badgeText: 'BANNED IN EU / US RESTRICTED',
    jurisdictions: ['US (FDA PHO Ban)', 'EU (2% Cap)', 'WHO Eliminate'],
    rationale:
      'Industrial partially hydrogenated oils are banned in the US and strictly capped in the EU because trans fatty acids elevate LDL cholesterol and CVD risk.',
    scorePenalty: 25,
  },
  {
    id: 'refined_palmolein',
    canonicalName: 'Refined Palmolein Oil',
    codes: ['Palm Oil'],
    patterns: [/\brefined\s+palmolein\b/i, /\bpalmolein\b/i, /\brefined\s+palm\s+oil\b/i, /\bpalm\s+oil\b/i],
    banLevel: 'scrutiny',
    badgeText: 'CLEAN-LABEL SCRUTINY',
    jurisdictions: ['EFSA 3-MCPD Scrutiny'],
    rationale:
      'High-temperature refining of palmolein generates 3-MCPD and glycidyl fatty acid esters flagged by EFSA, alongside high saturated palmitic acid load.',
    scorePenalty: 14,
  },
  {
    id: 'maltodextrin_scrutiny',
    canonicalName: 'Maltodextrin',
    codes: ['GI 110'],
    patterns: [/\bmaltodextrin\b/i],
    banLevel: 'scrutiny',
    badgeText: 'CLEAN-LABEL SCRUTINY',
    jurisdictions: ['Metabolic / Clean-Label Scrutiny'],
    rationale:
      'Ultra-processed starch filler (Glycemic Index ~110) linked to rapid postprandial glucose spikes and gut microbiome perturbation.',
    scorePenalty: 15,
  },
  {
    id: 'hfcs_scrutiny',
    canonicalName: 'High-Fructose Corn Syrup (HFCS)',
    codes: ['HFCS'],
    patterns: [/\bhigh[-\s]*fructose\s+corn\s+syrup\b/i, /\bhfcs\b/i, /\bcorn\s+syrup\s+solids\b/i],
    banLevel: 'scrutiny',
    badgeText: 'CLEAN-LABEL SCRUTINY',
    jurisdictions: ['Metabolic / Clean-Label Scrutiny'],
    rationale:
      'Industrial fructose-glucose syrup associated with hepatic lipogenesis, insulin resistance, and metabolic syndrome risk.',
    scorePenalty: 16,
  },
  {
    id: 'sls_scrutiny',
    canonicalName: 'Sodium Lauryl Sulfate (SLS)',
    codes: ['SLS / SLES'],
    patterns: [/\bsodium\s+lauryl\s+sulfate\b/i, /\bsodium\s+laureth\s+sulfate\b/i, /\bsls\b/i, /\bsles\b/i],
    banLevel: 'scrutiny',
    badgeText: 'CLEAN-LABEL SCRUTINY',
    jurisdictions: ['Dermatological Scrutiny'],
    rationale:
      'Harsh anionic surfactant known to denature stratum corneum proteins, deplete barrier lipids, and trigger irritant contact dermatitis.',
    scorePenalty: 15,
  },
];

export function evaluateRegulatoryBans(ingredientsText: string): {
  matches: RegulatoryMatch[];
  totalPenalty: number;
} {
  if (!ingredientsText || !ingredientsText.trim()) {
    return { matches: [], totalPenalty: 0 };
  }

  const matches: RegulatoryMatch[] = [];
  let totalPenalty = 0;

  for (const entry of REGULATORY_DATABASE) {
    if (entry.patterns.some((re) => re.test(ingredientsText))) {
      matches.push({
        id: entry.id,
        canonicalName: entry.canonicalName,
        codeLabel: entry.codes[0] ?? entry.canonicalName,
        banLevel: entry.banLevel,
        badgeText: entry.badgeText,
        jurisdictions: entry.jurisdictions,
        rationale: entry.rationale,
      });
      totalPenalty += entry.scorePenalty;
    }
  }

  return { matches, totalPenalty };
}
