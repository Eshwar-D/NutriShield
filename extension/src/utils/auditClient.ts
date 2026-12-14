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
  IngredientSource,
  ItemAuditSummary,
  ProductAiSummaryResult,
  ResolveIngredientsResult,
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
  isBotOrCaptchaHtml,
  parseAmazonProductHtml,
  parseAmazonSearchHtml,
} from '../extractors/amazonHtmlUtils';
import {
  parseFlipkartProductDoc,
  parseFlipkartSearchHtml,
} from '../extractors/flipkartExtractor';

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
      ingredientSource: fallbackItem.ingredientSource,
      asin: fallbackItem.asin,
      pid: fallbackItem.pid,
      productUrl: fallbackItem.productUrl,
      product_url: fallbackItem.product_url,
      image_url: fallbackItem.image_url,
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
      const backendProductUrl =
        typeof sObj.product_url === 'string'
          ? sObj.product_url
          : typeof sObj.productUrl === 'string'
            ? sObj.productUrl
            : typeof sObj.url === 'string'
              ? sObj.url
              : undefined;
      const backendImageUrl =
        typeof sObj.image_url === 'string' ? sObj.image_url : undefined;
      const backendLabReport =
        sObj.labReport !== undefined
          ? (sObj.labReport as SubstituteOption['labReport'])
          : sObj.lab_report !== undefined
            ? (sObj.lab_report as SubstituteOption['labReport'])
            : subAudit.labReport;

      return {
        id: String(sObj.id ?? `${item.id}-sub-${sIdx}`),
        name: subName,
        brand: subBrand,
        category: String(sObj.category ?? item.category),
        price_inr: subPrice,
        price_delta_pct: Number(sObj.price_delta_pct ?? sObj.priceDeltaPct ?? computedDelta),
        claims: subClaims,
        ingredients: subIng,
        url: backendProductUrl,
        product_url: backendProductUrl,
        image_url: backendImageUrl,
        safetyBadge:
          typeof sObj.safetyBadge === 'string'
            ? sObj.safetyBadge
            : typeof sObj.safety_badge === 'string'
              ? sObj.safety_badge
              : 'Verified Clean',
        cleanLabelScore: Number(
          sObj.clean_label_score ?? sObj.cleanLabelScore ?? subAudit.cleanLabelScore,
        ),
        labReport: backendLabReport,
        rating: typeof sObj.rating === 'number' ? sObj.rating : undefined,
        reviewCount:
          typeof sObj.reviewCount === 'number'
            ? sObj.reviewCount
            : typeof sObj.review_count === 'number'
              ? sObj.review_count
              : undefined,
      };
    });

    const rawTokens = Array.isArray(obj.normalizedTokens)
      ? obj.normalizedTokens
      : Array.isArray(obj.normalized_tokens)
        ? obj.normalized_tokens
        : [];

    const backendRegAlerts = Array.isArray(obj.regulatoryAlerts)
      ? obj.regulatoryAlerts
      : Array.isArray(obj.regulatory_alerts)
        ? obj.regulatory_alerts
        : null;
    const effectiveRegAlerts = (backendRegAlerts ?? localEnrich.regulatoryAlerts) as ItemAuditSummary['regulatoryAlerts'];

    const backendHonesty = Array.isArray(obj.honestyIssues)
      ? obj.honestyIssues.filter((h): h is string => typeof h === 'string')
      : Array.isArray(obj.honesty_issues)
        ? obj.honesty_issues.filter((h): h is string => typeof h === 'string')
        : null;

    const backendLabReport =
      obj.labReport !== undefined
        ? (obj.labReport as ItemAuditSummary['labReport'])
        : obj.lab_report !== undefined
          ? (obj.lab_report as ItemAuditSummary['labReport'])
          : localEnrich.labReport;

    const hasBackendProfileTrigger = riskFlags.some(
      (f) => f.severity === 'high' || f.isProfileTrigger,
    );
    const disqualified =
      typeof obj.disqualified === 'boolean'
        ? obj.disqualified
        : localEnrich.disqualified ||
          hasBackendProfileTrigger ||
          effectiveRegAlerts.some((r) => r.banLevel === 'banned_restricted');

    const cleanLabelScore = disqualified
      ? 0
      : Number(obj.clean_label_score ?? obj.cleanLabelScore ?? localEnrich.cleanLabelScore);

    const isFlagged =
      typeof obj.isFlagged === 'boolean'
        ? obj.isFlagged
        : disqualified ||
          riskFlags.length > 0 ||
          greenwashingAlerts.length > 0 ||
          effectiveRegAlerts.length > 0 ||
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
      honestyIssues: backendHonesty ?? localEnrich.honestyIssues,
      labReport: backendLabReport,
      regulatoryAlerts: effectiveRegAlerts,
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

