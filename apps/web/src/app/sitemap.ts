import type { MetadataRoute } from 'next';
import { getCatalogue } from '@/lib/catalogue';
import { SITE_URL } from '@/lib/site-url';

const PAGES = ['', '/shop', '/about', '/contact', '/shipping', '/returns', '/faq', '/privacy', '/terms'];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const products = await getCatalogue();
  return [
    ...PAGES.map((p) => ({ url: `${SITE_URL}${p}`, changeFrequency: 'weekly' as const, priority: p === '' ? 1 : 0.6 })),
    ...products.map((p) => ({ url: `${SITE_URL}/product/${p.slug}`, changeFrequency: 'weekly' as const, priority: 0.8 })),
  ];
}
