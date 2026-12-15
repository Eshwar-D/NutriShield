import React, { useEffect, useState } from 'react';
import { Check, ExternalLink, ShoppingCart } from 'lucide-react';
import { API_BASE_URL } from '../config/api';
import { getStoredToken } from '../lib/authBridge';
import {
  type ProductDetailResponse,
  type StoreProduct,
  estimateCleanLabelScore,
  formatInr,
  getDiscountPct,
  getScorePillClasses,
  getStoreButtonClasses,
  getStoreBuyLabel,
  getStoreSearchUrl,
} from '../lib/productScoring';
import { MarketplaceButtonIcon, StoreLogoPill } from './MarketplaceLogos';

interface AiSummaryData {
  source: string;
  headline: string;
  plain_english_breakdown: string;
  profile_fit: string;
  marketing_vs_reality: string;
}

interface ProductDetailModalProps {
  product: StoreProduct;
  preloadedDetail?: ProductDetailResponse | null;
  inCart?: boolean;
  onClose: () => void;
  onAddToCart: (product: StoreProduct) => void;
  onSelectProductById?: (productId: number) => void;
}

export const ProductDetailModal: React.FC<ProductDetailModalProps> = ({
  product,
  preloadedDetail = null,
  inCart = false,
  onClose,
  onAddToCart,
  onSelectProductById,
}) => {
  const [detail, setDetail] = useState<ProductDetailResponse | null>(() => preloadedDetail);
  const [loading, setLoading] = useState<boolean>(() => !preloadedDetail);
  const [aiCache, setAiCache] = useState<Record<string, AiSummaryData>>({});
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [aiOpen, setAiOpen] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setAiOpen(false);
    setAiError(null);

    if (preloadedDetail && String(preloadedDetail.id) === String(product.id)) {
      setDetail(preloadedDetail);
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    setDetail(null);

    const loadDetail = async () => {
      try {
        const token = getStoredToken();
        const headers: Record<string, string> = {};
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }

        const isNumericId =
          typeof product.id === 'number' || /^\d+$/.test(String(product.id).trim());

        if (isNumericId) {
          const res = await fetch(`${API_BASE_URL}/api/products/${product.id}`, {
            headers,
          });
          if (!res.ok) return;
          const data = (await res.json()) as ProductDetailResponse;
          if (!cancelled) setDetail(data);
          return;
        }

        const isDirectProductUrl =
          Boolean(product.store_url) &&
          /(?:amazon\.in\/(?:.+\/)?(?:dp|gp\/product)\/|flipkart\.com\/.+\/(?:p|itm))/i.test(
            product.store_url,
          );

        if (isDirectProductUrl && (!product.raw_ingredients || product.raw_ingredients.trim().length <= 10)) {
          const res = await fetch(`${API_BASE_URL}/api/products/inspect-url`, {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: product.store_url, profile: {} }),
          });
          if (res.ok) {
            const data = (await res.json()) as {
              product: StoreProduct;
              audit: ProductDetailResponse['audit'];
              substitutes: ProductDetailResponse['substitutes'];
              ingredient_source?: string;
            };
            if (!cancelled) {
              setDetail({
                ...data.product,
                ingredient_source: data.ingredient_source,
                audit: data.audit,
                substitutes: data.substitutes,
              });
            }
            return;
          }
        }

        let resolvedIng = (product.raw_ingredients || '').trim();
        let detectedSource = product.web_source || 'live_web';

        if (resolvedIng.length <= 10) {
          const resResolve = await fetch(`${API_BASE_URL}/api/products/resolve-ingredients`, {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              title: product.name,
              brand: product.brand,
              category: product.subcategory || product.main_category,
              gallery_image_urls: product.image_url ? [product.image_url] : [],
            }),
          });
          if (resResolve.ok) {
            const resolvedData = (await resResolve.json()) as {
              found?: boolean;
              source?: string;
              raw_ingredients?: string;
            };
            if (resolvedData.found && resolvedData.raw_ingredients) {
              resolvedIng = resolvedData.raw_ingredients;
              detectedSource = resolvedData.source || detectedSource;
            }
          }
        }

        const analyzeRes = await fetch(`${API_BASE_URL}/api/audit/analyze`, {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ingredients: resolvedIng,
            claims: product.claims ?? [],
            category: product.subcategory || product.main_category || 'General',
            price_inr: product.price_inr > 0 ? product.price_inr : 350,
          }),
        });
        if (analyzeRes.ok) {
          const a = (await analyzeRes.json()) as {
            overall_severity: 'safe' | 'moderate' | 'high';
            clean_label_score: number;
            disqualified: boolean;
            honesty_issues: string[];
            lab_report: ProductDetailResponse['audit']['labReport'];
            regulatory_alerts: ProductDetailResponse['audit']['regulatoryAlerts'];
            normalized_tokens: string[];
            risk_flags: ProductDetailResponse['audit']['riskFlags'];
            greenwashing_alerts: ProductDetailResponse['audit']['greenwashingAlerts'];
            substitutes: ProductDetailResponse['substitutes'];
          };
          if (!cancelled) {
            setDetail({
              ...product,
              raw_ingredients: resolvedIng,
              ingredient_source: detectedSource,
              audit: {
                overallSeverity: a.overall_severity,
                cleanLabelScore: a.clean_label_score,
                disqualified: a.disqualified,
                honestyIssues: a.honesty_issues ?? [],
                labReport: a.lab_report ?? null,
                regulatoryAlerts: a.regulatory_alerts ?? [],
                normalizedTokens: a.normalized_tokens ?? [],
                riskFlags: a.risk_flags ?? [],
                greenwashingAlerts: a.greenwashing_alerts ?? [],
                isFlagged:
                  a.overall_severity !== 'safe' ||
                  (a.regulatory_alerts ?? []).length > 0 ||
                  (a.risk_flags ?? []).some((f) => f.isProfileTrigger),
              },
              substitutes: a.substitutes ?? [],
            });
          }
        }
      } catch {
        // Fallback smoothly to base product data when API detail fetch fails
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadDetail();
    return () => {
      cancelled = true;
    };
  }, [product.id, product.store_url, preloadedDetail]);

  const activeProduct = detail ?? product;
  const discountPct = getDiscountPct(activeProduct.price_inr, activeProduct.mrp_inr);
  const cleanScore = detail?.audit?.cleanLabelScore ?? estimateCleanLabelScore(activeProduct);
  const regAlerts = detail?.audit?.regulatoryAlerts ?? [];
  const riskFlags = detail?.audit?.riskFlags ?? [];
  const greenwashingAlerts = detail?.audit?.greenwashingAlerts ?? [];
  const substitutes = detail?.substitutes ?? [];
  const marketUrl = getStoreSearchUrl(activeProduct);
  const aiCacheKey = `${activeProduct.id}:${getStoredToken() ?? 'anon'}`;
  const currentAiSummary = aiCache[aiCacheKey];

  const ingredientParts = (activeProduct.raw_ingredients || '')
    .split(/,(?![^(]*\))/)
    .map((s) => s.trim())
    .filter(Boolean);

  const dynamicFlagPatterns: string[] = [
    ...regAlerts.flatMap((r) => [r.canonicalName, r.codeLabel]),
    ...riskFlags.flatMap((f) => [f.compound, f.canonicalName ?? '']),
    ...greenwashingAlerts.map((g) => g.contradictedBy),
  ]
    .map((t) => t.trim())
    .filter((t) => t.length >= 3)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

  const notableIngredientRegex = new RegExp(
    `(${[
      ...dynamicFlagPatterns,
      '\\b(?:INS|E)[\\s-]*\\d{3,4}[a-z]?\\b',
      '\\b(?:Maltodextrin|Sodium\\s+Laur(?:yl|eth)\\s+Sulfate|SLS|SLES|Parfum|Fragrance|Refined\\s+Palmolein\\s+Oil|Palmolein|Palm\\s+Oil|Tartrazine|Sunset\\s+Yellow|Carmoisine|Allura\\s+Red|Titanium\\s+Dioxide|Potassium\\s+Bromate|(?:Methyl|Propyl|Butyl)paraben|Triclosan|BHA|BHT|HFCS|High[-\\s]*Fructose\\s+Corn\\s+Syrup|Dextrose|Refined\\s+Wheat\\s+Flour|Maida|Dimethicone|Mineral\\s+Oil|Petrolatum|Alcohol\\s+Denat|Monosodium\\s+Glutamate|MSG)\\b',
    ].join('|')})`,
    'gi',
  );

  const renderHighlightedIngredients = (text: string) => {
    if (!text.trim()) return 'Ingredients not listed.';
    const segments = text.split(notableIngredientRegex);
    return segments.map((part, idx) => {
      if (!part) return null;
      const isNotable = notableIngredientRegex.test(part);
      notableIngredientRegex.lastIndex = 0;
      if (isNotable) {
        return (
          <strong
            key={`${part}-${idx}`}
            className="rounded bg-[#FEF2F2] px-1 py-0.5 font-bold text-[#991B1B]"
          >
            {part}
          </strong>
        );
      }
      return <span key={`txt-${idx}`}>{part}</span>;
    });
  };

  const handleGetAiBreakdown = async () => {
    if (currentAiSummary) {
      setAiOpen((prev) => !prev);
      return;
    }

    setAiLoading(true);
    setAiError(null);
    try {
      const token = getStoredToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch(`${API_BASE_URL}/api/products/ai-summary`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          product_name: activeProduct.name,
          brand: activeProduct.brand,
          category: activeProduct.subcategory || activeProduct.category,
          price_inr: activeProduct.price_inr,
          claims: activeProduct.claims ?? [],
          ingredients: activeProduct.raw_ingredients,
          audit_summary: detail?.audit ?? {},
          profile: {},
        }),
      });
      if (!res.ok) {
        throw new Error(`AI summary returned HTTP ${res.status}`);
      }
      const data = (await res.json()) as AiSummaryData;
      setAiCache((prev) => ({ ...prev, [aiCacheKey]: data }));
      setAiOpen(true);
    } catch (err: unknown) {
      setAiError(
        err instanceof Error ? err.message : 'Unable to generate AI Product Breakdown.',
      );
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={activeProduct.name}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-[#E2E0D8] bg-[#FFFFFF]/95 px-6 py-4 backdrop-blur">
          <div className="flex flex-wrap items-center gap-2.5">
            <StoreLogoPill store={activeProduct.source_store} />
            <span className="font-mono text-xs uppercase tracking-[0.04em] text-[#475569]">
              {activeProduct.main_category} / {activeProduct.subcategory}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#E2E0D8] bg-[#F2EFE9] px-3.5 py-1.5 text-sm font-semibold text-[#475569] hover:border-[#0F172A] hover:text-[#0F172A]"
          >
            Close
          </button>
        </div>

        <div className="space-y-6 p-6">
          {/* Upper Showcase Grid: Image + Key Pricing / Marketplace Actions */}
          <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
            <div className="flex items-center justify-center rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-6 md:col-span-5">
              {activeProduct.image_url ? (
                <img
                  src={activeProduct.image_url}
                  alt={activeProduct.name}
                  className="h-72 w-full object-contain sm:h-80"
                />
              ) : (
                <div className="flex h-72 w-full flex-col items-center justify-center rounded-lg border border-dashed border-[#E2E0D8] bg-[#F8F7F4] p-6 text-center text-sm text-[#475569] sm:h-80">
                  <span className="font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#134E2A]">
                    {activeProduct.web_source || activeProduct.source_store}
                  </span>
                  <span className="mt-2 font-medium text-[#0F172A]">
                    Image preview unavailable
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-col justify-between space-y-4 md:col-span-7">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[13px] font-semibold uppercase tracking-[0.04em] text-[#475569]">
                    {activeProduct.brand}
                  </span>
                  <span
                    className={`rounded-md border px-2.5 py-0.5 font-mono text-[13px] font-semibold ${getScorePillClasses(
                      cleanScore,
                    )}`}
                  >
                    Clean-Label: {cleanScore}/100
                  </span>
                </div>

                <h2 className="font-display mt-2 text-xl font-bold leading-snug text-[#0F172A]">
                  {activeProduct.name}
                </h2>

                <div className="mt-2.5 flex flex-wrap items-center gap-3 font-mono text-[13px] text-[#475569]">
                  <span className="font-semibold text-[#0F172A]">
                    ★ {activeProduct.rating.toFixed(1)}
                  </span>
                  <span>({activeProduct.review_count.toLocaleString('en-IN')} reviews)</span>
                  {activeProduct.lab_report_source && (
                    <span
                      title={activeProduct.lab_report_source}
                      className="rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-2.5 py-0.5 text-xs font-semibold text-[#15803D]"
                    >
                      INDEPENDENT LAB-TESTED · {activeProduct.lab_report_source}
                    </span>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-baseline gap-2.5 font-mono">
                  <span className="text-2xl font-semibold text-[#0F172A]">
                    {activeProduct.price_inr > 0
                      ? formatInr(activeProduct.price_inr)
                      : 'Check Live Price'}
                  </span>
                  {activeProduct.mrp_inr > activeProduct.price_inr && (
                    <span className="text-[15px] text-[#94A3B8] line-through">
                      {formatInr(activeProduct.mrp_inr)}
                    </span>
                  )}
                  {discountPct > 0 && (
                    <span className="rounded-md bg-[#F0FDF4] px-2.5 py-0.5 text-[13px] font-semibold text-[#15803D]">
                      {discountPct}% OFF
                    </span>
                  )}
                </div>

                {(activeProduct.claims ?? []).length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {(activeProduct.claims ?? []).map((c) => (
                      <span
                        key={c}
                        className="rounded-md border border-[#E2E0D8] bg-[#F2EFE9] px-2.5 py-1 text-xs font-medium text-[#475569]"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Dual Primary Actions + Audit Basket Simulator Note */}
              <div className="space-y-3 border-t border-[#E2E0D8] pt-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <a
                    href={marketUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm transition-colors ${getStoreButtonClasses(
                      activeProduct.source_store,
                    )}`}
                  >
                    <MarketplaceButtonIcon store={activeProduct.source_store} />
                    <span>{getStoreBuyLabel(activeProduct.source_store)}</span>
                    <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </a>

                  <button
                    type="button"
                    onClick={() => {
                      onAddToCart(activeProduct);
                      onClose();
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-4 py-2.5 text-sm font-semibold transition-colors ${
                      inCart
                        ? 'border-[#134E2A] bg-[#ECFDF5] text-[#134E2A]'
                        : 'border-[#134E2A] bg-[#FFFFFF] text-[#134E2A] hover:bg-[#ECFDF5]'
                    }`}
                  >
                    {inCart ? (
                      <>
                        <Check className="h-4 w-4" />
                        <span>In Cart</span>
                      </>
                    ) : (
                      <>
                        <ShoppingCart className="h-4 w-4" />
                        <span>Add to Cart</span>
                      </>
                    )}
                  </button>
                </div>

                <p className="rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3.5 py-2.5 text-[13px] leading-relaxed text-[#475569]">
                  <strong className="text-[#0F172A]">Multi-Item Cart &amp; Preservative Overlap Simulator:</strong>{' '}
                  Final checkout happens directly on Amazon.in or Flipkart. Add items to your cart to
                  check combined preservative stacking and view the Checkout Health Summary.
                </p>
              </div>
            </div>
          </div>

          {/* Highlighted Ingredients Header & Breakdown */}
          <section className="rounded-xl border border-[#E2E0D8] bg-[#F8F7F4] p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#BBF7D0] bg-[#ECFDF5] px-3.5 py-2">
              <div className="flex items-center gap-2.5">
                <h3 className="font-display text-base font-extrabold text-[#134E2A]">
                  Ingredients
                </h3>
                <span className="font-mono rounded-full border border-[#BBF7D0] bg-[#FFFFFF] px-2.5 py-0.5 text-xs font-semibold text-[#134E2A]">
                  {ingredientParts.length}{' '}
                  {ingredientParts.length === 1 ? 'Ingredient' : 'Ingredients'}
                </span>
              </div>
              {loading ? (
                <span className="font-mono text-xs text-[#475569]">
                  Running toxicological audit...
                </span>
              ) : (
                <span className="font-mono text-xs font-semibold text-[#15803D]">
                  Complete Label Breakdown
                </span>
              )}
            </div>

            <p className="rounded-lg border border-[#E2E0D8] bg-[#FFFFFF] p-4 font-mono text-[13px] leading-relaxed text-[#0F172A]">
              {renderHighlightedIngredients(activeProduct.raw_ingredients)}
            </p>

            {/* EU / US Regulatory Bans */}
            {regAlerts.length > 0 && (
              <div className="space-y-2.5">
                {regAlerts.map((reg) => (
                  <div
                    key={reg.id}
                    className={`rounded-lg border p-3.5 ${
                      reg.banLevel === 'banned_restricted'
                        ? 'border-[#FECACA] bg-[#FEF2F2]'
                        : 'border-[#FDE68A] bg-[#FFFBEB]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`font-mono rounded-md border px-2.5 py-0.5 text-xs font-semibold uppercase ${
                          reg.banLevel === 'banned_restricted'
                            ? 'border-[#FECACA] bg-[#FFFFFF] text-[#B91C1C]'
                            : 'border-[#FDE68A] bg-[#FFFFFF] text-[#B45309]'
                        }`}
                      >
                        {reg.badgeText}
                      </span>
                      <span className="font-mono text-[13px] font-semibold text-[#0F172A]">
                        {reg.canonicalName} ({reg.codeLabel}) · {reg.jurisdictions.join(', ')}
                      </span>
                    </div>
                    <p className="mt-2 text-sm leading-relaxed text-[#0F172A]">
                      {reg.rationale}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* Front-of-Pack Claim Contradictions */}
            {greenwashingAlerts.length > 0 && (
              <div className="space-y-2.5">
                {greenwashingAlerts.map((gw, idx) => (
                  <div
                    key={`${gw.claim}-${idx}`}
                    className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#B91C1C]">
                        Deceptive Claim: &quot;{gw.claim}&quot;
                      </span>
                      <span className="font-mono text-[13px] font-medium text-[#B91C1C]">
                        Contradicted by {gw.contradictedBy}
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm text-[#0F172A]">{gw.rationale}</p>
                  </div>
                ))}
              </div>
            )}

            {/* Personal Health Profile & Chemical Risk Flags */}
            {riskFlags.length > 0 ? (
              <div className="space-y-2.5">
                {riskFlags.map((flag, idx) => (
                  <div
                    key={`${flag.compound}-${idx}`}
                    className={`rounded-lg border p-3.5 ${
                      flag.severity === 'high'
                        ? 'border-[#FECACA] bg-[#FEF2F2]'
                        : 'border-[#FDE68A] bg-[#FFFBEB]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-mono text-sm font-semibold ${
                          flag.severity === 'high' ? 'text-[#B91C1C]' : 'text-[#B45309]'
                        }`}
                      >
                        {flag.compound}
                        {flag.isProfileTrigger ? ' · Personal Profile Trigger' : ''}
                      </span>
                      <span
                        className={`font-mono text-xs font-semibold uppercase ${
                          flag.severity === 'high' ? 'text-[#B91C1C]' : 'text-[#B45309]'
                        }`}
                      >
                        {flag.severity}
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm text-[#0F172A]">{flag.rationale}</p>
                  </div>
                ))}
              </div>
            ) : (
              !loading &&
              regAlerts.length === 0 &&
              greenwashingAlerts.length === 0 && (
                <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-sm font-medium text-[#15803D]">
                  No EU/US regulatory bans, claim contradictions, or active health-profile triggers detected.
                </div>
              )
            )}

            {/* Click-Only AI Product Breakdown */}
            <div className="border-t border-[#E2E0D8] pt-3.5 space-y-3">
              <button
                type="button"
                disabled={aiLoading}
                onClick={() => void handleGetAiBreakdown()}
                className="font-display w-full rounded-lg border border-[#134E2A] bg-[#F8F7F4] px-4 py-2.5 text-sm font-semibold text-[#134E2A] transition-colors hover:bg-[#ECFDF5] disabled:opacity-60"
              >
                {aiLoading
                  ? 'Analyzing formulation...'
                  : currentAiSummary
                    ? aiOpen
                      ? 'Hide AI Product Breakdown'
                      : 'Show AI Product Breakdown'
                    : 'Get AI Product Breakdown'}
              </button>

              {aiError && (
                <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-sm text-[#B91C1C]">
                  {aiError}
                </div>
              )}

              {currentAiSummary && aiOpen && (
                <div className="rounded-xl border border-[#BBF7D0] bg-[#FFFFFF] p-4 space-y-2.5 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold uppercase tracking-[0.05em] text-[#134E2A]">
                      AI Product Breakdown
                    </span>
                    <span className="font-mono text-xs text-[#475569]">
                      {currentAiSummary.source}
                    </span>
                  </div>
                  <div className="font-display text-base font-bold text-[#0F172A]">
                    {currentAiSummary.headline}
                  </div>
                  <div>
                    <strong className="text-[#0F172A]">What&apos;s Inside: </strong>
                    <span className="text-[#475569]">{currentAiSummary.plain_english_breakdown}</span>
                  </div>
                  <div>
                    <strong className="text-[#0F172A]">Profile Fit: </strong>
                    <span className="text-[#475569]">{currentAiSummary.profile_fit}</span>
                  </div>
                  <div>
                    <strong className="text-[#0F172A]">Marketing vs. Reality: </strong>
                    <span className="text-[#475569]">{currentAiSummary.marketing_vs_reality}</span>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Best 4 Clean Alternatives (±25%) */}
          {substitutes.length > 0 && (
            <section className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold uppercase tracking-[0.05em] text-[#0F172A]">
                  Best 4 Clean Alternatives (±25% Budget Range)
                </h3>
                <span className="font-mono text-[13px] font-semibold text-[#134E2A]">
                  Same Subcategory · Top {substitutes.length}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                {substitutes.map((sub, idx) => {
                  const subMarketUrl = getStoreSearchUrl({
                    name: sub.name,
                    source_store: sub.source_store,
                    store_url: sub.store_url,
                  });
                  const numericSubId = parseInt(sub.id, 10);

                  return (
                    <div
                      key={sub.id}
                      className="flex flex-col justify-between rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)] hover:border-[#134E2A]"
                    >
                      <div className="flex items-start gap-3">
                        <img
                          src={sub.image_url || '/images/f5.jpg'}
                          alt={sub.name}
                          className="h-16 w-16 shrink-0 rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] object-contain p-1"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono rounded bg-[#134E2A] px-2 py-0.5 text-xs font-semibold text-[#FFFFFF]">
                              #{idx + 1}
                            </span>
                            <span className="font-mono text-xs text-[#475569]">
                              {sub.source_store || 'Marketplace'}
                            </span>
                            <span
                              className={`font-mono ml-auto rounded border px-2 py-0.5 text-xs font-semibold ${getScorePillClasses(
                                sub.cleanLabelScore,
                              )}`}
                            >
                              {sub.cleanLabelScore}/100
                            </span>
                          </div>

                          <div className="mt-1.5 line-clamp-2 text-[15px] font-semibold text-[#0F172A]">
                            {sub.name}
                          </div>

                          <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-[13px]">
                            <span className="font-semibold text-[#0F172A]">
                              {formatInr(sub.price_inr)}
                            </span>
                            <span
                              className={
                                sub.price_delta_pct <= 0 ? 'text-[#15803D]' : 'text-[#475569]'
                              }
                            >
                              {sub.price_delta_pct > 0
                                ? `+${sub.price_delta_pct}%`
                                : `${sub.price_delta_pct}%`}
                            </span>
                            {sub.labReport && (
                              <span className="rounded border border-[#BBF7D0] bg-[#F0FDF4] px-2 py-0.5 text-xs font-semibold text-[#15803D]">
                                INDEPENDENT LAB-TESTED
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="mt-3.5 flex items-center justify-end gap-2 border-t border-[#E2E0D8] pt-3">
                        {onSelectProductById && Number.isFinite(numericSubId) && (
                          <button
                            type="button"
                            onClick={() => onSelectProductById(numericSubId)}
                            className="rounded-lg border border-[#E2E0D8] bg-[#F2EFE9] px-3 py-1.5 text-[13px] font-semibold text-[#0F172A] hover:border-[#134E2A]"
                          >
                            Inspect Label
                          </button>
                        )}
                        <a
                          href={subMarketUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] transition-colors ${getStoreButtonClasses(
                            sub.source_store || 'Amazon India',
                          )}`}
                        >
                          <MarketplaceButtonIcon store={sub.source_store || 'Amazon India'} />
                          <span>{getStoreBuyLabel(sub.source_store || 'Amazon India')}</span>
                          <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
