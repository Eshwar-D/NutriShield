import type {
  AuditFlag,
  CartAuditResponse,
  CartItemInput,
  CheckoutSummaryResponse,
  CheckoutVerdictLevel,
  CumulativeAdditiveAlert,
  ExtensionStatusResponse,
  GreenwashingAlert,
  HealthProfile,
  ItemAuditSummary,
  RiskSeverity,
  SubstituteOption,
} from '../types';
import { API_BASE_URL } from './profileStorage';
import { isExtensionContextValid, safeSendMessage } from './chromeSafe';
import {
  computeCompositeAlternativeRank,
  getLocalBest4ForItem,
  runLocalCartAudit,
  runLocalFallbackAudit,
} from './localFallbackAudit';
import {
  buildAmazonCategoryQuery,
  parseAmazonProductHtml,
  parseAmazonSearchHtml,
} from '../extractors/amazonHtmlUtils';

export const DEMO_SAMPLE_CART: CartItemInput[] = [
  {
    id: 'demo-oats-01',
    name: 'NutriMorning "Sugar-Free" Instant Oats',
    brand: 'NutriMorning',
    category: 'Breakfast Oats',
    price_inr: 240,
    qty: 1,
    rating: 4.1,
    claims: ['Sugar-Free', '100% Natural'],
    ingredients: 'Rolled Oats, Maltodextrin, Preservative (INS 211), Artificial Flavour',
  },
  {
    id: 'demo-ketchup-02',
    name: 'TangyZest Classic Tomato Ketchup',
    brand: 'TangyZest',
    category: 'Sauces & Condiments',
    price_inr: 140,
    qty: 1,
    rating: 4.0,
    claims: ['100% Natural'],
    ingredients:
      'Tomato Paste, Sugar, Salt, Refined Palmolein Oil, Preservative (INS 211), Tartrazine (INS 102)',
  },
  {
    id: 'demo-shampoo-03',
    name: 'SilkCare "Gentle & Hypoallergenic" Daily Shampoo',
    brand: 'SilkCare',
    category: 'Personal Care',
    price_inr: 320,
    qty: 1,
    rating: 3.9,
    claims: ['Gentle & Hypoallergenic', '100% Natural'],
    ingredients:
      'Aqua, Sodium Lauryl Sulfate (SLS), Cocamidopropyl Betaine, Parfum, Propylparaben, Triclosan',
  },
  {
    id: 'demo-bev-04',
    name: 'Organic India Tulsi Pure Green Infusion',
    brand: 'Organic India',
    category: 'Beverages',
    price_inr: 68,
    qty: 1,
    rating: 4.7,
    claims: ['Organic', 'Zero Additives'],
    ingredients:
      'Organic Rama Tulsi (35%), Krishna Tulsi (30%), Vana Tulsi (20%), Organic Green Tea (15%)',
  },
];

function parseSeverity(raw: unknown): RiskSeverity {
  if (raw === 'high' || raw === 'HIGH') return 'high';
  if (raw === 'moderate' || raw === 'MODERATE') return 'moderate';
  return 'safe';
}