async function fetchHtmlViaBackground(url: string): Promise<{ html: string; isBotBlock: boolean }> {
  if (isExtensionContextValid()) {
    const resp = await safeSendMessage<ExtensionStatusResponse>({
      type: 'NUTRISHIELD_FETCH_HTML',
      url,
    });

    if (resp?.ok && typeof resp.html === 'string') {
      return {
        html: resp.html,
        isBotBlock: Boolean(resp.isBotBlock) || isBotOrCaptchaHtml(resp.html),
      };
    }

    if (resp?.isBotBlock) {
      throw new Error('Anti-bot / CAPTCHA page detected');
    }

    if (resp?.error) {
      throw new Error(resp.error);
    }
  }

  // Fallback to direct fetch (e.g. same-origin tab or invalidated extension context)
  const res = await fetch(url, { credentials: 'include' });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Fetch returned HTTP ${res.status}`);
  }
  return { html: text, isBotBlock: isBotOrCaptchaHtml(text) };
}

async function fetchCatalogFallbackBest4(params: {
  productName: string;
  query: string;
  category?: string;
  priceInr: number;
  profile: HealthProfile;
  sourceStoreHint?: 'Amazon India' | 'Flipkart';
}): Promise<SubstituteOption[]> {
  const { productName, query, category, priceInr, profile, sourceStoreHint } = params;
  const fallbackItem: CartItemInput = {
    id: `fallback-${Date.now()}`,
    name: productName,
    category: category || 'General',
    price_inr: priceInr,
    claims: [],
    ingredients: '',
  };

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);
    const urlsToTry: string[] = [];
    if (query) {
      urlsToTry.push(`${API_BASE_URL}/api/products?search=${encodeURIComponent(query)}`);
    }
    if (category && category.trim() && category.toLowerCase() !== 'general') {
      urlsToTry.push(`${API_BASE_URL}/api/products?category=${encodeURIComponent(category.trim())}`);
    }
    urlsToTry.push(`${API_BASE_URL}/api/products`);

    const collected = new Map<number, Record<string, unknown>>();
    for (const url of urlsToTry) {
      if (collected.size >= 12) break;
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) continue;
      const list = (await res.json()) as Array<Record<string, unknown>>;
      if (Array.isArray(list)) {
        for (const row of list) {
          const id = Number(row.id);
          if (Number.isFinite(id) && !collected.has(id)) {
            collected.set(id, row);
          }
        }
      }
      if (collected.size >= 6) break;
    }
    clearTimeout(timeoutId);

    const activeMin = priceInr > 0 ? priceInr * 0.75 : 0;
    const activeMax = priceInr > 0 ? priceInr * 1.25 : Number.POSITIVE_INFINITY;
    const ranked: Array<SubstituteOption & { _rank: number }> = [];

    for (const row of collected.values()) {
      const name = String(row.name ?? '');
      if (!name || name.toLowerCase() === productName.trim().toLowerCase()) continue;
      const pPrice = Number(row.price_inr ?? 0);
      if (priceInr > 0 && (pPrice < activeMin || pPrice > activeMax)) continue;

      const brand = typeof row.brand === 'string' ? row.brand : undefined;
      const ing = String(row.raw_ingredients ?? '');
      const claims = Array.isArray(row.claims)
        ? row.claims.filter((c): c is string => typeof c === 'string')
        : [];
      const rowAudit = runLocalFallbackAudit(ing, claims, profile, undefined, {
        productName: name,
        brand,
      });

      const hasBanned = rowAudit.regulatoryAlerts.some((r) => r.banLevel === 'banned_restricted');
      if (rowAudit.disqualified || rowAudit.riskFlags.length > 0 || rowAudit.greenwashingAlerts.length > 0 || hasBanned) {
        continue;
      }

      const rawImg = typeof row.image_url === 'string' ? row.image_url : '';
      const resolvedImg = rawImg.startsWith('/') ? `http://localhost:5173${rawImg}` : rawImg;
      const storeUrl =
        typeof row.store_url === 'string' && row.store_url.trim().length > 0
          ? row.store_url
          : `http://localhost:5173/store#product-${String(row.id)}`;
      const rating = typeof row.rating === 'number' ? row.rating : undefined;
      const deltaPct =
        priceInr > 0 ? Math.round(((pPrice - priceInr) / priceInr) * 1000) / 10 : 0;
      const storeLabel = typeof row.source_store === 'string' ? row.source_store : sourceStoreHint;

      const rank = computeCompositeAlternativeRank({
        cleanLabelScore: rowAudit.cleanLabelScore,
        labReport: rowAudit.labReport,
        rating,
      }) + (storeLabel === sourceStoreHint ? 5 : 0);

      ranked.push({
        id: String(row.id),
        name,
        brand,
        category: String(row.subcategory ?? row.category ?? category ?? 'General'),
        price_inr: pPrice,
        price_delta_pct: deltaPct,
        claims,
        ingredients: ing,
        url: storeUrl,
        product_url: storeUrl,
        image_url: resolvedImg || undefined,
        safetyBadge: 'NutriShield Verified Catalog',
        cleanLabelScore: rowAudit.cleanLabelScore,
        labReport: rowAudit.labReport,
        rating,
        reviewCount: typeof row.review_count === 'number' ? row.review_count : undefined,
        _rank: rank,
      });
    }

    if (ranked.length > 0) {
      return ranked
        .sort((a, b) => b._rank - a._rank)
        .slice(0, 4)
        .map(({ _rank: _unused, ...rest }) => rest);
    }
  } catch {
    // Backend unavailable — fall through to embedded offline catalog
  }

  return getLocalBest4ForItem(fallbackItem, profile);
}

