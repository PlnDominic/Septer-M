'use client';

import { useMemo, useState } from 'react';
import type { Currency } from '@septer-m/shared';
import { formatMoney } from '@/lib/money';
import { useAdminQuery } from '@/lib/admin/use-admin-query';
import { Card, PageHeader, fmtDate, inputClass, td, th } from '@/components/admin/ui';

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
      {error && (
        <p role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          <span>Couldn&apos;t load customers: {error}</span>
          <button type="button" onClick={reload} className="underline">Try again</button>
        </p>
      )}
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or email" aria-label="Search customers" className={`${inputClass} mb-4 sm:max-w-xs`} />
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead><tr><th className={th}>Customer</th><th className={th}>Region</th><th className={`${th} text-right`}>Orders</th><th className={`${th} text-right`}>Spent</th><th className={th}>Last order</th></tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.email} className="border-t border-line">
                  <td className={td}>{c.name}<div className="text-xs text-muted">{c.email}</div></td>
                  <td className={td}>{c.region === 'UK' ? 'UK' : 'Ghana'}</td>
                  <td className={`${td} text-right`}>{c.orders}</td>
                  <td className={`${td} whitespace-nowrap text-right`}>{(Object.entries(c.spent) as [Currency, number][]).filter(([, n]) => n > 0).map(([cur, n]) => formatMoney(n, cur)).join(' · ') || '—'}</td>
                  <td className={`${td} whitespace-nowrap`}>{fmtDate(c.last)}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={5} className="px-5 py-10 text-center text-sm text-muted">No customers match.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