function normalizeBackendResponse(
  raw: Record<string, unknown>,
  originalItems: CartItemInput[],
  profile: HealthProfile,
): CartAuditResponse | null {
  const rawItemAudits =
    (Array.isArray(raw.itemAudits) ? raw.itemAudits : null) ??
    (Array.isArray(raw.item_audits) ? raw.item_audits : null) ??
    (Array.isArray(raw.items) ? raw.items : null);

  if (!rawItemAudits) {
    return null;
  }

  const itemAudits: ItemAuditSummary[] = rawItemAudits.map((entry, idx) => {
    const obj = (entry ?? {}) as Record<string, unknown>;
    const rawItem = (obj.item && typeof obj.item === 'object' ? obj.item : obj) as Record<
      string,
      unknown
    >;
    const fallbackItem = originalItems[idx] ?? {
      id: String(rawItem.id ?? `item-${idx}`),
      name: String(rawItem.name ?? 'Product'),
      category: String(rawItem.category ?? 'General'),
      price_inr: Number(rawItem.price_inr ?? rawItem.price ?? 0),
      qty: Number(rawItem.qty ?? 1),
      claims: [],
      ingredients: String(rawItem.ingredients ?? ''),
    };

    const item: CartItemInput = {
      id: String(rawItem.id ?? fallbackItem.id),
      name: String(rawItem.name ?? fallbackItem.name),
      brand: typeof rawItem.brand === 'string' ? rawItem.brand : fallbackItem.brand,
      category: String(rawItem.category ?? fallbackItem.category),
      price_inr: Number(rawItem.price_inr ?? rawItem.price ?? fallbackItem.price_inr),
      qty: Number(rawItem.qty ?? fallbackItem.qty ?? 1),
      claims: Array.isArray(rawItem.claims)
        ? rawItem.claims.filter((c): c is string => typeof c === 'string')
        : fallbackItem.claims,
      ingredients: String(rawItem.ingredients ?? fallbackItem.ingredients),
      asin: fallbackItem.asin,
      productUrl: fallbackItem.productUrl,
      imageUrls: fallbackItem.imageUrls,
      rating: fallbackItem.rating,
      reviewCount: fallbackItem.reviewCount,
    };

    const localEnrich = runLocalFallbackAudit(item.ingredients, item.claims, profile, undefined, {
      productName: item.name,
      brand: item.brand,
    });

    const rawFlags = Array.isArray(obj.riskFlags)
      ? obj.riskFlags
      : Array.isArray(obj.risk_flags)
        ? obj.risk_flags
        : [];
    const riskFlags: AuditFlag[] = rawFlags.map((f) => {
      const fObj = (f ?? {}) as Record<string, unknown>;
      return {
        compound: String(fObj.compound ?? fObj.canonicalName ?? fObj.canonical_name ?? 'Flagged Compound'),
        canonicalName: String(fObj.canonicalName ?? fObj.canonical_name ?? fObj.compound ?? ''),
        insCode:
          typeof fObj.insCode === 'string'
            ? fObj.insCode
            : typeof fObj.ins_code === 'string'
              ? fObj.ins_code
              : undefined,
        severity: parseSeverity(fObj.severity),
        rationale: String(fObj.rationale ?? fObj.reason ?? ''),
        isProfileTrigger: Boolean(fObj.isProfileTrigger ?? fObj.is_profile_trigger),
      };
    });

    const rawGreenwashing = Array.isArray(obj.greenwashingAlerts)
      ? obj.greenwashingAlerts
      : Array.isArray(obj.greenwashing_alerts)
        ? obj.greenwashing_alerts
        : [];
    const greenwashingAlerts: GreenwashingAlert[] = rawGreenwashing.map((g) => {
      const gObj = (g ?? {}) as Record<string, unknown>;
      return {
        claim: String(gObj.claim ?? ''),
        contradictedBy: String(gObj.contradictedBy ?? gObj.contradicted_by ?? ''),
        rationale: String(gObj.rationale ?? ''),
      };
    });

    const rawSubs = Array.isArray(obj.substitutes) ? obj.substitutes : [];
    const substitutes: SubstituteOption[] = rawSubs.slice(0, 4).map((s, sIdx) => {
      const sObj = (s ?? {}) as Record<string, unknown>;
      const subName = String(sObj.name ?? 'Safe Substitute');
      const subBrand = typeof sObj.brand === 'string' ? sObj.brand : undefined;
      const subIng = String(sObj.ingredients ?? '');
      const subClaims = Array.isArray(sObj.claims)
        ? sObj.claims.filter((c): c is string => typeof c === 'string')
        : [];
      const subAudit = runLocalFallbackAudit(subIng, subClaims, profile, undefined, {
        productName: subName,
        brand: subBrand,
      });
      const subPrice = Number(sObj.price_inr ?? sObj.price ?? 0);
      const computedDelta =
        item.price_inr > 0
          ? Math.round(((subPrice - item.price_inr) / item.price_inr) * 1000) / 10
          : 0;

      return {
        id: String(sObj.id ?? `${item.id}-sub-${sIdx}`),
        name: subName,
        brand: subBrand,
        category: String(sObj.category ?? item.category),
        price_inr: subPrice,
        price_delta_pct: Number(sObj.price_delta_pct ?? sObj.priceDeltaPct ?? computedDelta),
        claims: subClaims,
        ingredients: subIng,
        cleanLabelScore: Number(
          sObj.clean_label_score ?? sObj.cleanLabelScore ?? subAudit.cleanLabelScore,
        ),
        labReport: subAudit.labReport,
        rating: typeof sObj.rating === 'number' ? sObj.rating : undefined,
      };
    });

    const rawTokens = Array.isArray(obj.normalizedTokens)
      ? obj.normalizedTokens
      : Array.isArray(obj.normalized_tokens)
        ? obj.normalized_tokens
        : [];

    const hasBackendProfileTrigger = riskFlags.some(
      (f) => f.severity === 'high' || f.isProfileTrigger,
    );
    const disqualified =
      localEnrich.disqualified ||
      hasBackendProfileTrigger ||
      localEnrich.regulatoryAlerts.some((r) => r.banLevel === 'banned_restricted');

    const cleanLabelScore = disqualified
      ? 0
      : Number(obj.clean_label_score ?? obj.cleanLabelScore ?? localEnrich.cleanLabelScore);

    const isFlagged =
      disqualified ||
      riskFlags.length > 0 ||
      greenwashingAlerts.length > 0 ||
      localEnrich.regulatoryAlerts.length > 0 ||
      cleanLabelScore < 75;

    const finalSubstitutes =
      substitutes.length > 0 ? substitutes : isFlagged ? getLocalBest4ForItem(item, profile) : [];

    const overallSeverity =
      obj.overallSeverity || obj.overall_severity
        ? parseSeverity(obj.overallSeverity ?? obj.overall_severity)
        : disqualified ||
            riskFlags.some((f) => f.severity === 'high') ||
            greenwashingAlerts.length > 0
          ? 'high'
          : riskFlags.some((f) => f.severity === 'moderate') || cleanLabelScore < 75
            ? 'moderate'
            : 'safe';

    return {
      item,
      overallSeverity,
      cleanLabelScore,
      disqualified,
      honestyIssues: localEnrich.honestyIssues,
      labReport: localEnrich.labReport,
      regulatoryAlerts: localEnrich.regulatoryAlerts,
      normalizedTokens:
        rawTokens.length > 0
          ? rawTokens.filter((t): t is string => typeof t === 'string')
          : localEnrich.normalizedTokens,
      riskFlags,
      greenwashingAlerts,
      substitutes: finalSubstitutes,
      isFlagged,
    };
  });

  const rawCumulative = Array.isArray(raw.cumulativeAlerts)
    ? raw.cumulativeAlerts
    : Array.isArray(raw.cumulative_alerts)
      ? raw.cumulative_alerts
      : [];

  const cumulativeAlerts: CumulativeAdditiveAlert[] = rawCumulative.map((c) => {
    const cObj = (c ?? {}) as Record<string, unknown>;
    const count = Number(cObj.itemCount ?? cObj.item_count ?? 2);
    return {
      additiveClass: (cObj.additiveClass ?? cObj.additive_class ?? 'benzoate') as CumulativeAdditiveAlert['additiveClass'],
      label: String(cObj.label ?? 'Additive Class'),
      itemCount: count,
      itemNames: Array.isArray(cObj.itemNames)
        ? cObj.itemNames.filter((n): n is string => typeof n === 'string')
        : Array.isArray(cObj.item_names)
          ? cObj.item_names.filter((n): n is string => typeof n === 'string')
          : [],
      severity: count >= 3 || cObj.severity === 'high' ? 'high' : 'moderate',
      rationale: String(cObj.rationale ?? ''),
    };
  });

  const originalTotalInr = Number(
    raw.originalTotalInr ??
      raw.original_total_inr ??
      itemAudits.reduce((sum, a) => sum + a.item.price_inr * (a.item.qty ?? 1), 0),
  );

  const optimizedTotalInr = Number(
    raw.optimizedTotalInr ??
      raw.optimized_total_inr ??
      itemAudits.reduce((sum, a) => {
        const qty = a.item.qty ?? 1;
        const bestSub = a.substitutes[0];
        return sum + (bestSub ? bestSub.price_inr : a.item.price_inr) * qty;
      }, 0),
  );

  const budgetDeltaPct = Number(
    raw.budgetDeltaPct ??
      raw.budget_delta_pct ??
      (originalTotalInr > 0
        ? Math.round(((optimizedTotalInr - originalTotalInr) / originalTotalInr) * 1000) / 10
        : 0),
  );

  const totalRisks = Number(
    raw.totalRisks ??
      raw.total_risks ??
      itemAudits.reduce(
        (sum, a) =>
          sum +
          a.riskFlags.length +
          a.greenwashingAlerts.length +
          a.regulatoryAlerts.filter((r) => r.banLevel === 'banned_restricted').length,
        0,
      ) + cumulativeAlerts.length,
  );

  const avgScore =
    itemAudits.length > 0
      ? Math.round(
          itemAudits.reduce((sum, a) => sum + a.cleanLabelScore, 0) / itemAudits.length,
        )
      : 100;

  return {
    source: 'backend',
    totalRisks,
    originalTotalInr,
    optimizedTotalInr,
    budgetDeltaPct,
    averageCleanLabelScore: avgScore,
    cumulativeAlerts,
    itemAudits,
  };
}