export async function findAmazonAlternatives(params: {
  productName: string;
  brand?: string;
  category?: string;
  priceInr: number;
  currentAsin?: string;
  profile: HealthProfile;
  token: string | null;
}): Promise<{ query: string; substitutes: SubstituteOption[]; fromCatalogFallback?: boolean }> {
  const { productName, brand, category, priceInr, currentAsin, profile, token } = params;
  const query = buildAmazonCategoryQuery(productName, brand, category);

  console.log('[NutriShield] Extracted price INR:', priceInr);
  console.log('[NutriShield] Generated search query:', query);

  if (!query) {
    const fallbackSubs = await fetchCatalogFallbackBest4({
      productName,
      query: productName,
      category,
      priceInr,
      profile,
      sourceStoreHint: 'Amazon India',
    });
    return { query, substitutes: fallbackSubs, fromCatalogFallback: fallbackSubs.length > 0 };
  }

  try {
    const searchUrl = `https://www.amazon.in/s?k=${encodeURIComponent(query)}`;
    const { html: searchHtml, isBotBlock } = await fetchHtmlViaBackground(searchUrl);

    if (isBotBlock) {
      console.log('[NutriShield] Amazon search returned CAPTCHA/bot gate — falling back to verified catalog.');
      const catalogSubs = await fetchCatalogFallbackBest4({
        productName,
        query,
        category,
        priceInr,
        profile,
        sourceStoreHint: 'Amazon India',
      });
      return { query, substitutes: catalogSubs, fromCatalogFallback: true };
    }

    const allParsed = parseAmazonSearchHtml(searchHtml).filter(
      (c) => c.asin.toUpperCase() !== (currentAsin ?? '').toUpperCase(),
    );
    console.log('[NutriShield] Search results parsed:', allParsed.length);

    if (allParsed.length === 0) {
      const catalogSubs = await fetchCatalogFallbackBest4({
        productName,
        query,
        category,
        priceInr,
        profile,
        sourceStoreHint: 'Amazon India',
      });
      return { query, substitutes: catalogSubs, fromCatalogFallback: true };
    }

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

    const topCandidates = selectedCandidates.slice(0, 6);
    const ranked: Array<SubstituteOption & { _rank: number }> = [];

    for (const candidate of topCandidates) {
      try {
        const { html: dpHtml, isBotBlock: dpBlocked } = await fetchHtmlViaBackground(candidate.url);
        if (dpBlocked) continue;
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

    if (best4.length > 0) {
      return { query, substitutes: best4, fromCatalogFallback: false };
    }
  } catch {
    // Live Amazon fetch blocked or failed — fall back cleanly below
  }

  const catalogSubs = await fetchCatalogFallbackBest4({
    productName,
    query,
    category,
    priceInr,
    profile,
    sourceStoreHint: 'Amazon India',
  });
  return { query, substitutes: catalogSubs, fromCatalogFallback: true };
}

async function runBatchedCartEnrichment(
  items: CartItemInput[],
  token: string | null,
  fetchProductDetails: (item: CartItemInput) => Promise<CartItemInput>,
): Promise<CartItemInput[]> {
  const safeItems = Array.isArray(items) ? items : [];
  if (safeItems.length === 0) return [];

  const results: CartItemInput[] = [...safeItems];
  const BATCH_SIZE = 2;

  for (let start = 0; start < safeItems.length; start += BATCH_SIZE) {
    const batchIndices = Array.from(
      { length: Math.min(BATCH_SIZE, safeItems.length - start) },
      (_, offset) => start + offset,
    );

    await Promise.all(
      batchIndices.map(async (idx) => {
        const original = safeItems[idx];
        if (original.ingredients && original.ingredients.trim().length > 0) {
          results[idx] = original;
          return;
        }

        let current = await fetchProductDetails(original);

        if (!current.ingredients || current.ingredients.trim().length <= 10) {
          const resolved = await resolveMissingIngredients(current, token);
          if (resolved?.found && resolved.raw_ingredients.trim().length > 10) {
            const src: IngredientSource =
              resolved.source === 'gallery_ocr'
                ? 'gallery_ocr'
                : resolved.source === 'open_food_facts'
                  ? 'open_food_facts'
                  : 'nutrishield_catalog';

            current = {
              ...current,
              ingredients: resolved.raw_ingredients,
              ingredientSource: src,
            };
          }
        }

        results[idx] = current;
      }),
    );
  }

  return results;
}

export async function enrichAmazonCartItems(
  items: CartItemInput[],
  token: string | null = null,
): Promise<CartItemInput[]> {
  const enriched = await runBatchedCartEnrichment(items, token, async (item) => {
    const targetUrl =
      item.product_url ||
      item.productUrl ||
      (item.asin ? `https://www.amazon.in/dp/${item.asin}` : '');
    if (!targetUrl) return item;

    try {
      const { html: dpHtml, isBotBlock } = await fetchHtmlViaBackground(targetUrl);
      if (isBotBlock) return item;
      const parsed = parseAmazonProductHtml(dpHtml);
      return {
        ...item,
        name: item.name || parsed.title,
        brand: item.brand || parsed.brand,
        price_inr: item.price_inr > 0 ? item.price_inr : parsed.priceInr,
        claims: parsed.claims.length > 0 ? parsed.claims : item.claims,
        ingredients: parsed.ingredients || item.ingredients,
        image_url: item.image_url || parsed.image_url,
        imageUrls:
          parsed.image_url
            ? Array.from(new Set([...(item.imageUrls ?? []), parsed.image_url]))
            : item.imageUrls,
        rating: parsed.rating ?? item.rating,
        reviewCount: parsed.reviewCount ?? item.reviewCount,
      };
    } catch {
      return item;
    }
  });

  console.log('[NutriShield] Batched Amazon cart enrichment complete:', enriched.length);
  return enriched;
}

export async function findFlipkartAlternatives(params: {
  productName: string;
  brand?: string;
  category?: string;
  priceInr: number;
  currentPid?: string;
  profile: HealthProfile;
  token: string | null;
}): Promise<{ query: string; substitutes: SubstituteOption[]; fromCatalogFallback?: boolean }> {
  const { productName, brand, category, priceInr, currentPid, profile, token } = params;
  const query = buildAmazonCategoryQuery(productName, brand, category);
  if (!query) {
    const fallbackSubs = await fetchCatalogFallbackBest4({
      productName,
      query: productName,
      category,
      priceInr,
      profile,
      sourceStoreHint: 'Flipkart',
    });
    return { query, substitutes: fallbackSubs, fromCatalogFallback: fallbackSubs.length > 0 };
  }

  try {
    const searchUrl = `https://www.flipkart.com/search?q=${encodeURIComponent(query)}`;
    const { html: searchHtml, isBotBlock } = await fetchHtmlViaBackground(searchUrl);

    if (isBotBlock) {
      console.log('[NutriShield] Flipkart search returned CAPTCHA/bot gate — falling back to verified catalog.');
      const catalogSubs = await fetchCatalogFallbackBest4({
        productName,
        query,
        category,
        priceInr,
        profile,
        sourceStoreHint: 'Flipkart',
      });
      return { query, substitutes: catalogSubs, fromCatalogFallback: true };
    }

    const allParsed = parseFlipkartSearchHtml(searchHtml).filter(
      (c) => c.id.toUpperCase() !== (currentPid ?? '').toUpperCase(),
    );

    if (allParsed.length === 0) {
      const catalogSubs = await fetchCatalogFallbackBest4({
        productName,
        query,
        category,
        priceInr,
        profile,
        sourceStoreHint: 'Flipkart',
      });
      return { query, substitutes: catalogSubs, fromCatalogFallback: true };
    }

    const activeMin = priceInr > 0 ? priceInr * 0.75 : 0;
    const activeMax = priceInr > 0 ? priceInr * 1.25 : Number.POSITIVE_INFINITY;
    const filtered = allParsed.filter((c) => c.priceInr >= activeMin && c.priceInr <= activeMax);
    const topCandidates = (filtered.length > 0 ? filtered : allParsed).slice(0, 6);

    const ranked: Array<SubstituteOption & { _rank: number }> = [];
    for (const candidate of topCandidates) {
      try {
        const { html: dpHtml, isBotBlock: dpBlocked } = await fetchHtmlViaBackground(candidate.url);
        if (dpBlocked) continue;
        const doc = new DOMParser().parseFromString(dpHtml, 'text/html');
        const parsed = parseFlipkartProductDoc(doc, candidate.url);
        const effectivePrice = parsed.priceInr > 0 ? parsed.priceInr : candidate.priceInr;

        if (priceInr > 0 && (effectivePrice < activeMin || effectivePrice > activeMax)) {
          continue;
        }

        const candidateItem: CartItemInput = {
          id: candidate.id,
          pid: candidate.id,
          name: parsed.title || candidate.title,
          brand: parsed.brand,
          category: category || parsed.category || 'Grocery & Personal Care',
          price_inr: effectivePrice,
          qty: 1,
          claims: parsed.claims,
          ingredients: parsed.ingredients,
          productUrl: candidate.url,
          product_url: candidate.url,
          image_url: candidate.image_url || parsed.imageUrls[0],
          rating: parsed.rating ?? candidate.rating,
          reviewCount: parsed.reviewCount,
        };

        const audit = await auditCartOrItem([candidateItem], profile, token);
        const firstItemAudit = audit.itemAudits[0];
        if (!firstItemAudit || firstItemAudit.disqualified) continue;

        const hasBans = firstItemAudit.regulatoryAlerts.some(
          (r) => r.banLevel === 'banned_restricted',
        );
        if (
          firstItemAudit.riskFlags.length > 0 ||
          firstItemAudit.greenwashingAlerts.length > 0 ||
          hasBans
        ) {
          continue;
        }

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
          id: candidate.id,
          name: candidateItem.name,
          brand: candidateItem.brand,
          category: candidateItem.category,
          price_inr: effectivePrice,
          price_delta_pct: deltaPct,
          claims: candidateItem.claims,
          ingredients: candidateItem.ingredients,
          url: candidate.url,
          product_url: candidate.url,
          image_url: candidateItem.image_url,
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
        // Skip candidate if Flipkart HTML fetch or parse fails
      }
    }

    const best4 = ranked
      .sort((a, b) => b._rank - a._rank)
      .slice(0, 4)
      .map(({ _rank: _unused, ...rest }) => rest);

    if (best4.length > 0) {
      return { query, substitutes: best4, fromCatalogFallback: false };
    }
  } catch {
    // Live Flipkart fetch blocked or failed — fall back cleanly below
  }

  const catalogSubs = await fetchCatalogFallbackBest4({
    productName,
    query,
    category,
    priceInr,
    profile,
    sourceStoreHint: 'Flipkart',
  });
  return { query, substitutes: catalogSubs, fromCatalogFallback: true };
}

export async function enrichFlipkartCartItems(
  items: CartItemInput[],
  token: string | null = null,
): Promise<CartItemInput[]> {
  const enriched = await runBatchedCartEnrichment(items, token, async (item) => {
    const targetUrl = item.product_url || item.productUrl || '';
    if (!targetUrl || (!targetUrl.includes('/p/') && !targetUrl.includes('pid='))) {
      return item;
    }
    try {
      const { html: dpHtml, isBotBlock } = await fetchHtmlViaBackground(targetUrl);
      if (isBotBlock) return item;
      const doc = new DOMParser().parseFromString(dpHtml, 'text/html');
      const parsed = parseFlipkartProductDoc(doc, targetUrl);
      return {
        ...item,
        name: item.name || parsed.title,
        brand: item.brand || parsed.brand,
        price_inr: item.price_inr > 0 ? item.price_inr : parsed.priceInr,
        claims: parsed.claims.length > 0 ? parsed.claims : item.claims,
        ingredients: parsed.ingredients || item.ingredients,
        image_url: item.image_url || parsed.imageUrls[0],
        imageUrls: parsed.imageUrls.length > 0 ? parsed.imageUrls : item.imageUrls,
        rating: parsed.rating ?? item.rating,
        reviewCount: parsed.reviewCount ?? item.reviewCount,
      };
    } catch {
      return item;
    }
  });

  console.log('[NutriShield] Batched Flipkart cart enrichment complete:', enriched.length);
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

export async function resolveMissingIngredients(
  item: CartItemInput,
  token: string | null,
): Promise<ResolveIngredientsResult | null> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 9000);

  try {
    const gallery =
      Array.isArray(item.imageUrls) && item.imageUrls.length > 0
        ? item.imageUrls.slice(0, 4)
        : item.image_url
          ? [item.image_url]
          : [];

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const res = await fetch(`${API_BASE_URL}/api/products/resolve-ingredients`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title: item.name,
        brand: item.brand ?? null,
        category: item.category ?? null,
        gallery_image_urls: gallery,
      }),
      signal: controller.signal,
    });

    if (!res.ok) return null;
    return (await res.json()) as ResolveIngredientsResult;
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function resolveMissingCartIngredients(
  items: CartItemInput[],
  token: string | null,
  alreadyAttemptedIds?: Set<string>,
): Promise<{ updated: boolean; items: CartItemInput[] }> {
  const safeItems = Array.isArray(items) ? items : [];
  let updated = false;
  const nextItems: CartItemInput[] = [...safeItems];
  const BATCH_SIZE = 2;

  for (let start = 0; start < safeItems.length; start += BATCH_SIZE) {
    const batchIndices = Array.from(
      { length: Math.min(BATCH_SIZE, safeItems.length - start) },
      (_, offset) => start + offset,
    );

    await Promise.all(
      batchIndices.map(async (idx) => {
        const item = safeItems[idx];
        if (item.ingredients && item.ingredients.trim().length > 0) {
          nextItems[idx] = item;
          return;
        }
        const attemptKey = `${item.id}:${Array.isArray(item.imageUrls) ? item.imageUrls.length : 0}`;
        if (alreadyAttemptedIds?.has(attemptKey)) {
          nextItems[idx] = item;
          return;
        }
        alreadyAttemptedIds?.add(attemptKey);

        const resolved = await resolveMissingIngredients(item, token);
        if (resolved?.found && resolved.raw_ingredients.trim().length > 10) {
          updated = true;
          const src: IngredientSource =
            resolved.source === 'gallery_ocr'
              ? 'gallery_ocr'
              : resolved.source === 'open_food_facts'
                ? 'open_food_facts'
                : 'nutrishield_catalog';

          nextItems[idx] = {
            ...item,
            ingredients: resolved.raw_ingredients,
            ingredientSource: src,
          };
          return;
        }
        nextItems[idx] = item;
      }),
    );
  }

  return { updated, items: nextItems };
}

