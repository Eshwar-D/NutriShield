import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CartAuditResponse,
  CartItemInput,
  CheckoutSummaryResponse,
  DrawerTab,
  ExtensionStatusResponse,
  ExtractionTier,
  HealthProfile,
  PlatformCartsMap,
  ProductAiSummaryResult,
  SubstituteOption,
} from '../types';
import {
  API_BASE_URL,
  DEFAULT_HEALTH_PROFILE,
  DERM_CONDITIONS,
  METABOLIC_CONDITIONS,
  STORAGE_KEYS,
  normalizeProfile,
} from '../utils/profileStorage';
import {
  isExtensionContextValid,
  safeAddStorageChangeListener,
  safeSendMessage,
  safeStorageGet,
  safeStorageSet,
} from '../utils/chromeSafe';
import {
  DEMO_SAMPLE_CART,
  auditCartOrItem,
  enrichAmazonCartItems,
  enrichFlipkartCartItems,
  fetchCheckoutSummary,
  fetchProductAiSummary,
  findAmazonAlternatives,
  findFlipkartAlternatives,
  resolveMissingCartIngredients,
  synthesizeLocalCheckoutSummary,
} from '../utils/auditClient';
import { getLocalBest4ForItem } from '../utils/localFallbackAudit';
import {
  extractLocalStoreItems,
  isLocalStorePage,
  observeLocalStoreCart,
} from '../extractors/localStoreExtractor';
import {
  extractAmazonCartItems,
  extractAmazonProduct,
  isAmazonIndiaCartPage,
  isAmazonIndiaProductPage,
  observeAmazonCartChanges,
  observeAmazonVariantChanges,
} from '../extractors/amazonExtractor';
import {
  extractFlipkartCartItems,
  extractFlipkartProduct,
  isFlipkartCartPage,
  isFlipkartProductPage,
  observeFlipkartCartChanges,
  observeFlipkartProductChanges,
} from '../extractors/flipkartExtractor';
import { extractUniversalProduct } from '../extractors/universalExtractor';
import { NutriShieldBrandMark } from './NutriShieldBrandMark';

const CONDITION_LABELS: Array<{ key: keyof HealthProfile; shortLabel: string }> = [
  ...METABOLIC_CONDITIONS.map((c) => ({
    key: c.key,
    shortLabel:
      c.key === 'diabetes'
        ? 'Diabetes'
        : c.key === 'celiac'
          ? 'Celiac'
          : c.key === 'hypertension'
            ? 'Hypertension'
            : c.key === 'nut_allergy'
              ? 'Nut Allergy'
              : c.key === 'lactose_intolerance'
                ? 'Lactose'
                : c.key === 'soy_allergy'
                  ? 'Soy Allergy'
                  : c.key === 'histamine_intolerance'
                    ? 'Histamine'
                    : c.key === 'fructose_malabsorption'
                      ? 'Fructose'
                      : c.key === 'sulfite_sensitivity'
                        ? 'Sulfites'
                        : 'Additives',
  })),
  ...DERM_CONDITIONS.map((c) => ({
    key: c.key,
    shortLabel:
      c.key === 'eczema'
        ? 'Eczema'
        : c.key === 'psoriasis'
          ? 'Psoriasis'
          : c.key === 'fragrance_allergy'
            ? 'Fragrance'
            : c.key === 'sulfate_intolerance'
              ? 'Sulfates'
              : c.key === 'paraben_sensitivity'
                ? 'Parabens'
                : c.key === 'acne_comedogenic_prone'
                  ? 'Comedogenic'
                  : c.key === 'rosacea_sensitivity'
                    ? 'Rosacea'
                    : 'Silicones',
  })),
];

const TIER_BADGE_LABELS: Record<ExtractionTier, string> = {
  'local-store': 'Storefront DOM',
  amazon: 'Amazon.in Live',
  'amazon-cart': 'Amazon.in Cart',
  flipkart: 'Flipkart Live',
  'flipkart-cart': 'Flipkart Cart',
  universal: 'JSON-LD / DOM',
  demo: 'Demo Sample Cart',
};

function isCartOrCheckoutPath(): boolean {
  const path = window.location.pathname.toLowerCase();
  return /\/(cart|gp\/cart|gp\/buy|viewcart|checkout|basket)/.test(path);
}

function formatInr(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '₹0';
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

function formatDeltaPct(delta: number): string {
  const rounded = Math.round(delta * 10) / 10;
  if (rounded > 0) return `+${rounded.toFixed(1)}%`;
  if (rounded < 0) return `${rounded.toFixed(1)}%`;
  return '0.0%';
}

function getScoreBadgeClasses(score: number): string {
  if (score >= 80) return 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]';
  if (score >= 60) return 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]';
  return 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]';
}

const ProductThumb: React.FC<{ src?: string; alt: string }> = ({ src, alt }) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] text-[#94A3B8]"
        aria-hidden="true"
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 20 20"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <rect
            x="3"
            y="4"
            width="14"
            height="12"
            rx="2"
            stroke="currentColor"
            strokeWidth="1.4"
          />
          <circle cx="7.5" cy="8.5" r="1.25" fill="currentColor" />
          <path
            d="M4.5 14L8.5 10.5L11.5 13L13.5 11.25L16.5 14"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      onError={() => setFailed(true)}
      className="h-14 w-14 shrink-0 rounded-lg border border-[#E2E0D8] bg-[#FFFFFF] object-contain p-1"
    />
  );
};