export async function auditCartOrItem(
  items: CartItemInput[],
  profile: HealthProfile,
  token: string | null,
): Promise<CartAuditResponse> {
  const safeItems = Array.isArray(items) ? items : [];
  if (safeItems.length === 0) {
    return runLocalCartAudit([], profile);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 2500);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE_URL}/api/audit-cart`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        items: safeItems,
        profile,
      }),
      signal: controller.signal,
    });

    if (response.ok) {
      const data = (await response.json()) as Record<string, unknown>;
      const normalized = normalizeBackendResponse(data, safeItems, profile);
      if (normalized) {
        return normalized;
      }
    }
  } catch {
    // Backend unavailable, timed out, or blocked — fall back to deterministic local engine
  } finally {
    clearTimeout(timeoutId);
  }

  return runLocalCartAudit(safeItems, profile);
}

async function fetchHtmlViaBackground(url: string): Promise<string> {
  if (isExtensionContextValid()) {
    const resp = await safeSendMessage<ExtensionStatusResponse>({
      type: 'NUTRISHIELD_FETCH_HTML',
      url,
    });

    if (resp?.ok && typeof resp.html === 'string') {
      return resp.html;
    }

    if (resp?.error) {
      throw new Error(resp.error);
    }
  }

  // Fallback to direct fetch (e.g. same-origin Amazon tab or invalidated extension context)
  const res = await fetch(url, { credentials: 'include' });
  if (!res.ok) {
    throw new Error(`Fetch returned HTTP ${res.status}`);
  }
  return res.text();
}

export async function findAmazonAlternatives(params: {
  productName: string;
  brand?: string;
  category?: string;
  priceInr: number;
  currentAsin?: string;
  profile: HealthProfile;
  token: string | null;
}): Promise<{ query: string; substitutes: SubstituteOption[] }> {
  const { productName, brand, category, priceInr, currentAsin, profile, token } = params;
  const query = buildAmazonCategoryQuery(productName, brand, category);

  console.log('[NutriShield] Extracted price INR:', priceInr);
  console.log('[NutriShield] Generated search query:', query);

  if (!query) {
    return { query, substitutes: [] };
  }

  const searchUrl = `https://www.amazon.in/s?k=${encodeURIComponent(query)}`;
  const searchHtml = await fetchHtmlViaBackground(searchUrl);

  const allParsed = parseAmazonSearchHtml(searchHtml).filter(
    (c) => c.asin.toUpperCase() !== (currentAsin ?? '').toUpperCase(),
  );
  console.log('[NutriShield] Search results parsed:', allParsed.length);

  let selectedCandidates = allParsed;
  let activeMin = 0;
  let activeMax = Number.POSITIVE_INFINITY;

  if (priceInr > 0) {
    activeMin = priceInr * 0.75;
    activeMax = priceInr * 1.25;
    selectedCandidates = allParsed.filter(
      (c) => c.priceInr >= activeMin && c.priceInr <= activeMax,
    );
    console.log('[NutriShield] Candidates passing ±25% price filter:', selectedCandidates.length);
  } else {
    console.log('[NutriShield] Price is 0 — skipping ±25% price ceiling.');
  }

  // Inspect top 6 candidates within ±25% to rank and return the Best 4
  const topCandidates = selectedCandidates.slice(0, 6);
  const ranked: Array<SubstituteOption & { _rank: number }> = [];

  for (const candidate of topCandidates) {
    try {
      const dpHtml = await fetchHtmlViaBackground(candidate.url);
      const parsed = parseAmazonProductHtml(dpHtml);
      const effectivePrice = parsed.priceInr > 0 ? parsed.priceInr : candidate.priceInr;

      if (priceInr > 0 && (effectivePrice < activeMin || effectivePrice > activeMax)) {
        continue;
      }

      const candidateItem: CartItemInput = {
        id: candidate.asin,
        asin: candidate.asin,
        name: parsed.title || candidate.title,
        brand: parsed.brand,
        category: category || 'Grocery & Personal Care',
        price_inr: effectivePrice,
        qty: 1,
        claims: parsed.claims,
        ingredients: parsed.ingredients,
        productUrl: candidate.url,
        rating: parsed.rating ?? candidate.rating,
        reviewCount: parsed.reviewCount ?? candidate.reviewCount,
      };

      const audit = await auditCartOrItem([candidateItem], profile, token);
      const firstItemAudit = audit.itemAudits[0];
      if (!firstItemAudit || firstItemAudit.disqualified) continue;

      const hasBans = firstItemAudit.regulatoryAlerts.some(
        (r) => r.banLevel === 'banned_restricted',
      );
      const isClean =
        firstItemAudit.riskFlags.length === 0 &&
        firstItemAudit.greenwashingAlerts.length === 0 &&
        !hasBans;

      if (!isClean) continue;

      const deltaPct =
        priceInr > 0
          ? Math.round(((effectivePrice - priceInr) / priceInr) * 1000) / 10
          : 0;

      const rank = computeCompositeAlternativeRank({
        cleanLabelScore: firstItemAudit.cleanLabelScore,
        labReport: firstItemAudit.labReport,
        rating: candidateItem.rating,
      });

      ranked.push({
        id: candidate.asin,
        asin: candidate.asin,
        name: candidateItem.name,
        brand: candidateItem.brand,
        category: candidateItem.category,
        price_inr: effectivePrice,
        price_delta_pct: deltaPct,
        claims: candidateItem.claims,
        ingredients: candidateItem.ingredients,
        url: candidate.url,
        product_url: candidate.product_url || candidate.url,
        image_url: candidate.image_url || parsed.image_url,
        safetyBadge:
          parsed.ingredients.trim().length > 0
            ? 'Verified Clean'
            : 'Clean Title (Verify Label)',
        cleanLabelScore: firstItemAudit.cleanLabelScore,
        labReport: firstItemAudit.labReport,
        rating: candidateItem.rating,
        reviewCount: candidateItem.reviewCount,
        _rank: rank,
      });
    } catch {
      // Skip candidate page if fetch or parse fails
    }
  }

  const best4 = ranked
    .sort((a, b) => b._rank - a._rank)
    .slice(0, 4)
    .map(({ _rank: _unused, ...rest }) => rest);

  return { query, substitutes: best4 };
}

