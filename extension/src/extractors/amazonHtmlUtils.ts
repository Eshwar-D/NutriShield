export interface AmazonSearchCandidate {
  asin: string;
  title: string;
  priceInr: number;
  url: string;
  product_url: string;
  image_url: string;
  rating?: number;
  reviewCount?: number;
}

export interface ParsedAmazonHtmlProduct {
  title: string;
  brand?: string;
  priceInr: number;
  claims: string[];
  ingredients: string;
  image_url?: string;
  rating?: number;
  reviewCount?: number;
}

const BUZZWORD_PATTERNS: RegExp[] = [
  /\b100%\s*natural\b/gi,
  /\ball\s*natural\b/gi,
  /\bsugar[-\s]*free\b/gi,
  /\bno\s+added\s+sugar\b/gi,
  /\bzero\s+sugar\b/gi,
  /\bchemical[-\s]*free\b/gi,
  /\bpreservative[-\s]*free\b/gi,
  /\bparaben[-\s]*free\b/gi,
  /\bsulfate[-\s]*free\b/gi,
  /\bsulphate[-\s]*free\b/gi,
  /\bhypoallergenic\b/gi,
  /\bdermatologically\s+tested\b/gi,
  /\bgentle\b/gi,
  /\borganic\b/gi,
  /\bnatural\b/gi,
  /\bpack\s+of\s+\d+\b/gi,
  /\bcombo\b/gi,
  /\b\d+(?:\.\d+)?\s*(?:g|gm|gms|kg|ml|l|ltr|oz|pcs|tablets|capsules)\b/gi,
];

const CLAIM_KEYWORDS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /sugar[-\s]*free/i, label: 'Sugar-Free' },
  { pattern: /no\s+added\s+sugar|zero\s+sugar/i, label: 'No Added Sugar' },
  { pattern: /100%\s*natural|all\s*natural/i, label: '100% Natural' },
  { pattern: /chemical[-\s]*free/i, label: 'Chemical-Free' },
  { pattern: /preservative[-\s]*free/i, label: 'Preservative-Free' },
  { pattern: /hypoallergenic/i, label: 'Hypoallergenic' },
  { pattern: /gentle/i, label: 'Gentle' },
  { pattern: /sulfate[-\s]*free|sulphate[-\s]*free/i, label: 'Sulfate-Free' },
  { pattern: /paraben[-\s]*free/i, label: 'Paraben-Free' },
  { pattern: /fragrance[-\s]*free/i, label: 'Fragrance-Free' },
  { pattern: /gluten[-\s]*free/i, label: 'Gluten-Free' },
  { pattern: /real\s+fruit/i, label: 'Real Fruit' },
];

const BUYBOX_CONTAINER_SELECTORS = [
  '#corePriceDisplay_desktop_feature_div',
  '#corePrice_feature_div',
  '#apex_desktop',
  '#tp_price_block_total_price_ww',
];

