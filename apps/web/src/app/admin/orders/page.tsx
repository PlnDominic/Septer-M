'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { formatMoney } from '@/lib/money';
import { useAdmin } from '@/lib/admin/store';
import { useAdminQuery } from '@/lib/admin/use-admin-query';
import { ORDER_STATUSES, STATUS_META, customerName, type AdminOrder, type OrderStatus } from '@/lib/admin/types';
import { Card, PageHeader, StatusBadge, btnGhost, fmtDate, inputClass, td, th } from '@/components/admin/ui';

const PAGE_SIZE = 25;

export default function OrdersPage() {
  const { ordersVersion } = useAdmin();
  const [status, setStatus] = useState<OrderStatus | 'all'>('all');
  const [region, setRegion] = useState<'all' | 'UK' | 'GH'>('all');
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(0);

  // Search as they type, but wait for a pause so we do not ask the server on every key.
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => setPage(0), [status, region, term]);

  const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(page * PAGE_SIZE) });
  if (status !== 'all') params.set('status', status);
  if (region !== 'all') params.set('region', region);
  if (term) params.set('q', term);
  const { data, error, loading, reload } = useAdminQuery<{ total: number; orders: AdminOrder[] }>(`/orders?${params}`, ordersVersion);
  const rows = data?.orders ?? [];
  const total = data?.total ?? 0;
  const lastPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);

  // Whole-shop totals per status, from the server.
  const { data: serverCounts } = useAdminQuery<Record<string, number>>('/orders/counts', ordersVersion);
  const counts: Record<string, number> = { ...(serverCounts ?? {}) };
  counts.all = Object.values(serverCounts ?? {}).reduce((n, v) => n + v, 0);

  const tab = (active: boolean) =>
    `whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm ${active ? 'bg-ink text-white' : 'border border-line bg-white hover:border-ink'}`;

  return (
    <>
      <PageHeader title="Orders" subtitle={serverCounts ? `${counts.all} orders` : 'Loading…'} />

      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filter by status">
        <button type="button" className={tab(status === 'all')} aria-pressed={status === 'all'} onClick={() => setStatus('all')}>All ({counts.all})</button>
        {ORDER_STATUSES.map((s) => (
          <button key={s} type="button" className={tab(status === s)} aria-pressed={status === s} onClick={() => setStatus(s)}>
            {STATUS_META[s].label} ({counts[s] ?? 0})
          </button>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap gap-3">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search order, name or email" aria-label="Search orders" className={`${inputClass} sm:max-w-xs`} />
        <select value={region} onChange={(e) => setRegion(e.target.value as typeof region)} aria-label="Region" className={`${inputClass} sm:w-44`}>
          <option value="all">All regions</option>
          <option value="UK">United Kingdom</option>
          <option value="GH">Ghana</option>
        </select>
      </div>

      {error && (
        <p role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          <span>Couldn&apos;t load orders: {error}</span>
          <button type="button" onClick={reload} className="underline">Try again</button>
        </p>
      )}
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead><tr><th className={th}>Order</th><th className={th}>Date</th><th className={th}>Customer</th><th className={th}>Payment</th><th className={th}>Status</th><th className={`${th} text-right`}>Total</th></tr></thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.number} className="border-t border-line hover:bg-mist/60">
                  <td className={td}><Link href={`/admin/orders/${o.number}`} className="font-medium hover:underline">{o.number}</Link></td>
                  <td className={`${td} whitespace-nowrap`}>{fmtDate(o.createdAt)}</td>
                  <td className={td}>{customerName(o)}<div className="text-xs text-muted">{o.email}</div></td>
                  <td className={td}>{o.payment.method === 'momo' ? 'Mobile Money' : 'Card'}<div className="text-xs text-muted">{o.region === 'UK' ? 'UK' : 'Ghana'}</div></td>
                  <td className={td}><StatusBadge status={o.status} /></td>
                  <td className={`${td} whitespace-nowrap text-right`}>{formatMoney(o.total, o.currency)}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={6} className="px-5 py-10 text-center text-sm text-muted">{loading ? 'Loading…' : 'No orders match.'}</td></tr>}
            </tbody>
          </table>
        </div>
        {total > PAGE_SIZE && (
          <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3 text-sm">
            <span className="text-muted">Showing {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} of {total}</span>
            <span className="flex gap-2">
              <button type="button" className={btnGhost} disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</button>
              <button type="button" className={btnGhost} disabled={page >= lastPage} onClick={() => setPage((p) => p + 1)}>Next</button>
            </span>
          </div>
        )}
      </Card>
    </>
  );
}
