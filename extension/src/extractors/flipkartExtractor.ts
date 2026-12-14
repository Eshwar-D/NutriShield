import type { CartItemInput } from '../types';
import { isExtensionContextValid, isRunningInsideChromeApi } from '../utils/chromeSafe';

export interface FlipkartProductExtraction {
  item: CartItemInput | null;
  imageUrls: string[];
}

export interface FlipkartSearchCandidate {
  id: string;
  title: string;
  priceInr: number;
  url: string;
  product_url: string;
  image_url: string;
  rating?: number;
}

export interface ParsedFlipkartProductDoc {
  pid: string;
  title: string;
  brand?: string;
  category: string;
  priceInr: number;
  claims: string[];
  ingredients: string;
  imageUrls: string[];
  rating?: number;
  reviewCount?: number;
}

const CLAIM_KEYWORDS_RE =
  /\b(sugar[\s-]*free|no\s+added\s+sugar|zero\s+sugar|100%\s*natural|all\s*natural|no\s+maida|maida[\s-]*free|no\s+palm\s*oil|zero\s+palm\s*oil|organic|hypoallergenic|gentle|paraben[\s-]*free|sulfate[\s-]*free|sls[\s-]*free|fragrance[\s-]*free|gluten[\s-]*free|real\s+fruit|whole\s*grain|zero\s+preservatives?)\b/gi;

function isFlipkartHost(): boolean {
  const host = window.location.hostname.toLowerCase();
  return host === 'www.flipkart.com' || host.endsWith('.flipkart.com') || host === 'flipkart.com';
}

export function isFlipkartCartPage(): boolean {
  if (!isFlipkartHost()) return false;
  const path = window.location.pathname.toLowerCase();
  return path.includes('/viewcart') || path.includes('/checkout');
}

export function isFlipkartProductPage(): boolean {
  if (!isFlipkartHost()) return false;
  if (isFlipkartCartPage()) return false;
  const path = window.location.pathname.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  if (path.includes('/p/') || params.has('pid')) {
    return true;
  }
  return Boolean(
    document.querySelector('.VU-ZEz, .B_NuCI') && document.querySelector('.Nx9bqj, ._30jeq3'),
  );
}

export function extractFlipkartPid(urlOrPath: string): string {
  try {
    const u = new URL(urlOrPath, 'https://www.flipkart.com');
    const pidParam = u.searchParams.get('pid');
    if (pidParam && pidParam.trim()) return pidParam.trim();
    const lidParam = u.searchParams.get('lid');
    if (lidParam && lidParam.trim()) return lidParam.trim();
    const m = u.pathname.match(/\/p\/([a-zA-Z0-9]+)/);
    if (m?.[1]) return m[1];
  } catch {
    const m =
      urlOrPath.match(/pid=([a-zA-Z0-9]+)/i) ??
      urlOrPath.match(/lid=([a-zA-Z0-9]+)/i) ??
      urlOrPath.match(/\/p\/([a-zA-Z0-9]+)/);
    if (m?.[1]) return m[1];
  }
  return '';
}

function normalizeFlipkartProductUrl(rawHref: string): { url: string; key: string; pid: string } {
  try {
    const u = new URL(rawHref, 'https://www.flipkart.com');
    const pid = u.searchParams.get('pid')?.trim() || '';
    const lid = u.searchParams.get('lid')?.trim() || '';
    const pathMatch = u.pathname.match(/\/p\/([a-zA-Z0-9]+)/);
    const idToken = pid || lid || pathMatch?.[1] || '';
    const uniqueKey = pid && lid ? `${pid}:${lid}` : idToken || u.pathname;
    const cleanParams = new URLSearchParams();
    if (pid) cleanParams.set('pid', pid);
    if (lid) cleanParams.set('lid', lid);
    const cleanQuery = cleanParams.toString();
    const url = `https://www.flipkart.com${u.pathname}${cleanQuery ? `?${cleanQuery}` : ''}`;
    return {
      url,
      key: uniqueKey,
      pid: idToken,
    };
  } catch {
    const pid = extractFlipkartPid(rawHref);
    return {
      url: rawHref.startsWith('http') ? rawHref : `https://www.flipkart.com${rawHref}`,
      key: pid || rawHref,
      pid,
    };
  }
}

