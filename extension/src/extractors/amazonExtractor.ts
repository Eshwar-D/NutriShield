import type { CartItemInput } from '../types';
import { isExtensionContextValid, isRunningInsideChromeApi } from '../utils/chromeSafe';
import {
  cleanAmazonBrand,
  extractAmazonBuyBoxPrice,
  extractAmazonCardPrice,
  extractAmazonRatingFromRoot,
  extractClaimsFromText,
  extractIngredientsFromDocument,
  parseInrPrice,
} from './amazonHtmlUtils';

export interface AmazonExtractionResult {
  item: CartItemInput | null;
  asin: string | null;
  imageUrls: string[];
}

export function isAmazonIndiaDomain(): boolean {
  return window.location.hostname.includes('amazon.in');
}

export function isAmazonIndiaCartPage(): boolean {
  if (!isAmazonIndiaDomain()) return false;
  const path = window.location.pathname.toLowerCase();
  if (path.includes('/cart') || path.includes('/gp/cart')) {
    return true;
  }
  return Boolean(
    !isAmazonIndiaProductPage() &&
      document.querySelector('#ewc-content .ewc-item[data-asin]'),
  );
}

export function isAmazonIndiaProductPage(): boolean {
  if (!isAmazonIndiaDomain()) return false;
  return /\/(?:dp|gp\/product)\/[A-Z0-9]{10}/i.test(window.location.pathname);
}

export function extractAsinFromUrl(url: string = window.location.pathname): string | null {
  const match = url.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i);
  return match ? match[1].toUpperCase() : null;
}

function toHighResAmazonImage(thumbUrl: string): string {
  if (!thumbUrl) return '';
  return thumbUrl.replace(/\._[^./]+_\.(jpe?g|png|webp)$/i, '.$1');
}

function collectAmazonProductImages(): string[] {
  const urls = new Set<string>();

  const altImgs = Array.from(document.querySelectorAll('#altImages img'));
  for (const img of altImgs) {
    const src = img.getAttribute('src') || img.getAttribute('data-old-hires') || '';
    if (!src || src.includes('play-icon') || src.includes('360_icon') || src.startsWith('data:')) {
      continue;
    }
    const highRes = toHighResAmazonImage(src);
    if (highRes.startsWith('http')) {
      urls.add(highRes);
    }
  }

  const mainImg = document.querySelector('#landingImage, #imgTagWrapperId img');
  if (mainImg) {
    const hiRes =
      mainImg.getAttribute('data-old-hires') || mainImg.getAttribute('src') || '';
    if (hiRes.startsWith('http')) {
      urls.add(toHighResAmazonImage(hiRes));
    }
  }

  return Array.from(urls).slice(0, 6);
}

function detectAmazonCategory(title: string): string {
  const breadcrumbs = Array.from(
    document.querySelectorAll('#wayfinding-breadcrumbs_feature_div li a'),
  )
    .map((a) => (a.textContent ?? '').trim())
    .filter(Boolean);

  if (breadcrumbs.length > 0) {
    return breadcrumbs[breadcrumbs.length - 1];
  }

  const lower = title.toLowerCase();
  if (/oats|muesli|cereal|granola/.test(lower)) return 'Breakfast Oats';
  if (/ketchup|sauce|dressing|mayo/.test(lower)) return 'Sauces & Condiments';
  if (/shampoo|conditioner|body wash|cleanser|soap|lotion/.test(lower)) return 'Personal Care';
  if (/juice|drink|beverage|water|tea|coffee/.test(lower)) return 'Beverages';
  return 'Grocery & Personal Care';
}

