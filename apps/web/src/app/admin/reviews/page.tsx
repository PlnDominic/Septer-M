'use client';

import { useCallback, useEffect, useState } from 'react';
import { orderErrorMessage } from '@/lib/api';
import { useAdminApi } from '@/lib/admin/use-admin-api';
import { btnGhost, btnPrimary, Card, Empty, ErrorBanner, fmtDate, Loading, PageHeader, Segmented } from '@/components/admin/ui';

type Status = 'pending' | 'approved' | 'rejected';
interface Review { id: string; rating: number; title: string; body: string; name: string; status: Status; createdAt: string; productSlug?: string; productName?: string }

const TABS: { id: Status; label: string }[] = [
  { id: 'pending', label: 'To review' },
  { id: 'approved', label: 'Published' },
  { id: 'rejected', label: 'Rejected' },
];

export default function ReviewsPage() {
  const call = useAdminApi();
  const [tab, setTab] = useState<Status>('pending');
  const [rows, setRows] = useState<Review[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setRows(null);
    call<Review[]>(`/reviews?status=${tab}`).then(setRows).catch((e) => setError(orderErrorMessage(e)));
  }, [call, tab]);
  useEffect(() => {
    load();
  }, [load]);


  const moderate = async (id: string, status: Status) => {
    setError(null);
    try {
      await call(`/reviews/${id}/status`, { status });
      setRows((r) => r?.filter((x) => x.id !== id) ?? null);
    } catch (e) {
      setError(orderErrorMessage(e));
    }
  };

  return (
    <>
      <PageHeader title="Reviews" subtitle="Only customers whose order shipped can write one. Approved reviews appear on the product page." />
      <div className="mb-4">
        <Segmented label="Review status" value={tab} onChange={setTab} options={TABS} />
      </div>
      {error && <ErrorBanner>{error}</ErrorBanner>}
      <Card>
        {rows === null ? (
          <Loading rows={3} />
        ) : rows.length === 0 ? (
          <Empty>Nothing here.</Empty>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.id} className="space-y-2 p-4 text-sm sm:p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-brand" aria-label={`${r.rating} out of 5`}>{'★'.repeat(r.rating)}<span className="text-line">{'★'.repeat(5 - r.rating)}</span></span>
                  <strong>{r.title}</strong>
                  <span className="text-muted">on {r.productName} · {r.name} · {fmtDate(r.createdAt)}</span>
                </div>
                <p>{r.body}</p>
                <div className="flex gap-2">
                  {r.status !== 'approved' && <button type="button" className={`${btnPrimary} h-9`} onClick={() => void moderate(r.id, 'approved')}>Approve</button>}
                  {r.status !== 'rejected' && <button type="button" className={`${btnGhost} h-9`} onClick={() => void moderate(r.id, 'rejected')}>Reject</button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
