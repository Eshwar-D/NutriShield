import type { AuditFlag, GreenwashingAlert } from '../types';
import type { RegulatoryMatch } from '../data/regulatoryDb';
import type { LabReportRecord } from '../data/labReportsDb';

export interface CleanLabelScoreInput {
  ingredientsText: string;
  normalizedTokens: string[];
  riskFlags: AuditFlag[];
  greenwashingAlerts: GreenwashingAlert[];
  regulatoryAlerts: RegulatoryMatch[];
  labReport: LabReportRecord | null;
  hasActiveProfileTrigger: boolean;
}

export interface CleanLabelScoreResult {
  score: number;
  disqualified: boolean;
  disqualificationReason?: string;
  honestyIssues: string[];
  disclosesPercentages: boolean;
}

const PERCENTAGE_DISCLOSURE_RE = /\(\s*\d+(?:\.\d+)?\s*%\s*\)|\b100%\s+[a-z]{3,}/i;
const INS_OR_E_CODE_RE = /\b(?:ins|e)[\s-]*\d{3,4}[a-z]?\b/gi;
const SYNTHETIC_FILLER_PATTERNS: RegExp[] = [
  /\bartificial\s+flavou?r/i,
  /\bartificial\s+colou?r/i,
  /\bparfum\b/i,
  /\bfragrance\b/i,
  /\bmethylparaben\b/i,
  /\bpropylparaben\b/i,
  /\bbutylparaben\b/i,
  /\bsodium\s+lauryl\s+sulfate\b/i,
  /\bsodium\s+laureth\s+sulfate\b/i,
  /\bsls\b/i,
  /\bsles\b/i,
];

export function scoreCleanLabelAndHonesty(
  input: CleanLabelScoreInput,
): CleanLabelScoreResult {
  const {
    ingredientsText,
    normalizedTokens,
    riskFlags,
    greenwashingAlerts,
    regulatoryAlerts,
    labReport,
    hasActiveProfileTrigger,
  } = input;

  const honestyIssues: string[] = [];

  for (const gw of greenwashingAlerts) {
    honestyIssues.push(`Deceptive claim "${gw.claim}" contradicted by ${gw.contradictedBy}`);
  }

  // Disqualification rules: active health profile trigger OR EU/US banned chemical
  const bannedMatches = regulatoryAlerts.filter((r) => r.banLevel === 'banned_restricted');
  if (hasActiveProfileTrigger) {
    return {
      score: 0,
      disqualified: true,
      disqualificationReason: 'Triggers active personal health profile sensitivity.',
      honestyIssues,
      disclosesPercentages: PERCENTAGE_DISCLOSURE_RE.test(ingredientsText),
    };
  }

  if (bannedMatches.length > 0) {
    return {
      score: 0,
      disqualified: true,
      disqualificationReason: `Contains EU/US restricted substance (${bannedMatches
        .map((b) => b.canonicalName)
        .join(', ')}).`,
      honestyIssues,
      disclosesPercentages: PERCENTAGE_DISCLOSURE_RE.test(ingredientsText),
    };
  }

  let score = 92;

  // 1. Brand & Labeling Honesty (+Bonus / -Heavy Penalty)
  const disclosesPercentages = PERCENTAGE_DISCLOSURE_RE.test(ingredientsText);
  const insMatches = ingredientsText.match(INS_OR_E_CODE_RE) ?? [];

  if (disclosesPercentages && insMatches.length === 0 && greenwashingAlerts.length === 0) {
    score += 6;
  }

  if (greenwashingAlerts.length > 0) {
    score -= greenwashingAlerts.length * 28;
  }

  if (insMatches.length > 0) {
    score -= Math.min(24, insMatches.length * 8);
    honestyIssues.push(`Uses ${insMatches.length} INS/E-number chemical additive code(s)`);
  }

  // 2. Genuine Natural Ingredients vs. Synthetic Fillers
  const scrutinyAlerts = regulatoryAlerts.filter((r) => r.banLevel === 'scrutiny');
  for (const scrutiny of scrutinyAlerts) {
    score -= 16;
    honestyIssues.push(`Contains ${scrutiny.canonicalName}`);
  }

  let syntheticFillerHits = 0;
  for (const pat of SYNTHETIC_FILLER_PATTERNS) {
    if (pat.test(ingredientsText)) {
      syntheticFillerHits += 1;
    }
  }
  if (syntheticFillerHits > 0) {
    score -= Math.min(30, syntheticFillerHits * 12);
    honestyIssues.push('Contains synthetic surfactant, fragrance, or artificial flavouring');
  }

  // Moderate non-profile additive flags
  for (const flag of riskFlags) {
    if (flag.severity === 'moderate') {
      score -= 6;
    }
  }

  // Ingredient list length: reward concise whole-food formulations, penalize ultra-processed lists
  const tokenCount = normalizedTokens.length;
  if (tokenCount > 0 && tokenCount <= 5 && scrutinyAlerts.length === 0 && syntheticFillerHits === 0) {
    score += 4;
  } else if (tokenCount > 20) {
    score -= 12;
  } else if (tokenCount > 12) {
    score -= 6;
  }

  // Lab verification boost
  if (labReport) {
    score += 4;
  }

  const finalScore = Math.max(0, Math.min(100, Math.round(score)));

  return {
    score: finalScore,
    disqualified: false,
    honestyIssues,
    disclosesPercentages,
  };
}