export function extractAmazonProduct(): AmazonExtractionResult {
  if (!isAmazonIndiaProductPage()) {
    return { item: null, asin: null, imageUrls: [] };
  }

  const asin = extractAsinFromUrl();
  const titleEl = document.getElementById('productTitle');
  const title = (titleEl?.textContent ?? '').replace(/\s+/g, ' ').trim();

  if (!title) {
    return { item: null, asin, imageUrls: collectAmazonProductImages() };
  }

  const brand = cleanAmazonBrand(document.getElementById('bylineInfo')?.textContent);
  const price_inr = extractAmazonBuyBoxPrice(document);
  const { rating, reviewCount } = extractAmazonRatingFromRoot(document);
  const imageUrls = collectAmazonProductImages();

  console.log('[NutriShield] Extracted Amazon product:', {
    asin,
    title,
    brand,
    price_inr,
    rating,
  });

  const bullets = Array.from(document.querySelectorAll('#feature-bullets li'))
    .map((li) => (li.textContent ?? '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const claims = extractClaimsFromText(title, bullets);
  const ingredients = extractIngredientsFromDocument(document);
  const category = detectAmazonCategory(title);

  return {
    asin,
    imageUrls,
    item: {
      id: asin || 'amazon-product',
      asin: asin || undefined,
      name: title,
      brand,
      category,
      price_inr,
      qty: 1,
      claims,
      ingredients,
      productUrl: window.location.href,
      product_url: window.location.href,
      image_url: imageUrls[0],
      imageUrls,
      rating,
      reviewCount,
    },
  };
}

function parseCartItemQuantity(row: Element): number {
  const selectEl = row.querySelector('select[name="quantity"]') as HTMLSelectElement | null;
  if (selectEl?.value) {
    const parsed = parseInt(selectEl.value, 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }

  const promptEl = row.querySelector(
    '.sc-action-quantity .a-dropdown-prompt, .ewc-qty, [data-a-selector="value"]',
  );
  if (promptEl?.textContent) {
    const parsed = parseInt(promptEl.textContent.replace(/[^0-9]/g, ''), 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }

  const attrQty = row.getAttribute('data-quantity');
  if (attrQty) {
    const parsed = parseInt(attrQty, 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }

  return 1;
}

export function extractAmazonCartItems(): CartItemInput[] {
  if (!isAmazonIndiaDomain()) return [];

  const rows = Array.from(
    document.querySelectorAll(
      '#sc-active-cart .sc-list-item[data-asin], #ewc-content .ewc-item[data-asin], [data-name="Active Items"] [data-asin]',
    ),
  );

  const items: CartItemInput[] = [];
  const seenAsins = new Set<string>();

  for (const row of rows) {
    // Ignore "Saved for later" items
    if (row.closest('#sc-saved-cart')) continue;

    const asin = row.getAttribute('data-asin')?.trim().toUpperCase() ?? '';
    if (!/^[A-Z0-9]{10}$/.test(asin) || seenAsins.has(asin)) continue;

    const titleEl = row.querySelector(
      '.sc-product-title, .a-truncate-full, .ewc-item-title, a.a-link-normal .a-truncate-cut',
    );
    const name = (titleEl?.textContent ?? '').replace(/\s+/g, ' ').trim() || `Amazon Item ${asin}`;

    const priceEl = row.querySelector('.sc-product-price, .a-price .a-offscreen');
    let price_inr = parseInrPrice(priceEl?.textContent);
    if (price_inr <= 0) {
      price_inr = extractAmazonCardPrice(row);
    }

    const qty = parseCartItemQuantity(row);
    const imgEl = row.querySelector('img.sc-product-image, img');
    const image_url = imgEl?.getAttribute('src')?.trim() || '';
    const product_url = `https://www.amazon.in/dp/${asin}`;

    seenAsins.add(asin);
    items.push({
      id: asin,
      asin,
      name,
      category: detectAmazonCategory(name),
      price_inr,
      qty,
      claims: extractClaimsFromText(name, []),
      ingredients: '',
      productUrl: product_url,
      product_url,
      image_url: image_url || undefined,
      imageUrls: image_url ? [image_url] : undefined,
    });
  }

  console.log('[NutriShield] Extracted Amazon cart items:', items.length);
  return items;
}

export function observeAmazonCartChanges(
  onUpdate: (items: CartItemInput[]) => void,
): () => void {
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let activeObserver: MutationObserver | null = null;
  let ewcObserver: MutationObserver | null = null;
  let bodyObserver: MutationObserver | null = null;

  const cleanupAll = () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    if (activeObserver) {
      activeObserver.disconnect();
      activeObserver = null;
    }
    if (ewcObserver) {
      ewcObserver.disconnect();
      ewcObserver = null;
    }
    if (bodyObserver) {
      bodyObserver.disconnect();
      bodyObserver = null;
    }
  };

  const scheduleEmit = () => {
    if (isRunningInsideChromeApi() && !isExtensionContextValid()) {
      cleanupAll();
      return;
    }
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (isRunningInsideChromeApi() && !isExtensionContextValid()) {
        cleanupAll();
        return;
      }
      onUpdate(extractAmazonCartItems());
    }, 350);
  };

  const bindTargets = () => {
    if (isRunningInsideChromeApi() && !isExtensionContextValid()) {
      cleanupAll();
      return;
    }
    const scActive = document.getElementById('sc-active-cart');
    if (scActive && !activeObserver) {
      activeObserver = new MutationObserver(() => scheduleEmit());
      activeObserver.observe(scActive, {
        childList: true,
        subtree: true,
        attributes: true,
      });
    }

    const ewc = document.getElementById('ewc-content');
    if (ewc && !ewcObserver) {
      ewcObserver = new MutationObserver(() => scheduleEmit());
      ewcObserver.observe(ewc, {
        childList: true,
        subtree: true,
        attributes: true,
      });
    }
  };

  bindTargets();

  if (document.body) {
    bodyObserver = new MutationObserver((mutations) => {
      if (isRunningInsideChromeApi() && !isExtensionContextValid()) {
        cleanupAll();
        return;
      }
      const onlyOwnHost = mutations.every(
        (m) => m.target instanceof Element && m.target.id === 'nutrishield-shadow-host',
      );
      if (onlyOwnHost) return;
      bindTargets();
    });
    bodyObserver.observe(document.body, { childList: true, subtree: true });
  }

  return cleanupAll;
}

export function observeAmazonVariantChanges(
  onUpdate: (result: AmazonExtractionResult) => void,
): () => void {
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let lastPath = window.location.pathname;
  let observer: MutationObserver | null = null;

  const cleanupAll = () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    if (observer) {
      observer.disconnect();
      observer = null;
    }
  };

  const scheduleEmit = () => {
    if (isRunningInsideChromeApi() && !isExtensionContextValid()) {
      cleanupAll();
      return;
    }
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (isRunningInsideChromeApi() && !isExtensionContextValid()) {
        cleanupAll();
        return;
      }
      onUpdate(extractAmazonProduct());
    }, 350);
  };

  const target =
    document.getElementById('ppd') ||
    document.getElementById('dp-container') ||
    document.body;

  if (target) {
    observer = new MutationObserver((mutations) => {
      if (isRunningInsideChromeApi() && !isExtensionContextValid()) {
        cleanupAll();
        return;
      }
      const onlyOwnHost = mutations.every(
        (m) => m.target instanceof Element && m.target.id === 'nutrishield-shadow-host',
      );
      if (onlyOwnHost) return;

      if (window.location.pathname !== lastPath) {
        lastPath = window.location.pathname;
        scheduleEmit();
      }
    });
    observer.observe(target, { childList: true, subtree: true });
  }

  return cleanupAll;
}
