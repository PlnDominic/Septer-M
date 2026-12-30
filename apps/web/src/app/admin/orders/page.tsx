'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { formatMoney } from '@/lib/money';
import { useAdmin } from '@/lib/admin/store';
import { useAdminQuery } from '@/lib/admin/use-admin-query';
import { ORDER_STATUSES, STATUS_META, customerName, type AdminOrder, type OrderStatus } from '@/lib/admin/types';
import { Card, Empty, ErrorBanner, Loading, PageHeader, SearchInput, Segmented, StatusBadge, btnGhost, fmtDate, inputClass, rowClass, td, th, useRowLink } from '@/components/admin/ui';

const PAGE_SIZE = 25;

export default function OrdersPage() {
  const { ordersVersion } = useAdmin();
  const openRow = useRowLink();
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

  const tab = (id: OrderStatus | 'all', label: string) => ({
    id,
    label: <>{label} <span className="tabular-nums opacity-70">{counts[id] ?? 0}</span></>,
  });

  return (
    <>
      <PageHeader title="Orders" subtitle={serverCounts ? `${counts.all} orders` : 'Loading…'} />

      <div className="mb-3">
        <Segmented label="Filter by status" value={status} onChange={setStatus} options={[tab('all', 'All'), ...ORDER_STATUSES.map((s) => tab(s, STATUS_META[s].label))]} />
      </div>

      <div className="mb-4 flex flex-wrap gap-3">
        <SearchInput value={q} onChange={setQ} placeholder="Search order, name or email" label="Search orders" />
        <select value={region} onChange={(e) => setRegion(e.target.value as typeof region)} aria-label="Region" className={`${inputClass} sm:w-44`}>
          <option value="all">All regions</option>
          <option value="UK">United Kingdom</option>
          <option value="GH">Ghana</option>
        </select>
      </div>

      {error && <ErrorBanner onRetry={reload}>Couldn&apos;t load orders: {error}</ErrorBanner>}
      <Card>
        {rows.length === 0 ? (
          loading ? <Loading rows={6} /> : <Empty>No orders match.</Empty>
        ) : (
          <div className="md:overflow-x-auto">
            <table role="table" className="stack w-full">
              <thead role="rowgroup"><tr role="row"><th role="columnheader" className={th}>Order</th><th role="columnheader" className={th}>Date</th><th role="columnheader" className={th}>Customer</th><th role="columnheader" className={th}>Payment</th><th role="columnheader" className={th}>Status</th><th role="columnheader" className={`${th} text-right`}>Total</th></tr></thead>
              <tbody role="rowgroup">
                {rows.map((o) => (
                  <tr role="row" key={o.number} className={rowClass} onClick={openRow(`/admin/orders/${o.number}`)}>
                    <td role="cell" className={td}><Link href={`/admin/orders/${o.number}`} className="font-medium hover:underline">{o.number}</Link></td>
                    <td role="cell" data-end="" className={`${td} whitespace-nowrap max-md:text-xs max-md:text-muted`}>{fmtDate(o.createdAt)}</td>
                    <td role="cell" data-wide="" className={`${td} break-words`}>{customerName(o)}<div className="text-xs text-muted">{o.email}</div></td>
                    <td role="cell" data-wide="" className={`${td} max-md:text-xs max-md:text-muted`}>{o.payment.method === 'momo' ? 'Mobile Money' : 'Card'}<div className="text-xs text-muted max-md:inline max-md:before:content-['_·_']">{o.region === 'UK' ? 'UK' : 'Ghana'}</div></td>
                    <td role="cell" className={td}><StatusBadge status={o.status} /></td>
                    <td role="cell" data-end="" className={`${td} whitespace-nowrap text-right font-medium tabular-nums`}>{formatMoney(o.total, o.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {total > PAGE_SIZE && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm sm:px-5">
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