export async function enrichAmazonCartItems(
  items: CartItemInput[],
): Promise<CartItemInput[]> {
  const safeItems = Array.isArray(items) ? items : [];
  if (safeItems.length === 0) return [];

  const enriched = await Promise.all(
    safeItems.map(async (item) => {
      const targetUrl = item.product_url || item.productUrl || (item.asin ? `https://www.amazon.in/dp/${item.asin}` : '');
      if (!targetUrl || (item.ingredients && item.ingredients.trim().length > 0)) {
        return item;
      }

      try {
        const dpHtml = await fetchHtmlViaBackground(targetUrl);
        const parsed = parseAmazonProductHtml(dpHtml);
        return {
          ...item,
          name: item.name || parsed.title,
          brand: item.brand || parsed.brand,
          price_inr: item.price_inr > 0 ? item.price_inr : parsed.priceInr,
          claims: parsed.claims.length > 0 ? parsed.claims : item.claims,
          ingredients: parsed.ingredients || item.ingredients,
          image_url: item.image_url || parsed.image_url,
          rating: parsed.rating ?? item.rating,
          reviewCount: parsed.reviewCount ?? item.reviewCount,
        };
      } catch {
        return item;
      }
    }),
  );

  console.log('[NutriShield] Enriched Amazon cart items with product details:', enriched.length);
  return enriched;
}