function parseInrPriceText(raw: string | null | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[^0-9.]/g, '');
  if (!cleaned) return 0;
  const val = parseFloat(cleaned);
  return Number.isFinite(val) && val > 0 ? val : 0;
}

const SKIP_PRICE_ANCESTOR_SELECTOR =
  's, del, strike, [style*="line-through"], .yRaY8j, ._3I9_wc, ._2p6lqe, script, style, noscript, #nutrishield-shadow-host';
const SKIP_PRICE_TEXT_RE =
  /\b(?:delivery|shipping|emi|off|save|cashback|coupon|discount|exchange|bank\s+offer|fee|protect|assured|extra\s+₹|get\s+it\s+for|\/mo|per\s+month)\b/i;

function isSkippedPriceNode(node: Element | null): boolean {
  if (!node) return true;
  if (node.closest(SKIP_PRICE_ANCESTOR_SELECTOR)) return true;

  // Check if element itself is struck-through in live DOM
  try {
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function' && node.isConnected) {
      const deco = window.getComputedStyle(node).textDecorationLine || '';
      if (deco.includes('line-through')) return true;
    }
  } catch {
    // Ignore detached DOM style errors
  }

  return false;
}

function extractFirstCleanRupeeFromText(text: string): number {
  if (!text || !text.includes('₹')) return 0;
  if (SKIP_PRICE_TEXT_RE.test(text)) return 0;
  const matches = text.matchAll(/₹\s*([0-9,]+(?:\.[0-9]{1,2})?)/g);
  for (const m of matches) {
    const val = parseFloat(m[1].replace(/[^0-9.]/g, ''));
    if (Number.isFinite(val) && val > 0 && val < 500000) {
      return val;
    }
  }
  return 0;
}

/**
 * Multi-strategy INR price extractor for Flipkart product pages, cards, and cart rows.
 * Skips crossed-out MRPs (`s`, `del`, `.yRaY8j`, `._3I9_wc`) and delivery/EMI lines.
 */
