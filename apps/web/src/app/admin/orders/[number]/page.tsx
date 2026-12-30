'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { MOMO_NETWORKS } from '@septer-m/shared';
import { formatMoney } from '@/lib/money';
import { useAdmin } from '@/lib/admin/store';
import { useAdminQuery } from '@/lib/admin/use-admin-query';
import { STATUS_META, customerName, type AdminOrder, type OrderStatus } from '@/lib/admin/types';
import { BackLink, Card, PageHeader, StatusBadge, btnGhost, btnPrimary, fmtDateTime, inputClass } from '@/components/admin/ui';

/** The single most likely next step for each status. */
const NEXT: Partial<Record<OrderStatus, { to: OrderStatus; label: string; note?: string }>> = {
  pending_payment: { to: 'paid', label: 'Mark as paid', note: 'Payment confirmed manually' },
  paid: { to: 'processing', label: 'Start processing' },
  processing: { to: 'shipped', label: 'Mark as shipped' },
  shipped: { to: 'delivered', label: 'Mark as delivered' },
};
const CAN_CANCEL: OrderStatus[] = ['pending_payment', 'paid', 'processing'];
const CAN_REFUND: OrderStatus[] = ['paid', 'processing', 'shipped', 'delivered'];

const STEPS: OrderStatus[] = ['pending_payment', 'paid', 'processing', 'shipped', 'delivered'];