export const DrawerShell: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<DrawerTab>(() =>
    isCartOrCheckoutPath() ? 'checkout' : 'items',
  );
  const [profile, setProfile] = useState<HealthProfile>(DEFAULT_HEALTH_PROFILE);
  const [token, setToken] = useState<string | null>(null);
  const [tier, setTier] = useState<ExtractionTier>('universal');
  const [localStoreMode, setLocalStoreMode] = useState<'cart' | 'catalog' | 'empty'>('empty');
  const [cartItems, setCartItems] = useState<CartItemInput[]>([]);
  const [audit, setAudit] = useState<CartAuditResponse>({
    source: 'local-fallback',
    totalRisks: 0,
    originalTotalInr: 0,
    optimizedTotalInr: 0,
    budgetDeltaPct: 0,
    averageCleanLabelScore: 100,
    cumulativeAlerts: [],
    itemAudits: [],
  });
  const [checkoutSummary, setCheckoutSummary] = useState<CheckoutSummaryResponse>(() =>
    synthesizeLocalCheckoutSummary({
      source: 'local-fallback',
      totalRisks: 0,
      originalTotalInr: 0,
      optimizedTotalInr: 0,
      budgetDeltaPct: 0,
      averageCleanLabelScore: 100,
      cumulativeAlerts: [],
      itemAudits: [],
    }),
  );
  const [isAuditing, setIsAuditing] = useState(false);
  const [hostDomain, setHostDomain] = useState<string>('');

  // Amazon back-of-pack OCR & live Best 4 state
  const [selectedImageIdx, setSelectedImageIdx] = useState(0);
  const [ocrRunning, setOcrRunning] = useState(false);
  const [ocrStatusMsg, setOcrStatusMsg] = useState<string | null>(null);
  const [amazonAltLoading, setAmazonAltLoading] = useState(false);
  const [amazonAltQuery, setAmazonAltQuery] = useState<string | null>(null);
  const [amazonSubstitutes, setAmazonSubstitutes] = useState<Record<string, SubstituteOption[]>>({});
  const [catalogFallbackMap, setCatalogFallbackMap] = useState<Record<string, boolean>>({});
  // Rule B optional expansion state for safe items
  const [expandedSafeBest4, setExpandedSafeBest4] = useState<Record<string, boolean>>({});
  const [optionalBest4Loading, setOptionalBest4Loading] = useState<Record<string, boolean>>({});
  const [optionalLocalBest4, setOptionalLocalBest4] = useState<Record<string, SubstituteOption[]>>(
    {},
  );

  const lastAmazonSearchKeyRef = useRef<string>('');
  const resolvedAttemptedRef = useRef<Set<string>>(new Set());
  const isDemoModeRef = useRef<boolean>(false);
  const tokenRef = useRef<string | null>(null);

  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  const [resolvingIngredients, setResolvingIngredients] = useState(false);
  const [platformCarts, setPlatformCarts] = useState<PlatformCartsMap>({
    store: [],
    amazon: [],
    flipkart: [],
  });
  const [checkoutScope, setCheckoutScope] = useState<'current' | 'combined'>('current');
  const [combinedCheckoutSummary, setCombinedCheckoutSummary] =
    useState<CheckoutSummaryResponse | null>(null);
  const [combinedAudit, setCombinedAudit] = useState<CartAuditResponse | null>(null);
  const [combinedLoading, setCombinedLoading] = useState(false);

  const [aiSummaries, setAiSummaries] = useState<Record<string, ProductAiSummaryResult>>({});
  const [aiLoadingKey, setAiLoadingKey] = useState<string | null>(null);
  const [aiExpanded, setAiExpanded] = useState<Record<string, boolean>>({});

  const profileHash = useMemo(() => JSON.stringify(profile), [profile]);

  // Clear stale cached Best 4 lists when health profile changes across open tabs
  useEffect(() => {
    setAmazonSubstitutes({});
    setCatalogFallbackMap({});
    setOptionalLocalBest4({});
  }, [profileHash]);

  const runLivePageExtraction = useCallback(() => {
    isDemoModeRef.current = false;
    setOcrStatusMsg(null);

    if (isLocalStorePage()) {
      setTier('local-store');
      const extracted = extractLocalStoreItems();
      setLocalStoreMode(extracted.mode);
      setCartItems(extracted.items);
      if (extracted.mode === 'cart' && extracted.items.length > 0) {
        setActiveTab('checkout');
      }
      return;
    }

    if (isAmazonIndiaCartPage()) {
      setTier('amazon-cart');
      setActiveTab('checkout');
      const rawCart = extractAmazonCartItems();
      setCartItems(rawCart);
      if (rawCart.length > 0) {
        setResolvingIngredients(true);
        void enrichAmazonCartItems(rawCart, tokenRef.current)
          .then((enriched) => {
            if (!isDemoModeRef.current) {
              setCartItems(enriched);
            }
          })
          .finally(() => {
            setResolvingIngredients(false);
          });
      }
      return;
    }

    if (isAmazonIndiaProductPage()) {
      setTier('amazon');
      const extracted = extractAmazonProduct();
      setCartItems(extracted.item ? [extracted.item] : []);
      if (extracted.imageUrls.length > 1) {
        setSelectedImageIdx(1);
      } else {
        setSelectedImageIdx(0);
      }
      if (isCartOrCheckoutPath()) {
        setActiveTab('checkout');
      }
      return;
    }

    if (isFlipkartCartPage()) {
      setTier('flipkart-cart');
      setActiveTab('checkout');
      const rawCart = extractFlipkartCartItems();
      setCartItems(rawCart);
      if (rawCart.length > 0) {
        setResolvingIngredients(true);
        void enrichFlipkartCartItems(rawCart, tokenRef.current)
          .then((enriched) => {
            if (!isDemoModeRef.current) {
              setCartItems(enriched);
            }
          })
          .finally(() => {
            setResolvingIngredients(false);
          });
      }
      return;
    }

    if (isFlipkartProductPage()) {
      setTier('flipkart');
      const extracted = extractFlipkartProduct();
      setCartItems(extracted.item ? [extracted.item] : []);
      if (extracted.imageUrls.length > 1) {
        setSelectedImageIdx(1);
      } else {
        setSelectedImageIdx(0);
      }
      if (isCartOrCheckoutPath()) {
        setActiveTab('checkout');
      }
      return;
    }

    setTier('universal');
    const univItem = extractUniversalProduct();
    setCartItems(univItem ? [univItem] : []);
    if (isCartOrCheckoutPath()) {
      setActiveTab('checkout');
    }
  }, []);

  // Load initial profile + token and subscribe to chrome.storage.onChanged
  useEffect(() => {
    setHostDomain(window.location.hostname || 'localhost');

    if (!isExtensionContextValid()) {
      return undefined;
    }

    let active = true;
    void safeStorageGet([
      STORAGE_KEYS.PROFILE,
      STORAGE_KEYS.TOKEN,
      STORAGE_KEYS.PLATFORM_CARTS,
      STORAGE_KEYS.AI_SUMMARY_CACHE,
    ]).then((result) => {
      if (!active) return;
      if (result?.[STORAGE_KEYS.PROFILE]) {
        setProfile(normalizeProfile(result[STORAGE_KEYS.PROFILE]));
      }
      const rawToken = result?.[STORAGE_KEYS.TOKEN];
      setToken(typeof rawToken === 'string' ? rawToken : null);
      const rawPlatformCarts = result?.[STORAGE_KEYS.PLATFORM_CARTS] as
        | Partial<PlatformCartsMap>
        | undefined;
      if (rawPlatformCarts && typeof rawPlatformCarts === 'object') {
        setPlatformCarts({
          store: Array.isArray(rawPlatformCarts.store) ? rawPlatformCarts.store : [],
          amazon: Array.isArray(rawPlatformCarts.amazon) ? rawPlatformCarts.amazon : [],
          flipkart: Array.isArray(rawPlatformCarts.flipkart) ? rawPlatformCarts.flipkart : [],
        });
      }
      const rawAiCache = result?.[STORAGE_KEYS.AI_SUMMARY_CACHE] as
        | Record<string, ProductAiSummaryResult>
        | undefined;
      if (rawAiCache && typeof rawAiCache === 'object') {
        setAiSummaries(rawAiCache);
      }
    });

    const removeListener = safeAddStorageChangeListener((changes, areaName) => {
      if (areaName !== 'local') return;
      if (changes[STORAGE_KEYS.PROFILE]?.newValue) {
        setProfile(normalizeProfile(changes[STORAGE_KEYS.PROFILE].newValue));
      }
      if (STORAGE_KEYS.TOKEN in changes) {
        const nextToken = changes[STORAGE_KEYS.TOKEN].newValue;
        setToken(typeof nextToken === 'string' ? nextToken : null);
      }
      if (changes[STORAGE_KEYS.PLATFORM_CARTS]?.newValue) {
        const nextCarts = changes[STORAGE_KEYS.PLATFORM_CARTS].newValue as Partial<PlatformCartsMap>;
        setPlatformCarts({
          store: Array.isArray(nextCarts.store) ? nextCarts.store : [],
          amazon: Array.isArray(nextCarts.amazon) ? nextCarts.amazon : [],
          flipkart: Array.isArray(nextCarts.flipkart) ? nextCarts.flipkart : [],
        });
      }
    });

    return () => {
      active = false;
      removeListener();
    };
  }, []);

  // Auto-detect active site tier & attach live MutationObservers
  useEffect(() => {
    runLivePageExtraction();

    if (isLocalStorePage()) {
      return observeLocalStoreCart((result) => {
        if (isDemoModeRef.current) return;
        setTier('local-store');
        setLocalStoreMode(result.mode);
        setCartItems(result.items);
      });
    }

    if (isAmazonIndiaCartPage()) {
      return observeAmazonCartChanges((rawItems) => {
        if (isDemoModeRef.current) return;
        setTier('amazon-cart');
        setCartItems(rawItems);
        if (rawItems.length > 0) {
          setResolvingIngredients(true);
          void enrichAmazonCartItems(rawItems, tokenRef.current)
            .then((enriched) => {
              if (!isDemoModeRef.current) {
                setCartItems(enriched);
              }
            })
            .finally(() => {
              setResolvingIngredients(false);
            });
        }
      });
    }

    if (isAmazonIndiaProductPage()) {
      return observeAmazonVariantChanges((result) => {
        if (isDemoModeRef.current) return;
        setTier('amazon');
        setCartItems(result.item ? [result.item] : []);
      });
    }

    if (isFlipkartCartPage()) {
      return observeFlipkartCartChanges((rawItems) => {
        if (isDemoModeRef.current) return;
        setTier('flipkart-cart');
        setCartItems(rawItems);
        if (rawItems.length > 0) {
          setResolvingIngredients(true);
          void enrichFlipkartCartItems(rawItems, tokenRef.current)
            .then((enriched) => {
              if (!isDemoModeRef.current) {
                setCartItems(enriched);
              }
            })
            .finally(() => {
              setResolvingIngredients(false);
            });
        }
      });
    }

    if (isFlipkartProductPage()) {
      return observeFlipkartProductChanges((result) => {
        if (isDemoModeRef.current) return;
        setTier('flipkart');
        setCartItems(result.item ? [result.item] : []);
      });
    }

    return undefined;
  }, [runLivePageExtraction]);

  // Re-run audit automatically whenever cartItems, profile, or token changes
  useEffect(() => {
    let cancelled = false;

    const runAudit = async () => {
      if (cartItems.length === 0) {
        const emptyAudit: CartAuditResponse = {
          source: 'local-fallback',
          totalRisks: 0,
          originalTotalInr: 0,
          optimizedTotalInr: 0,
          budgetDeltaPct: 0,
          averageCleanLabelScore: 100,
          cumulativeAlerts: [],
          itemAudits: [],
        };
        setAudit(emptyAudit);
        setCheckoutSummary(synthesizeLocalCheckoutSummary(emptyAudit));
        return;
      }

      setIsAuditing(true);
      try {
        const result = await auditCartOrItem(cartItems, profile, token);
        if (!cancelled) {
          setAudit(result);
          const summary = await fetchCheckoutSummary(result, profile, token);
          if (!cancelled) {
            setCheckoutSummary(summary);
          }
        }
      } finally {
        if (!cancelled) {
          setIsAuditing(false);
        }
      }
    };

    void runAudit();

    return () => {
      cancelled = true;
    };
  }, [cartItems, profile, token]);

  // Automatic 3-step Missing-Ingredient Resolver for Amazon/Flipkart/universal items lacking text ingredients
  useEffect(() => {
    if (isDemoModeRef.current || cartItems.length === 0) return;
    const needsResolution = cartItems.some((item) => {
      const attemptKey = `${item.id}:${Array.isArray(item.imageUrls) ? item.imageUrls.length : 0}`;
      return (
        (!item.ingredients || item.ingredients.trim().length === 0) &&
        !resolvedAttemptedRef.current.has(attemptKey)
      );
    });
    if (!needsResolution) return;

    let cancelled = false;
    setResolvingIngredients(true);

    void resolveMissingCartIngredients(cartItems, token, resolvedAttemptedRef.current)
      .then(({ updated, items }) => {
        if (!cancelled && updated) {
          setCartItems(items);
        }
      })
      .finally(() => {
        if (!cancelled) setResolvingIngredients(false);
      });

    return () => {
      cancelled = true;
    };
  }, [cartItems, token]);

  // Save latest platform cart into chrome.storage.local under nutrishield_platform_carts
  useEffect(() => {
    if (isDemoModeRef.current || !isExtensionContextValid()) return;
    const slotKey: keyof PlatformCartsMap | null =
      tier === 'local-store' && localStoreMode === 'cart'
        ? 'store'
        : tier === 'amazon-cart'
          ? 'amazon'
          : tier === 'flipkart-cart'
            ? 'flipkart'
            : null;

    if (!slotKey) return;

    setPlatformCarts((prev) => {
      const next: PlatformCartsMap = {
        ...prev,
        [slotKey]: cartItems,
      };
      void safeStorageSet({ [STORAGE_KEYS.PLATFORM_CARTS]: next });
      return next;
    });
  }, [cartItems, tier, localStoreMode]);

  const combinedPlatformItems = useMemo(() => {
    return [
      ...(Array.isArray(platformCarts.store) ? platformCarts.store : []).map((i) => ({
        ...i,
        id: `store:${i.id}`,
      })),
      ...(Array.isArray(platformCarts.amazon) ? platformCarts.amazon : []).map((i) => ({
        ...i,
        id: `amazon:${i.id}`,
      })),
      ...(Array.isArray(platformCarts.flipkart) ? platformCarts.flipkart : []).map((i) => ({
        ...i,
        id: `flipkart:${i.id}`,
      })),
    ];
  }, [platformCarts]);

  // Recompute unified 3-platform checkout summary when user toggles "All 3 Platforms Combined"
  useEffect(() => {
    if (activeTab !== 'checkout' || checkoutScope !== 'combined') return;
    let cancelled = false;

    const runCombined = async () => {
      if (combinedPlatformItems.length === 0) {
        const empty: CartAuditResponse = {
          source: 'local-fallback',
          totalRisks: 0,
          originalTotalInr: 0,
          optimizedTotalInr: 0,
          budgetDeltaPct: 0,
          averageCleanLabelScore: 100,
          cumulativeAlerts: [],
          itemAudits: [],
        };
        setCombinedAudit(empty);
        setCombinedCheckoutSummary(synthesizeLocalCheckoutSummary(empty));
        return;
      }

      setCombinedLoading(true);
      try {
        const resAudit = await auditCartOrItem(combinedPlatformItems, profile, token);
        if (cancelled) return;
        setCombinedAudit(resAudit);
        const resSummary = await fetchCheckoutSummary(resAudit, profile, token);
        if (!cancelled) setCombinedCheckoutSummary(resSummary);
      } finally {
        if (!cancelled) setCombinedLoading(false);
      }
    };

    void runCombined();
    return () => {
      cancelled = true;
    };
  }, [activeTab, checkoutScope, combinedPlatformItems, profile, token]);

  const handleToggleAiBreakdown = useCallback(
    async (itemAudit: CartAuditResponse['itemAudits'][number]) => {
      const cacheKey = `${itemAudit.item.id}:${profileHash}`;
      if (aiSummaries[cacheKey]) {
        setAiExpanded((prev) => ({
          ...prev,
          [cacheKey]: !(prev[cacheKey] ?? true),
        }));
        return;
      }

      setAiLoadingKey(cacheKey);
      try {
        const summary = await fetchProductAiSummary({
          item: itemAudit.item,
          auditSummary: itemAudit,
          profile,
          token,
        });
        setAiSummaries((prev) => {
          const next = { ...prev, [cacheKey]: summary };
          void safeStorageSet({ [STORAGE_KEYS.AI_SUMMARY_CACHE]: next });
          return next;
        });
        setAiExpanded((prev) => ({ ...prev, [cacheKey]: true }));
      } finally {
        setAiLoadingKey(null);
      }
    },
    [aiSummaries, profile, profileHash, token],
  );

  // Rule A: Compulsory Best 4 fetch when an Amazon or Flipkart product/cart item is flagged
  useEffect(() => {
    const isAmazon = tier === 'amazon' || tier === 'amazon-cart';
    const isFlipkart = tier === 'flipkart' || tier === 'flipkart-cart';
    if (!isAmazon && !isFlipkart) return;

    const flaggedAudit = (Array.isArray(audit.itemAudits) ? audit.itemAudits : []).find(
      (entry) =>
        entry.isFlagged &&
        (!Array.isArray(amazonSubstitutes[entry.item.id]) ||
          amazonSubstitutes[entry.item.id].length === 0),
    );

    if (!flaggedAudit) {
      return;
    }

    const searchKey = `${tier}:${flaggedAudit.item.id}:${flaggedAudit.item.price_inr}:${JSON.stringify(profile)}`;
    if (lastAmazonSearchKeyRef.current === searchKey) {
      return;
    }
    lastAmazonSearchKeyRef.current = searchKey;

    let cancelled = false;
    setAmazonAltLoading(true);

    const finderPromise = isFlipkart
      ? findFlipkartAlternatives({
          productName: flaggedAudit.item.name,
          brand: flaggedAudit.item.brand,
          category: flaggedAudit.item.category,
          priceInr: flaggedAudit.item.price_inr,
          currentPid: flaggedAudit.item.pid || flaggedAudit.item.id,
          profile,
          token,
        })
      : findAmazonAlternatives({
          productName: flaggedAudit.item.name,
          brand: flaggedAudit.item.brand,
          category: flaggedAudit.item.category,
          priceInr: flaggedAudit.item.price_inr,
          currentAsin: flaggedAudit.item.asin || flaggedAudit.item.id,
          profile,
          token,
        });

    finderPromise
      .then((result) => {
        if (cancelled) return;
        if (result.query) setAmazonAltQuery(result.query);
        setAmazonSubstitutes((prev) => ({
          ...prev,
          [flaggedAudit.item.id]: result.substitutes,
        }));
        setCatalogFallbackMap((prev) => ({
          ...prev,
          [flaggedAudit.item.id]: Boolean(result.fromCatalogFallback),
        }));
      })
      .catch((err) => {
        console.log('[NutriShield] Alternative search error:', err);
      })
      .finally(() => {
        if (!cancelled) setAmazonAltLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [tier, audit, profile, token, amazonSubstitutes]);

  // Rule B: Optional "View Similar Best 4 Products" click handler for safe items
  const handleToggleSafeBest4 = useCallback(
    async (item: CartItemInput) => {
      const nextExpanded = !expandedSafeBest4[item.id];
      setExpandedSafeBest4((prev) => ({ ...prev, [item.id]: nextExpanded }));

      if (!nextExpanded) return;

      const isAmazon = tier === 'amazon' || tier === 'amazon-cart';
      const isFlipkart = tier === 'flipkart' || tier === 'flipkart-cart';

      if (isAmazon || isFlipkart) {
        const existing = amazonSubstitutes[item.id];
        if (Array.isArray(existing) && existing.length > 0) return;

        setOptionalBest4Loading((prev) => ({ ...prev, [item.id]: true }));
        try {
          const result = isFlipkart
            ? await findFlipkartAlternatives({
                productName: item.name,
                brand: item.brand,
                category: item.category,
                priceInr: item.price_inr,
                currentPid: item.pid || item.id,
                profile,
                token,
              })
            : await findAmazonAlternatives({
                productName: item.name,
                brand: item.brand,
                category: item.category,
                priceInr: item.price_inr,
                currentAsin: item.asin || item.id,
                profile,
                token,
              });
          if (result.query) setAmazonAltQuery(result.query);
          setAmazonSubstitutes((prev) => ({
            ...prev,
            [item.id]: result.substitutes,
          }));
          setCatalogFallbackMap((prev) => ({
            ...prev,
            [item.id]: Boolean(result.fromCatalogFallback),
          }));
        } finally {
          setOptionalBest4Loading((prev) => ({ ...prev, [item.id]: false }));
        }
        return;
      }

      // Local / demo / universal safe item
      setOptionalLocalBest4((prev) => ({
        ...prev,
        [item.id]: getLocalBest4ForItem(item, profile),
      }));
    },
    [expandedSafeBest4, tier, amazonSubstitutes, profile, token],
  );

  const activeConditionPills = useMemo(() => {
    const pills: string[] = [];
    if (profile.skin_type && profile.skin_type !== 'Normal') {
      pills.push(`Skin: ${profile.skin_type}`);
    }
    if (profile.scalp_type && profile.scalp_type !== 'Normal') {
      pills.push(`Scalp: ${profile.scalp_type}`);
    }
    for (const item of CONDITION_LABELS) {
      if (profile[item.key] === true) {
        pills.push(item.shortLabel);
      }
    }
    const customCount = Array.isArray(profile.custom_avoid_ingredients)
      ? profile.custom_avoid_ingredients.length
      : 0;
    if (customCount > 0) {
      pills.push(`+${customCount} Custom`);
    }
    return pills;
  }, [profile]);

  const handleLoadSampleCart = useCallback(() => {
    isDemoModeRef.current = true;
    setTier('demo');
    setOcrStatusMsg(null);
    setExpandedSafeBest4({});
    setCartItems(DEMO_SAMPLE_CART.map((item) => ({ ...item, claims: [...item.claims] })));
  }, []);

  const handleResetToLivePage = useCallback(() => {
    setExpandedSafeBest4({});
    runLivePageExtraction();
  }, [runLivePageExtraction]);

  const handleClearCart = useCallback(() => {
    isDemoModeRef.current = true;
    setCartItems([]);
  }, []);

  const handleOpenAlternativeProduct = useCallback(
    (sub: SubstituteOption) => {
      const targetUrl =
        sub.product_url ||
        sub.url ||
        (sub.asin ? `https://www.amazon.in/dp/${sub.asin}` : '');

      if (tier === 'local-store') {
        const cardEl = document.querySelector(`[data-ns-id="${sub.id}"]`);
        if (cardEl) {
          cardEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return;
        }
      }

      if (targetUrl) {
        window.open(targetUrl, '_blank', 'noopener,noreferrer');
      }
    },
    [tier],
  );

  const handleSwapInCart = useCallback((oldProductId: string, sub: SubstituteOption) => {
    setCartItems((prev) =>
      (Array.isArray(prev) ? prev : []).map((item) =>
        item.id === oldProductId
          ? {
              id: sub.id,
              name: sub.name,
              brand: sub.brand,
              category: sub.category,
              price_inr: sub.price_inr,
              qty: item.qty ?? 1,
              claims: Array.isArray(sub.claims) ? [...sub.claims] : [],
              ingredients: sub.ingredients,
              image_url: sub.image_url,
              product_url: sub.product_url || sub.url,
              rating: sub.rating,
              reviewCount: sub.reviewCount,
            }
          : item,
      ),
    );

    window.dispatchEvent(
      new CustomEvent('nutrishield:execute-swap', {
        detail: { oldProductId, newProductId: sub.id },
      }),
    );
  }, []);

  const handleApplyAllRecommendedSwaps = useCallback(() => {
    const safeAudits = Array.isArray(audit.itemAudits) ? audit.itemAudits : [];
    const swapPairs: Array<{ oldProductId: string; sub: SubstituteOption }> = [];

    for (const entry of safeAudits) {
      const best = (Array.isArray(entry.substitutes) ? entry.substitutes : [])[0];
      if (entry.isFlagged && best) {
        swapPairs.push({ oldProductId: entry.item.id, sub: best });
      }
    }

    if (swapPairs.length === 0) return;

    setCartItems((prev) =>
      (Array.isArray(prev) ? prev : []).map((item) => {
        const found = swapPairs.find((p) => p.oldProductId === item.id);
        if (!found) return item;
        return {
          id: found.sub.id,
          name: found.sub.name,
          brand: found.sub.brand,
          category: found.sub.category,
          price_inr: found.sub.price_inr,
          qty: item.qty ?? 1,
          claims: Array.isArray(found.sub.claims) ? [...found.sub.claims] : [],
          ingredients: found.sub.ingredients,
          image_url: found.sub.image_url,
          product_url: found.sub.product_url || found.sub.url,
          rating: found.sub.rating,
          reviewCount: found.sub.reviewCount,
        };
      }),
    );

    for (const pair of swapPairs) {
      window.dispatchEvent(
        new CustomEvent('nutrishield:execute-swap', {
          detail: { oldProductId: pair.oldProductId, newProductId: pair.sub.id },
        }),
      );
    }
  }, [audit]);

  const handleExtractImageOcr = useCallback(
    async (item: CartItemInput) => {
      const images = Array.isArray(item.imageUrls) ? item.imageUrls : [];
      const targetUrl = images[selectedImageIdx] ?? images[0];
      if (!targetUrl) return;

      setOcrRunning(true);
      setOcrStatusMsg(null);

      try {
        let extractedText = '';
        let resolvedViaBackground = false;

        if (isExtensionContextValid()) {
          const resp = await safeSendMessage<ExtensionStatusResponse>({
            type: 'NUTRISHIELD_OCR_URL',
            imageUrl: targetUrl,
            token,
          });

          if (resp?.ok && resp.ocr) {
            resolvedViaBackground = true;
            const tokens = Array.isArray(resp.ocr.normalized_tokens)
              ? resp.ocr.normalized_tokens
              : Array.isArray(resp.ocr.extracted_tokens)
                ? resp.ocr.extracted_tokens
                : [];
            extractedText =
              (typeof resp.ocr.raw_text === 'string' && resp.ocr.raw_text.trim()) ||
              tokens.join(', ');
          } else if (resp?.error) {
            throw new Error(resp.error);
          }
        }

        if (!resolvedViaBackground) {
          const res = await fetch(`${API_BASE_URL}/api/ocr/extract-url`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({ image_url: targetUrl, url: targetUrl }),
          });
          if (!res.ok) {
            throw new Error(`OCR service returned HTTP ${res.status}`);
          }
          const ocrData = (await res.json()) as {
            raw_text?: string;
            normalized_tokens?: string[];
          };
          extractedText =
            ocrData.raw_text?.trim() || (ocrData.normalized_tokens ?? []).join(', ');
        }

        if (!extractedText) {
          setOcrStatusMsg(
            'No ingredient text detected on this image. Try selecting another product photo above.',
          );
          return;
        }

        setCartItems((prev) =>
          (Array.isArray(prev) ? prev : []).map((entry) =>
            entry.id === item.id ? { ...entry, ingredients: extractedText } : entry,
          ),
        );
        setOcrStatusMsg('Ingredients extracted via OCR and audited.');
      } catch (err: unknown) {
        setOcrStatusMsg(
          err instanceof Error
            ? `OCR backend offline or failed (${err.message}).`
            : 'Unable to reach OCR endpoint at localhost:8000.',
        );
      } finally {
        setOcrRunning(false);
      }
    },
    [selectedImageIdx, token],
  );

  const totalRisks = audit.totalRisks ?? 0;
  const hasRisks = totalRisks > 0;

  return (
    <>
      {/* Always-visible bottom-right floating pill */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-label="Toggle NutriShield Audit Drawer"
        className="flex items-center gap-2.5 rounded-full border border-[#E2E0D8] bg-[#FFFFFF] px-4 py-2.5 text-[14px] font-semibold text-[#0F172A] shadow-[0_2px_12px_rgba(15,23,42,0.08)] transition-colors hover:border-[#134E2A] hover:bg-[#F8F7F4] focus:outline-none"
      >
        <span
          className={`inline-block h-2.5 w-2.5 rounded-full ${
            hasRisks ? 'bg-[#B91C1C]' : 'bg-[#15803D]'
          }`}
          aria-hidden="true"
        />
        <span className="ns-display tracking-[-0.01em]">NutriShield</span>
        <span
          className={`ns-mono rounded-md border px-2.5 py-0.5 text-[12px] font-semibold ${
            hasRisks
              ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
              : 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
          }`}
        >
          {isAuditing
            ? 'Auditing...'
            : hasRisks
              ? `${totalRisks} ${totalRisks === 1 ? 'Risk' : 'Risks'} Found`
              : 'Safe'}
        </span>
      </button>

      {/* Slide-out right-hand drawer (440px wide) */}
      {isOpen && (
        <aside
          role="dialog"
          aria-label="NutriShield Audit"
          className="fixed top-0 right-0 z-[2147483647] flex h-screen w-[440px] max-w-[100vw] flex-col border-l border-[#E2E0D8] bg-[#F8F7F4] text-[#0F172A] shadow-[-4px_0_24px_rgba(15,23,42,0.08)]"
        >
          {/* Header */}
          <header className="flex items-center justify-between border-b border-[#E2E0D8] bg-[#FFFFFF] px-5 py-4">
            <div className="min-w-0 pr-2">
              <div className="flex items-center gap-2">
                <NutriShieldBrandMark size={24} />
                <h1 className="ns-display text-[17px] font-extrabold tracking-[-0.01em] text-[#0F172A]">
                  NutriShield Audit
                </h1>
              </div>
              <p className="ns-mono mt-0.5 text-[12px] text-[#475569]">
                {TIER_BADGE_LABELS[tier]}
                {tier === 'local-store' && localStoreMode !== 'empty'
                  ? ` (${localStoreMode})`
                  : ''}
                {cartItems.length > 0
                  ? ` · ${cartItems.length} ${cartItems.length === 1 ? 'Item' : 'Items'}`
                  : ''}
              </p>
            </div>

            <div className="flex items-center gap-1.5">
              {tier === 'demo' ? (
                <button
                  type="button"
                  onClick={handleResetToLivePage}
                  className="rounded-md border border-[#BBF7D0] bg-[#ECFDF5] px-2.5 py-1 text-[11px] font-semibold text-[#134E2A] transition-colors hover:border-[#134E2A]"
                >
                  Scan Page
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleLoadSampleCart}
                  className="rounded-md border border-[#E2E0D8] bg-[#F2EFE9] px-2.5 py-1 text-[11px] font-semibold text-[#475569] transition-colors hover:border-[#134E2A] hover:text-[#134E2A]"
                  title="Load Demo Sample Cart"
                >
                  Sample Cart
                </button>
              )}

              {cartItems.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearCart}
                  className="rounded-md border border-[#E2E0D8] bg-[#F2EFE9] px-2.5 py-1 text-[11px] font-semibold text-[#475569] transition-colors hover:border-[#0F172A] hover:text-[#0F172A]"
                >
                  Clear
                </button>
              )}

              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close NutriShield drawer"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E2E0D8] bg-[#F2EFE9] text-[#475569] transition-colors hover:border-[#0F172A] hover:text-[#0F172A]"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 14 14"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
                >
                  <path
                    d="M11 3L3 11M3 3L11 11"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            </div>
          </header>

          {/* Active Profile Strip */}
          <div className="border-b border-[#E2E0D8] bg-[#FFFFFF] px-5 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#475569]">
                Active Profile
              </span>
              <span className="ns-mono text-[12px] text-[#475569]">
                {token ? 'Synced' : 'Local Mode'} · Avg{' '}
                <span className="font-semibold text-[#0F172A]">
                  {audit.averageCleanLabelScore}/100
                </span>
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {activeConditionPills.length > 0 ? (
                (Array.isArray(activeConditionPills) ? activeConditionPills : []).map((pill) => (
                  <span
                    key={pill}
                    className="rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-2 py-0.5 text-[11px] font-semibold text-[#15803D]"
                  >
                    {pill}
                  </span>
                ))
              ) : (
                <span className="rounded-md border border-[#E2E0D8] bg-[#F2EFE9] px-2 py-0.5 text-[11px] font-medium text-[#475569]">
                  Healthy Baseline
                </span>
              )}
            </div>
          </div>

          {/* Drawer 2-Tab Navigation */}
          <nav
            aria-label="Drawer views"
            className="grid grid-cols-2 border-b border-[#E2E0D8] bg-[#FFFFFF] px-5"
          >
            <button
              type="button"
              onClick={() => setActiveTab('items')}
              className={`border-b-2 py-2.5 text-[13px] font-semibold transition-colors ${
                activeTab === 'items'
                  ? 'border-[#134E2A] text-[#134E2A]'
                  : 'border-transparent text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Product &amp; Label Audit
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('checkout')}
              className={`border-b-2 py-2.5 text-[13px] font-semibold transition-colors ${
                activeTab === 'checkout'
                  ? 'border-[#134E2A] text-[#134E2A]'
                  : 'border-transparent text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Review Full Cart at Checkout
            </button>
          </nav>

          {/* Basket Financial Summary Bar */}
          {cartItems.length > 0 && (
            <div className="grid grid-cols-3 border-b border-[#E2E0D8] bg-[#FFFFFF] divide-x divide-[#E2E0D8]">
              <div className="px-4 py-2.5">
                <div className="text-[11px] font-medium uppercase tracking-[0.03em] text-[#475569]">
                  Original Total
                </div>
                <div className="ns-mono mt-0.5 text-[15px] font-semibold text-[#0F172A]">
                  {formatInr(audit.originalTotalInr)}
                </div>
              </div>
              <div className="px-4 py-2.5">
                <div className="text-[11px] font-medium uppercase tracking-[0.03em] text-[#475569]">
                  Optimized Total
                </div>
                <div className="ns-mono mt-0.5 text-[15px] font-semibold text-[#15803D]">
                  {formatInr(audit.optimizedTotalInr)}
                </div>
              </div>
              <div className="px-4 py-2.5">
                <div className="text-[11px] font-medium uppercase tracking-[0.03em] text-[#475569]">
                  Net Budget Delta
                </div>
                <div
                  className={`ns-mono mt-0.5 text-[15px] font-semibold ${
                    audit.budgetDeltaPct > 25 ? 'text-[#B91C1C]' : 'text-[#15803D]'
                  }`}
                >
                  {formatDeltaPct(audit.budgetDeltaPct)}
                </div>
              </div>
            </div>
          )}

          {/* Drawer Body */}
          <div className="ns-scroll flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
            {cartItems.length === 0 ? (
              <section className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="ns-display text-[15px] font-bold text-[#0F172A]">
                    No Storefront Products Detected
                  </h2>
                  <span className="ns-mono rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-2 py-0.5 text-[11px] font-semibold text-[#15803D]">
                    STANDBY
                  </span>
                </div>
                <p className="mt-2.5 text-[13px] leading-relaxed text-[#475569]">
                  Open a product or cart on{' '}
                  <span className="ns-mono text-[#0F172A]">localhost:5173/store</span>,{' '}
                  <span className="ns-mono text-[#0F172A]">amazon.in</span>,{' '}
                  <span className="ns-mono text-[#0F172A]">flipkart.com</span>, or another
                  e-commerce product page to audit automatically — or load the offline
                  demo sample cart.
                </p>
                <div className="mt-3.5 flex gap-2">
                  <button
                    type="button"
                    onClick={handleResetToLivePage}
                    className="flex-1 rounded-lg border border-[#E2E0D8] bg-[#F2EFE9] px-3.5 py-2 text-[13px] font-semibold text-[#0F172A] transition-colors hover:border-[#134E2A]"
                  >
                    Rescan Page
                  </button>
                  <button
                    type="button"
                    onClick={handleLoadSampleCart}
                    className="flex-1 rounded-lg bg-[#134E2A] px-3.5 py-2 text-[13px] font-semibold text-[#FFFFFF] transition-colors hover:bg-[#166534]"
                  >
                    Load Demo Sample Cart
                  </button>
                </div>
              </section>
            ) : activeTab === 'checkout' ? (
              /* Holistic Checkout Health Summary View (Current Site vs All 3 Platforms) */
              (() => {
                const activeCheckoutSummary =
                  checkoutScope === 'combined' && combinedCheckoutSummary
                    ? combinedCheckoutSummary
                    : checkoutSummary;
                const activeCheckoutAudit =
                  checkoutScope === 'combined' && combinedAudit ? combinedAudit : audit;
                const checkoutItemAudits = Array.isArray(activeCheckoutAudit.itemAudits)
                  ? activeCheckoutAudit.itemAudits
                  : [];
                const expectedItemCount =
                  checkoutScope === 'combined'
                    ? combinedPlatformItems.length
                    : cartItems.length;

                return (
              <div className="space-y-3.5">
                {/* Item Count & Enrichment Progress Pill */}
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[#BBF7D0] bg-[#ECFDF5] px-3 py-2">
                  <span className="ns-mono text-[12px] font-semibold text-[#134E2A]">
                    Auditing all {checkoutItemAudits.length} of {expectedItemCount} cart{' '}
                    {expectedItemCount === 1 ? 'item' : 'items'}
                  </span>
                  {(resolvingIngredients || isAuditing) && (
                    <span className="ns-mono text-[11px] font-medium text-[#15803D]">
                      Resolving labels...
                    </span>
                  )}
                </div>

                {/* Platform Scope Toggle */}
                <div className="grid grid-cols-2 rounded-lg border border-[#E2E0D8] bg-[#F2EFE9] p-1">
                  <button
                    type="button"
                    onClick={() => setCheckoutScope('current')}
                    className={`rounded-md px-2.5 py-1.5 text-[12px] font-semibold transition-colors ${
                      checkoutScope === 'current'
                        ? 'bg-[#134E2A] text-[#FFFFFF]'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    Current Site Cart ({cartItems.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCheckoutScope('combined')}
                    className={`rounded-md px-2.5 py-1.5 text-[12px] font-semibold transition-colors ${
                      checkoutScope === 'combined'
                        ? 'bg-[#134E2A] text-[#FFFFFF]'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    All 3 Platforms ({combinedPlatformItems.length})
                  </button>
                </div>

                {combinedLoading && checkoutScope === 'combined' && (
                  <div className="rounded-lg border border-[#E2E0D8] bg-[#FFFFFF] px-3.5 py-2.5 text-[13px] text-[#475569]">
                    Auditing combined Store, Amazon.in &amp; Flipkart carts...
                  </div>
                )}

                <section
                  className={`rounded-xl border p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)] ${
                    activeCheckoutSummary.verdictLevel === 'high_risk'
                      ? 'border-[#FECACA] bg-[#FEF2F2]'
                      : activeCheckoutSummary.verdictLevel === 'caution'
                        ? 'border-[#FDE68A] bg-[#FFFBEB]'
                        : 'border-[#BBF7D0] bg-[#F0FDF4]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="ns-mono text-[11px] font-semibold uppercase tracking-[0.05em] text-[#475569]">
                      {checkoutScope === 'combined'
                        ? 'Unified 3-Platform Checkout Summary'
                        : 'Checkout Health Summary'}
                    </span>
                    <span className="ns-mono text-[11px] text-[#475569]">
                      {activeCheckoutSummary.source === 'backend' ? 'API' : 'Local Synthesis'}
                    </span>
                  </div>

                  <h2
                    className={`ns-display mt-1.5 text-[16px] font-bold ${
                      activeCheckoutSummary.verdictLevel === 'high_risk'
                        ? 'text-[#B91C1C]'
                        : activeCheckoutSummary.verdictLevel === 'caution'
                          ? 'text-[#B45309]'
                          : 'text-[#15803D]'
                    }`}
                  >
                    {activeCheckoutSummary.verdictLabel}
                  </h2>

                  <p className="mt-2 text-[13px] leading-relaxed text-[#0F172A]">
                    {activeCheckoutSummary.summaryText}
                  </p>
                </section>

                {/* Health Score & Financial Lift Card */}
                <section className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-4 space-y-3 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                  <div className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#475569]">
                    Basket Clean-Label Projection
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] p-3">
                      <div className="text-[12px] text-[#475569]">Current Avg Score</div>
                      <div className="ns-mono mt-0.5 text-[16px] font-semibold text-[#0F172A]">
                        {activeCheckoutSummary.currentAvgScore}/100
                      </div>
                    </div>
                    <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] p-3">
                      <div className="text-[12px] text-[#15803D]">With Best 4 Swaps</div>
                      <div className="ns-mono mt-0.5 text-[16px] font-semibold text-[#15803D]">
                        {activeCheckoutSummary.projectedAvgScore}/100
                      </div>
                    </div>
                  </div>
                  <p className="text-[13px] leading-snug text-[#475569]">
                    {activeCheckoutSummary.cumulativeLoadSummary}
                  </p>
                </section>

                {/* International Bans in Basket */}
                {(Array.isArray(activeCheckoutSummary.bannedAdditivesFound)
                  ? activeCheckoutSummary.bannedAdditivesFound
                  : []
                ).length > 0 && (
                  <section className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4">
                    <div className="ns-mono text-[11px] font-semibold uppercase tracking-[0.04em] text-[#B91C1C]">
                      BANNED IN EU / US RESTRICTED IN BASKET
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {(Array.isArray(activeCheckoutSummary.bannedAdditivesFound)
                        ? activeCheckoutSummary.bannedAdditivesFound
                        : []
                      ).map((banLabel) => (
                        <span
                          key={banLabel}
                          className="ns-mono rounded-md border border-[#FECACA] bg-[#FFFFFF] px-2.5 py-0.5 text-[11px] font-semibold text-[#B91C1C]"
                        >
                          {banLabel}
                        </span>
                      ))}
                    </div>
                  </section>
                )}

                {/* Brand Honesty & Label Integrity Issues */}
                {(Array.isArray(activeCheckoutSummary.brandHonestyIssues)
                  ? activeCheckoutSummary.brandHonestyIssues
                  : []
                ).length > 0 && (
                  <section className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4">
                    <div className="ns-mono text-[11px] font-semibold uppercase tracking-[0.04em] text-[#B45309]">
                      Brand Honesty &amp; Formulation Flags
                    </div>
                    <ul className="mt-2 space-y-1.5 text-[13px] text-[#0F172A]">
                      {(Array.isArray(activeCheckoutSummary.brandHonestyIssues)
                        ? activeCheckoutSummary.brandHonestyIssues
                        : []
                      ).map((issue, idx) => (
                        <li key={`${issue}-${idx}`} className="leading-snug">
                          • {issue}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {/* Quick Action to Apply Best 4 Swaps on Current Site */}
                {checkoutScope === 'current' &&
                  activeCheckoutSummary.swappableCount > 0 &&
                  tier !== 'amazon' &&
                  tier !== 'amazon-cart' &&
                  tier !== 'flipkart' &&
                  tier !== 'flipkart-cart' && (
                  <button
                    type="button"
                    onClick={handleApplyAllRecommendedSwaps}
                    className="w-full rounded-lg bg-[#134E2A] px-4 py-2.5 text-[14px] font-semibold text-[#FFFFFF] transition-colors hover:bg-[#166534]"
                  >
                    Apply All #1 Best 4 Swaps ({activeCheckoutSummary.swappableCount}{' '}
                    {activeCheckoutSummary.swappableCount === 1 ? 'Item' : 'Items'})
                  </button>
                )}

                {checkoutScope === 'combined' && (activeCheckoutAudit.itemAudits ?? []).length > 0 && (
                  <div className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-3.5 space-y-1.5">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#475569]">
                      Saved Platform Carts Breakdown
                    </div>
                    <div className="ns-mono flex flex-wrap gap-2.5 text-[12px] text-[#0F172A]">
                      <span>Store: {(platformCarts.store ?? []).length}</span>
                      <span>· Amazon.in: {(platformCarts.amazon ?? []).length}</span>
                      <span>· Flipkart: {(platformCarts.flipkart ?? []).length}</span>
                    </div>
                  </div>
                )}

                {/* Per-Item Verdicts Inside Checkout Tab */}
                {checkoutItemAudits.length > 0 && (
                  <section className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-3.5 space-y-2.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#475569]">
                        All Cart Item Verdicts ({checkoutItemAudits.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveTab('items')}
                        className="ns-mono text-[11px] font-semibold text-[#134E2A] hover:underline"
                      >
                        Full Breakdown →
                      </button>
                    </div>

                    <div className="space-y-2">
                      {(Array.isArray(checkoutItemAudits) ? checkoutItemAudits : []).map((entry) => {
                        const riskCount =
                          (Array.isArray(entry.riskFlags) ? entry.riskFlags.length : 0) +
                          (Array.isArray(entry.regulatoryAlerts)
                            ? entry.regulatoryAlerts.filter((r) => r.banLevel === 'banned_restricted')
                                .length
                            : 0) +
                          (Array.isArray(entry.greenwashingAlerts)
                            ? entry.greenwashingAlerts.length
                            : 0);
                        const hasIng = Boolean(
                          entry.item.ingredients && entry.item.ingredients.trim().length > 0,
                        );

                        return (
                          <div
                            key={entry.item.id}
                            className="flex items-center gap-2.5 rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] p-2.5"
                          >
                            <ProductThumb src={entry.item.image_url} alt={entry.item.name} />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[13px] font-semibold text-[#0F172A]">
                                {entry.item.name}
                              </div>
                              <div className="ns-mono mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#475569]">
                                <span>
                                  {entry.item.price_inr > 0
                                    ? formatInr(entry.item.price_inr)
                                    : 'Price N/A'}
                                  {(entry.item.qty ?? 1) > 1 ? ` × ${entry.item.qty}` : ''}
                                </span>
                                <span>·</span>
                                <span
                                  className={`font-semibold ${
                                    riskCount > 0 ? 'text-[#B91C1C]' : 'text-[#15803D]'
                                  }`}
                                >
                                  {riskCount > 0
                                    ? `${riskCount} ${riskCount === 1 ? 'Flag' : 'Flags'}`
                                    : hasIng
                                      ? 'Clean Label'
                                      : 'Resolving Label...'}
                                </span>
                              </div>
                            </div>
                            <span
                              className={`ns-mono shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${getScoreBadgeClasses(
                                entry.cleanLabelScore,
                              )}`}
                            >
                              {entry.cleanLabelScore}/100
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                <button
                  type="button"
                  onClick={() => setActiveTab('items')}
                  className="w-full rounded-lg border border-[#E2E0D8] bg-[#FFFFFF] px-4 py-2.5 text-[14px] font-semibold text-[#0F172A] transition-colors hover:border-[#134E2A]"
                >
                  Inspect Itemized Audit &amp; Best 4 Breakdown
                </button>
              </div>
                );
              })()
            ) : (
              /* Itemized Audit Tab */
              <>
                {/* Cumulative Additive Banner */}
                {(Array.isArray(audit.cumulativeAlerts) ? audit.cumulativeAlerts : []).map(
                  (cum) => (
                    <section
                      key={cum.additiveClass}
                      className={`rounded-xl border p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)] ${
                        cum.severity === 'high'
                          ? 'border-[#FECACA] bg-[#FEF2F2]'
                          : 'border-[#FDE68A] bg-[#FFFBEB]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`ns-mono text-[11px] font-semibold uppercase tracking-[0.04em] ${
                            cum.severity === 'high' ? 'text-[#B91C1C]' : 'text-[#B45309]'
                          }`}
                        >
                          Cumulative Additive Warning · {cum.itemCount} Items
                        </span>
                        <span
                          className={`ns-mono rounded-md border px-2 py-0.5 text-[11px] font-semibold uppercase ${
                            cum.severity === 'high'
                              ? 'border-[#FECACA] bg-[#FFFFFF] text-[#B91C1C]'
                              : 'border-[#FDE68A] bg-[#FFFFFF] text-[#B45309]'
                          }`}
                        >
                          {cum.severity}
                        </span>
                      </div>
                      <p className="mt-2 text-[13px] font-medium leading-snug text-[#0F172A]">
                        {cum.rationale}
                      </p>
                      {(Array.isArray(cum.itemNames) ? cum.itemNames : []).length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {(Array.isArray(cum.itemNames) ? cum.itemNames : []).map((name) => (
                            <span
                              key={name}
                              className="rounded-md border border-[#E2E0D8] bg-[#FFFFFF] px-2 py-0.5 text-[12px] text-[#475569]"
                            >
                              {name}
                            </span>
                          ))}
                        </div>
                      )}
                    </section>
                  ),
                )}

                {/* Itemized Audit Cards */}
                {(Array.isArray(audit.itemAudits) ? audit.itemAudits : []).map((itemAudit) => {
                  const {
                    item,
                    overallSeverity,
                    cleanLabelScore,
                    labReport,
                    regulatoryAlerts,
                    riskFlags,
                    greenwashingAlerts,
                    substitutes,
                    isFlagged,
                  } = itemAudit;

                  const safeRegAlerts = Array.isArray(regulatoryAlerts) ? regulatoryAlerts : [];
                  const safeFlags = Array.isArray(riskFlags) ? riskFlags : [];
                  const safeGreenwashing = Array.isArray(greenwashingAlerts)
                    ? greenwashingAlerts
                    : [];
                  const localSubs = Array.isArray(substitutes) ? substitutes : [];
                  const liveAmazonSubs = Array.isArray(amazonSubstitutes[item.id])
                    ? amazonSubstitutes[item.id]
                    : [];
                  const optLocalSubs = Array.isArray(optionalLocalBest4[item.id])
                    ? optionalLocalBest4[item.id]
                    : [];

                  const best4List =
                    (tier === 'amazon' ||
                      tier === 'amazon-cart' ||
                      tier === 'flipkart' ||
                      tier === 'flipkart-cart') &&
                    liveAmazonSubs.length > 0
                      ? liveAmazonSubs
                      : localSubs.length > 0
                        ? localSubs
                        : optLocalSubs;

                  const itemImages = Array.isArray(item.imageUrls) ? item.imageUrls : [];
                  const missingIngredients =
                    !item.ingredients || item.ingredients.trim().length === 0;
                  const isSafeExpanded = Boolean(expandedSafeBest4[item.id]);
                  const isSafeOptLoading = Boolean(optionalBest4Loading[item.id]);

                  return (
                    <section
                      key={item.id}
                      className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-4 space-y-3 shadow-[0_1px_3px_rgba(15,23,42,0.04)]"
                    >
                      {/* Product Header */}
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-medium uppercase tracking-[0.04em] text-[#475569]">
                              {item.category}
                            </span>
                            {item.qty && item.qty > 1 && (
                              <span className="ns-mono rounded border border-[#E2E0D8] bg-[#F2EFE9] px-1.5 text-[11px] text-[#475569]">
                                x{item.qty}
                              </span>
                            )}
                            {typeof item.rating === 'number' && item.rating > 0 && (
                              <span className="ns-mono inline-flex items-center gap-0.5 text-[12px] text-[#475569]">
                                <svg
                                  width="11"
                                  height="11"
                                  viewBox="0 0 12 12"
                                  fill="#B45309"
                                  xmlns="http://www.w3.org/2000/svg"
                                  aria-hidden="true"
                                >
                                  <path d="M6 1L7.545 4.13L11 4.635L8.5 7.07L9.09 10.51L6 8.885L2.91 10.51L3.5 7.07L1 4.635L4.455 4.13L6 1Z" />
                                </svg>
                                {item.rating.toFixed(1)}
                              </span>
                            )}
                          </div>
                          <h2 className="mt-1 text-[15px] font-semibold leading-snug text-[#0F172A]">
                            {item.name}
                          </h2>
                          {item.brand && (
                            <div className="text-[13px] text-[#475569]">{item.brand}</div>
                          )}
                        </div>

                        <div className="flex shrink-0 flex-col items-end gap-1.5">
                          <span className="ns-mono text-[15px] font-semibold text-[#0F172A]">
                            {formatInr(item.price_inr)}
                          </span>
                          <span
                            className={`ns-mono rounded-md border px-2 py-0.5 text-[11px] font-semibold uppercase ${
                              overallSeverity === 'high'
                                ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
                                : overallSeverity === 'moderate'
                                  ? 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]'
                                  : 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                            }`}
                          >
                            {overallSeverity === 'high'
                              ? 'High Risk'
                              : overallSeverity === 'moderate'
                                ? 'Moderate'
                                : 'Safe'}
                          </span>
                        </div>
                      </div>

                      {/* Clean-Label Score & Conditional Independent Lab-Test Badge */}
                      <div className="flex flex-wrap items-center gap-1.5 border-y border-[#E2E0D8] py-2.5">
                        <span
                          className={`ns-mono rounded-md border px-2.5 py-0.5 text-[12px] font-semibold ${getScoreBadgeClasses(
                            cleanLabelScore,
                          )}`}
                        >
                          Clean-Label: {cleanLabelScore}/100
                        </span>
                        {labReport && (
                          <span
                            title={`Verified via ${labReport.reportSource} (${labReport.verifiedMetrics.join(', ')})`}
                            className="ns-mono rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-2.5 py-0.5 text-[11px] font-semibold text-[#15803D]"
                          >
                            INDEPENDENT LAB-TESTED
                          </span>
                        )}
                        {item.ingredientSource === 'gallery_ocr' && (
                          <span className="ns-mono rounded-md border border-[#BBF7D0] bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-medium text-[#134E2A]">
                            Ingredients via Back-of-Pack OCR
                          </span>
                        )}
                        {item.ingredientSource === 'open_food_facts' && (
                          <span className="ns-mono rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-2 py-0.5 text-[11px] font-medium text-[#B45309]">
                            Ingredients via Open Food Facts — Verify Pack
                          </span>
                        )}
                        {item.ingredientSource === 'nutrishield_catalog' && (
                          <span className="ns-mono rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-2 py-0.5 text-[11px] font-medium text-[#15803D]">
                            Ingredients Matched via NutriShield Index
                          </span>
                        )}
                      </div>
                      {resolvingIngredients && missingIngredients && (
                        <div className="rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3 py-2 text-[12px] text-[#475569]">
                          Resolving missing ingredients via catalog, gallery OCR, and Open Food Facts...
                        </div>
                      )}
                      {labReport && (
                        <div className="text-[12px] text-[#15803D]">
                          Verified via {labReport.reportSource} ·{' '}
                          {(Array.isArray(labReport.verifiedMetrics)
                            ? labReport.verifiedMetrics
                            : []
                          ).join(', ')}
                        </div>
                      )}

                      {/* Missing Ingredients OCR Image Fallback */}
                      {missingIngredients && itemImages.length > 0 && (
                        <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3 space-y-2.5">
                          <div className="text-[13px] font-medium text-[#B45309]">
                            Text ingredients not listed in product table. Scan a back-of-pack
                            photo to audit hidden additives:
                          </div>

                          {itemImages.length > 1 && (
                            <div className="flex flex-wrap gap-1.5">
                              {(Array.isArray(itemImages) ? itemImages : []).map((url, idx) => (
                                <button
                                  key={url}
                                  type="button"
                                  onClick={() => setSelectedImageIdx(idx)}
                                  className={`ns-mono rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                                    selectedImageIdx === idx
                                      ? 'border-[#134E2A] bg-[#ECFDF5] text-[#134E2A]'
                                      : 'border-[#E2E0D8] bg-[#FFFFFF] text-[#475569]'
                                  }`}
                                >
                                  Img {idx + 1}
                                </button>
                              ))}
                            </div>
                          )}

                          <button
                            type="button"
                            disabled={ocrRunning}
                            onClick={() => void handleExtractImageOcr(item)}
                            className="w-full rounded-lg bg-[#134E2A] px-3.5 py-2 text-[13px] font-semibold text-[#FFFFFF] transition-colors hover:bg-[#166534] disabled:opacity-60"
                          >
                            {ocrRunning
                              ? 'Extracting Ingredients via OCR...'
                              : 'Extract Ingredients from Back-of-Pack Image (OCR)'}
                          </button>

                          {ocrStatusMsg && (
                            <div className="text-[12px] text-[#475569]">{ocrStatusMsg}</div>
                          )}
                        </div>
                      )}

                      {/* International Regulatory Bans & Clean-Label Scrutiny */}
                      {safeRegAlerts.length > 0 && (
                        <div className="space-y-2">
                          {(Array.isArray(safeRegAlerts) ? safeRegAlerts : []).map((reg) => (
                            <div
                              key={reg.id}
                              className={`rounded-lg border p-3 ${
                                reg.banLevel === 'banned_restricted'
                                  ? 'border-[#FECACA] bg-[#FEF2F2]'
                                  : 'border-[#FDE68A] bg-[#FFFBEB]'
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <span
                                  className={`ns-mono rounded border px-2 py-0.5 text-[11px] font-semibold uppercase ${
                                    reg.banLevel === 'banned_restricted'
                                      ? 'border-[#FECACA] bg-[#FFFFFF] text-[#B91C1C]'
                                      : 'border-[#FDE68A] bg-[#FFFFFF] text-[#B45309]'
                                  }`}
                                >
                                  {reg.badgeText}
                                </span>
                                <span
                                  className={`ns-mono text-[12px] font-semibold ${
                                    reg.banLevel === 'banned_restricted'
                                      ? 'text-[#B91C1C]'
                                      : 'text-[#B45309]'
                                  }`}
                                >
                                  {reg.canonicalName} ({reg.codeLabel})
                                </span>
                              </div>
                              <div className="ns-mono mt-1.5 text-[12px] font-medium text-[#475569]">
                                Jurisdictions:{' '}
                                {(Array.isArray(reg.jurisdictions) ? reg.jurisdictions : []).join(
                                  ', ',
                                )}
                              </div>
                              <p className="mt-1.5 text-[13px] leading-snug text-[#0F172A]">
                                {reg.rationale}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Biological Risk Flags */}
                      {safeFlags.length > 0 && (
                        <div className="space-y-2">
                          {(Array.isArray(safeFlags) ? safeFlags : []).map((flag, idx) => (
                            <div
                              key={`${flag.compound}-${idx}`}
                              className={`rounded-lg border p-3 ${
                                flag.severity === 'high'
                                  ? 'border-[#FECACA] bg-[#FEF2F2]'
                                  : 'border-[#FDE68A] bg-[#FFFBEB]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`ns-mono text-[13px] font-semibold ${
                                    flag.severity === 'high'
                                      ? 'text-[#B91C1C]'
                                      : 'text-[#B45309]'
                                  }`}
                                >
                                  {flag.compound}
                                </span>
                                <span
                                  className={`ns-mono text-[11px] font-semibold uppercase ${
                                    flag.severity === 'high'
                                      ? 'text-[#B91C1C]'
                                      : 'text-[#B45309]'
                                  }`}
                                >
                                  {flag.severity}
                                </span>
                              </div>
                              <p className="mt-1.5 text-[13px] leading-snug text-[#0F172A]">
                                {flag.rationale}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Deceptive Claim Alerts */}
                      {safeGreenwashing.length > 0 && (
                        <div className="space-y-2">
                          {(Array.isArray(safeGreenwashing) ? safeGreenwashing : []).map(
                            (gw, idx) => (
                              <div
                                key={`${gw.claim}-${idx}`}
                                className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[13px] font-semibold text-[#B91C1C]">
                                    Deceptive Claim: {gw.claim}
                                  </span>
                                  <span className="ns-mono text-[12px] font-medium text-[#B91C1C]">
                                    {gw.contradictedBy}
                                  </span>
                                </div>
                                <p className="mt-1.5 text-[13px] leading-snug text-[#0F172A]">
                                  {gw.rationale}
                                </p>
                              </div>
                            ),
                          )}
                        </div>
                      )}

                      {/* Optional Click-Only AI Product Breakdown */}
                      {!missingIngredients && (() => {
                        const aiKey = `${item.id}:${profileHash}`;
                        const aiData = aiSummaries[aiKey];
                        const isAiLoading = aiLoadingKey === aiKey;
                        const isAiOpen = Boolean(aiExpanded[aiKey]);

                        return (
                          <div className="space-y-2.5">
                            <button
                              type="button"
                              disabled={isAiLoading}
                              onClick={() => void handleToggleAiBreakdown(itemAudit)}
                              className="ns-display w-full rounded-lg border border-[#134E2A] bg-[#F8F7F4] px-3 py-2 text-[13px] font-semibold text-[#134E2A] transition-colors hover:bg-[#ECFDF5] disabled:opacity-60"
                            >
                              {isAiLoading
                                ? 'Analyzing formulation...'
                                : aiData
                                  ? isAiOpen
                                    ? 'Hide AI Product Breakdown'
                                    : 'Show AI Product Breakdown'
                                  : 'Get AI Product Breakdown'}
                            </button>

                            {aiData && isAiOpen && (
                              <div className="rounded-lg border border-[#BBF7D0] bg-[#F8F7F4] p-3.5 space-y-2 text-[13px]">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="ns-mono text-[11px] font-semibold uppercase tracking-[0.04em] text-[#134E2A]">
                                    AI Product Breakdown
                                  </span>
                                  <span className="ns-mono text-[11px] text-[#475569]">
                                    {aiData.source}
                                  </span>
                                </div>
                                <div className="font-semibold leading-snug text-[#0F172A]">
                                  {aiData.headline}
                                </div>
                                <div>
                                  <span className="font-semibold text-[#0F172A]">What&apos;s Inside: </span>
                                  <span className="text-[#475569]">{aiData.plain_english_breakdown}</span>
                                </div>
                                <div>
                                  <span className="font-semibold text-[#0F172A]">Profile Fit: </span>
                                  <span className="text-[#475569]">{aiData.profile_fit}</span>
                                </div>
                                <div>
                                  <span className="font-semibold text-[#0F172A]">
                                    Marketing vs. Reality:{' '}
                                  </span>
                                  <span className="text-[#475569]">{aiData.marketing_vs_reality}</span>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {/* Rule B: Safe / Passing Product Card + Optional "View Similar Best 4 Products" */}
                      {!isFlagged && !missingIngredients && (
                        <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] p-3 space-y-2">
                          <div className="text-[13px] font-semibold text-[#15803D]">
                            Passes All Safety &amp; Clean-Label Checks
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleToggleSafeBest4(item)}
                            className="w-full rounded-lg border border-[#BBF7D0] bg-[#FFFFFF] px-3 py-2 text-[13px] font-semibold text-[#134E2A] transition-colors hover:border-[#134E2A]"
                          >
                            {isSafeExpanded
                              ? 'Hide Similar Best 4 Products'
                              : 'View Similar Best 4 Products'}
                          </button>
                        </div>
                      )}

                      {/* Live External Search Loading Status */}
                      {(((tier === 'amazon' ||
                        tier === 'amazon-cart' ||
                        tier === 'flipkart' ||
                        tier === 'flipkart-cart') &&
                        isFlagged &&
                        amazonAltLoading) ||
                        isSafeOptLoading) && (
                        <div className="rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3 py-2.5 text-[13px] text-[#475569]">
                          Ranking Best 4 clean alternatives (±25%) by Clean-Label Score, lab
                          reports, and rating...
                        </div>
                      )}

                      {/* Rule A (Compulsory on Flagged) or Rule B (Optional Expanded) Best 4 Alternatives */}
                      {(isFlagged || isSafeExpanded) && best4List.length > 0 && (
                        <div className="border-t border-[#E2E0D8] pt-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[13px] font-semibold text-[#0F172A]">
                              Best 4 Clean Alternatives (±25%)
                            </span>
                            <span className="ns-mono text-[12px] font-medium text-[#15803D]">
                              Top {best4List.length} Ranked
                            </span>
                          </div>
                          {(tier === 'amazon' ||
                            tier === 'amazon-cart' ||
                            tier === 'flipkart' ||
                            tier === 'flipkart-cart') &&
                            amazonAltQuery && (
                            <div className="ns-mono mt-1 truncate text-[12px] text-[#475569]">
                              Query: &quot;{amazonAltQuery}&quot;
                            </div>
                          )}
                          {catalogFallbackMap[item.id] && (
                            <div className="mt-1.5">
                              <span className="ns-mono inline-block rounded-md border border-[#BBF7D0] bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-medium text-[#134E2A]">
                                Best 4 from NutriShield Verified Catalog
                              </span>
                            </div>
                          )}

                          <div className="mt-2.5 space-y-2.5">
                            {(Array.isArray(best4List) ? best4List : []).map((sub, idx) => {
                              const targetUrl =
                                sub.product_url ||
                                sub.url ||
                                (sub.asin ? `https://www.amazon.in/dp/${sub.asin}` : '');

                              return (
                                <div
                                  key={sub.id}
                                  className="rounded-lg border border-[#E2E0D8] bg-[#FFFFFF] p-3 transition-colors hover:border-[#134E2A] space-y-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
                                >
                                  <div className="flex items-start gap-3">
                                    {/* Clickable Product Thumbnail */}
                                    <button
                                      type="button"
                                      onClick={() => handleOpenAlternativeProduct(sub)}
                                      title={sub.name}
                                      className="shrink-0 rounded-lg focus:outline-none"
                                    >
                                      <ProductThumb src={sub.image_url} alt={sub.name} />
                                    </button>

                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-start justify-between gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => handleOpenAlternativeProduct(sub)}
                                          title={sub.name}
                                          className="min-w-0 text-left focus:outline-none group"
                                        >
                                          <div className="flex items-start gap-1.5">
                                            <span className="ns-mono mt-0.5 shrink-0 rounded bg-[#134E2A] px-1.5 py-0.5 text-[11px] font-semibold text-[#FFFFFF]">
                                              #{idx + 1}
                                            </span>
                                            <span className="line-clamp-2 text-[14px] font-semibold leading-snug text-[#0F172A] group-hover:text-[#134E2A] group-hover:underline">
                                              {sub.name}
                                            </span>
                                          </div>
                                        </button>
                                      </div>

                                      <div className="ns-mono mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-[#475569]">
                                        <span className="text-[14px] font-semibold text-[#0F172A]">
                                          {formatInr(sub.price_inr)}
                                        </span>
                                        {item.price_inr > 0 && (
                                          <span
                                            className={
                                              Math.abs(sub.price_delta_pct) > 25
                                                ? 'text-[#B45309]'
                                                : 'text-[#15803D]'
                                            }
                                          >
                                            {formatDeltaPct(sub.price_delta_pct)}
                                          </span>
                                        )}
                                        <span
                                          className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${getScoreBadgeClasses(
                                            sub.cleanLabelScore,
                                          )}`}
                                        >
                                          {sub.cleanLabelScore}/100
                                        </span>
                                        {typeof sub.rating === 'number' && sub.rating > 0 && (
                                          <span className="inline-flex items-center gap-0.5 text-[12px] text-[#0F172A]">
                                            <svg
                                              width="11"
                                              height="11"
                                              viewBox="0 0 12 12"
                                              fill="#B45309"
                                              xmlns="http://www.w3.org/2000/svg"
                                              aria-hidden="true"
                                            >
                                              <path d="M6 1L7.545 4.13L11 4.635L8.5 7.07L9.09 10.51L6 8.885L2.91 10.51L3.5 7.07L1 4.635L4.455 4.13L6 1Z" />
                                            </svg>
                                            {sub.rating.toFixed(1)}
                                          </span>
                                        )}
                                        {sub.labReport && (
                                          <span
                                            title={`Verified via ${sub.labReport.reportSource}`}
                                            className="rounded border border-[#BBF7D0] bg-[#F0FDF4] px-1.5 py-0.5 text-[11px] font-semibold text-[#15803D]"
                                          >
                                            INDEPENDENT LAB-TESTED
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </div>

                                  <div className="flex items-center justify-end gap-2 border-t border-[#E2E0D8] pt-2.5">
                                    {targetUrl && (() => {
                                      const lowerUrl = targetUrl.toLowerCase();
                                      const isFk = lowerUrl.includes('flipkart.com');
                                      const isAmz = lowerUrl.includes('amazon.in') || lowerUrl.includes('amazon.');
                                      const btnClass = isFk
                                        ? 'bg-[#2874F0] hover:bg-[#1E60D5] text-[#FFFFFF] border border-[#1E60D5]'
                                        : isAmz
                                          ? 'bg-[#FF9900] hover:bg-[#E47911] text-[#FFFFFF] border border-[#E47911]'
                                          : 'border border-[#E2E0D8] bg-[#F2EFE9] text-[#134E2A] hover:border-[#134E2A] hover:bg-[#ECFDF5]';
                                      const btnText = isFk
                                        ? 'Buy on Flipkart'
                                        : isAmz
                                          ? 'Buy on Amazon.in'
                                          : 'View Product';
                                      return (
                                        <a
                                          href={targetUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-semibold no-underline transition-colors ${btnClass}`}
                                        >
                                          <span>{btnText}</span>
                                          <svg
                                            width="11"
                                            height="11"
                                            viewBox="0 0 12 12"
                                            fill="none"
                                            xmlns="http://www.w3.org/2000/svg"
                                            aria-hidden="true"
                                          >
                                            <path
                                              d="M4.5 2.5H9.5V7.5M9.5 2.5L2.5 9.5"
                                              stroke="currentColor"
                                              strokeWidth="1.5"
                                              strokeLinecap="round"
                                              strokeLinejoin="round"
                                            />
                                          </svg>
                                        </a>
                                      );
                                    })()}

                                    {tier !== 'amazon' &&
                                      tier !== 'amazon-cart' &&
                                      tier !== 'flipkart' &&
                                      tier !== 'flipkart-cart' && (
                                      <button
                                        type="button"
                                        onClick={() => handleSwapInCart(item.id, sub)}
                                        className="rounded-md bg-[#134E2A] px-3 py-1.5 text-[12px] font-semibold text-[#FFFFFF] transition-colors hover:bg-[#166534]"
                                      >
                                        Swap in Cart
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </section>
                  );
                })}
              </>
            )}
          </div>

          {/* Drawer Footer */}
          <footer className="flex items-center justify-between border-t border-[#E2E0D8] bg-[#FFFFFF] px-5 py-3">
            <span className="ns-mono truncate text-[12px] text-[#475569]">
              {hostDomain}
            </span>
            <span className="ns-mono text-[12px] font-medium text-[#134E2A]">
              MV3 · v0.1.0
            </span>
          </footer>
        </aside>
      )}
    </>
  );
};
