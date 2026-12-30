'use client';

import { useMemo, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import type { Currency } from '@septer-m/shared';
import { formatMoney } from '@/lib/money';
import { useAdmin } from '@/lib/admin/store';
import { customerName } from '@/lib/admin/types';
import type { DayPoint } from '@/lib/admin/stats';
import { useAdminQuery } from '@/lib/admin/use-admin-query';
import { Card, Empty, ErrorBanner, Loading, PageHeader, Segmented, StatStrip, StatTile, StatusBadge, fmtDate, rowClass, td, th, useRowLink } from '@/components/admin/ui';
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
  const { orders, products } = useAdmin();
  const openRow = useRowLink();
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

  const imageOf = (slug: string) => products.find((p) => p.slug === slug)?.image;
  const thumb = (slug: string) => {
    const src = imageOf(slug);
    return <span className="relative h-9 w-9 shrink-0 overflow-hidden rounded-md bg-mist">{src && <Image src={src} alt="" fill sizes="36px" className="object-cover" />}</span>;
  };
  const link = 'text-xs font-medium text-muted hover:text-ink';

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle={`Last ${DAYS} days. Figures are shown per currency and never added together.`}
        action={
          <Segmented label="Currency" value={currency} onChange={setCurrency} options={[{ id: 'GBP', label: 'UK · £' }, { id: 'GHS', label: 'Ghana · GH₵' }]} />
        }
      />

      {error && <ErrorBanner onRetry={reload}>Couldn&apos;t load the dashboard figures: {error}</ErrorBanner>}

      <StatStrip>
        <StatTile label="Revenue" value={dash ?? money(revenue)} hint="Paid, processing, shipped and delivered" />
        <StatTile label="Orders" value={dash ?? String(count)} hint="Paid in the period" />
        <StatTile label="Average order" value={dash ?? money(aov)} />
        <StatTile label="To fulfil" value={dash ?? String(data?.toFulfil ?? 0)} hint={`${data?.awaitingPayment ?? 0} awaiting payment`} href="/admin/orders" />
      </StatStrip>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card title={`Daily revenue (${currency})`}>
          {points.length > 0 ? <RevenueChart points={points} currency={currency} /> : loading ? <Loading rows={5} /> : <Empty>No data.</Empty>}
        </Card>

        <Card title="Low stock" action={<Link href="/admin/products" className={link}>All products →</Link>}>
          {loading && !data ? (
            <Loading rows={3} />
          ) : lowStock.length === 0 ? (
            <Empty>Everything is well stocked.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {lowStock.map((p) => (
                <li key={p.slug}>
                  <Link href={`/admin/products/${p.slug}`} className="flex items-center gap-3 px-4 py-3 text-sm transition hover:bg-mist/60 sm:px-5">
                    {thumb(p.slug)}
                    <span className="min-w-0 flex-1">{p.name}</span>
                    <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${p.stock === 0 ? 'bg-red-100 text-red-900' : 'bg-amber-100 text-amber-900'}`}>
                      {p.stock === 0 ? 'Out of stock' : `${p.stock} left`}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card title="Recent orders" action={<Link href="/admin/orders" className={link}>View all →</Link>}>
          {orders.length === 0 ? (
            <Empty>No orders yet.</Empty>
          ) : (
            <div className="md:overflow-x-auto">
              <table role="table" className="stack w-full">
                <thead role="rowgroup"><tr role="row"><th role="columnheader" className={th}>Order</th><th role="columnheader" className={th}>Customer</th><th role="columnheader" className={th}>Status</th><th role="columnheader" className={`${th} text-right`}>Total</th></tr></thead>
                <tbody role="rowgroup">
                  {orders.slice(0, 6).map((o) => (
                    <tr role="row" key={o.number} className={rowClass} onClick={openRow(`/admin/orders/${o.number}`)}>
                      <td role="cell" className={td}><Link href={`/admin/orders/${o.number}`} className="font-medium hover:underline">{o.number}</Link><div className="text-xs text-muted">{fmtDate(o.createdAt)}</div></td>
                      <td role="cell" data-end="" className={td}>{customerName(o)}<div className="text-xs text-muted">{o.region === 'UK' ? 'UK' : 'Ghana'}</div></td>
                      <td role="cell" className={td}><StatusBadge status={o.status} /></td>
                      <td role="cell" data-end="" className={`${td} whitespace-nowrap text-right font-medium tabular-nums`}>{formatMoney(o.total, o.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title={`Top products (${currency})`}>
          {loading && !data ? (
            <Loading rows={3} />
          ) : best.length === 0 ? (
            <Empty>No sales yet.</Empty>
          ) : (
            <ol className="divide-y divide-line">
              {best.map((p) => (
                <li key={p.slug}>
                  <Link href={`/admin/products/${p.slug}`} className="flex items-center gap-3 px-4 py-3 text-sm transition hover:bg-mist/60 sm:px-5">
                    {thumb(p.slug)}
                    <span className="min-w-0 flex-1">{p.name}<span className="block text-xs text-muted">{p.units} sold</span></span>
                    <span className="tabular-nums">{money(p.revenue)}</span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </>
  );
}
