import type { CartItemInput } from '../types';
import { isExtensionContextValid, isRunningInsideChromeApi } from '../utils/chromeSafe';

export interface LocalStoreExtractionResult {
  items: CartItemInput[];
  mode: 'cart' | 'catalog' | 'empty';
}

const LOCAL_STORAGE_CART_KEYS = ['nutrishield_cart', 'ns_cart', 'cart', 'cartItems'];

export function isLocalStorePage(): boolean {
  const { hostname, port } = window.location;
  const isLocalHost = hostname === 'localhost' || hostname === '127.0.0.1';
  if (!isLocalHost) return false;

  if (port === '5173' || port === '8000') return true;
  return Boolean(
    document.getElementById('ns-cart-container') ||
      document.querySelector('[data-ns-product-card]'),
  );
}

function parseClaimsAttr(rawClaims: string | null): string[] {
  if (!rawClaims) return [];
  const trimmed = rawClaims.trim();
  if (!trimmed) return [];

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      return parsed
        .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
        .map((c) => c.trim());
    }
  } catch {
    // Fallback if claims attribute is comma-separated text
  }

  return trimmed
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function parseProductElement(el: Element, fallbackIdx: number): CartItemInput | null {
  const id = el.getAttribute('data-ns-id')?.trim() || `ns-item-${fallbackIdx}`;
  const name = el.getAttribute('data-ns-name')?.trim();
  if (!name) return null;

  const brand = el.getAttribute('data-ns-brand')?.trim() || undefined;
  const category = el.getAttribute('data-ns-category')?.trim() || 'General';
  const rawPrice = el.getAttribute('data-ns-price') ?? '0';
  const parsedPrice = parseFloat(rawPrice.replace(/[^0-9.]/g, ''));
  const price_inr = Number.isFinite(parsedPrice) ? parsedPrice : 0;

  const rawQty = el.getAttribute('data-ns-qty') ?? '1';
  const parsedQty = parseInt(rawQty, 10);
  const qty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1;

  const claims = parseClaimsAttr(el.getAttribute('data-ns-claims'));
  const ingredients = el.getAttribute('data-ns-ingredients')?.trim() || '';
  const image_url =
    el.getAttribute('data-ns-image')?.trim() ||
    el.querySelector('img')?.getAttribute('src')?.trim() ||
    undefined;
  const product_url = `${window.location.origin}/store#product-${encodeURIComponent(id)}`;

  return {
    id,
    name,
    brand,
    category,
    price_inr,
    qty,
    claims,
    ingredients,
    image_url,
    productUrl: product_url,
    product_url,
  };
}

function readLocalStorageCartFallback(): CartItemInput[] {
  try {
    for (const key of LOCAL_STORAGE_CART_KEYS) {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed: unknown = JSON.parse(raw);
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
          ? ((parsed as { items: unknown[] }).items)
          : null;

      if (!list || list.length === 0) continue;

      const items: CartItemInput[] = [];
      for (let i = 0; i < list.length; i += 1) {
        const entry = list[i];
        if (!entry || typeof entry !== 'object') continue;
        const obj = entry as Record<string, unknown>;
        const nested =
          obj.product && typeof obj.product === 'object'
            ? (obj.product as Record<string, unknown>)
            : obj;

        const name = String(nested.name ?? nested.title ?? '').trim();
        if (!name) continue;

        const id = String(nested.id ?? obj.id ?? `ls-item-${i}`);
        const price = Number(nested.price_inr ?? nested.price ?? obj.price ?? 0);
        const qty = Number(obj.qty ?? obj.quantity ?? nested.qty ?? 1);
        const rawClaims = nested.claims;
        const claims = Array.isArray(rawClaims)
          ? rawClaims.filter((c): c is string => typeof c === 'string')
          : typeof rawClaims === 'string'
            ? parseClaimsAttr(rawClaims)
            : [];
        const image_url =
          typeof nested.image_url === 'string'
            ? nested.image_url
            : typeof nested.image === 'string'
              ? nested.image
              : undefined;

        items.push({
          id,
          name,
          brand: typeof nested.brand === 'string' ? nested.brand : undefined,
          category: typeof nested.category === 'string' ? nested.category : 'General',
          price_inr: Number.isFinite(price) ? price : 0,
          qty: Number.isFinite(qty) && qty > 0 ? qty : 1,
          claims,
          ingredients: String(nested.ingredients ?? ''),
          image_url,
          product_url: `${window.location.origin}/store#product-${encodeURIComponent(id)}`,
        });
      }

      if (items.length > 0) {
        return items;
      }
    }
  } catch {
    // Ignore localStorage access or JSON parse errors
  }

  return [];
}

export function extractLocalStoreItems(): LocalStoreExtractionResult {
  const cartContainer = document.getElementById('ns-cart-container');
  if (cartContainer) {
    const cartRows = Array.from(cartContainer.querySelectorAll('[data-ns-cart-item]'));
    const cartItems = (Array.isArray(cartRows) ? cartRows : [])
      .map((el, idx) => parseProductElement(el, idx))
      .filter((item): item is CartItemInput => item !== null);

    if (cartItems.length > 0) {
      return { items: cartItems, mode: 'cart' };
    }
  }

  const lsCartItems = readLocalStorageCartFallback();
  if (lsCartItems.length > 0) {
    return { items: lsCartItems, mode: 'cart' };
  }

  const catalogCards = Array.from(document.querySelectorAll('[data-ns-product-card]'));
  const catalogItems = (Array.isArray(catalogCards) ? catalogCards : [])
    .map((el, idx) => parseProductElement(el, idx))
    .filter((item): item is CartItemInput => item !== null);

  if (catalogItems.length > 0) {
    return { items: catalogItems, mode: 'catalog' };
  }

  return { items: [], mode: 'empty' };
}

export function observeLocalStoreCart(
  onUpdate: (result: LocalStoreExtractionResult) => void,
): () => void {
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let cartObserver: MutationObserver | null = null;
  let bodyObserver: MutationObserver | null = null;
  let observedContainer: Element | null = null;

  const cleanupAll = () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    if (cartObserver) {
      cartObserver.disconnect();
      cartObserver = null;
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
      onUpdate(extractLocalStoreItems());
    }, 300);
  };

  const attachCartObserver = () => {
    if (isRunningInsideChromeApi() && !isExtensionContextValid()) {
      cleanupAll();
      return;
    }
    const container = document.getElementById('ns-cart-container');
    if (container === observedContainer) return;

    if (cartObserver) {
      cartObserver.disconnect();
      cartObserver = null;
    }

    observedContainer = container;
    if (container) {
      cartObserver = new MutationObserver(() => {
        scheduleEmit();
      });
      cartObserver.observe(container, {
        childList: true,
        subtree: true,
        attributes: true,
      });
    }
  };

  attachCartObserver();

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

      const currentContainer = document.getElementById('ns-cart-container');
      if (currentContainer !== observedContainer) {
        attachCartObserver();
        scheduleEmit();
      } else if (!currentContainer) {
        scheduleEmit();
      }
    });

    bodyObserver.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }

  return cleanupAll;
}