export function synthesizeLocalCheckoutSummary(
  audit: CartAuditResponse,
): CheckoutSummaryResponse {
  const safeAudits = Array.isArray(audit.itemAudits) ? audit.itemAudits : [];
  const safeCumulative = Array.isArray(audit.cumulativeAlerts) ? audit.cumulativeAlerts : [];

  const bannedSet = new Set<string>();
  const honestyIssuesSet = new Set<string>();
  let highRiskItemCount = 0;
  let moderateItemCount = 0;
  let swappableCount = 0;
  let projectedScoreSum = 0;

  for (const entry of safeAudits) {
    if (entry.overallSeverity === 'high' || entry.disqualified) highRiskItemCount += 1;
    else if (entry.overallSeverity === 'moderate') moderateItemCount += 1;

    for (const reg of entry.regulatoryAlerts ?? []) {
      if (reg.banLevel === 'banned_restricted') {
        bannedSet.add(`${reg.canonicalName} (${reg.jurisdictions[0] ?? 'EU/US'})`);
      }
    }

    for (const issue of entry.honestyIssues ?? []) {
      honestyIssuesSet.add(`${entry.item.name}: ${issue}`);
    }

    const bestSub = (entry.substitutes ?? [])[0];
    if (entry.isFlagged && bestSub) {
      swappableCount += 1;
      projectedScoreSum += bestSub.cleanLabelScore;
    } else {
      projectedScoreSum += entry.cleanLabelScore;
    }
  }

  const bannedAdditivesFound = Array.from(bannedSet);
  const brandHonestyIssues = Array.from(honestyIssuesSet);
  const currentAvgScore = audit.averageCleanLabelScore ?? 100;
  const projectedAvgScore =
    safeAudits.length > 0 ? Math.round(projectedScoreSum / safeAudits.length) : 100;
  const potentialSavingsInr = Math.round((audit.originalTotalInr - audit.optimizedTotalInr) * 100) / 100;

  let verdictLevel: CheckoutVerdictLevel = 'recommended';
  let verdictLabel = 'Recommended';

  if (
    highRiskItemCount > 0 ||
    bannedAdditivesFound.length > 0 ||
    safeCumulative.some((c) => c.severity === 'high') ||
    currentAvgScore < 60
  ) {
    verdictLevel = 'high_risk';
    verdictLabel = 'High Health Risk — Swap Recommended';
  } else if (
    moderateItemCount > 0 ||
    safeCumulative.length > 0 ||
    brandHonestyIssues.length > 0 ||
    currentAvgScore < 80
  ) {
    verdictLevel = 'caution';
    verdictLabel = 'Proceed with Caution';
  }

  const cumulativeLoadSummary =
    safeCumulative.length > 0
      ? `${safeCumulative.length} overlapping preservative/additive ${
          safeCumulative.length === 1 ? 'class' : 'classes'
        } detected across multiple basket items (${safeCumulative
          .map((c) => c.label)
          .join(', ')}).`
      : 'No overlapping multi-product preservative classes detected across this basket.';

  const parts: string[] = [];
  if (safeAudits.length === 0) {
    parts.push('Your basket is currently empty. Add items to generate a holistic checkout verdict.');
  } else if (verdictLevel === 'recommended') {
    parts.push(
      `All ${safeAudits.length} basket items meet clean-label, brand honesty, and active health profile standards with an average Clean-Label Score of ${currentAvgScore}/100.`,
    );
  } else {
    parts.push(
      `Out of ${safeAudits.length} basket items, ${highRiskItemCount} carry high health or regulatory risks and ${moderateItemCount} carry moderate clean-label concerns (Avg Score: ${currentAvgScore}/100).`,
    );
    if (bannedAdditivesFound.length > 0) {
      parts.push(
        `Internationally restricted compounds detected: ${bannedAdditivesFound.join(', ')}.`,
      );
    }
    if (brandHonestyIssues.length > 0) {
      parts.push(
        `${brandHonestyIssues.length} brand honesty or synthetic-filler ${
          brandHonestyIssues.length === 1 ? 'issue' : 'issues'
        } flagged across front-of-pack claims and ingredient lists.`,
      );
    }
    if (swappableCount > 0) {
      const budgetNote =
        potentialSavingsInr > 0
          ? `saving ₹${Math.round(potentialSavingsInr)}`
          : potentialSavingsInr < 0
            ? `adding only ₹${Math.abs(Math.round(potentialSavingsInr))} (${Math.abs(audit.budgetDeltaPct).toFixed(1)}%)`
            : 'at zero extra cost';
      parts.push(
        `Switching ${swappableCount} flagged ${
          swappableCount === 1 ? 'item' : 'items'
        } to #1 Best 4 alternatives raises your basket Clean-Label Score to ${projectedAvgScore}/100 while ${budgetNote}.`,
      );
    }
  }

  return {
    source: 'local-fallback',
    verdictLevel,
    verdictLabel,
    summaryText: parts.join(' '),
    cumulativeLoadSummary,
    bannedAdditivesFound,
    brandHonestyIssues,
    currentAvgScore,
    projectedAvgScore,
    originalTotalInr: audit.originalTotalInr,
    optimizedTotalInr: audit.optimizedTotalInr,
    potentialSavingsInr,
    swappableCount,
  };
}

