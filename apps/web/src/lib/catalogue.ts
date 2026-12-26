import { PRODUCTS, type Product } from './products';

/**
 * The live catalogue, read from the shop's API on the server and refreshed every minute.
 * If the API cannot be reached, the last catalogue this server got is kept; failing that (e.g. a fresh start during an
 * outage) the bundled list in lib/products.ts is used so the site still renders. Prices are always re-checked by the
 * server when an order is placed.
 */
const BASE = (process.env.NEXT_PUBLIC_API_URL ?? '').replace(/\/+$/, '');

export const CATALOGUE_REVALIDATE_SECONDS = 60;

const isProduct = (p: unknown): p is Product =>
  !!p && typeof p === 'object' && typeof (p as Product).slug === 'string' && typeof (p as Product).name === 'string' && !!(p as Product).price;

/** Keeps only the fields the storefront uses (the API also sends live stock, which is read separately and fresher). */
const toProduct = (p: Product): Product => ({
  slug: p.slug, name: p.name, tagline: p.tagline, category: p.category, sizeMl: p.sizeMl, price: p.price, skinTypes: p.skinTypes ?? [],
  concerns: p.concerns ?? [], ingredients: p.ingredients ?? '', howToUse: p.howToUse ?? '', image: p.image, isNew: !!p.isNew, bestSeller: !!p.bestSeller,
  compareAt: p.compareAt, rating: p.rating ?? { value: 0, count: 0 },
});

/** The last catalogue this server instance got from the API, kept so a short outage does not swap in older prices. */
let lastGood: Product[] | undefined;

export async function getCatalogue(): Promise<Product[]> {
  if (!BASE) return PRODUCTS;
  try {
    const res = await fetch(`${BASE}/v1/products`, { next: { revalidate: CATALOGUE_REVALIDATE_SECONDS }, signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const list: unknown = await res.json();
    if (!Array.isArray(list) || !list.every(isProduct)) throw new Error('unexpected response');
    lastGood = list.map(toProduct);
    return lastGood;
  } catch (e) {
    console.error(`[catalogue] API unavailable (${e instanceof Error ? e.message : e}); using ${lastGood ? 'the last good catalogue' : 'the bundled list'}`);
    return lastGood ?? PRODUCTS;
  }
}

export async function getCatalogueProduct(slug: string): Promise<Product | undefined> {
  return (await getCatalogue()).find((p) => p.slug === slug);
}
