import type { CartItemInput } from '../types';
import { extractClaimsFromText, parseInrPrice } from './amazonHtmlUtils';

interface JsonLdProduct {
  name?: string;
  brand?: string | { name?: string };
  category?: string;
  description?: string;
  offers?:
    | { price?: string | number; lowPrice?: string | number }
    | Array<{ price?: string | number; lowPrice?: string | number }>;
}

function findProductNode(node: unknown): JsonLdProduct | null {
  if (!node || typeof node !== 'object') return null;

  if (Array.isArray(node)) {
    for (const entry of node) {
      const found = findProductNode(entry);
      if (found) return found;
    }
    return null;
  }

  const obj = node as Record<string, unknown>;
  const typeVal = obj['@type'];
  const isProductType =
    typeVal === 'Product' ||
    (Array.isArray(typeVal) && typeVal.includes('Product'));

  if (isProductType) {
    return obj as JsonLdProduct;
  }

  if (Array.isArray(obj['@graph'])) {
    return findProductNode(obj['@graph']);
  }

  return null;
}

function extractJsonLdProduct(): JsonLdProduct | null {
  const scripts = Array.from(
    document.querySelectorAll('script[type="application/ld+json"]'),
  );
  for (const script of scripts) {
    const raw = script.textContent?.trim();
    if (!raw) continue;
    try {
      const parsed: unknown = JSON.parse(raw);
      const product = findProductNode(parsed);
      if (product) return product;
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }
  return null;
}

function extractUniversalIngredients(): string {
  const headingCandidates = Array.from(
    document.querySelectorAll(
      'h1, h2, h3, h4, h5, h6, th, dt, strong, b, summary, button, label, span',
    ),
  );

  for (const el of headingCandidates) {
    if (el.closest('#nutrishield-shadow-host')) continue;
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (text.length === 0 || text.length > 48) continue;
    if (!/\b(?:ingredients|composition|key\s+ingredients)\b/i.test(text)) continue;

    // Table row: <th>Ingredients</th><td>...</td>
    const tr = el.closest('tr');
    if (tr) {
      const td = tr.querySelector('td');
      const tdText = (td?.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (tdText.length > 4) return tdText;
    }

    // Definition list: <dt>Ingredients</dt><dd>...</dd>
    if (el.tagName === 'DT' && el.nextElementSibling?.tagName === 'DD') {
      const ddText = (el.nextElementSibling.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (ddText.length > 4) return ddText;
    }

    // Adjacent block
    const next = el.nextElementSibling;
    if (next && !next.closest('#nutrishield-shadow-host')) {
      const nextText = (next.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (nextText.length > 5 && nextText.length < 2500) {
        return nextText;
      }
    }

    // Parent container fallback
    const parentText = (el.parentElement?.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (parentText.length > text.length + 6 && parentText.length < 2500) {
      return parentText
        .replace(/^.*?\b(?:ingredients|composition|key\s+ingredients)\b\s*:?\s*/i, '')
        .trim();
    }
  }

  return '';
}

export function extractUniversalProduct(): CartItemInput | null {
  const jsonLd = extractJsonLdProduct();
  const h1Text = (document.querySelector('h1')?.textContent ?? '')
    .replace(/\s+/g, ' ')
    .trim();

  const name =
    (typeof jsonLd?.name === 'string' && jsonLd.name.trim()) ||
    h1Text ||
    document.title.split('|')[0].trim();

  const ingredients = extractUniversalIngredients();
  if (!name || (!jsonLd && !ingredients)) {
    return null;
  }

  const brand =
    typeof jsonLd?.brand === 'string'
      ? jsonLd.brand.trim()
      : jsonLd?.brand && typeof jsonLd.brand.name === 'string'
        ? jsonLd.brand.name.trim()
        : undefined;

  let priceInr = 0;
  if (jsonLd?.offers) {
    const offer = Array.isArray(jsonLd.offers) ? jsonLd.offers[0] : jsonLd.offers;
    const rawOfferPrice = offer?.price ?? offer?.lowPrice;
    if (typeof rawOfferPrice === 'number') {
      priceInr = rawOfferPrice;
    } else if (typeof rawOfferPrice === 'string') {
      priceInr = parseInrPrice(rawOfferPrice);
    }
  }

  if (priceInr <= 0) {
    const priceMatch = (document.body?.innerText ?? '').match(/₹\s*([\d,]+(?:\.\d+)?)/);
    if (priceMatch) {
      priceInr = parseInrPrice(priceMatch[1]);
    }
  }

  const claims = extractClaimsFromText(
    name,
    typeof jsonLd?.description === 'string' ? [jsonLd.description] : [],
  );

  return {
    id: `univ-${window.location.hostname}-${name.slice(0, 24).replace(/\W+/g, '-').toLowerCase()}`,
    name,
    brand,
    category: typeof jsonLd?.category === 'string' && jsonLd.category.trim() ? jsonLd.category.trim() : 'General',
    price_inr: priceInr,
    qty: 1,
    claims,
    ingredients,
    productUrl: window.location.href,
  };
}
