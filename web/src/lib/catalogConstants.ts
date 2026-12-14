import type { StoreProduct } from './productScoring';

export interface CartEntry {
  product: StoreProduct;
  qty: number;
}

export const CART_STORAGE_KEY = 'nutrishield_cart';

export type MainCategoryKey = 'Packaged Food Items' | 'Cosmetics & Personal Care';

export const MAIN_CATEGORY_CONFIG: Array<{
  key: MainCategoryKey;
  subtitle: string;
  image: string;
}> = [
  {
    key: 'Packaged Food Items',
    subtitle: 'Cereals, snacks, biscuits, spreads, drinks & whey',
    image: '/images/f5.jpg',
  },
  {
    key: 'Cosmetics & Personal Care',
    subtitle: 'Shampoos, cleansers, moisturizers, sunscreens & body care',
    image: '/images/c1.jpg',
  },
];

export const SUBCATEGORY_CONFIG: Record<
  MainCategoryKey,
  Array<{ name: string; image: string }>
> = {
  'Packaged Food Items': [
    { name: 'Breakfast & Cereals', image: '/images/f5.jpg' },
    { name: 'Snacks & Namkeen', image: '/images/f4.jpg' },
    { name: 'Biscuits & Cookies', image: '/images/f10.jpg' },
    { name: 'Sauces, Spreads & Condiments', image: '/images/f9.jpg' },
    { name: 'Beverages & Health Drinks', image: '/images/p33.jpg' },
    { name: 'Protein & Nutrition', image: '/images/a3.jpg' },
  ],
  'Cosmetics & Personal Care': [
    { name: 'Shampoos & Hair Cleansers', image: '/images/c7.jpg' },
    { name: 'Face Wash & Cleansers', image: '/images/c1.jpg' },
    { name: 'Moisturizers & Lotions', image: '/images/c4.jpg' },
    { name: 'Sunscreens', image: '/images/c5.jpg' },
    { name: 'Soaps & Body Wash', image: '/images/c9.jpg' },
    { name: 'Lip Care & Deodorants', image: '/images/c10.jpg' },
  ],
};

export const MARKETPLACE_FILTERS = ['All Stores', 'Amazon India', 'Flipkart'] as const;

export const PLACEHOLDER_STEPS = [
  {
    text: 'Search for any product or paste any Amazon link',
    badge: 'amazon' as const,
  },
  {
    text: 'Search for any product or paste any Flipkart link',
    badge: 'flipkart' as const,
  },
  {
    text: 'Paste an ingredient list or INS code to audit',
    badge: 'none' as const,
  },
];

export function extractKeywordFromMarketplaceUrl(input: string): string {
  try {
    const parsed = new URL(input.trim());
    const q = parsed.searchParams.get('k') || parsed.searchParams.get('q');
    if (q && q.trim()) return q.trim();
    const parts = parsed.pathname
      .split('/')
      .filter((seg) => seg && !['dp', 'gp', 'product', 'p', 's'].includes(seg.toLowerCase()));
    if (parts.length > 0) {
      return parts[0].replace(/[-_+]/g, ' ').trim();
    }
  } catch {
    // Not a URL
  }
  return '';
}

export function isMarketplaceUrl(input: string): boolean {
  try {
    const parsed = new URL(input.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'amazon.in' ||
      host.endsWith('.amazon.in') ||
      host === 'amzn.in' ||
      host === 'flipkart.com' ||
      host.endsWith('.flipkart.com')
    );
  } catch {
    return false;
  }
}

export function readCartFromStorage(): CartEntry[] {
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is CartEntry =>
        Boolean(entry) &&
        typeof entry === 'object' &&
        Boolean((entry as CartEntry).product?.id) &&
        typeof (entry as CartEntry).qty === 'number',
    );
  } catch {
    return [];
  }
}

export function writeCartToStorage(cart: CartEntry[]): void {
  try {
    window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
  } catch {
    // Ignore restricted storage contexts
  }
}
