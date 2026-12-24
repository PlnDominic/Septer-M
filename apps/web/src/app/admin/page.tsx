'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import type { Currency } from '@septer-m/shared';
import { formatMoney } from '@/lib/money';
import { useAdmin } from '@/lib/admin/store';
import { customerName } from '@/lib/admin/types';
import type { DayPoint } from '@/lib/admin/stats';
import { useAdminQuery } from '@/lib/admin/use-admin-query';
import { Card, PageHeader, StatTile, StatusBadge, fmtDate, td, th } from '@/components/admin/ui';
import { RevenueChart } from '@/components/admin/revenue-chart';

const DAYS = 30;

interface DashboardData {
  revenue: number;
  orders: number;
  series: { date: string; revenue: number; orders: number }[];
  topProducts: { slug: string; name: string; units: number; revenue: number }[];
  toFulfil: number;
  awaitingPayment: number;
  lowStock: { slug: string; name: string; stock: number }[];
}

/** The server groups days in UTC ('YYYY-MM-DD'); build a local date with the same calendar day for labels. */
const toPoint = (p: DashboardData['series'][number]): DayPoint => {
  const [y, m, d] = p.date.slice(0, 10).split('-').map(Number);
  return { date: new Date(y, m - 1, d), revenue: p.revenue, orders: p.orders };
};

export default function Dashboard() {
  const { orders } = useAdmin();
  const [currency, setCurrency] = useState<Currency>('GBP');
  const { data, error, loading, reload } = useAdminQuery<DashboardData>(`/dashboard?currency=${currency}&days=${DAYS}`);

  const points = useMemo(() => (data ? data.series.map(toPoint) : []), [data]);
  const money = (n: number) => formatMoney(n, currency);
  const revenue = data?.revenue ?? 0;
  const count = data?.orders ?? 0;
  const aov = count ? Math.round(revenue / count) : 0;
  const lowStock = data?.lowStock ?? [];
  const best = data?.topProducts ?? [];
  const dash = loading && !data ? '…' : null;

  const tab = (c: Currency) =>
    `rounded-full px-4 py-1.5 text-sm ${currency === c ? 'bg-ink text-white' : 'border border-line bg-white hover:border-ink'}`;

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle={`Last ${DAYS} days. Figures are shown per currency and never added together.`}
        action={
          <div role="group" aria-label="Currency" className="flex gap-2">
            <button type="button" aria-pressed={currency === 'GBP'} onClick={() => setCurrency('GBP')} className={tab('GBP')}>UK · £</button>
            <button type="button" aria-pressed={currency === 'GHS'} onClick={() => setCurrency('GHS')} className={tab('GHS')}>Ghana · GH₵</button>
          </div>
        }
      />

      {error && (
        <p role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          <span>Couldn&apos;t load the dashboard figures: {error}</span>
          <button type="button" onClick={reload} className="underline">Try again</button>
        </p>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Revenue" value={dash ?? money(revenue)} hint="Paid, processing, shipped and delivered" />
        <StatTile label="Orders" value={dash ?? String(count)} hint="Paid in the period" />
        <StatTile label="Average order" value={dash ?? money(aov)} />
        <StatTile label="To fulfil" value={dash ?? String(data?.toFulfil ?? 0)} hint={`${data?.awaitingPayment ?? 0} awaiting payment`} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_340px]">
        <Card title={`Daily revenue (${currency})`}>
          {points.length > 0 ? <RevenueChart points={points} currency={currency} /> : <p className="p-5 text-sm text-muted">{loading ? 'Loading…' : 'No data.'}</p>}
        </Card>

        <Card title="Low stock" action={<Link href="/admin/products" className="text-xs underline">All products</Link>}>
          {lowStock.length === 0 ? (
            <p className="p-5 text-sm text-muted">Everything is well stocked.</p>
          ) : (
            <ul className="divide-y divide-line">
              {lowStock.map((p) => (
                <li key={p.slug} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                  <Link href={`/admin/products/${p.slug}`} className="hover:underline">{p.name}</Link>
                  <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${p.stock === 0 ? 'bg-red-100 text-red-900' : 'bg-amber-100 text-amber-900'}`}>
                    {p.stock === 0 ? 'Out of stock' : `${p.stock} left`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_340px]">
        <Card title="Recent orders" action={<Link href="/admin/orders" className="text-xs underline">View all</Link>}>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead><tr><th className={th}>Order</th><th className={th}>Customer</th><th className={th}>Status</th><th className={`${th} text-right`}>Total</th></tr></thead>
              <tbody>
                {orders.slice(0, 6).map((o) => (
                  <tr key={o.number} className="border-t border-line">
                    <td className={td}><Link href={`/admin/orders/${o.number}`} className="font-medium hover:underline">{o.number}</Link><div className="text-xs text-muted">{fmtDate(o.createdAt)}</div></td>
                    <td className={td}>{customerName(o)}<div className="text-xs text-muted">{o.region === 'UK' ? 'UK' : 'Ghana'}</div></td>
                    <td className={td}><StatusBadge status={o.status} /></td>
                    <td className={`${td} text-right`}>{formatMoney(o.total, o.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title={`Top products (${currency})`}>
          {best.length === 0 ? (
            <p className="p-5 text-sm text-muted">No sales yet.</p>
          ) : (
            <ol className="divide-y divide-line">
              {best.map((p, i) => (
                <li key={p.slug} className="flex items-center gap-3 px-5 py-3 text-sm">
                  <span className="w-4 text-muted">{i + 1}</span>
                  <span className="flex-1">{p.name}<span className="block text-xs text-muted">{p.units} sold</span></span>
                  <span>{money(p.revenue)}</span>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </>
  );
}
