import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, ExternalLink, Search, SlidersHorizontal, ShoppingCart, X } from 'lucide-react';
import { API_BASE_URL } from '../config/api';
import { getStoredToken } from '../lib/authBridge';
import {
  type CartEntry,
  MAIN_CATEGORY_CONFIG,
  MARKETPLACE_FILTERS,
  type MainCategoryKey,
  SUBCATEGORY_CONFIG,
  extractKeywordFromMarketplaceUrl,
  isMarketplaceUrl,
  readCartFromStorage,
  writeCartToStorage,
} from '../lib/catalogConstants';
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
import {
  AmazonCircleBadge,
  FlipkartCircleBadge,
  MarketplaceButtonIcon,
  StoreLogoPill,
} from './MarketplaceLogos';
import { ProductDetailModal } from './ProductDetailModal';

interface CheckoutVerdict {
  verdict_level: 'recommended' | 'caution' | 'high_risk';
  verdict_label: string;
  summary_text: string;
  cumulative_load_summary: string;
  banned_additives_found: string[];
  brand_honesty_issues: string[];
  current_avg_score: number;
  projected_avg_score: number;
  swappable_count: number;
}

interface AuditCartResult {
  totalRisks: number;
  originalTotalInr: number;
  optimizedTotalInr: number;
  averageCleanLabelScore: number;
  cumulativeAlerts: Array<{
    additiveClass: string;
    label: string;
    itemCount: number;
    itemNames: string[];
    severity: string;
    rationale: string;
  }>;
  itemAudits: Array<{
    item: { id: string; name: string; price_inr: number; qty?: number };
    overallSeverity: string;
    cleanLabelScore: number;
    isFlagged: boolean;
    substitutes: Array<{
      id: string;
      name: string;
      price_inr: number;
      cleanLabelScore: number;
    }>;
  }>;
}

type SortKey = 'score_desc' | 'price_asc' | 'rating_desc';

