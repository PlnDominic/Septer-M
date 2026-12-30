'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { formatMoney } from '@/lib/money';
import { CATEGORIES } from '@/lib/products';
import { useAdmin } from '@/lib/admin/store';
import { LOW_STOCK } from '@/lib/admin/types';
import { Card, Empty, PageHeader, SearchInput, btnPrimary, rowClass, td, th, useRowLink } from '@/components/admin/ui';

/** Saves when you leave the box or press Enter, not on every keystroke (each save is a request to the shop). */
function StockInput({ id, value, low, onCommit }: { id: string; value: number; low: boolean; onCommit: (n: number) => Promise<string | null> }) {
  const [text, setText] = useState(String(value));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setText(String(value)), [value]);
  const commit = async () => {
    const n = Math.max(0, parseInt(text || '0', 10) || 0);
    if (n === value) return setText(String(value));
    const failed = await onCommit(n);
    setError(failed);
    if (failed) setText(String(value));
  };
  return (
    <>
      <input
        id={id}
        type="number"
        min="0"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        className={`h-9 w-20 rounded-lg border bg-white px-2 text-sm outline-none focus:border-ink ${low ? 'border-amber-500' : 'border-line'}`}
      />
      {error && <span role="alert" className="ml-2 text-xs text-red-700">{error}</span>}
    </>
  );
}

export default function ProductsPage() {
  const { products, saveProduct } = useAdmin();
  const openRow = useRowLink();
  const [q, setQ] = useState('');
  const term = q.trim().toLowerCase();
  const rows = products.filter((p) => !term || `${p.name} ${p.category}`.toLowerCase().includes(term));
  const label = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id;

  return (
    <>
      <PageHeader title="Products" subtitle={`${products.length} products`} action={<Link href="/admin/products/new" className={btnPrimary}>Add product</Link>} />
      <div className="mb-4"><SearchInput value={q} onChange={setQ} placeholder="Search products" label="Search products" /></div>

      <Card>
        {rows.length === 0 ? (
          <Empty>No products match.</Empty>
        ) : (
          <div className="md:overflow-x-auto">
            <table role="table" className="stack w-full">
              <thead role="rowgroup"><tr role="row"><th role="columnheader" className={th}>Product</th><th role="columnheader" className={th}>Status</th><th role="columnheader" className={th}>Stock</th><th role="columnheader" className={`${th} text-right`}>Price</th></tr></thead>
              <tbody role="rowgroup">
                {rows.map((p) => (
                  <tr role="row" key={p.slug} className={rowClass} onClick={openRow(`/admin/products/${p.slug}`)}>
                    <td role="cell" data-wide="" className={td}>
                      <Link href={`/admin/products/${p.slug}`} className="flex items-center gap-3">
                        <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-mist"><Image src={p.image} alt="" fill sizes="48px" className="object-cover" /></span>
                        <span><span className="block font-medium hover:underline">{p.name}</span><span className="text-xs text-muted">{label(p.category)} · {p.sizeMl} ml</span></span>
                      </Link>
                    </td>
                    <td role="cell" className={td}>
                      <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${p.status === 'active' ? 'border border-line' : 'bg-neutral-200 text-neutral-700'}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${p.status === 'active' ? 'bg-green-600' : 'bg-neutral-500'}`} aria-hidden />
                        {p.status === 'active' ? 'Active' : 'Draft'}
                      </span>
                    </td>
                    <td role="cell" data-wide="" data-label="Stock" data-no-row="" className={`${td} max-md:order-last`}>
                      <label className="sr-only" htmlFor={`stock-${p.slug}`}>Stock for {p.name}</label>
                      <StockInput id={`stock-${p.slug}`} value={p.stock} low={p.stock <= LOW_STOCK} onCommit={(n) => saveProduct({ ...p, stock: n }, p.slug)} />
                      {p.stock === 0 ? <span className="ml-2 text-xs font-medium text-red-700">Out of stock</span> : p.stock <= LOW_STOCK && <span className="ml-2 text-xs font-medium text-amber-800">Low</span>}
                    </td>
                    <td role="cell" data-end="" className={`${td} whitespace-nowrap text-right tabular-nums`}>{formatMoney(p.price.GBP, 'GBP')}<span className="text-muted"> · </span>{formatMoney(p.price.GHS, 'GHS')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