/** How far along the order is. Display only; cancelled and refunded orders have no steps left. */
function Progress({ status }: { status: OrderStatus }) {
  const at = STEPS.indexOf(status);
  if (at < 0) return null;
  return (
    <ol aria-label="Order progress" className="mb-6 grid grid-cols-5 gap-1.5">
      {STEPS.map((s, i) => (
        <li key={s} aria-current={i === at ? 'step' : undefined}>
          <span className={`block h-1 rounded-full ${i <= at ? 'bg-ink' : 'bg-line'}`} aria-hidden />
          <span className={`mt-1.5 block text-xs ${i === at ? 'font-semibold' : 'text-muted max-sm:sr-only'} ${i === at && i > 2 ? 'max-sm:text-right' : ''}`}>
            <span className={i === at ? 'max-sm:whitespace-nowrap' : ''}>{STATUS_META[s].label}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function Address({ order }: { order: AdminOrder }) {
  const a = order.address;
  const lines =
    'postcode' in a
      ? [customerName(order), a.line1, a.line2, a.city, a.postcode.toUpperCase(), 'United Kingdom', a.phone]
      : [customerName(order), a.area, a.city, a.region, a.digitalAddress?.toUpperCase(), 'Ghana', a.phone];
  return <address className="text-sm not-italic leading-relaxed">{lines.filter(Boolean).map((l) => <span key={l} className="block">{l}</span>)}</address>;
}

export default function OrderDetail() {
  const { number } = useParams<{ number: string }>();
  const { setOrderStatus, refundOrder, ordersVersion } = useAdmin();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [refundNote, setRefundNote] = useState('');
  const [restock, setRestock] = useState<boolean | null>(null);
  const [already, setAlready] = useState(false);
  const [refundBusy, setRefundBusy] = useState(false);
  const [refundResult, setRefundResult] = useState<{ error: string | null; message?: string } | null>(null);
  const { data: order, error: loadError, loading } = useAdminQuery<AdminOrder>(`/orders/${encodeURIComponent(number)}`, ordersVersion);

  if (!order) {
    return (
      <>
        <PageHeader title={loading ? 'Loading order…' : loadError ? 'Order not found' : 'Order'} subtitle={!loading && loadError ? loadError : undefined} />
        <Link href="/admin/orders" className="underline">Back to orders</Link>
      </>
    );
  }

  const money = (n: number) => formatMoney(n, order.currency);
  const next = NEXT[order.status];
  const apply = async (to: OrderStatus, defaultNote?: string) => {
    setBusy(true);
    const failed = await setOrderStatus(order.number, to, note.trim() || defaultNote);
    setBusy(false);
    setActionError(failed);
    if (!failed) setNote('');
  };
  const provider = order.region === 'UK' ? 'Stripe' : 'Paystack';
  // Goods that have not shipped are still with us, so default to putting them back on the shelf.
  const restockValue = restock ?? ['paid', 'processing'].includes(order.status);
  const doRefund = async () => {
    const what = already
      ? `Record ${money(order.total)} as already refunded? No money will be moved.`
      : `Refund ${money(order.total)} to the customer through ${provider}? This cannot be undone.`;
    if (!confirm(what)) return;
    setRefundBusy(true);
    const out = await refundOrder(order.number, { restock: restockValue, note: refundNote.trim() || undefined, alreadyRefunded: already });
    setRefundBusy(false);
    setRefundResult(out);
    if (!out.error) {
      setRefundNote('');
      setAlready(false);
    }
  };
  const p = order.payment;
  const network = p.method === 'momo' ? MOMO_NETWORKS.find((n) => n.id === p.network)?.label : undefined;

  return (
    <>
      <BackLink href="/admin/orders">Orders</BackLink>
      <PageHeader
        title={`Order ${order.number}`}
        subtitle={`Placed ${fmtDateTime(order.createdAt)} · ${order.region === 'UK' ? 'United Kingdom' : 'Ghana'}`}
        action={<StatusBadge status={order.status} />}
      />

      <Progress status={order.status} />

      {/* Fulfilment comes first in the page so the next action is at the top on a phone. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[auto_1fr]">
        <Card title="Fulfilment" className="self-start lg:col-start-2 lg:row-start-1">
            <div className="space-y-3 p-5">
              {next || CAN_CANCEL.includes(order.status) ? (
                <>
                  <label className="block text-xs text-muted" htmlFor="note">
                    Note {order.status === 'processing' && '(e.g. tracking number)'}
                  </label>
                  <input id="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" className={inputClass} />
                  {actionError && <p role="alert" className="text-sm text-red-700">{actionError}</p>}
                  {next && <button type="button" disabled={busy} className={`${btnPrimary} w-full`} onClick={() => apply(next.to, next.note)}>{next.label}</button>}
                  <div className="flex gap-2">
                    {CAN_CANCEL.includes(order.status) && (
                      <button type="button" disabled={busy} className={`${btnGhost} flex-1`} onClick={() => confirm('Cancel this order?') && apply('cancelled')}>Cancel</button>
                    )}
                  </div>
                </>
              ) : (
                <p className="text-sm text-muted">No further actions for this order.</p>
              )}
            </div>
        </Card>

        <div className="space-y-6 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          <Card title="Items">
            <ul className="divide-y divide-line">
              {order.lines.map((l) => (
                <li key={l.slug} className="flex items-center justify-between gap-4 px-5 py-3 text-sm">
                  <span>{l.name}<span className="block text-xs text-muted">{money(l.unitPrice)} × {l.qty}</span></span>
                  <span>{money(l.unitPrice * l.qty)}</span>
                </li>
              ))}
            </ul>
            <dl className="space-y-1 border-t border-line px-5 py-4 text-sm">
              <div className="flex justify-between"><dt>Subtotal</dt><dd>{money(order.subtotal)}</dd></div>
              {!!order.discount && <div className="flex justify-between text-green-700"><dt>Discount{order.discountCode ? ` (${order.discountCode})` : ''}</dt><dd>−{money(order.discount)}</dd></div>}
              <div className="flex justify-between"><dt>{order.shipping.label}</dt><dd>{order.shipping.cost === 0 ? 'Free' : money(order.shipping.cost)}</dd></div>
              <div className="flex justify-between pt-2 text-base font-semibold"><dt>Total</dt><dd>{money(order.total)}</dd></div>
            </dl>
          </Card>

          <Card title="Timeline">
            <ol className="space-y-4 px-5 py-4">
              {[...order.history].reverse().map((h, i) => (
                <li key={`${h.status}-${h.at}`} className="flex gap-3 text-sm">
                  <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${i === 0 ? 'bg-brand' : 'bg-line'}`} aria-hidden />
                  <span>
                    <span className="font-medium">{STATUS_META[h.status].label}</span>
                    <span className="block text-xs text-muted">{fmtDateTime(h.at)}</span>
                    {h.note && <span className="mt-0.5 block text-muted">{h.note}</span>}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="space-y-6 lg:col-start-2 lg:row-start-2">
          {(CAN_REFUND.includes(order.status) || (order.status === 'cancelled' && order.payments?.some((x) => x.status === 'succeeded'))) && (
            <Card title="Refund">
              <div className="space-y-3 p-5 text-sm">
                <p className="text-muted">
                  Returns {money(order.total)} to the customer’s original payment method through {provider}. Full refunds only. This also cancels the order.
                </p>
                <label className="flex items-start gap-2">
                  <input type="checkbox" checked={restockValue} onChange={(e) => setRestock(e.target.checked)} className="mt-0.5" />
                  <span>Put the items back in stock{order.status === 'shipped' || order.status === 'delivered' ? ' (only if the parcel is coming back)' : ''}</span>
                </label>
                <label className="flex items-start gap-2">
                  <input type="checkbox" checked={already} onChange={(e) => setAlready(e.target.checked)} className="mt-0.5" />
                  <span>I already refunded this outside the system (e.g. in the {provider} dashboard). Only record it.</span>
                </label>
                <div>
                  <label className="block text-xs text-muted" htmlFor="refund-note">Reason (optional, kept in the timeline)</label>
                  <input id="refund-note" value={refundNote} onChange={(e) => setRefundNote(e.target.value)} maxLength={300} className={`${inputClass} mt-1`} />
                </div>
                {refundResult?.error && <p role="alert" className="text-red-700">{refundResult.error}</p>}
                <button type="button" disabled={refundBusy} className={`${btnGhost} w-full`} onClick={doRefund}>
                  {refundBusy ? 'Refunding…' : already ? 'Record refund' : `Refund ${money(order.total)}`}
                </button>
              </div>
            </Card>
          )}
          {refundResult && !refundResult.error && (
            <p role="status" className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-900">{refundResult.message}</p>
          )}

          <Card title="Customer">
            <div className="space-y-1 p-5 text-sm">
              <p className="font-medium">{customerName(order)}</p>
              <a href={`mailto:${order.email}`} className="text-muted underline">{order.email}</a>
            </div>
          </Card>
          <Card title="Delivery address"><div className="p-5"><Address order={order} /></div></Card>
          <Card title="Payment">
            <div className="space-y-1 p-5 text-sm">
              <p>{p.method === 'momo' ? `Mobile Money · ${network}` : order.region === 'UK' ? 'Card (Stripe)' : 'Card (Paystack)'}</p>
              {p.method === 'momo' && <p className="text-muted">{p.phone}</p>}
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