export const ProductComparisonCatalog: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const initialMain = searchParams.get('main_category');
  const [mainCategory, setMainCategory] = useState<'All Categories' | MainCategoryKey>(() =>
    initialMain === 'Packaged Food Items' || initialMain === 'Cosmetics & Personal Care'
      ? initialMain
      : 'All Categories',
  );
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>(
    () => searchParams.get('subcategory') || 'All',
  );
  const [selectedStore, setSelectedStore] = useState<string>('All Stores');
  const [searchInput, setSearchInput] = useState<string>(() => searchParams.get('q') || '');
  const [activeQuery, setActiveQuery] = useState<string>(() => {
    const q = (searchParams.get('q') || '').trim();
    return q && !isMarketplaceUrl(q) ? q : '';
  });
  const [liveResults, setLiveResults] = useState<StoreProduct[]>([]);
  const [hasLiveSearchResponse, setHasLiveSearchResponse] = useState<boolean>(false);
  const [liveSearchMeta, setLiveSearchMeta] = useState<{
    total_results: number;
    local_count: number;
    web_count: number;
    sources_used: string[];
  } | null>(null);
  const [liveSearchLoading, setLiveSearchLoading] = useState<boolean>(false);
  const [inspectLoading, setInspectLoading] = useState<boolean>(false);
  const [inspectBanner, setInspectBanner] = useState<string | null>(null);

  const [labTestedOnly, setLabTestedOnly] = useState<boolean>(
    () => searchParams.get('lab') === '1',
  );
  const [score80PlusOnly, setScore80PlusOnly] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<SortKey>('score_desc');

  const [modalProduct, setModalProduct] = useState<StoreProduct | null>(null);
  const [modalPreloadedDetail, setModalPreloadedDetail] = useState<ProductDetailResponse | null>(
    null,
  );
  const [cartDrawerOpen, setCartDrawerOpen] = useState<boolean>(
    () => searchParams.get('cart') === 'open',
  );
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [cart, setCart] = useState<CartEntry[]>(() => readCartFromStorage());
  const [checkoutLoading, setCheckoutLoading] = useState<boolean>(false);
  const [checkoutVerdict, setCheckoutVerdict] = useState<CheckoutVerdict | null>(null);
  const [lastCartAudit, setLastCartAudit] = useState<AuditCartResult | null>(null);

  // Sync URL query parameters when arriving from Home / links
  useEffect(() => {
    const qParam = searchParams.get('q');
    const mainParam = searchParams.get('main_category');
    const subParam = searchParams.get('subcategory');
    const labParam = searchParams.get('lab');
    const cartParam = searchParams.get('cart');

    if (qParam !== null) {
      setSearchInput(qParam);
      const trimmed = qParam.trim();
      setActiveQuery(trimmed && !isMarketplaceUrl(trimmed) ? trimmed : '');
    } else {
      setActiveQuery('');
    }
    if (mainParam === 'Packaged Food Items' || mainParam === 'Cosmetics & Personal Care') {
      setMainCategory(mainParam);
    }
    if (subParam) setSelectedSubcategory(subParam);
    if (labParam === '1') setLabTestedOnly(true);
    if (cartParam === 'open') setCartDrawerOpen(true);
  }, [searchParams]);

  const showNotice = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`${API_BASE_URL}/api/products`);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} loading products`);
      }
      const data = (await response.json()) as StoreProduct[];
      setProducts(Array.isArray(data) ? data : []);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? `Unable to reach product catalog API (${err.message}). Start FastAPI on port 8000.`
          : 'Unable to load product catalog.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchProducts();
  }, [fetchProducts]);

  // Fetch real-time combined results (SQLite + Open Food/Beauty Facts + Amazon.in + Flipkart) whenever activeQuery changes
  useEffect(() => {
    const qClean = activeQuery.trim();
    if (!qClean) {
      setLiveResults([]);
      setHasLiveSearchResponse(false);
      setLiveSearchMeta(null);
      setLiveSearchLoading(false);
      return undefined;
    }

    let cancelled = false;
    setLiveSearchLoading(true);
    setHasLiveSearchResponse(false);
    setInspectBanner(null);

    const runLiveSearch = async () => {
      try {
        const token = getStoredToken();
        const headers: Record<string, string> = {};
        if (token) headers.Authorization = `Bearer ${token}`;

        const res = await fetch(
          `${API_BASE_URL}/api/products/live-search?q=${encodeURIComponent(qClean)}`,
          { headers },
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          results?: StoreProduct[];
          total_results?: number;
          count?: number;
          local_count?: number;
          catalog_count?: number;
          web_count?: number;
          live_count?: number;
          sources_used?: string[];
        };
        if (!cancelled) {
          const rows = Array.isArray(data.results) ? data.results : [];
          setLiveResults(rows);
          setHasLiveSearchResponse(true);
          setLiveSearchMeta({
            total_results: Number(data.total_results ?? data.count ?? rows.length),
            local_count: Number(data.local_count ?? data.catalog_count ?? 0),
            web_count: Number(data.web_count ?? data.live_count ?? 0),
            sources_used: Array.isArray(data.sources_used) ? data.sources_used : [],
          });
        }
      } catch {
        // Keep local catalog filter fallback active if live search fails
      } finally {
        if (!cancelled) setLiveSearchLoading(false);
      }
    };

    void runLiveSearch();
    return () => {
      cancelled = true;
    };
  }, [activeQuery]);

  const handleInspectMarketplaceUrl = useCallback(
    async (rawUrl: string) => {
      setInspectLoading(true);
      setInspectBanner('Fetching live product & extracting ingredients...');
      setError(null);
      try {
        const token = getStoredToken();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;

        const res = await fetch(`${API_BASE_URL}/api/products/inspect-url`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ url: rawUrl.trim(), profile: {} }),
        });

        if (!res.ok) {
          let detailMsg = `Could not inspect live URL (HTTP ${res.status}).`;
          try {
            const errBody = (await res.json()) as { detail?: string };
            if (errBody.detail) detailMsg = errBody.detail;
          } catch {
            // ignore JSON parse error
          }
          setInspectBanner(detailMsg);
          const fallbackKw = extractKeywordFromMarketplaceUrl(rawUrl);
          if (fallbackKw) {
            setActiveQuery(fallbackKw);
          }
          return;
        }

        const data = (await res.json()) as {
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
        setInspectBanner(null);
        setModalPreloadedDetail(fullDetail);
        setModalProduct(data.product);
      } catch {
        setInspectBanner('Unable to reach backend /api/products/inspect-url endpoint.');
      } finally {
        setInspectLoading(false);
      }
    },
    [],
  );

  const handleSearchSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const raw = searchInput.trim();
      setInspectBanner(null);

      if (!raw) {
        setActiveQuery('');
        const nextParams = new URLSearchParams(searchParams);
        nextParams.delete('q');
        setSearchParams(nextParams);
        return;
      }

      if (isMarketplaceUrl(raw)) {
        void handleInspectMarketplaceUrl(raw);
        return;
      }

      setActiveQuery(raw);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set('q', raw);
      setSearchParams(nextParams);
    },
    [searchInput, searchParams, setSearchParams, handleInspectMarketplaceUrl],
  );

  useEffect(() => {
    writeCartToStorage(cart);
  }, [cart]);

  // Extension integration hook: swap flagged item inside #ns-cart-container cleanly
  useEffect(() => {
    const handleExecuteSwap = async (event: Event) => {
      const customEvent = event as CustomEvent<{
        oldProductId?: string | number;
        newProductId?: string | number;
      }>;
      const oldId = String(customEvent.detail?.oldProductId ?? '').trim();
      const newId = String(customEvent.detail?.newProductId ?? '').trim();
      if (!oldId || !newId) return;

      let replacement = products.find((p) => String(p.id) === newId);
      if (!replacement) {
        try {
          const res = await fetch(`${API_BASE_URL}/api/products/${encodeURIComponent(newId)}`);
          if (res.ok) {
            replacement = (await res.json()) as StoreProduct;
          }
        } catch {
          // Ignore lookup failure
        }
      }
      if (!replacement) return;

      setCart((prev) => {
        const targetExists = prev.some((entry) => String(entry.product.id) === oldId);
        if (!targetExists) return [...prev, { product: replacement!, qty: 1 }];
        const merged: CartEntry[] = [];
        let inserted = false;
        for (const entry of prev) {
          if (String(entry.product.id) === oldId) {
            const existingNew = merged.find((m) => m.product.id === replacement!.id);
            if (existingNew) {
              existingNew.qty += entry.qty;
            } else if (!inserted) {
              merged.push({ product: replacement!, qty: entry.qty });
              inserted = true;
            }
          } else {
            const existing = merged.find((m) => m.product.id === entry.product.id);
            if (existing) {
              existing.qty += entry.qty;
            } else {
              merged.push({ ...entry });
            }
          }
        }
        return merged;
      });

      setCheckoutVerdict(null);
      showNotice(`Swapped item in cart to ${replacement.name}`);
    };

    window.addEventListener('nutrishield:execute-swap', handleExecuteSwap);
    return () => {
      window.removeEventListener('nutrishield:execute-swap', handleExecuteSwap);
    };
  }, [products, showNotice]);

  const availableSubcategories = useMemo(() => {
    if (mainCategory === 'All Categories') {
      return [
        ...SUBCATEGORY_CONFIG['Packaged Food Items'].map((s) => s.name),
        ...SUBCATEGORY_CONFIG['Cosmetics & Personal Care'].map((s) => s.name),
      ];
    }
    return SUBCATEGORY_CONFIG[mainCategory].map((s) => s.name);
  }, [mainCategory]);

  const openProductModalOrInspect = useCallback(
    (p: StoreProduct) => {
      const isDirectMarketplaceUrl =
        Boolean(p.store_url) &&
        /(?:amazon\.in\/(?:.+\/)?(?:dp|gp\/product)\/|flipkart\.com\/.+\/(?:p|itm))/i.test(
          p.store_url,
        );
      if (
        (p.is_external_web || p.source === 'live') &&
        isDirectMarketplaceUrl &&
        (!p.raw_ingredients || p.raw_ingredients.trim().length <= 10)
      ) {
        void handleInspectMarketplaceUrl(p.store_url);
        return;
      }
      setModalPreloadedDetail(null);
      setModalProduct(p);
    },
    [handleInspectMarketplaceUrl],
  );

  const filteredAndSortedProducts = useMemo(() => {
    const rawQ = searchInput.trim();
    const extractedFromUrl = /^https?:\/\//i.test(rawQ)
      ? extractKeywordFromMarketplaceUrl(rawQ)
      : '';
    const q = (extractedFromUrl || rawQ).toLowerCase();

    const useLiveDataset = Boolean(activeQuery && hasLiveSearchResponse);
    const sourcePool = useLiveDataset ? liveResults : products;

    const matched = sourcePool.filter((p) => {
      if (mainCategory !== 'All Categories' && p.main_category !== mainCategory) return false;
      if (selectedSubcategory !== 'All' && p.subcategory !== selectedSubcategory) return false;
      if (selectedStore !== 'All Stores' && p.source_store !== selectedStore) return false;
      if (labTestedOnly && !p.lab_report_source) return false;
      if (score80PlusOnly && estimateCleanLabelScore(p) < 80) return false;
      if (!q || useLiveDataset) return true;
      const hay =
        `${p.name} ${p.brand} ${p.main_category} ${p.subcategory} ${p.source_store} ${p.raw_ingredients}`.toLowerCase();
      return hay.includes(q);
    });

    const scored = matched.map((product) => ({
      product,
      score: estimateCleanLabelScore(product),
    }));

    scored.sort((a, b) => {
      if (sortBy === 'price_asc') {
        const pa = a.product.price_inr > 0 ? a.product.price_inr : Number.MAX_SAFE_INTEGER;
        const pb = b.product.price_inr > 0 ? b.product.price_inr : Number.MAX_SAFE_INTEGER;
        return pa - pb;
      }
      if (sortBy === 'rating_desc') {
        return b.product.rating - a.product.rating || b.score - a.score;
      }
      return b.score - a.score || b.product.rating - a.product.rating;
    });

    return scored.map((entry) => entry.product);
  }, [
    products,
    liveResults,
    hasLiveSearchResponse,
    activeQuery,
    mainCategory,
    selectedSubcategory,
    selectedStore,
    labTestedOnly,
    score80PlusOnly,
    searchInput,
    sortBy,
  ]);

  const cartIds = useMemo(() => new Set(cart.map((e) => String(e.product.id))), [cart]);
  const cartTotalInr = useMemo(
    () => cart.reduce((sum, entry) => sum + entry.product.price_inr * entry.qty, 0),
    [cart],
  );
  const cartItemCount = useMemo(
    () => cart.reduce((sum, entry) => sum + entry.qty, 0),
    [cart],
  );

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
    setCheckoutVerdict(null);
    showNotice(`Added ${product.name} to Cart.`);
  };

  const updateCartQty = (productId: number | string, delta: number) => {
    setCart((prev) =>
      prev
        .map((entry) =>
          String(entry.product.id) === String(productId)
            ? { ...entry, qty: entry.qty + delta }
            : entry,
        )
        .filter((entry) => entry.qty > 0),
    );
    setCheckoutVerdict(null);
  };

  const handleProceedToCheckout = async () => {
    if (cart.length === 0) return;
    setCheckoutLoading(true);
    try {
      const token = getStoredToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const itemsPayload = cart.map((entry) => ({
        id: String(entry.product.id),
        name: entry.product.name,
        brand: entry.product.brand,
        main_category: entry.product.main_category,
        subcategory: entry.product.subcategory,
        category: entry.product.subcategory,
        price_inr: entry.product.price_inr,
        qty: entry.qty,
        claims: entry.product.claims,
        ingredients: entry.product.raw_ingredients,
        image_url: entry.product.image_url,
        rating: entry.product.rating,
        reviewCount: entry.product.review_count,
      }));

      const auditRes = await fetch(`${API_BASE_URL}/api/audit-cart`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ items: itemsPayload }),
      });
      if (!auditRes.ok) throw new Error(`Audit endpoint returned HTTP ${auditRes.status}`);
      const auditData = (await auditRes.json()) as AuditCartResult;
      setLastCartAudit(auditData);

      const summaryRes = await fetch(`${API_BASE_URL}/api/checkout-summary`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          items: itemsPayload,
          item_audits: auditData.itemAudits,
          cumulative_alerts: auditData.cumulativeAlerts,
          original_total_inr: auditData.originalTotalInr,
          optimized_total_inr: auditData.optimizedTotalInr,
          average_clean_label_score: auditData.averageCleanLabelScore,
        }),
      });
      if (!summaryRes.ok) throw new Error(`Checkout summary returned HTTP ${summaryRes.status}`);
      setCheckoutVerdict((await summaryRes.json()) as CheckoutVerdict);
    } catch (err: unknown) {
      showNotice(err instanceof Error ? err.message : 'Unable to run checkout health summary.');
    } finally {
      setCheckoutLoading(false);
    }
  };

  const applyAllBestSwaps = () => {
    if (!lastCartAudit) return;
    let swapped = 0;
    setCart((prev) => {
      const next = [...prev];
      for (const itemAudit of lastCartAudit.itemAudits ?? []) {
        const bestSub = itemAudit.substitutes?.[0];
        if (!itemAudit.isFlagged || !bestSub) continue;
        const replacement = products.find((p) => String(p.id) === String(bestSub.id));
        if (!replacement) continue;
        const idx = next.findIndex((e) => String(e.product.id) === String(itemAudit.item.id));
        if (idx >= 0) {
          next[idx] = { product: replacement, qty: next[idx].qty };
          swapped += 1;
        }
      }
      return next;
    });
    if (swapped > 0) {
      setCheckoutVerdict(null);
      setLastCartAudit(null);
      showNotice(`Applied ${swapped} Best-4 clean swap(s) in Cart.`);
    }
  };

  const handleResetFilters = () => {
    setMainCategory('All Categories');
    setSelectedSubcategory('All');
    setSelectedStore('All Stores');
    setSearchInput('');
    setActiveQuery('');
    setLiveResults([]);
    setInspectBanner(null);
    setLabTestedOnly(false);
    setScore80PlusOnly(false);
    setSortBy('score_desc');
    setSearchParams({});
  };

  return (
    <div className="mx-auto max-w-7xl px-6 py-10 space-y-8">
      {/* 1. Catalog Page Header + Cart Action */}
      <section className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E0D8] pb-6">
        <div>
          <div className="font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#134E2A]">
            Amazon India &amp; Flipkart Ingredient Index
          </div>
          <h1 className="font-display mt-1 text-[28px] font-bold tracking-tight text-[#0F172A]">
            Interactive Clean-Label Catalog
          </h1>
          <p className="mt-1 text-[15px] text-[#475569]">
            Filter by category, store, independent lab testing, and Clean-Label Score, or compare
            multi-item baskets.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCartDrawerOpen(true)}
          className="font-display inline-flex items-center justify-center gap-2 rounded-xl border border-[#BBF7D0] bg-[#ECFDF5] px-5 py-3 text-[15px] font-bold text-[#134E2A] shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-colors hover:border-[#134E2A] hover:bg-[#F0FDF4]"
        >
          <ShoppingCart className="h-5 w-5" />
          <span>Cart ({cartItemCount})</span>
        </button>
      </section>

      {/* 2. Dedicated Catalog Search, Inspect & Filter Bar */}
      <section className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-5 space-y-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
          {/* Form Search Input + Explicit Search / Inspect Submit */}
          <form
            onSubmit={handleSearchSubmit}
            className="flex flex-wrap items-center gap-2 rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] p-1.5 pl-3.5 focus-within:border-[#134E2A] focus-within:bg-[#FFFFFF] lg:col-span-7"
          >
            <Search className="h-4 w-4 shrink-0 text-[#475569]" aria-hidden="true" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => {
                const nextVal = e.target.value;
                setSearchInput(nextVal);
                if (!nextVal.trim()) {
                  setActiveQuery('');
                  setLiveResults([]);
                  setInspectBanner(null);
                }
              }}
              placeholder="Search products (e.g. whey protein, oats) or paste Amazon / Flipkart URL..."
              className="min-w-[180px] flex-1 bg-transparent py-1.5 text-[14px] text-[#0F172A] placeholder-[#94A3B8] focus:outline-none"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setActiveQuery('');
                  setLiveResults([]);
                  setInspectBanner(null);
                  const nextParams = new URLSearchParams(searchParams);
                  nextParams.delete('q');
                  setSearchParams(nextParams);
                }}
                aria-label="Clear search"
                className="p-1 text-[#94A3B8] hover:text-[#0F172A]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
            <div className="hidden items-center gap-1.5 border-l border-[#E2E0D8] pl-2.5 sm:flex">
              <span className="font-mono text-[11px] uppercase tracking-[0.05em] text-[#475569]">
                supports
              </span>
              <div className="flex items-center -space-x-1.5">
                <AmazonCircleBadge />
                <FlipkartCircleBadge />
              </div>
            </div>
            <button
              type="submit"
              disabled={inspectLoading}
              className="font-display shrink-0 rounded-md bg-[#134E2A] px-3.5 py-2 text-[13px] font-bold text-[#FFFFFF] transition-colors hover:bg-[#166534] disabled:opacity-60"
            >
              {inspectLoading ? 'Inspecting...' : 'Search / Inspect'}
            </button>
          </form>

          {/* Subcategory Select */}
          <div className="lg:col-span-3">
            <select
              aria-label="Filter by subcategory"
              value={selectedSubcategory}
              onChange={(e) => setSelectedSubcategory(e.target.value)}
              className="h-full w-full rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3.5 py-2.5 text-[14px] font-medium text-[#0F172A] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
            >
              <option value="All">All Subcategories</option>
              {availableSubcategories.map((subName) => (
                <option key={subName} value={subName}>
                  {subName}
                </option>
              ))}
            </select>
          </div>

          {/* Sort Select */}
          <div className="lg:col-span-2">
            <select
              aria-label="Sort products"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="h-full w-full rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3.5 py-2.5 text-[14px] font-medium text-[#0F172A] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
            >
              <option value="score_desc">Highest Clean Score</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="rating_desc">Customer Rating</option>
            </select>
          </div>
        </div>

        {/* Main Category Tabs, Marketplace Filter & Audit Toggles */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E0D8] pt-4">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                'All Categories',
                ...MAIN_CATEGORY_CONFIG.map((c) => c.key),
              ] as const
            ).map((cat) => {
              const active = mainCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setMainCategory(cat);
                    setSelectedSubcategory('All');
                  }}
                  className={`rounded-lg border px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${
                    active
                      ? 'border-[#134E2A] bg-[#134E2A] text-[#FFFFFF]'
                      : 'border-[#E2E0D8] bg-[#F2EFE9] text-[#475569] hover:border-[#134E2A]/60 hover:text-[#0F172A]'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Marketplace Switcher */}
            <div
              role="group"
              aria-label="Filter by marketplace"
              className="inline-flex rounded-lg border border-[#E2E0D8] bg-[#F2EFE9] p-1"
            >
              {MARKETPLACE_FILTERS.map((storeName) => {
                const active = selectedStore === storeName;
                return (
                  <button
                    key={storeName}
                    type="button"
                    onClick={() => setSelectedStore(storeName)}
                    className={`rounded-md px-3 py-1 text-[13px] font-semibold transition-colors ${
                      active
                        ? 'bg-[#134E2A] text-[#FFFFFF]'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    {storeName}
                  </button>
                );
              })}
            </div>

            {/* Independent Lab-Tested Only Toggle */}
            <button
              type="button"
              aria-pressed={labTestedOnly}
              onClick={() => setLabTestedOnly((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${
                labTestedOnly
                  ? 'border-[#15803D] bg-[#F0FDF4] text-[#15803D]'
                  : 'border-[#E2E0D8] bg-[#FFFFFF] text-[#475569] hover:border-[#134E2A]'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Independent Lab-Tested Only</span>
            </button>

            {/* Clean-Label Score 80+ Toggle */}
            <button
              type="button"
              aria-pressed={score80PlusOnly}
              onClick={() => setScore80PlusOnly((prev) => !prev)}
              className={`rounded-lg border px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${
                score80PlusOnly
                  ? 'border-[#15803D] bg-[#F0FDF4] text-[#15803D]'
                  : 'border-[#E2E0D8] bg-[#FFFFFF] text-[#475569] hover:border-[#134E2A]'
              }`}
            >
              Clean-Label Score 80+
            </button>
          </div>
        </div>
      </section>

      {inspectBanner && (
        <div
          className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium ${
            inspectLoading
              ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#134E2A]'
              : 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
          }`}
        >
          {inspectLoading && (
            <span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-[#134E2A]" />
          )}
          <span>{inspectBanner}</span>
        </div>
      )}

      {toastMessage && (
        <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-sm font-medium text-[#15803D]">
          {toastMessage}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-5 text-sm text-[#B91C1C]">
          <p className="font-semibold">{error}</p>
          <button
            type="button"
            onClick={() => void fetchProducts()}
            className="mt-2.5 rounded-lg border border-[#B91C1C] bg-[#FFFFFF] px-3.5 py-1.5 text-sm font-semibold text-[#B91C1C]"
          >
            Retry Connection
          </button>
        </div>
      )}

      {/* 3. Full-Width Catalog Product Grid (preserving all data-ns-* DOM hooks) */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-mono text-sm text-[#475569]">
            {activeQuery && liveSearchMeta ? (
              <span>
                Showing <strong className="text-[#0F172A]">{filteredAndSortedProducts.length}</strong>{' '}
                live results across{' '}
                <strong className="text-[#134E2A]">
                  {liveSearchMeta.sources_used.length > 0
                    ? liveSearchMeta.sources_used.join(', ')
                    : 'NutriShield Catalog, Amazon.in, Flipkart & Open Food Facts'}
                </strong>{' '}
                for <strong className="text-[#0F172A]">&quot;{activeQuery}&quot;</strong> (
                {liveSearchMeta.local_count} catalog · {liveSearchMeta.web_count} live web)
              </span>
            ) : (
              <span>
                Showing <strong className="text-[#0F172A]">{filteredAndSortedProducts.length}</strong>{' '}
                products
                {searchInput ? ` matching "${searchInput}"` : ''}
                {selectedSubcategory !== 'All' ? ` · ${selectedSubcategory}` : ''}
              </span>
            )}
          </div>
          {(searchInput ||
            mainCategory !== 'All Categories' ||
            selectedSubcategory !== 'All' ||
            selectedStore !== 'All Stores' ||
            labTestedOnly ||
            score80PlusOnly) && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="font-mono text-sm font-semibold text-[#134E2A] hover:underline"
            >
              Reset all filters
            </button>
          )}
        </div>

        {loading || liveSearchLoading ? (
          <div className="space-y-4">
            {liveSearchLoading && (
              <div className="flex items-center gap-2.5 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-sm font-medium text-[#134E2A]">
                <span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-[#134E2A]" />
                <span>
                  Searching NutriShield catalog &amp; live Amazon India / Flipkart listings for &quot;
                  {activeQuery}&quot;...
                </span>
              </div>
            )}
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-[390px] animate-pulse rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-4"
                >
                  <div className="h-44 rounded-lg bg-[#F2EFE9]" />
                  <div className="mt-4 h-3 w-24 rounded bg-[#F2EFE9]" />
                  <div className="mt-2 h-5 w-full rounded bg-[#F2EFE9]" />
                  <div className="mt-2 h-5 w-3/4 rounded bg-[#F2EFE9]" />
                  <div className="mt-6 h-8 w-28 rounded bg-[#F2EFE9]" />
                </div>
              ))}
            </div>
          </div>
        ) : filteredAndSortedProducts.length === 0 ? (
          <div className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-12 text-center text-[15px] text-[#475569]">
            No products matched your selected filters.{' '}
            <button
              type="button"
              onClick={handleResetFilters}
              className="font-semibold text-[#134E2A] underline"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {(filteredAndSortedProducts ?? []).map((p) => {
              const discountPct = getDiscountPct(p.price_inr, p.mrp_inr);
              const score = estimateCleanLabelScore(p);
              const marketUrl = getStoreSearchUrl(p);
              const inCart = cartIds.has(String(p.id));
              const isLiveListing = Boolean(p.is_external_web || p.source === 'live');

              return (
                <article
                  key={p.id}
                  id={`product-${p.id}`}
                  data-ns-product-card=""
                  data-ns-id={String(p.id)}
                  data-ns-name={p.name}
                  data-ns-brand={p.brand}
                  data-ns-category={p.subcategory || p.category}
                  data-ns-price={String(p.price_inr)}
                  data-ns-claims={JSON.stringify(p.claims ?? [])}
                  data-ns-ingredients={p.raw_ingredients}
                  data-ns-image={p.image_url}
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
                        onClick={() => openProductModalOrInspect(p)}
                        className="flex h-full w-full items-center justify-center focus:outline-none"
                        title={`Inspect ${p.name}`}
                      >
                        {p.image_url ? (
                          <img
                            src={p.image_url}
                            alt={p.name}
                            className="max-h-52 w-auto object-contain transition-transform duration-200 group-hover:scale-105"
                          />
                        ) : (
                          <div className="flex h-44 w-full flex-col items-center justify-center rounded-lg border border-dashed border-[#E2E0D8] bg-[#F8F7F4] p-4 text-center">
                            <span className="font-mono text-xs font-semibold text-[#134E2A]">
                              {p.web_source || p.source_store}
                            </span>
                            <span className="mt-1 text-xs text-[#475569]">
                              Click to inspect ingredients
                            </span>
                          </div>
                        )}
                      </button>
                    </div>

                    <div className="p-5 pb-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-xs font-semibold uppercase tracking-[0.04em] text-[#475569]">
                          {p.brand}
                        </span>
                        <span className="shrink-0 font-mono text-[13px] font-medium text-[#0F172A]">
                          ★ {p.rating.toFixed(1)}{' '}
                          {p.review_count > 0 && (
                            <span className="text-xs text-[#475569]">
                              ({p.review_count.toLocaleString('en-IN')})
                            </span>
                          )}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => openProductModalOrInspect(p)}
                        className="mt-2 block w-full text-left focus:outline-none"
                      >
                        <h3 className="line-clamp-2 min-h-[2.9rem] text-[16px] font-semibold leading-snug text-[#0F172A] hover:text-[#134E2A] hover:underline">
                          {p.name}
                        </h3>
                      </button>

                      {isLiveListing && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span className="inline-block rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#1D4ED8]">
                            Live Web Result
                          </span>
                          {p.web_source && (
                            <span className="font-mono text-[11px] text-[#475569]">
                              via {p.web_source}
                            </span>
                          )}
                        </div>
                      )}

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
                          {p.price_inr > 0 ? formatInr(p.price_inr) : 'Live price on store'}
                        </span>
                        {p.mrp_inr > p.price_inr && p.price_inr > 0 && (
                          <span className="text-sm text-[#94A3B8] line-through">
                            {formatInr(p.mrp_inr)}
                          </span>
                        )}
                        {discountPct > 0 && p.price_inr > 0 && (
                          <span className="text-[13px] font-semibold text-[#15803D]">
                            {discountPct}% OFF
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Card Footer: Brand-Colored Amazon Orange / Flipkart Blue + Add to Cart */}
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
            })}
          </div>
        )}
      </section>

      {/* Slide-Out Cart Drawer Backdrop */}
      {cartDrawerOpen && (
        <div
          className="!mt-0 fixed inset-0 z-40 bg-[#0F172A]/40"
          onClick={() => setCartDrawerOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Slide-Out Cart Drawer (#ns-cart-container always mounted in DOM for extension observers) */}
      <aside
        id="ns-cart-container"
        aria-label="Shopping Cart"
        className={`!mt-0 fixed top-0 right-0 z-50 flex h-screen w-full max-w-md flex-col border-l border-[#E2E0D8] bg-[#FFFFFF] shadow-xl transition-transform duration-200 ${
          cartDrawerOpen ? 'translate-x-0' : 'pointer-events-none translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-[#E2E0D8] px-5 py-4">
          <div>
            <div className="font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#134E2A]">
              Preservative Overlap Simulator
            </div>
            <h2 className="font-display text-lg font-bold text-[#0F172A]">
              Cart ({cartItemCount})
            </h2>
          </div>

          <div className="flex items-center gap-2.5">
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setCart([]);
                  setCheckoutVerdict(null);
                  setLastCartAudit(null);
                }}
                className="text-sm font-medium text-[#475569] hover:text-[#B91C1C]"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={() => setCartDrawerOpen(false)}
              aria-label="Close Cart"
              className="rounded-lg border border-[#E2E0D8] bg-[#F2EFE9] p-2 text-[#475569] hover:border-[#0F172A] hover:text-[#0F172A]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3.5">
          {cart.length === 0 ? (
            <div className="rounded-xl border border-[#E2E0D8] bg-[#F8F7F4] p-5 text-[15px] leading-relaxed text-[#475569]">
              Your cart is empty. Click <strong className="text-[#0F172A]">Add to Cart</strong> on
              Amazon.in or Flipkart products to check additive overlap across your full list before
              checking out on the retailer site.
            </div>
          ) : (
            (cart ?? []).map((entry) => {
              const p = entry.product;
              return (
                <div
                  key={p.id}
                  data-ns-cart-item=""
                  data-ns-id={String(p.id)}
                  data-ns-name={p.name}
                  data-ns-brand={p.brand}
                  data-ns-category={p.subcategory || p.category}
                  data-ns-price={String(p.price_inr)}
                  data-ns-claims={JSON.stringify(p.claims ?? [])}
                  data-ns-ingredients={p.raw_ingredients}
                  data-ns-qty={String(entry.qty)}
                  data-ns-image={p.image_url}
                  className="flex items-start gap-3.5 rounded-xl border border-[#E2E0D8] bg-[#F8F7F4] p-3.5"
                >
                  <img
                    src={p.image_url}
                    alt={p.name}
                    className="h-14 w-14 shrink-0 rounded-lg border border-[#E2E0D8] bg-[#FFFFFF] object-contain p-1"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-2 text-[15px] font-semibold text-[#0F172A]">
                      {p.name}
                    </div>
                    <div className="mt-1 font-mono text-[13px] text-[#475569]">
                      {formatInr(p.price_inr)} × {entry.qty} · {p.source_store}
                    </div>
                    <div className="mt-2.5 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => updateCartQty(p.id, -1)}
                        className="h-7 w-7 rounded-md border border-[#E2E0D8] bg-[#FFFFFF] font-mono text-sm text-[#0F172A]"
                      >
                        -
                      </button>
                      <span className="font-mono text-sm font-medium text-[#0F172A]">
                        {entry.qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(p.id, 1)}
                        className="h-7 w-7 rounded-md border border-[#E2E0D8] bg-[#FFFFFF] font-mono text-sm text-[#0F172A]"
                      >
                        +
                      </button>
                      <button
                        type="button"
                        onClick={() => updateCartQty(p.id, -entry.qty)}
                        className="ml-auto text-[13px] font-medium text-[#475569] hover:text-[#B91C1C]"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}

          {checkoutVerdict && (
            <div
              className={`rounded-xl border p-4 ${
                checkoutVerdict.verdict_level === 'high_risk'
                  ? 'border-[#FECACA] bg-[#FEF2F2]'
                  : checkoutVerdict.verdict_level === 'caution'
                    ? 'border-[#FDE68A] bg-[#FFFBEB]'
                    : 'border-[#BBF7D0] bg-[#F0FDF4]'
              }`}
            >
              <div className="font-mono text-xs font-semibold uppercase tracking-[0.05em] text-[#475569]">
                Checkout Health Verdict
              </div>
              <div
                className={`font-display mt-1 text-base font-bold ${
                  checkoutVerdict.verdict_level === 'high_risk'
                    ? 'text-[#B91C1C]'
                    : checkoutVerdict.verdict_level === 'caution'
                      ? 'text-[#B45309]'
                      : 'text-[#15803D]'
                }`}
              >
                {checkoutVerdict.verdict_label}
              </div>

              <p className="mt-2 text-sm leading-relaxed text-[#0F172A]">
                {checkoutVerdict.summary_text}
              </p>

              <div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-[#E2E0D8]/80 pt-3 font-mono text-[13px]">
                <div>
                  <span className="block text-xs text-[#475569]">Current Avg Score</span>
                  <strong className="text-base text-[#0F172A]">
                    {checkoutVerdict.current_avg_score}/100
                  </strong>
                </div>
                <div>
                  <span className="block text-xs text-[#475569]">With Best 4 Swaps</span>
                  <strong className="text-base text-[#15803D]">
                    {checkoutVerdict.projected_avg_score}/100
                  </strong>
                </div>
              </div>

              {checkoutVerdict.banned_additives_found.length > 0 && (
                <div className="mt-2.5 rounded-lg border border-[#FECACA] bg-[#FFFFFF] p-2.5 text-[13px] text-[#B91C1C]">
                  <strong>Restricted Additives:</strong>{' '}
                  {checkoutVerdict.banned_additives_found.join(', ')}
                </div>
              )}

              <p className="mt-2.5 text-[13px] text-[#475569]">
                {checkoutVerdict.cumulative_load_summary}
              </p>

              {checkoutVerdict.swappable_count > 0 && (
                <button
                  type="button"
                  onClick={applyAllBestSwaps}
                  className="mt-3 w-full rounded-lg bg-[#134E2A] px-4 py-2.5 text-sm font-semibold text-[#FFFFFF] hover:bg-[#166534]"
                >
                  Apply Best-4 Clean Swaps ({checkoutVerdict.swappable_count})
                </button>
              )}
            </div>
          )}
        </div>

        {cart.length > 0 && (
          <div className="border-t border-[#E2E0D8] bg-[#F8F7F4] p-5">
            <div className="flex items-center justify-between text-[15px]">
              <span className="font-medium text-[#475569]">Estimated Cart Total</span>
              <span className="font-mono text-lg font-semibold text-[#0F172A]">
                {formatInr(cartTotalInr)}
              </span>
            </div>

            <button
              type="button"
              onClick={() => void handleProceedToCheckout()}
              disabled={checkoutLoading}
              className="mt-3 w-full rounded-lg bg-[#134E2A] px-4 py-3 text-[15px] font-semibold text-[#FFFFFF] transition-colors hover:bg-[#166534] disabled:opacity-60"
            >
              {checkoutLoading ? 'Auditing Cart...' : 'Run Checkout Health Summary'}
            </button>
          </div>
        )}
      </aside>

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