export async function fetchProductAiSummary(params: {
  item: CartItemInput;
  auditSummary: ItemAuditSummary;
  profile: HealthProfile;
  token: string | null;
}): Promise<ProductAiSummaryResult> {
  const { item, auditSummary, profile, token } = params;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const res = await fetch(`${API_BASE_URL}/api/products/ai-summary`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        product_name: item.name,
        brand: item.brand ?? null,
        category: item.category,
        price_inr: item.price_inr,
        claims: item.claims ?? [],
        ingredients: item.ingredients,
        audit_summary: {
          cleanLabelScore: auditSummary.cleanLabelScore,
          regulatoryAlerts: auditSummary.regulatoryAlerts,
          riskFlags: auditSummary.riskFlags,
          greenwashingAlerts: auditSummary.greenwashingAlerts,
          honestyIssues: auditSummary.honestyIssues,
        },
        profile,
      }),
      signal: controller.signal,
    });

    if (res.ok) {
      return (await res.json()) as ProductAiSummaryResult;
    }
  } catch {
    // Fallback to deterministic synthesis below
  } finally {
    clearTimeout(timeoutId);
  }

  // Deterministic client fallback when offline
  const regBanned = (auditSummary.regulatoryAlerts ?? []).filter(
    (r) => r.banLevel === 'banned_restricted',
  );
  const triggers = (auditSummary.riskFlags ?? []).filter((f) => f.isProfileTrigger);
  const gw = auditSummary.greenwashingAlerts ?? [];

  const headline =
    regBanned.length > 0
      ? `Restricted compound detected: ${regBanned[0].canonicalName} (${regBanned[0].codeLabel}).`
      : gw.length > 0
        ? `Front claim "${gw[0].claim}" conflicts with ${gw[0].contradictedBy}.`
        : triggers.length > 0
          ? `Triggers your sensitivity profile via ${triggers[0].compound}.`
          : `Clean-Label Score ${auditSummary.cleanLabelScore}/100 with transparent formulation.`;

  const breakdown =
    (auditSummary.riskFlags ?? []).length > 0 || (auditSummary.regulatoryAlerts ?? []).length > 0
      ? [...regBanned, ...(auditSummary.riskFlags ?? [])]
          .slice(0, 3)
          .map((x) => x.rationale)
          .join(' ')
      : `${item.name} contains mild base ingredients with zero EU/US restricted additives.`;

  const profileFit =
    triggers.length > 0
      ? `High conflict with your active health profile (${triggers.map((t) => t.compound).join(', ')}). Consider Clean-Label substitutes.`
      : `No personal sensitivity conflicts detected for your saved rules (Score: ${auditSummary.cleanLabelScore}/100).`;

  const marketingVsReality =
    gw.length > 0
      ? gw.map((g) => g.rationale).join(' ')
      : item.claims.length > 0
        ? `Declared claims (${item.claims.join(', ')}) align with listed ingredients.`
        : 'No front-of-pack health claims detected.';

  return {
    source: 'deterministic-offline',
    headline,
    plain_english_breakdown: breakdown,
    profile_fit: profileFit,
    marketing_vs_reality: marketingVsReality,
  };
}