export function extractFlipkartPriceInr(root: ParentNode, ldPrice?: number): number {
  const queryRoot = root;

  // Strategy 1: Known Flipkart selling price selectors (ordered most specific -> general)
  const priceSelectors = [
    'div.Nx9bqj.CxhGGd',
    'div.Nx9bqj',
    '.Nx9bqj.CxhGGd',
    '.Nx9bqj',
    'div.hl05eU',
    'div._30jeq3._16Jk6d',
    'div._30jeq3',
    '._30jeq3',
    '.LAlF6k',
    '._2-ut7f',
    '[class*="price"]',
  ];

  for (const sel of priceSelectors) {
    let nodes: Element[] = [];
    try {
      nodes = Array.from(queryRoot.querySelectorAll(sel));
    } catch {
      continue;
    }

    for (const el of nodes) {
      if (isSkippedPriceNode(el)) continue;

      // For generic [class*="price"] or wrapper containers (like .hl05eU), extract non-MRP text
      const clone = el.cloneNode(true) as Element;
      clone.querySelectorAll(SKIP_PRICE_ANCESTOR_SELECTOR).forEach((bad) => bad.remove());
      const cleanText = (clone.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (!cleanText || SKIP_PRICE_TEXT_RE.test(cleanText)) continue;

      if (cleanText.includes('₹')) {
        const rupeeVal = extractFirstCleanRupeeFromText(cleanText);
        if (rupeeVal > 0) return rupeeVal;
      } else if (sel !== '[class*="price"]') {
        const val = parseInrPriceText(cleanText);
        if (val > 0 && val < 500000) return val;
      }
    }
  }

  // Strategy 2: JSON-LD offers.price / offers.lowPrice
  if (ldPrice && Number.isFinite(ldPrice) && ldPrice > 0) {
    return ldPrice;
  }
  if ('querySelectorAll' in queryRoot && queryRoot instanceof Document) {
    const ldFromDoc = parseFlipkartJsonLd(queryRoot);
    if (ldFromDoc.price && ldFromDoc.price > 0) {
      return ldFromDoc.price;
    }
  }

  // Strategy 3: Currency-pattern DOM walk skipping MRP & delivery/EMI text
  try {
    const ownerDoc = queryRoot instanceof Document ? queryRoot : queryRoot.ownerDocument;
    if (ownerDoc && typeof ownerDoc.createTreeWalker === 'function') {
      const walker = ownerDoc.createTreeWalker(queryRoot, NodeFilter.SHOW_TEXT);
      let current = walker.nextNode();
      while (current) {
        const rawText = (current.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (rawText.includes('₹')) {
          const parentEl = current.parentElement;
          if (parentEl && !isSkippedPriceNode(parentEl)) {
            const containerText = (parentEl.closest('div, span, p, li')?.textContent ?? rawText)
              .replace(/\s+/g, ' ')
              .trim();
            if (!SKIP_PRICE_TEXT_RE.test(rawText) && !SKIP_PRICE_TEXT_RE.test(containerText)) {
              const val = extractFirstCleanRupeeFromText(rawText);
              if (val > 0) return val;
            }
          }
        }
        current = walker.nextNode();
      }
    }
  } catch {
    // Fallback string scan if TreeWalker is unavailable
    const text = ('textContent' in queryRoot ? queryRoot.textContent : '') ?? '';
    const val = extractFirstCleanRupeeFromText(text);
    if (val > 0) return val;
  }

  return 0;
}

function upgradeFlipkartImageUrl(rawSrc: string | null | undefined): string {
  if (!rawSrc) return '';
  const trimmed = rawSrc.trim();
  if (!trimmed || trimmed.startsWith('data:')) return '';
  return trimmed.replace(/\/image\/\d+\/\d+\//, '/image/832/832/');
}

function parseFlipkartJsonLd(doc: Document): {
  name?: string;
  brand?: string;
  category?: string;
  price?: number;
  description?: string;
  image?: string;
  rating?: number;
  reviewCount?: number;
} {
  const scripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'));
  for (const script of scripts) {
    try {
      const parsed: unknown = JSON.parse(script.textContent || '{}');
      const candidates = Array.isArray(parsed) ? parsed : [parsed];
      for (const entry of candidates) {
        if (!entry || typeof entry !== 'object') continue;
        const obj = entry as Record<string, unknown>;
        if (String(obj['@type'] ?? '').toLowerCase() !== 'product') continue;

        const brandRaw = obj.brand;
        const brand =
          typeof brandRaw === 'string'
            ? brandRaw
            : brandRaw && typeof brandRaw === 'object'
              ? String((brandRaw as { name?: unknown }).name ?? '')
              : undefined;

        const offers = Array.isArray(obj.offers) ? obj.offers[0] : obj.offers;
        const rawPrice =
          offers && typeof offers === 'object'
            ? (offers as { price?: unknown; lowPrice?: unknown }).price ??
              (offers as { lowPrice?: unknown }).lowPrice
            : undefined;
        const price = rawPrice !== undefined ? parseInrPriceText(String(rawPrice)) : undefined;

        const agg = obj.aggregateRating as Record<string, unknown> | undefined;
        const rating = agg?.ratingValue ? Number(agg.ratingValue) : undefined;
        const reviewCount = agg?.reviewCount ? Number(agg.reviewCount) : undefined;

        const img = Array.isArray(obj.image)
          ? String(obj.image[0] ?? '')
          : typeof obj.image === 'string'
            ? obj.image
            : undefined;

        return {
          name: typeof obj.name === 'string' ? obj.name : undefined,
          brand: brand || undefined,
          category: typeof obj.category === 'string' ? obj.category : undefined,
          price,
          description: typeof obj.description === 'string' ? obj.description : undefined,
          image: img,
          rating: Number.isFinite(rating) ? rating : undefined,
          reviewCount: Number.isFinite(reviewCount) ? reviewCount : undefined,
        };
      }
    } catch {
      // Ignore invalid JSON-LD blocks
    }
  }
  return {};
}

export function parseFlipkartProductDoc(doc: Document, sourceUrl: string): ParsedFlipkartProductDoc {
  const ld = parseFlipkartJsonLd(doc);

  const titleEl = doc.querySelector('.VU-ZEz, .B_NuCI, h1 span, h1');
  const title = (titleEl?.textContent?.trim() || ld.name || doc.title || '').replace(/\s+/g, ' ').trim();

  // Multi-strategy INR Price extraction (> 0)
  const priceRoot = doc.querySelector('#container') ?? doc;
  const priceInr = extractFlipkartPriceInr(priceRoot, ld.price);

  // Brand & Ingredients scanning across specification tables / rows
  let brand = ld.brand;
  let ingredients = '';

  const specRows = Array.from(doc.querySelectorAll('table tr, .WJdYP6 tr, ._14cfVK tr, [class*="row"]'));
  for (const row of specRows) {
    const cells = Array.from(row.querySelectorAll('td, th, div'));
    if (cells.length < 2) continue;
    const label = cells[0]?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    const value = cells[1]?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    if (!label || !value) continue;

    if (!brand && /^brand$/i.test(label)) {
      brand = value;
    }
    if (!ingredients && /\b(ingredients?|composition|key\s*ingredients?|contents)\b/i.test(label)) {
      ingredients = value;
    }
  }

  if (!brand) {
    const brandEl = doc.querySelector('.mEh187, ._2WkVRV');
    const bText = brandEl?.textContent?.trim();
    if (bText) brand = bText;
  }

  if (!ingredients) {
    const descEl = doc.querySelector('.yN\\+eNk, ._1mXcCf, .X3BRps');
    const descText = descEl?.textContent?.trim() || ld.description || '';
    const ingMatch = descText.match(/(?:ingredients?|composition)\s*[:\-]\s*([^.\n]{8,300})/i);
    if (ingMatch?.[1]) {
      ingredients = ingMatch[1].trim();
    }
  }

  // Highlights / Front-of-pack Claims
  const highlightEls = Array.from(doc.querySelectorAll('._21Ahn-, .xFVion li, ._2418kt li, ._7eSDEz'));
  const combinedText = `${title} ${highlightEls.map((e) => e.textContent || '').join(' ')}`;
  const claimsSet = new Set<string>();
  const matches = combinedText.match(CLAIM_KEYWORDS_RE) ?? [];
  for (const m of matches) {
    claimsSet.add(m.replace(/\s+/g, ' ').trim());
  }

  // Gallery images for back-of-pack OCR fallback
  const imgSet = new Set<string>();
  const galleryImgs = Array.from(
    doc.querySelectorAll('ul.ZqtVYK img, ul._3GnUWp img, .q6DClP, img.DByuf4, img[src*="rukminim"]'),
  );
  for (const img of galleryImgs) {
    const upgraded = upgradeFlipkartImageUrl(img.getAttribute('src') || img.getAttribute('data-src'));
    if (upgraded && !upgraded.includes('placeholder')) {
      imgSet.add(upgraded);
    }
  }
  if (ld.image) {
    const up = upgradeFlipkartImageUrl(ld.image);
    if (up) imgSet.add(up);
  }

  // Rating & category
  let rating = ld.rating;
  if (!rating) {
    const ratingEl = doc.querySelector('.XQDdHH, ._3LWZlK');
    const parsedRating = parseFloat(ratingEl?.textContent?.trim() ?? '');
    if (Number.isFinite(parsedRating) && parsedRating > 0 && parsedRating <= 5) {
      rating = parsedRating;
    }
  }

  const breadcrumbs = Array.from(doc.querySelectorAll('.r2CdBx a, ._2whKao'))
    .map((el) => el.textContent?.trim() ?? '')
    .filter((t) => t.length > 0 && t.toLowerCase() !== 'home');
  const category = breadcrumbs[breadcrumbs.length - 1] || ld.category || 'Grocery & Personal Care';

  const pid = extractFlipkartPid(sourceUrl) || `fk-${Math.abs(title.length * 97)}`;

  console.log('[NutriShield] Parsed Flipkart product:', { pid, title, priceInr });

  return {
    pid,
    title,
    brand,
    category,
    priceInr,
    claims: Array.from(claimsSet),
    ingredients,
    imageUrls: Array.from(imgSet).slice(0, 8),
    rating,
    reviewCount: ld.reviewCount,
  };
}

export function extractFlipkartProduct(): FlipkartProductExtraction {
  if (!isFlipkartProductPage()) {
    return { item: null, imageUrls: [] };
  }

  const parsed = parseFlipkartProductDoc(document, window.location.href);
  if (!parsed.title) {
    return { item: null, imageUrls: parsed.imageUrls };
  }

  const item: CartItemInput = {
    id: parsed.pid,
    pid: parsed.pid,
    name: parsed.title,
    brand: parsed.brand,
    category: parsed.category,
    price_inr: parsed.priceInr,
    qty: 1,
    claims: parsed.claims,
    ingredients: parsed.ingredients,
    productUrl: window.location.href,
    product_url: window.location.href,
    image_url: parsed.imageUrls[0],
    imageUrls: parsed.imageUrls,
    rating: parsed.rating,
    reviewCount: parsed.reviewCount,
  };

  return { item, imageUrls: parsed.imageUrls };
}

function isExcludedCartAnchor(anchor: Element): boolean {
  if (anchor.closest('#nutrishield-shadow-host')) return true;
  if (
    anchor.closest(
      '[data-testid*="saved" i], [data-aid*="saved" i], [class*="saved" i], [class*="carousel" i], footer',
    )
  ) {
    return true;
  }

  let cur: Element | null = anchor.parentElement;
  let steps = 0;
  while (cur && steps < 7) {
    const heading = cur.querySelector('h1, h2, h3, h4');
    const headingText = (heading?.textContent ?? '').toLowerCase();
    if (
      /saved\s+for\s+later|frequently\s+bought|similar\s+products|you\s+might\s+like|recommended|sponsored|missing\s+cart\s+items/i.test(
        headingText,
      )
    ) {
      return true;
    }
    cur = cur.parentElement;
    steps += 1;
  }
  return false;
}

function getDistinctProductKeysInContainer(container: Element): Set<string> {
  const keys = new Set<string>();
  const anchors = Array.from(container.querySelectorAll('a[href*="/p/"]'));
  for (const a of anchors) {
    const href = a.getAttribute('href') || '';
    const { key } = normalizeFlipkartProductUrl(href);
    if (key) keys.add(key);
  }
  return keys;
}

function findEnclosingCartRow(anchor: Element, targetKey: string): Element | null {
  let cur: Element | null = anchor.parentElement;
  let bestRow: Element | null = null;
  let depth = 0;

  while (cur && cur !== document.body && depth < 10) {
    const distinctKeys = getDistinctProductKeysInContainer(cur);
    if (distinctKeys.size > 1) {
      // Stop before reaching a parent list wrapper holding multiple different items
      break;
    }
    if (distinctKeys.has(targetKey)) {
      bestRow = cur;
      const hasPrice = extractFlipkartPriceInr(cur) > 0;
      const hasQty = Boolean(
        cur.querySelector('input[type="text"], input[type="number"], [class*="qty" i], button') &&
          (/remove|save\s+for\s+later|qty|delivery/i.test(cur.textContent ?? '') ||
            Boolean(cur.querySelector('img'))),
      );
      if (hasPrice && hasQty) {
        return cur;
      }
    }
    cur = cur.parentElement;
    depth += 1;
  }

  return bestRow;
}

function findEnclosingCheckoutStepperRow(control: Element): Element | null {
  let cur: Element | null = control.parentElement;
  let bestRow: Element | null = null;
  let depth = 0;

  while (cur && cur !== document.body && depth < 9) {
    const qtyInputs = cur.querySelectorAll(
      'input.p6sArZ, input[type="text"], input[type="number"], [data-aid*="qty" i]',
    );
    if (qtyInputs.length > 1) {
      // Parent holds multiple order rows; stop here
      break;
    }
    const text = (cur.textContent ?? '').replace(/\s+/g, ' ').trim();
    const hasImgOrPrice = Boolean(cur.querySelector('img')) || extractFlipkartPriceInr(cur) > 0;
    if (text.length >= 8 && hasImgOrPrice) {
      bestRow = cur;
      if (cur.querySelector('img') && extractFlipkartPriceInr(cur) > 0) {
        return cur;
      }
    }
    cur = cur.parentElement;
    depth += 1;
  }

  return bestRow;
}

function extractTitleFromCheckoutRow(row: Element): string {
  const candidates = Array.from(
    row.querySelectorAll(
      'a, span, div, p, h2, h3, [class*="title" i], [data-aid*="title" i]',
    ),
  );
  for (const el of candidates) {
    if (el.closest('button, input, s, del, #nutrishield-shadow-host')) continue;
    // Only consider leaf-ish text elements so we don't concatenate price/qty text
    if (el.children.length > 1) continue;
    const t = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (
      t.length >= 6 &&
      t.length <= 180 &&
      !/^₹|^\d+$|^\d+\s*%|\b(?:remove|save for later|seller|delivery|free|qty|offer|discount)\b/i.test(t)
    ) {
      return t;
    }
  }
  return '';
}

function extractCartRowTitle(row: Element, fallbackAnchor: Element, fullUrl: string): string {
  const anchors = Array.from(row.querySelectorAll('a[href*="/p/"]'));
  for (const a of anchors) {
    const { url } = normalizeFlipkartProductUrl(a.getAttribute('href') || '');
    if (url && fullUrl && url !== fullUrl) continue;
    const text = (a.getAttribute('title') || a.textContent || '').replace(/\s+/g, ' ').trim();
    if (text.length >= 4 && !/^\d+\s*%/.test(text)) {
      return text;
    }
  }
  return (fallbackAnchor.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function extractCartRowQty(row: Element): number {
  const qtyInput = row.querySelector(
    'input.p6sArZ, input[type="text"], input[type="number"]',
  ) as HTMLInputElement | null;
  if (qtyInput) {
    const val = parseInt(qtyInput.value || qtyInput.getAttribute('value') || '', 10);
    if (Number.isFinite(val) && val > 0 && val < 100) return val;
  }

  const qtyTextMatch = (row.textContent ?? '').match(/\b(?:qty|quantity)\s*:?\s*(\d{1,2})\b/i);
  if (qtyTextMatch?.[1]) {
    const val = parseInt(qtyTextMatch[1], 10);
    if (Number.isFinite(val) && val > 0) return val;
  }

  return 1;
}

export function extractFlipkartCartItems(): CartItemInput[] {
  if (!isFlipkartCartPage()) return [];

  const cartRoot = document.getElementById('container') || document.querySelector('main') || document.body;
  if (!cartRoot) return [];

  const items: CartItemInput[] = [];
  const seenKeys = new Set<string>();
  const seenTitles = new Set<string>();
  const matchedRows = new Set<Element>();

  // 1. Standard /viewcart and anchored /checkout rows via a[href*="/p/"]
  const productAnchors = Array.from(cartRoot.querySelectorAll('a[href*="/p/"]'));
  for (const linkEl of productAnchors) {
    if (isExcludedCartAnchor(linkEl)) continue;

    const rawHref = linkEl.getAttribute('href') || '';
    if (!rawHref) continue;

    const { url: fullUrl, key: dedupeKey, pid } = normalizeFlipkartProductUrl(rawHref);
    if (!dedupeKey || seenKeys.has(dedupeKey)) continue;

    const row = findEnclosingCartRow(linkEl, dedupeKey);
    if (!row) continue;

    const title = extractCartRowTitle(row, linkEl, fullUrl);
    if (!title || title.length < 3) continue;

    const priceInr = extractFlipkartPriceInr(row);
    const qty = extractCartRowQty(row);
    const imgEl = row.querySelector('img[src*="rukminim"], img');
    const imageUrl = upgradeFlipkartImageUrl(
      imgEl?.getAttribute('src') || imgEl?.getAttribute('data-src'),
    );

    const brandSpan = row.querySelector('.mEh187, ._2WkVRV, [class*="brand" i]');
    const brand = brandSpan?.textContent?.trim() || undefined;

    seenKeys.add(dedupeKey);
    seenTitles.add(title.toLowerCase());
    matchedRows.add(row);
    items.push({
      id: pid ? `fk-${pid}-${items.length}` : dedupeKey,
      pid: pid || undefined,
      name: title,
      brand,
      category: 'Flipkart Cart',
      price_inr: priceInr > 0 ? priceInr : 0,
      qty,
      claims: [],
      ingredients: '',
      productUrl: fullUrl,
      product_url: fullUrl,
      image_url: imageUrl || undefined,
      imageUrls: imageUrl ? [imageUrl] : undefined,
    });
  }

  // 2. Fallback for /checkout/init & /checkout Order Summary rows where /p/ links are stripped
  const stepperControls = Array.from(
    cartRoot.querySelectorAll(
      'input.p6sArZ, input[type="text"], input[type="number"], button[aria-label*="increase" i], [data-aid*="order-item" i], [data-testid*="cart-item" i]',
    ),
  );

  for (let rowIdx = 0; rowIdx < stepperControls.length; rowIdx += 1) {
    const ctrl = stepperControls[rowIdx];
    if (isExcludedCartAnchor(ctrl)) continue;

    const row = findEnclosingCheckoutStepperRow(ctrl);
    if (!row || matchedRows.has(row)) continue;
    if (Array.from(matchedRows).some((r) => r.contains(row) || row.contains(r))) continue;

    const title = extractTitleFromCheckoutRow(row);
    if (!title || title.length < 4) continue;

    const normTitle = title.toLowerCase();
    const rowKey = `${rowIdx}:${normTitle}`;
    if (seenTitles.has(normTitle) || seenKeys.has(rowKey)) continue;

    const priceInr = extractFlipkartPriceInr(row);
    const qty = extractCartRowQty(row);
    const imgEl = row.querySelector('img[src*="rukminim"], img');
    const imageUrl = upgradeFlipkartImageUrl(
      imgEl?.getAttribute('src') || imgEl?.getAttribute('data-src'),
    );
    const searchUrl = `https://www.flipkart.com/search?q=${encodeURIComponent(title)}`;

    seenKeys.add(rowKey);
    seenTitles.add(normTitle);
    matchedRows.add(row);
    items.push({
      id: `fk-checkout-${rowIdx}`,
      name: title,
      category: 'Flipkart Checkout',
      price_inr: priceInr > 0 ? priceInr : 0,
      qty,
      claims: [],
      ingredients: '',
      productUrl: searchUrl,
      product_url: searchUrl,
      image_url: imageUrl || undefined,
      imageUrls: imageUrl ? [imageUrl] : undefined,
    });
  }

  console.log('[NutriShield] Extracted Flipkart cart/checkout items:', items.length);
  return items;
}

export function parseFlipkartSearchHtml(html: string): FlipkartSearchCandidate[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const candidates: FlipkartSearchCandidate[] = [];
  const seen = new Set<string>();

  const cardElements = new Set<Element>(
    Array.from(doc.querySelectorAll('[data-id], div._1AtVbE, .slAVV4, ._1xHGtK, .tUxRFH, ._75nlfW')),
  );

  // Also include row containers holding a single /p/ product anchor in case classes changed
  for (const a of Array.from(doc.querySelectorAll('a[href*="/p/"]'))) {
    let cur: Element | null = a.parentElement;
    let depth = 0;
    while (cur && depth < 5) {
      if (getDistinctProductKeysInContainer(cur).size === 1 && extractFlipkartPriceInr(cur) > 0) {
        cardElements.add(cur);
        break;
      }
      cur = cur.parentElement;
      depth += 1;
    }
  }

  for (const card of cardElements) {
    if (getDistinctProductKeysInContainer(card).size !== 1) continue;
    const linkEl = card.querySelector('a[href*="/p/"]') as HTMLAnchorElement | null;
    if (!linkEl) continue;

    const rawHref = linkEl.getAttribute('href') || '';
    const { url: fullUrl, key: normKey, pid } = normalizeFlipkartProductUrl(rawHref);
    const id = card.getAttribute('data-id')?.trim() || pid || normKey;
    if (!id || seen.has(id)) continue;

    const titleEl = card.querySelector('.wjcEIp, .KzDlHZ, .WKTcLC, a[title], a[href*="/p/"]:not(:has(img))');
    const title = (
      titleEl?.getAttribute('title') ||
      titleEl?.textContent ||
      linkEl.getAttribute('title') ||
      linkEl.textContent ||
      ''
    )
      .replace(/\s+/g, ' ')
      .trim();
    if (!title || title.length < 3) continue;

    const priceInr = extractFlipkartPriceInr(card);
    if (priceInr <= 0) continue;

    const imgEl = card.querySelector('img[src*="rukminim"], img');
    const imageUrl = upgradeFlipkartImageUrl(
      imgEl?.getAttribute('src') || imgEl?.getAttribute('data-src'),
    );

    const ratingEl = card.querySelector('.XQDdHH, ._3LWZlK');
    const parsedRating = parseFloat(ratingEl?.textContent?.trim() ?? '');

    seen.add(id);
    candidates.push({
      id,
      title,
      priceInr,
      url: fullUrl,
      product_url: fullUrl,
      image_url: imageUrl,
      rating: Number.isFinite(parsedRating) && parsedRating > 0 && parsedRating <= 5 ? parsedRating : undefined,
    });
  }

  return candidates;
}

export function observeFlipkartProductChanges(
  onUpdate: (result: FlipkartProductExtraction) => void,
): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastSig = '';
  const target = document.body || document.documentElement;
  if (!target) return () => {};

  const observer = new MutationObserver((mutations) => {
    if (isRunningInsideChromeApi() && !isExtensionContextValid()) {
      observer.disconnect();
      return;
    }
    const onlyOwn = mutations.every(
      (m) => m.target instanceof Element && m.target.id === 'nutrishield-shadow-host',
    );
    if (onlyOwn) return;

    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      if (isRunningInsideChromeApi() && !isExtensionContextValid()) {
        observer.disconnect();
        return;
      }
      const next = extractFlipkartProduct();
      const sig = `${next.item?.id ?? ''}:${next.item?.price_inr ?? 0}:${next.item?.name ?? ''}`;
      if (sig && sig !== lastSig) {
        lastSig = sig;
        onUpdate(next);
      }
    }, 350);
  });

  observer.observe(target, { childList: true, subtree: true });
  return () => {
    if (timer) clearTimeout(timer);
    observer.disconnect();
  };
}

export function observeFlipkartCartChanges(
  onUpdate: (items: CartItemInput[]) => void,
): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const target = document.body || document.documentElement;
  if (!target) return () => {};

  const observer = new MutationObserver((mutations) => {
    if (isRunningInsideChromeApi() && !isExtensionContextValid()) {
      observer.disconnect();
      return;
    }
    const onlyOwn = mutations.every(
      (m) => m.target instanceof Element && m.target.id === 'nutrishield-shadow-host',
    );
    if (onlyOwn) return;

    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      if (isRunningInsideChromeApi() && !isExtensionContextValid()) {
        observer.disconnect();
        return;
      }
      onUpdate(extractFlipkartCartItems());
    }, 350);
  });

  observer.observe(target, { childList: true, subtree: true });
  return () => {
    if (timer) clearTimeout(timer);
    observer.disconnect();
  };
}