const BOT_OR_CAPTCHA_RE =
  /validateCaptcha|Robot Check|Enter the characters you see|sorry, we just need to make sure you['’]re not a robot|type the characters you see|g-recaptcha|cf-challenge|automated access/i;

export function isBotOrCaptchaHtml(html: string | null | undefined): boolean {
  if (!html || typeof html !== 'string') return true;
  if (html.trim().length < 250) return true;
  return BOT_OR_CAPTCHA_RE.test(html);
}

export function parseInrPrice(raw: string | null | undefined): number {
  if (!raw) return 0;
  // Strip ₹, INR, commas, and whitespace before parseFloat
  const cleaned = raw.replace(/[^0-9.]/g, '');
  if (!cleaned) return 0;
  const parsed = parseFloat(cleaned);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function readPriceFromSinglePriceBlock(priceNode: Element): number {
  const wholeEl = priceNode.querySelector('.a-price-whole');
  if (wholeEl) {
    const wholeDigits = (wholeEl.textContent ?? '').replace(/[^0-9]/g, '');
    if (wholeDigits) {
      const fracEl = priceNode.querySelector('.a-price-fraction');
      const fracDigits = (fracEl?.textContent ?? '').replace(/[^0-9]/g, '');
      const combined = fracDigits ? `${wholeDigits}.${fracDigits}` : wholeDigits;
      const val = parseInrPrice(combined);
      if (val > 0) return val;
    }
  }

  const offscreenEl = priceNode.querySelector('.a-offscreen');
  if (offscreenEl) {
    const val = parseInrPrice(offscreenEl.textContent);
    if (val > 0) return val;
  }

  return 0;
}

function findFirstValidPriceInContainer(container: ParentNode): number {
  // Prefer active selling price blocks (.a-price without .a-text-price strikethrough MRP)
  const activePrices = Array.from(container.querySelectorAll('.a-price:not(.a-text-price)'));
  for (const node of activePrices) {
    // Skip delivery / shipping charge hints if any
    const parentText = (node.parentElement?.textContent ?? '').toLowerCase();
    if (parentText.includes('free delivery') || parentText.includes('delivery')) {
      continue;
    }
    const val = readPriceFromSinglePriceBlock(node);
    if (val > 0) return val;
  }

  // Fallback to any .a-price .a-offscreen or .a-price-whole inside the container
  const offscreens = Array.from(container.querySelectorAll('.a-price .a-offscreen'));
  for (const el of offscreens) {
    const val = parseInrPrice(el.textContent);
    if (val > 0) return val;
  }

  const wholes = Array.from(container.querySelectorAll('.a-price-whole'));
  for (const el of wholes) {
    const wholeDigits = (el.textContent ?? '').replace(/[^0-9]/g, '');
    const fracEl = el.parentElement?.querySelector('.a-price-fraction');
    const fracDigits = (fracEl?.textContent ?? '').replace(/[^0-9]/g, '');
    const val = parseInrPrice(fracDigits ? `${wholeDigits}.${fracDigits}` : wholeDigits);
    if (val > 0) return val;
  }

  return 0;
}

export function extractAmazonBuyBoxPrice(doc: Document | Element): number {
  const queryRoot = doc;

  // 1. Look specifically inside main buy-box containers first
  for (const selector of BUYBOX_CONTAINER_SELECTORS) {
    const container = queryRoot.querySelector(selector);
    if (!container) continue;
    const price = findFirstValidPriceInContainer(container);
    if (price > 0) return price;
  }

  // 2. Classic Amazon priceblock fallbacks
  const legacySelectors = [
    '#priceblock_ourprice',
    '#priceblock_dealprice',
    '#priceblock_saleprice',
    '.apexPriceToPay .a-offscreen',
  ];
  for (const sel of legacySelectors) {
    const el = queryRoot.querySelector(sel);
    const val = parseInrPrice(el?.textContent);
    if (val > 0) return val;
  }

  // 3. General page fallback (ignoring 0 / NaN / delivery badges)
  const centerCol = queryRoot.querySelector('#centerCol') ?? queryRoot;
  return findFirstValidPriceInContainer(centerCol);
}

export function extractAmazonCardPrice(card: Element): number {
  return findFirstValidPriceInContainer(card);
}

export function extractAmazonRatingFromRoot(root: ParentNode): {
  rating?: number;
  reviewCount?: number;
} {
  let rating: number | undefined;
  let reviewCount: number | undefined;

  const ratingEl =
    root.querySelector('#acrPopover .a-icon-alt') ??
    root.querySelector('[data-hook="rating-out-of-text"]') ??
    root.querySelector('.a-icon-star-small .a-icon-alt, .a-icon-star .a-icon-alt');

  const ratingText = ratingEl?.textContent ?? '';
  const rMatch = ratingText.match(/(\d+(?:\.\d+)?)\s+out\s+of\s+5/i);
  if (rMatch) {
    const val = parseFloat(rMatch[1]);
    if (Number.isFinite(val) && val > 0 && val <= 5) {
      rating = val;
    }
  }

  const countEl =
    root.querySelector('#acrCustomerReviewText') ??
    root.querySelector('[aria-label*="ratings"], [aria-label*="reviews"]') ??
    root.querySelector('.s-underline-text');

  const countText = countEl?.textContent ?? countEl?.getAttribute('aria-label') ?? '';
  const cDigits = countText.replace(/[^0-9]/g, '');
  if (cDigits) {
    const parsedCount = parseInt(cDigits, 10);
    if (Number.isFinite(parsedCount) && parsedCount > 0) {
      reviewCount = parsedCount;
    }
  }

  return { rating, reviewCount };
}

export function cleanAmazonBrand(rawBrand: string | null | undefined): string | undefined {
  if (!rawBrand) return undefined;
  const cleaned = rawBrand
    .replace(/^visit\s+the\s+/i, '')
    .replace(/\s+store$/i, '')
    .replace(/^brand:\s*/i, '')
    .trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

export function extractClaimsFromText(title: string, bullets: string[]): string[] {
  const combined = [title, ...bullets].join(' | ');
  const found = new Set<string>();
  for (const item of CLAIM_KEYWORDS) {
    if (item.pattern.test(combined)) {
      found.add(item.label);
    }
  }
  return Array.from(found);
}

export function buildAmazonCategoryQuery(
  productName: string,
  brand?: string,
  category?: string,
): string {
  let query = productName || '';

  if (brand && brand.trim().length >= 2) {
    const escaped = brand.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    query = query.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), ' ');
  }

  query = query
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/["'“”‘’|–—-]+/g, ' ');

  for (const pattern of BUZZWORD_PATTERNS) {
    query = query.replace(pattern, ' ');
  }

  const words = query
    .split(/\s+/)
    .map((w) => w.replace(/[^a-zA-Z0-9&]/g, '').trim())
    .filter((w) => w.length > 1);

  if (words.length >= 2) {
    return words.slice(0, 4).join(' ');
  }

  if (category && category.trim().length > 0 && category.toLowerCase() !== 'general') {
    return category.trim();
  }

  return words.join(' ') || productName.trim().split(/\s+/).slice(0, 3).join(' ');
}

export function extractIngredientsFromDocument(doc: Document): string {
  // 1. Scan #important-information blocks
  const importantInfo = doc.getElementById('important-information');
  if (importantInfo) {
    const blocks = Array.from(importantInfo.querySelectorAll('div, p, span'));
    for (const block of blocks) {
      const text = (block.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (/ingredients\s*:?/i.test(text) && text.length > 15 && text.length < 2000) {
        const cleaned = text.replace(/^.*?ingredients\s*:?\s*/i, '').trim();
        if (cleaned.length > 5) return cleaned;
      }
    }
    const fullImportant = (importantInfo.textContent ?? '').replace(/\s+/g, ' ').trim();
    const match = fullImportant.match(/ingredients\s*:?\s*([^.]{8,1200})/i);
    if (match && match[1]) {
      return match[1].trim();
    }
  }

  // 2. Scan technical details & detail bullets tables/lists
  const containerIds = ['productDetails_techSpec_section_1', 'detailBullets_feature_div'];
  for (const id of containerIds) {
    const container = doc.getElementById(id);
    if (!container) continue;

    const rows = Array.from(container.querySelectorAll('tr, li'));
    for (const row of rows) {
      const rowText = (row.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (/\b(?:ingredients|composition)\b/i.test(rowText)) {
        const cleaned = rowText
          .replace(/^.*?\b(?:ingredients|composition)\b\s*:?\s*/i, '')
          .trim();
        if (cleaned.length > 3) return cleaned;
      }
    }
  }

  // 3. Scan any heading/label matching /ingredients|composition/i
  const headings = Array.from(
    doc.querySelectorAll('h2, h3, h4, h5, th, dt, span, b, strong'),
  );
  for (const el of headings) {
    const label = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (label.length > 45) continue;
    if (!/\b(?:ingredients|composition)\b/i.test(label)) continue;

    const row = el.closest('tr');
    if (row) {
      const td = row.querySelector('td');
      const val = (td?.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (val.length > 3) return val;
    }

    const next = el.nextElementSibling;
    if (next) {
      const val = (next.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (val.length > 3 && val.length < 2000) return val;
    }

    const parentText = (el.parentElement?.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (parentText.length > label.length + 5 && parentText.length < 2000) {
      return parentText
        .replace(/^.*?\b(?:ingredients|composition)\b\s*:?\s*/i, '')
        .trim();
    }
  }

  return '';
}

export function parseAmazonSearchHtml(html: string): AmazonSearchCandidate[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const cards = Array.from(doc.querySelectorAll('.s-result-item[data-asin]'));
  const results: AmazonSearchCandidate[] = [];
  const seenAsins = new Set<string>();

  for (const card of cards) {
    const asin = card.getAttribute('data-asin')?.trim().toUpperCase() ?? '';
    if (!/^[A-Z0-9]{10}$/.test(asin) || seenAsins.has(asin)) continue;

    const titleEl =
      card.querySelector('h2 a span') ??
      card.querySelector('[data-cy="title-recipe"] h2 span') ??
      card.querySelector('h2 span') ??
      card.querySelector('h2');
    const title = (titleEl?.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!title) continue;

    const priceInr = extractAmazonCardPrice(card);
    if (priceInr <= 0) continue;

    const image_url = card.querySelector('img.s-image')?.getAttribute('src')?.trim() || '';
    const { rating, reviewCount } = extractAmazonRatingFromRoot(card);
    const productUrl = `https://www.amazon.in/dp/${asin}`;

    seenAsins.add(asin);
    results.push({
      asin,
      title,
      priceInr,
      url: productUrl,
      product_url: productUrl,
      image_url,
      rating,
      reviewCount,
    });
  }

  return results;
}

export function parseAmazonProductHtml(html: string): ParsedAmazonHtmlProduct {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const title = (doc.getElementById('productTitle')?.textContent ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  const brand = cleanAmazonBrand(doc.getElementById('bylineInfo')?.textContent);
  const priceInr = extractAmazonBuyBoxPrice(doc);
  const { rating, reviewCount } = extractAmazonRatingFromRoot(doc);
  const bullets = Array.from(doc.querySelectorAll('#feature-bullets li'))
    .map((li) => (li.textContent ?? '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const claims = extractClaimsFromText(title, bullets);
  const ingredients = extractIngredientsFromDocument(doc);
  const mainImgEl = doc.querySelector('#landingImage, #imgTagWrapperId img');
  const image_url =
    mainImgEl?.getAttribute('data-old-hires')?.trim() ||
    mainImgEl?.getAttribute('src')?.trim() ||
    undefined;

  return {
    title,
    brand,
    priceInr,
    claims,
    ingredients,
    image_url,
    rating,
    reviewCount,
  };
}
