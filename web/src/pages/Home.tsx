import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  ExternalLink,
  ScanLine,
  Search,
  ShieldCheck,
  ShoppingCart,
  X,
} from 'lucide-react';
import { API_BASE_URL } from '../config/api';
import { getStoredToken } from '../lib/authBridge';
import {
  type CartEntry,
  MAIN_CATEGORY_CONFIG,
  type MainCategoryKey,
  PLACEHOLDER_STEPS,
  SUBCATEGORY_CONFIG,
  extractKeywordFromMarketplaceUrl,
  isMarketplaceUrl,
  readCartFromStorage,
  writeCartToStorage,
} from '../lib/catalogConstants';
import {
  type AuditFlagItem,
  type GreenwashingAlertItem,
  type ProductDetailResponse,
  type RegulatoryAlertItem,
  type StoreProduct,
  estimateCleanLabelScore,
  formatInr,
  getDiscountPct,
  getScorePillClasses,
  getStoreButtonClasses,
  getStoreBuyLabel,
  getStoreSearchUrl,
} from '../lib/productScoring';
import {
  AmazonCircleBadge,
  AmazonInlineMark,
  FlipkartCircleBadge,
  FlipkartInlineMark,
  MarketplaceButtonIcon,
  StoreLogoPill,
  SubcategoryIcon,
} from '../components/MarketplaceLogos';
import { ProductDetailModal } from '../components/ProductDetailModal';

interface QuickAnalyzeResult {
  overall_severity: 'safe' | 'moderate' | 'high';
  clean_label_score: number;
  regulatory_alerts: RegulatoryAlertItem[];
  risk_flags: AuditFlagItem[];
  greenwashing_alerts: GreenwashingAlertItem[];
}

