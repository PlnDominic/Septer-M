'use client';

import { useMemo, useState } from 'react';
import type { Currency } from '@septer-m/shared';
import { formatMoney } from '@/lib/money';
import { useAdminQuery } from '@/lib/admin/use-admin-query';
import { Card, Empty, ErrorBanner, Loading, PageHeader, SearchInput, fmtDate, td, th } from '@/components/admin/ui';

interface Customer {
  email: string;
  name: string;
  region: 'UK' | 'GH';
  orders: number;
  /** Paid revenue per currency, from the server. */
  spent: Partial<Record<Currency, number>>;
  last: string;
}

export default function CustomersPage() {
  const { data, error, loading, reload } = useAdminQuery<Customer[]>('/customers');
  const [q, setQ] = useState('');
  const customers = useMemo(() => data ?? [], [data]);

  const term = q.trim().toLowerCase();
  const rows = customers.filter((c) => !term || `${c.name} ${c.email}`.toLowerCase().includes(term));

  return (
    <>
      <PageHeader title="Customers" subtitle={loading && !data ? 'Loading…' : `${customers.length} customers, built from order history`} />
      {error && <ErrorBanner onRetry={reload}>Couldn&apos;t load customers: {error}</ErrorBanner>}
      <div className="mb-4"><SearchInput value={q} onChange={setQ} placeholder="Search name or email" label="Search customers" /></div>
      <Card>
        {rows.length === 0 ? (
          loading && !data ? <Loading rows={5} /> : <Empty>No customers match.</Empty>
        ) : (
          <div className="md:overflow-x-auto">
            <table role="table" className="stack w-full">
              <thead role="rowgroup"><tr role="row"><th role="columnheader" className={th}>Customer</th><th role="columnheader" className={th}>Region</th><th role="columnheader" className={`${th} text-right`}>Orders</th><th role="columnheader" className={`${th} text-right`}>Spent</th><th role="columnheader" className={th}>Last order</th></tr></thead>
              <tbody role="rowgroup">
                {rows.map((c) => (
                  <tr role="row" key={c.email} className="border-t border-line">
                    <td role="cell" data-wide="" className={`${td} break-words`}>{c.name}<div className="text-xs text-muted">{c.email}</div></td>
                    <td role="cell" data-label="Region" className={td}>{c.region === 'UK' ? 'UK' : 'Ghana'}</td>
                    <td role="cell" data-end="" data-label="Orders" className={`${td} text-right tabular-nums`}>{c.orders}</td>
                    <td role="cell" data-label="Spent" className={`${td} text-right tabular-nums md:whitespace-nowrap`}>{(Object.entries(c.spent) as [Currency, number][]).filter(([, n]) => n > 0).map(([cur, n]) => formatMoney(n, cur)).join(' · ') || '—'}</td>
                    <td role="cell" data-end="" data-label="Last order" className={`${td} whitespace-nowrap`}>{fmtDate(c.last)}</td>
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