export async function fetchCheckoutSummary(
  audit: CartAuditResponse,
  profile: HealthProfile,
  token: string | null,
): Promise<CheckoutSummaryResponse> {
  const localFallback = synthesizeLocalCheckoutSummary(audit);
  const safeAudits = Array.isArray(audit.itemAudits) ? audit.itemAudits : [];
  if (safeAudits.length === 0) {
    return localFallback;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 2500);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE_URL}/api/checkout-summary`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        items: safeAudits.map((a) => a.item),
        item_audits: safeAudits,
        cumulative_alerts: audit.cumulativeAlerts,
        original_total_inr: audit.originalTotalInr,
        optimized_total_inr: audit.optimizedTotalInr,
        average_clean_label_score: audit.averageCleanLabelScore,
        profile,
      }),
      signal: controller.signal,
    });

    if (response.ok) {
      const data = (await response.json()) as Record<string, unknown>;
      const rawVerdict = String(data.verdict_level ?? data.verdictLevel ?? '').toLowerCase();
      const verdictLevel: CheckoutVerdictLevel =
        rawVerdict === 'high_risk'
          ? 'high_risk'
          : rawVerdict === 'caution'
            ? 'caution'
            : rawVerdict === 'recommended'
              ? 'recommended'
              : localFallback.verdictLevel;

      return {
        source: 'backend',
        verdictLevel,
        verdictLabel: String(data.verdict_label ?? data.verdictLabel ?? localFallback.verdictLabel),
        summaryText: String(data.summary_text ?? data.summaryText ?? localFallback.summaryText),
        cumulativeLoadSummary: String(
          data.cumulative_load_summary ??
            data.cumulativeLoadSummary ??
            localFallback.cumulativeLoadSummary,
        ),
        bannedAdditivesFound: Array.isArray(data.banned_additives_found)
          ? data.banned_additives_found.filter((x): x is string => typeof x === 'string')
          : localFallback.bannedAdditivesFound,
        brandHonestyIssues: Array.isArray(data.brand_honesty_issues)
          ? data.brand_honesty_issues.filter((x): x is string => typeof x === 'string')
          : localFallback.brandHonestyIssues,
        currentAvgScore: Number(
          data.current_avg_score ?? data.currentAvgScore ?? localFallback.currentAvgScore,
        ),
        projectedAvgScore: Number(
          data.projected_avg_score ?? data.projectedAvgScore ?? localFallback.projectedAvgScore,
        ),
        originalTotalInr: localFallback.originalTotalInr,
        optimizedTotalInr: localFallback.optimizedTotalInr,
        potentialSavingsInr: localFallback.potentialSavingsInr,
        swappableCount: localFallback.swappableCount,
      };
    }
  } catch {
    // Backend unavailable — return deterministic local synthesis
  } finally {
    clearTimeout(timeoutId);
  }

  return localFallback;
}