export const Home: React.FC = () => {
  const navigate = useNavigate();
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [mainCategory, setMainCategory] = useState<MainCategoryKey>('Packaged Food Items');
  const [heroInput, setHeroInput] = useState<string>('');
  const [heroFocused, setHeroFocused] = useState<boolean>(false);
  const [placeholderIdx, setPlaceholderIdx] = useState<number>(0);

  const [quickAuditLoading, setQuickAuditLoading] = useState<boolean>(false);
  const [inspectStatusMsg, setInspectStatusMsg] = useState<string | null>(null);
  const [quickAuditResult, setQuickAuditResult] = useState<QuickAnalyzeResult | null>(null);
  const [quickAuditNote, setQuickAuditNote] = useState<string | null>(null);

  const [modalProduct, setModalProduct] = useState<StoreProduct | null>(null);
  const [modalPreloadedDetail, setModalPreloadedDetail] = useState<ProductDetailResponse | null>(null);
  const [cart, setCart] = useState<CartEntry[]>(() => readCartFromStorage());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setPlaceholderIdx((prev) => (prev + 1) % PLACEHOLDER_STEPS.length);
    }, 2500);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_BASE_URL}/api/products`)
      .then((res) => (res.ok ? res.json() : []))
      .then((data: StoreProduct[]) => {
        if (!cancelled) setProducts(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!cancelled) setProducts([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    writeCartToStorage(cart);
  }, [cart]);

  const mainCategoryCounts = useMemo(() => {
    const counts: Record<MainCategoryKey, number> = {
      'Packaged Food Items': 0,
      'Cosmetics & Personal Care': 0,
    };
    for (const p of products) {
      if (p.main_category === 'Packaged Food Items') counts['Packaged Food Items'] += 1;
      else if (p.main_category === 'Cosmetics & Personal Care') {
        counts['Cosmetics & Personal Care'] += 1;
      }
    }
    return counts;
  }, [products]);

  const activeSubcategories = SUBCATEGORY_CONFIG[mainCategory];

  const subcategoryCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const sub of activeSubcategories) map[sub.name] = 0;
    for (const p of products) {
      if (p.main_category === mainCategory) {
        map[p.subcategory] = (map[p.subcategory] ?? 0) + 1;
      }
    }
    return map;
  }, [products, mainCategory, activeSubcategories]);

  // Showcase 3 rows × 4 cards = 12 products total
  const topLabTestedPicks = useMemo(() => {
    const verified = products
      .filter((p) => Boolean(p.lab_report_source))
      .map((p) => ({ product: p, score: estimateCleanLabelScore(p) }))
      .filter((entry) => entry.score >= 80)
      .sort((a, b) => b.score + b.product.rating * 3 - (a.score + a.product.rating * 3));

    const food = verified.filter((x) => x.product.main_category === 'Packaged Food Items').slice(0, 2);
    const care = verified
      .filter((x) => x.product.main_category === 'Cosmetics & Personal Care')
      .slice(0, 2);
    const combined = [...food, ...care];
    if (combined.length < 4) {
      for (const item of verified) {
        if (combined.length >= 4) break;
        if (!combined.some((c) => c.product.id === item.product.id)) {
          combined.push(item);
        }
      }
    }
    return combined.map((x) => x.product).slice(0, 4);
  }, [products]);

  const popularPackagedFoods = useMemo(() => {
    const row1Ids = new Set(topLabTestedPicks.map((p) => String(p.id)));
    const foodPool = products.filter((p) => p.main_category === 'Packaged Food Items');
    const diverseSubcats = [
      'Breakfast & Cereals',
      'Snacks & Namkeen',
      'Beverages & Health Drinks',
      'Sauces, Spreads & Condiments',
    ];
    const picked: StoreProduct[] = [];
    for (const sub of diverseSubcats) {
      const candidate = foodPool.find((p) => p.subcategory === sub && !row1Ids.has(String(p.id)));
      if (candidate) picked.push(candidate);
    }
    for (const p of foodPool) {
      if (picked.length >= 4) break;
      if (!row1Ids.has(String(p.id)) && !picked.some((x) => x.id === p.id)) {
        picked.push(p);
      }
    }
    return picked.slice(0, 4);
  }, [products, topLabTestedPicks]);

  const personalCareEssentials = useMemo(() => {
    const row1Ids = new Set(topLabTestedPicks.map((p) => String(p.id)));
    const carePool = products.filter((p) => p.main_category === 'Cosmetics & Personal Care');
    const diverseSubcats = [
      'Shampoos & Hair Cleansers',
      'Face Wash & Cleansers',
      'Moisturizers & Lotions',
      'Sunscreens',
    ];
    const picked: StoreProduct[] = [];
    for (const sub of diverseSubcats) {
      const candidate = carePool.find((p) => p.subcategory === sub && !row1Ids.has(String(p.id)));
      if (candidate) picked.push(candidate);
    }
    for (const p of carePool) {
      if (picked.length >= 4) break;
      if (!row1Ids.has(String(p.id)) && !picked.some((x) => x.id === p.id)) {
        picked.push(p);
      }
    }
    return picked.slice(0, 4);
  }, [products, topLabTestedPicks]);

  const cartIds = useMemo(() => new Set(cart.map((e) => String(e.product.id))), [cart]);
  const cartItemCount = useMemo(() => cart.reduce((sum, e) => sum + e.qty, 0), [cart]);

  const addToCart = (product: StoreProduct) => {
    setCart((prev) => {
      const idx = prev.findIndex((e) => String(e.product.id) === String(product.id));
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [...prev, { product, qty: 1 }];
    });
  };

  const renderHomeProductCard = (p: StoreProduct) => {
    const discountPct = getDiscountPct(p.price_inr, p.mrp_inr);
    const score = estimateCleanLabelScore(p);
    const marketUrl = getStoreSearchUrl(p);
    const inCart = cartIds.has(String(p.id));

    return (
      <article
        key={p.id}
        className="group flex flex-col justify-between overflow-hidden rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-colors hover:border-[#134E2A]/70"
      >
        <div>
          <div className="relative flex h-64 w-full items-center justify-center border-b border-[#E2E0D8] bg-[#FFFFFF] p-4">
            <div className="absolute top-3 left-3 z-10">
              <StoreLogoPill store={p.source_store} />
            </div>
            <div className="absolute top-3 right-3 z-10">
              <span
                className={`rounded-md border px-2.5 py-0.5 font-mono text-xs font-semibold ${getScorePillClasses(
                  score,
                )}`}
              >
                {score}/100
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setModalPreloadedDetail(null);
                setModalProduct(p);
              }}
              className="flex h-full w-full items-center justify-center focus:outline-none"
              title={`Inspect ${p.name}`}
            >
              <img
                src={p.image_url}
                alt={p.name}
                className="max-h-52 w-auto object-contain transition-transform duration-200 group-hover:scale-105"
              />
            </button>
          </div>

          <div className="p-5 pb-4">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-mono text-xs font-semibold uppercase tracking-[0.04em] text-[#475569]">
                {p.brand}
              </span>
              <span className="shrink-0 font-mono text-[13px] font-medium text-[#0F172A]">
                ★ {p.rating.toFixed(1)}
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                setModalPreloadedDetail(null);
                setModalProduct(p);
              }}
              className="mt-2 block w-full text-left focus:outline-none"
            >
              <h3 className="line-clamp-2 min-h-[2.9rem] text-[16px] font-semibold leading-snug text-[#0F172A] hover:text-[#134E2A] hover:underline">
                {p.name}
              </h3>
            </button>

            {p.lab_report_source && (
              <div className="mt-2.5">
                <span
                  title={p.lab_report_source}
                  className="inline-block rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-2.5 py-0.5 font-mono text-xs font-semibold text-[#15803D]"
                >
                  INDEPENDENT LAB-TESTED
                </span>
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-baseline gap-2.5 font-mono">
              <span className="text-lg font-semibold text-[#0F172A]">
                {formatInr(p.price_inr)}
              </span>
              {p.mrp_inr > p.price_inr && (
                <span className="text-sm text-[#94A3B8] line-through">
                  {formatInr(p.mrp_inr)}
                </span>
              )}
              {discountPct > 0 && (
                <span className="text-[13px] font-semibold text-[#15803D]">
                  {discountPct}% OFF
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 border-t border-[#E2E0D8] bg-[#F8F7F4] p-4">
          <a
            href={marketUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[13px] transition-colors ${getStoreButtonClasses(
              p.source_store,
            )}`}
          >
            <MarketplaceButtonIcon store={p.source_store} />
            <span className="truncate">{getStoreBuyLabel(p.source_store)}</span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </a>

          <button
            type="button"
            onClick={() => addToCart(p)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-[13px] font-semibold transition-colors ${
              inCart
                ? 'border-[#BBF7D0] bg-[#ECFDF5] text-[#134E2A]'
                : 'border-[#E2E0D8] bg-[#FFFFFF] text-[#0F172A] hover:border-[#134E2A] hover:text-[#134E2A]'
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
      </article>
    );
  };

  const handleHeroSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = heroInput.trim();
    setQuickAuditResult(null);
    setQuickAuditNote(null);

    if (!raw) {
      navigate('/store');
      return;
    }

    const isHttpUrl = /^https?:\/\//i.test(raw);
    const looksLikeIngredientList = !isHttpUrl && (raw.includes(',') || /\bins\s*\d{3}/i.test(raw));

    if (looksLikeIngredientList) {
      setQuickAuditLoading(true);
      try {
        const token = getStoredToken();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;
        const res = await fetch(`${API_BASE_URL}/api/audit/analyze`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ ingredients: raw, claims: [] }),
        });
        if (res.ok) {
          setQuickAuditResult((await res.json()) as QuickAnalyzeResult);
        }
      } catch {
        setQuickAuditNote('Unable to reach backend /api/audit/analyze endpoint.');
      } finally {
        setQuickAuditLoading(false);
      }
      return;
    }

    if (isHttpUrl) {
      if (/\.(png|jpe?g|webp)(\?.*)?$/i.test(raw)) {
        setQuickAuditLoading(true);
        try {
          const ocrRes = await fetch(`${API_BASE_URL}/api/ocr/extract-url`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ image_url: raw }),
          });
          if (ocrRes.ok) {
            const ocrData = (await ocrRes.json()) as {
              raw_text?: string;
              normalized_tokens?: string[];
            };
            const ing = ocrData.raw_text || (ocrData.normalized_tokens ?? []).join(', ');
            if (ing) {
              const token = getStoredToken();
              const anRes = await fetch(`${API_BASE_URL}/api/audit/analyze`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  ...(token ? { Authorization: `Bearer ${token}` } : {}),
                },
                body: JSON.stringify({
                  ingredients: ing,
                  normalized_tokens: ocrData.normalized_tokens,
                  claims: [],
                }),
              });
              if (anRes.ok) {
                setQuickAuditResult((await anRes.json()) as QuickAnalyzeResult);
                setQuickAuditLoading(false);
                return;
              }
            }
          }
          setQuickAuditNote('No readable label text detected at that image URL.');
        } catch {
          setQuickAuditNote('Unable to fetch image URL for OCR.');
        } finally {
          setQuickAuditLoading(false);
        }
        return;
      }

      if (isMarketplaceUrl(raw)) {
        setQuickAuditLoading(true);
        setInspectStatusMsg('Fetching live product & extracting ingredients...');
        try {
          const token = getStoredToken();
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          if (token) headers.Authorization = `Bearer ${token}`;

          const inspectRes = await fetch(`${API_BASE_URL}/api/products/inspect-url`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ url: raw, profile: {} }),
          });
          if (!inspectRes.ok) {
            let detailMsg = `Could not inspect URL (HTTP ${inspectRes.status}).`;
            try {
              const errBody = (await inspectRes.json()) as { detail?: string };
              if (errBody.detail) detailMsg = errBody.detail;
            } catch {
              // ignore JSON error
            }
            const extractedQuery = extractKeywordFromMarketplaceUrl(raw);
            if (extractedQuery) {
              setQuickAuditNote(
                `${detailMsg} You can still search "${extractedQuery}" in the catalog.`,
              );
            } else {
              setQuickAuditNote(detailMsg);
            }
            return;
          }

          const data = (await inspectRes.json()) as {
            product: StoreProduct;
            audit: ProductDetailResponse['audit'];
            substitutes: ProductDetailResponse['substitutes'];
            ingredient_source?: string;
          };
          const fullDetail: ProductDetailResponse = {
            ...data.product,
            ingredient_source: data.ingredient_source,
            audit: data.audit,
            substitutes: data.substitutes ?? [],
          };
          setModalPreloadedDetail(fullDetail);
          setModalProduct(data.product);
        } catch {
          setQuickAuditNote('Unable to reach backend /api/products/inspect-url endpoint.');
        } finally {
          setQuickAuditLoading(false);
          setInspectStatusMsg(null);
        }
        return;
      }

      const extractedQuery = extractKeywordFromMarketplaceUrl(raw);
      if (extractedQuery) {
        navigate(`/store?q=${encodeURIComponent(extractedQuery)}`);
        return;
      }
    }

    navigate(`/store?q=${encodeURIComponent(raw)}`);
  };

  const currentStep = PLACEHOLDER_STEPS[placeholderIdx];

  return (
    <div className="mx-auto max-w-7xl px-6 py-12 space-y-12">
      {/* 1. Minimalist Hero + Search Launchpad */}
      <section className="mx-auto max-w-4xl text-center">
        <div className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-[#134E2A]">
          INGREDIENT &amp; LABEL INTELLIGENCE
        </div>
        <h1 className="font-display mt-3 text-[40px] font-extrabold leading-[1.08] tracking-tight text-[#0F172A] sm:text-[52px]">
          Scan before you cart.
        </h1>
        <p className="mt-3.5 text-[15px] leading-relaxed text-[#475569] sm:text-base">
          Check hidden additives, EU/US bans, and cleaner swaps across Amazon &amp; Flipkart.
        </p>

        <form
          onSubmit={(e) => void handleHeroSubmit(e)}
          className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center"
        >
          <div className="relative flex min-h-[58px] flex-1 items-center rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] px-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-colors focus-within:border-[#134E2A]">
            <Search className="mr-3 h-5 w-5 shrink-0 text-[#475569]" aria-hidden="true" />

            <div className="relative flex flex-1 items-center">
              <input
                type="text"
                aria-label={currentStep.text}
                value={heroInput}
                onFocus={() => setHeroFocused(true)}
                onBlur={() => setHeroFocused(false)}
                onChange={(e) => {
                  const val = e.target.value;
                  setHeroInput(val);
                  if (!val.trim()) {
                    setQuickAuditResult(null);
                    setQuickAuditNote(null);
                  }
                }}
                placeholder={heroFocused ? currentStep.text : ''}
                className="w-full bg-transparent py-3.5 text-[15px] text-[#0F172A] placeholder-[#94A3B8] focus:outline-none"
              />

              {!heroInput && !heroFocused && (
                <div className="pointer-events-none absolute inset-0 flex items-center gap-2 overflow-hidden text-left text-[15px] text-[#94A3B8]">
                  <span className="truncate">{currentStep.text}</span>
                  {currentStep.badge === 'amazon' && <AmazonInlineMark />}
                  {currentStep.badge === 'flipkart' && <FlipkartInlineMark />}
                </div>
              )}
            </div>

            {heroInput && (
              <button
                type="button"
                onClick={() => {
                  setHeroInput('');
                  setQuickAuditResult(null);
                  setQuickAuditNote(null);
                }}
                aria-label="Clear search"
                className="mr-2 rounded-full p-1.5 text-[#94A3B8] hover:bg-[#F2EFE9] hover:text-[#0F172A]"
              >
                <X className="h-4 w-4" />
              </button>
            )}

            <div className="hidden items-center gap-2.5 border-l border-[#E2E0D8] pl-3.5 sm:flex">
              <span className="font-mono text-xs uppercase tracking-[0.06em] text-[#475569]">
                supports
              </span>
              <div className="flex items-center -space-x-1.5">
                <AmazonCircleBadge />
                <FlipkartCircleBadge />
              </div>
            </div>

            <button
              type="submit"
              disabled={quickAuditLoading}
              className="font-display ml-2 inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#134E2A] px-4 py-2 text-[14px] font-bold text-[#FFFFFF] transition-colors hover:bg-[#166534] disabled:opacity-60"
            >
              <span>{quickAuditLoading ? 'Inspecting...' : 'Search / Inspect'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <Link
            to="/store?cart=open"
            className="font-display inline-flex min-h-[58px] shrink-0 items-center justify-center gap-2 rounded-xl border border-[#BBF7D0] bg-[#ECFDF5] px-5 text-[15px] font-bold text-[#134E2A] shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-colors hover:border-[#134E2A] hover:bg-[#F0FDF4]"
          >
            <ShoppingCart className="h-5 w-5" />
            <span>Cart ({cartItemCount})</span>
          </Link>
        </form>

        {quickAuditNote && (
          <div className="mt-3 rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] px-4 py-3 text-left text-sm text-[#475569]">
            {quickAuditNote}
          </div>
        )}

        {quickAuditLoading && (
          <div className="mt-3 flex items-center gap-2.5 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3.5 text-sm font-medium text-[#134E2A]">
            <span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-[#134E2A]" />
            <span>
              {inspectStatusMsg || 'Auditing label ingredients against safety rules...'}
            </span>
          </div>
        )}

        {quickAuditResult && (
          <div className="mt-4 rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-5 text-left space-y-3 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-display text-lg font-bold text-[#0F172A]">
                Instant Label Audit Result
              </span>
              <div className="flex items-center gap-2.5">
                <span
                  className={`rounded-md border px-2.5 py-1 font-mono text-[13px] font-semibold ${getScorePillClasses(
                    quickAuditResult.clean_label_score,
                  )}`}
                >
                  {quickAuditResult.clean_label_score}/100
                </span>
                <button
                  type="button"
                  onClick={() => setQuickAuditResult(null)}
                  className="text-sm font-medium text-[#475569] hover:text-[#0F172A]"
                >
                  Dismiss
                </button>
              </div>
            </div>

            {quickAuditResult.regulatory_alerts.map((reg) => (
              <div key={reg.id} className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-sm">
                <strong className="font-mono text-[#B91C1C]">
                  [{reg.badgeText}] {reg.canonicalName} ({reg.codeLabel})
                </strong>
                <p className="mt-1 text-[15px] text-[#0F172A]">{reg.rationale}</p>
              </div>
            ))}

            {quickAuditResult.risk_flags.map((flag, i) => (
              <div
                key={`${flag.compound}-${i}`}
                className={`rounded-lg border p-3.5 text-sm ${
                  flag.severity === 'high'
                    ? 'border-[#FECACA] bg-[#FEF2F2]'
                    : 'border-[#FDE68A] bg-[#FFFBEB]'
                }`}
              >
                <strong className="font-mono text-[#0F172A]">{flag.compound}:</strong>{' '}
                <span className="text-[15px] text-[#475569]">{flag.rationale}</span>
              </div>
            ))}

            {quickAuditResult.regulatory_alerts.length === 0 &&
              quickAuditResult.risk_flags.length === 0 && (
                <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-[15px] font-medium text-[#15803D]">
                  Clean ingredient profile — zero regulatory bans or health triggers flagged.
                </div>
              )}
          </div>
        )}
      </section>

      {/* 2. 2 Main Categories + 6 Visual Subcategory Cards Launching Directly Into /store */}
      <section className="space-y-6">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2" role="tablist" aria-label="Main Categories">
          {MAIN_CATEGORY_CONFIG.map((cfg) => {
            const active = mainCategory === cfg.key;
            const count = mainCategoryCounts[cfg.key];
            return (
              <button
                key={cfg.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMainCategory(cfg.key)}
                className={`flex min-h-[104px] items-center gap-4 rounded-xl border p-5 text-left shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-colors ${
                  active
                    ? 'border-[#134E2A] bg-[#FFFFFF] ring-1 ring-[#134E2A]'
                    : 'border-[#E2E0D8] bg-[#FFFFFF] hover:border-[#134E2A]/60'
                }`}
              >
                <div className="flex h-[88px] w-[88px] shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-2">
                  <img
                    src={cfg.image}
                    alt={cfg.key}
                    className="h-full w-full object-contain"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-display text-lg font-bold ${
                        active ? 'text-[#134E2A]' : 'text-[#0F172A]'
                      }`}
                    >
                      {cfg.key}
                    </span>
                    <span
                      className={`font-mono shrink-0 rounded-full border px-3 py-0.5 text-xs font-semibold ${
                        active
                          ? 'border-[#BBF7D0] bg-[#ECFDF5] text-[#15803D]'
                          : 'border-[#E2E0D8] bg-[#F2EFE9] text-[#475569]'
                      }`}
                    >
                      {count} items
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-[#475569]">{cfg.subtitle}</p>
                </div>
              </button>
            );
          })}
        </div>

        <div>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-[22px] font-bold tracking-tight text-[#0F172A]">
              Explore {mainCategory}
            </h2>
            <Link
              to={`/store?main_category=${encodeURIComponent(mainCategory)}`}
              className="font-mono inline-flex items-center gap-1.5 text-sm font-semibold text-[#134E2A] hover:underline"
            >
              <span>View all {mainCategory}</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            {activeSubcategories.map((sub) => {
              const count = subcategoryCounts[sub.name] ?? 0;
              return (
                <button
                  key={sub.name}
                  type="button"
                  onClick={() =>
                    navigate(
                      `/store?main_category=${encodeURIComponent(mainCategory)}&subcategory=${encodeURIComponent(sub.name)}`,
                    )
                  }
                  className="group flex flex-col items-center rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-4 text-center shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-colors hover:border-[#134E2A]"
                >
                  <div className="relative flex aspect-square h-24 w-24 items-center justify-center overflow-hidden rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-2.5">
                    <img
                      src={sub.image}
                      alt={sub.name}
                      className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-105"
                    />
                    <span className="absolute right-1 bottom-1 flex h-6 w-6 items-center justify-center rounded-md border border-[#E2E0D8] bg-[#F2EFE9]">
                      <SubcategoryIcon subcategory={sub.name} active={false} />
                    </span>
                  </div>

                  <span className="font-display mt-3 line-clamp-2 text-[13px] font-bold leading-snug text-[#0F172A] group-hover:text-[#134E2A]">
                    {sub.name}
                  </span>
                  <span className="font-mono mt-1 text-xs text-[#475569]">
                    {count} {count === 1 ? 'product' : 'products'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. Three Product Showcase Rows (12 products total) */}
      <section className="space-y-12">
        {/* Row 1: Top Lab-Tested Clean Picks */}
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#15803D]">
                Blind Third-Party Verified
              </div>
              <h2 className="font-display mt-0.5 text-[24px] font-bold tracking-tight text-[#0F172A]">
                Top Lab-Tested Clean Picks
              </h2>
            </div>
            <Link
              to="/store?lab=1"
              className="font-mono inline-flex items-center gap-1.5 rounded-lg border border-[#E2E0D8] bg-[#FFFFFF] px-4 py-2 text-sm font-semibold text-[#134E2A] transition-colors hover:border-[#134E2A]"
            >
              <span>View All</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {loading ? (
            <div className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-10 text-center text-[15px] text-[#475569]">
              Loading verified clean picks...
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {topLabTestedPicks.map(renderHomeProductCard)}
            </div>
          )}
        </div>

        {/* Row 2: Popular Packaged Foods & Daily Staples */}
        {popularPackagedFoods.length > 0 && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#475569]">
                  Packaged Food Items
                </div>
                <h2 className="font-display mt-0.5 text-[24px] font-bold tracking-tight text-[#0F172A]">
                  Popular Packaged Foods &amp; Daily Staples
                </h2>
              </div>
              <Link
                to="/store?main_category=Packaged%20Food%20Items"
                className="font-mono inline-flex items-center gap-1.5 rounded-lg border border-[#E2E0D8] bg-[#FFFFFF] px-4 py-2 text-sm font-semibold text-[#134E2A] transition-colors hover:border-[#134E2A]"
              >
                <span>View All</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {popularPackagedFoods.map(renderHomeProductCard)}
            </div>
          </div>
        )}

        {/* Row 3: Personal Care & Cosmetic Essentials */}
        {personalCareEssentials.length > 0 && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#475569]">
                  Cosmetics &amp; Personal Care
                </div>
                <h2 className="font-display mt-0.5 text-[24px] font-bold tracking-tight text-[#0F172A]">
                  Personal Care &amp; Cosmetic Essentials
                </h2>
              </div>
              <Link
                to="/store?main_category=Cosmetics%20%26%20Personal%20Care"
                className="font-mono inline-flex items-center gap-1.5 rounded-lg border border-[#E2E0D8] bg-[#FFFFFF] px-4 py-2 text-sm font-semibold text-[#134E2A] transition-colors hover:border-[#134E2A]"
              >
                <span>View All</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {personalCareEssentials.map(renderHomeProductCard)}
            </div>
          </div>
        )}
      </section>

      {/* 4. Quick-Action Tools: Label OCR Scanner & Health Profile */}
      <section className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <Link
          to="/scanner"
          className="group flex items-start gap-4 rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-colors hover:border-[#134E2A]"
        >
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#BBF7D0] bg-[#ECFDF5] text-[#134E2A]">
            <ScanLine className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#134E2A]">
              Back-of-Pack Vision OCR
            </div>
            <h3 className="font-display mt-1 text-xl font-bold text-[#0F172A] group-hover:text-[#134E2A]">
              Open Label OCR Scanner
            </h3>
            <p className="mt-1.5 text-[15px] leading-relaxed text-[#475569]">
              Upload a label photo, paste a product image URL, or enter raw ingredients to decode
              INS codes and uncover hidden additives.
            </p>
          </div>
          <ArrowRight className="mt-1 h-5 w-5 shrink-0 text-[#475569] transition-transform group-hover:translate-x-0.5 group-hover:text-[#134E2A]" />
        </Link>

        <Link
          to="/profile"
          className="group flex items-start gap-4 rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-colors hover:border-[#134E2A]"
        >
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#BBF7D0] bg-[#ECFDF5] text-[#134E2A]">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#134E2A]">
              18 Clinical Rules + Custom Codes
            </div>
            <h3 className="font-display mt-1 text-xl font-bold text-[#0F172A] group-hover:text-[#134E2A]">
              Customize Health Profile
            </h3>
            <p className="mt-1.5 text-[15px] leading-relaxed text-[#475569]">
              Configure metabolic, allergen, and dermatological constraints—synced live across the
              web portal and Chrome extension.
            </p>
          </div>
          <ArrowRight className="mt-1 h-5 w-5 shrink-0 text-[#475569] transition-transform group-hover:translate-x-0.5 group-hover:text-[#134E2A]" />
        </Link>
      </section>

      {modalProduct && (
        <ProductDetailModal
          product={modalProduct}
          preloadedDetail={modalPreloadedDetail}
          inCart={cartIds.has(String(modalProduct.id))}
          onClose={() => {
            setModalProduct(null);
            setModalPreloadedDetail(null);
          }}
          onAddToCart={addToCart}
          onSelectProductById={(productId) => {
            const match = products.find((p) => String(p.id) === String(productId));
            setModalPreloadedDetail(null);
            if (match) setModalProduct(match);
          }}
        />
      )}
    </div>
  );
};
