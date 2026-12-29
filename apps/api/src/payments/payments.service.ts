import { Injectable, Logger } from '@nestjs/common';
import { getEnv } from '../config/env';
import { toHttpError } from '../common/db-errors';
import { OrderNotifier } from '../emails/order-notifier.service';
import { SupabaseService } from '../supabase/supabase.service';
import { PaymentInitError, type PayableOrder, type PaymentAction, type PaymentChoice } from './payments.types';
import { orderNumberFromReference, PaystackService } from './paystack.service';
import { StripeService } from './stripe.service';

const ORDER_NUMBER = /^SM-\d{3,12}$/;

const ALREADY_PAID = 'We’ve already received a payment for this order. This page will update in a moment.';
/** How long an unanswered Mobile Money prompt is treated as still live. */
const MOMO_PROMPT_MS = 5 * 60_000;

interface Attempt {
  provider: 'stripe' | 'paystack';
  method: 'card' | 'momo';
  reference: string;
  url: string | null;
  created_at: string;
}

export interface WebhookResult {
  received: true;
  ignored?: string;
  result?: Record<string, unknown>;
}

@Injectable()
export class PaymentsService {
  private readonly log = new Logger('Payments');

  constructor(
    private readonly supabase: SupabaseService,
    private readonly stripe: StripeService,
    private readonly paystack: PaystackService,
    private readonly notifier: OrderNotifier,
  ) {}

  /** Starts collecting payment for an order; says what the shopper has to do next. */
  async start(order: PayableOrder, choice: PaymentChoice): Promise<PaymentAction> {
    const env = getEnv();
    const web = env.WEB_URL;
    const uk = order.region === 'UK';
    if (!web || (uk ? !env.STRIPE_SECRET_KEY : !env.PAYSTACK_SECRET_KEY)) {
      return { action: 'none', reason: 'PAYMENTS_NOT_CONFIGURED' };
    }
    try {
      const earlier = await this.resume(order, choice);
      if (earlier) return earlier;
      if (uk) {
        const s = await this.stripe.createCheckoutSession(order, web);
        await this.record(order.number, { provider: 'stripe', method: 'card', reference: s.id, url: s.url });
        return { action: 'redirect', provider: 'stripe', url: s.url };
      }
      if (choice.method === 'card') {
        const p = await this.paystack.initializeCard(order, web);
        await this.record(order.number, { provider: 'paystack', method: 'card', reference: p.reference, url: p.url });
        return { action: 'redirect', provider: 'paystack', url: p.url };
      }
      const c = await this.paystack.chargeMobileMoney(order, choice.network, choice.phone);
      if (c.status !== 'failed') await this.record(order.number, { provider: 'paystack', method: 'momo', reference: c.reference, url: null });
      return this.momoAction(choice.network, c);
    } catch (e) {
      if (!(e instanceof PaymentInitError)) this.log.error(`Unexpected payment error for ${order.number}: ${(e as Error).message}`);
      return { action: 'error', message: 'We couldn’t start your payment. Nothing has been charged. Please try again.' };
    }
  }

  private async attempts(number: string): Promise<Attempt[]> {
    const res = await this.supabase.admin
      .from('payment_attempts')
      .select('provider, method, reference, url, created_at')
      .eq('order_number', number)
      .order('created_at', { ascending: false })
      .limit(5);
    // Missing table (migration not run yet) must not stop people paying.
    if (res.error) this.log.warn(`Could not read payment attempts: ${res.error.message}`);
    return (res.data as Attempt[] | null) ?? [];
  }

  private async record(number: string, a: Omit<Attempt, 'created_at'>): Promise<void> {
    const res = await this.supabase.admin.from('payment_attempts').insert({ order_number: number, ...a });
    if (res.error) this.log.warn(`Could not record the payment attempt for ${number}: ${res.error.message}`);
    // A new payment page lives for 32 minutes, so hold the stock at least that long.
    const until = new Date(Date.now() + 33 * 60_000).toISOString();
    await this.supabase.admin.from('orders').update({ expires_at: until }).eq('number', number).eq('status', 'pending_payment').lt('expires_at', until);
  }

  /** Reuses a payment that is still open instead of starting a second one the customer could also pay. */
  private async resume(order: PayableOrder, choice: PaymentChoice): Promise<PaymentAction | null> {
    for (const a of await this.attempts(order.number)) {
      if (a.provider === 'stripe') {
        const s = await this.stripe.getSession(a.reference);
        if (!s) return { action: 'error', message: 'We couldn’t check your earlier payment. Please try again in a moment.' };
        if (s.payment_status === 'paid') return { action: 'error', message: ALREADY_PAID };
        if (s.status === 'open' && s.url) return { action: 'redirect', provider: 'stripe', url: s.url };
        continue;
      }
      const status = await this.paystack.verify(a.reference);
      if (status === 'success') return { action: 'error', message: ALREADY_PAID };
      if (status === 'failed' || status === 'reversed') continue;
      if (a.method === 'card') {
        if (choice.method === 'card' && a.url) return { action: 'redirect', provider: 'paystack', url: a.url };
        continue;
      }
      const live = Date.now() - new Date(a.created_at).getTime() < MOMO_PROMPT_MS;
      if (live && status !== 'abandoned' && choice.method === 'momo') {
        return this.momoAction(choice.network, { status: status === 'send_otp' ? 'send_otp' : 'pay_offline', reference: a.reference, message: '' });
      }
    }
    return null;
  }

  /** Closes open card pages before an order is cancelled. False when money has already arrived or may still do so. */
  async closeOpenPayments(number: string): Promise<boolean> {
    for (const a of await this.attempts(number)) {
      if (a.provider === 'stripe') {
        const s = await this.stripe.getSession(a.reference);
        if (!s || s.payment_status === 'paid') return false;
        if (s.status === 'open' && !(await this.stripe.expireSession(a.reference))) return false;
      } else if ((await this.paystack.verify(a.reference)) === 'success') {
        return false;
      }
    }
    return true;
  }

  private momoAction(network: Extract<PaymentChoice, { method: 'momo' }>['network'], c: { status: string; reference: string; message: string }): PaymentAction {
    if (c.status === 'send_otp') {
      return { action: 'momo_otp', network, reference: c.reference, message: c.message || 'Enter the code sent to your phone to continue.' };
    }
    if (c.status === 'failed') return { action: 'error', message: 'Your Mobile Money payment was declined. Please check the number and try again.' };
    return { action: 'momo_prompt', network, reference: c.reference, message: c.message || 'Approve the payment on your phone with your PIN.' };
  }

  async submitMomoOtp(order: PayableOrder, network: Extract<PaymentChoice, { method: 'momo' }>['network'], reference: string, otp: string): Promise<PaymentAction> {
    if (orderNumberFromReference(reference) !== order.number) return { action: 'error', message: 'That payment does not belong to this order.' };
    try {
      return this.momoAction(network, await this.paystack.submitOtp(reference, otp));
    } catch {
      return { action: 'error', message: 'That code didn’t work. Please check it and try again.' };
    }
  }

  /* ---------- Webhooks (already signature-checked by the controller) ---------- */

  async handleStripeEvent(event: { type?: string; data?: { object?: Record<string, unknown> } }): Promise<WebhookResult> {
    const o = event.data?.object ?? {};
    if (event.type === 'refund.updated' || event.type === 'refund.failed') return this.handleStripeRefund(event.type, o);
    const paid =
      (event.type === 'checkout.session.completed' && o.payment_status === 'paid') || event.type === 'checkout.session.async_payment_succeeded';
    if (!paid) return { received: true, ignored: event.type ?? 'unknown' };
    const number = (o.client_reference_id as string | undefined) ?? ((o.metadata as Record<string, string> | undefined)?.order_number);
    return this.markPaid('stripe', number, String(o.id ?? ''), o.amount_total, String(o.currency ?? '').toUpperCase());
  }

  async handlePaystackEvent(event: { event?: string; data?: Record<string, unknown> }): Promise<WebhookResult> {
    const d = event.data ?? {};
    if (event.event?.startsWith('refund.')) return this.handlePaystackRefund(event.event, d);
    if (event.event !== 'charge.success' || d.status !== 'success') return { received: true, ignored: event.event ?? 'unknown' };
    const reference = String(d.reference ?? '');
    const number = ((d.metadata as Record<string, string> | undefined)?.order_number) ?? orderNumberFromReference(reference);
    return this.markPaid('paystack', number, String(d.id ?? reference), d.amount, String(d.currency ?? '').toUpperCase());
  }

  private async markPaid(provider: 'stripe' | 'paystack', number: string | undefined, ref: string, amount: unknown, currency: string): Promise<WebhookResult> {
    if (!number || !ORDER_NUMBER.test(number) || !ref || !Number.isInteger(amount) || (currency !== 'GBP' && currency !== 'GHS')) {
      this.log.warn(`${provider} event ignored: unusable order reference, amount or currency`);
      return { received: true, ignored: 'unusable' };
    }
    const res = await this.supabase.admin.rpc('mark_order_paid', {
      p_order_number: number, p_provider: provider, p_provider_ref: ref, p_amount: amount, p_currency: currency, p_raw: { provider, ref },
    });
    if (res.error) {
      // An order we have never heard of can never succeed on retry, so acknowledge it; anything else should be retried.
      if (res.error.message === 'ORDER_NOT_FOUND') {
        this.log.warn(`${provider} payment for unknown order ${number}`);
        return { received: true, ignored: 'unknown-order' };
      }
      throw toHttpError(res.error);
    }
    const result = res.data as { status?: string; duplicate?: boolean; mismatch?: boolean; review?: boolean };
    if (result.mismatch || result.review) this.log.warn(`${provider} payment for ${number} needs review: ${JSON.stringify(result)}`);
    // Awaited: a serverless function can be paused as soon as it has answered. The notifier never throws.
    if (result.status === 'paid' && !result.duplicate && !result.mismatch && !result.review) await this.notifier.confirmed(number);
    return { received: true, result };
  }

  private async handleStripeRefund(name: string, o: Record<string, unknown>): Promise<WebhookResult> {
    const outcome = o.status === 'succeeded' ? 'succeeded' : o.status === 'failed' ? 'failed' : undefined;
    const ref = typeof o.id === 'string' ? o.id : '';
    if (!outcome || !ref) return { received: true, ignored: name };
    const res = await this.supabase.admin.rpc('settle_refund', {
      p_provider: 'stripe', p_order_number: null, p_refund_ref: ref, p_outcome: outcome, p_detail: name,
    });
    if (res.error) throw toHttpError(res.error);
    return { received: true, result: res.data as Record<string, unknown> };
  }

  /**
   * Paystack refunds finish in the background; its refund.* events say how one ended. Paystack's field names for these
   * are not published where we can verify them, so the refund is looked up by every identifier it might carry
   * (the original transaction reference, which starts with our order number, and the refund id).
   */
  private async handlePaystackRefund(name: string, d: Record<string, unknown>): Promise<WebhookResult> {
    const outcome = ({ 'refund.processed': 'succeeded', 'refund.failed': 'failed', 'refund.needs-attention': 'attention' } as const)[name as 'refund.processed'];
    if (!outcome) return { received: true, ignored: name };

    const txRef = [d.transaction_reference, (d.transaction as Record<string, unknown> | undefined)?.reference, d.reference].find((v) => typeof v === 'string' && v) as string | undefined;
    const candidate = txRef ? orderNumberFromReference(txRef) : undefined;
    const number = candidate && ORDER_NUMBER.test(candidate) ? candidate : null;
    const refundRef = d.id !== undefined && d.id !== null && d.id !== '' ? String(d.id) : null;
    if (!number && !refundRef) {
      this.log.warn(`paystack ${name} ignored: it carried neither a transaction reference nor an id`);
      return { received: true, ignored: 'unusable' };
    }

    const res = await this.supabase.admin.rpc('settle_refund', {
      p_provider: 'paystack', p_order_number: number, p_refund_ref: refundRef, p_outcome: outcome, p_detail: typeof d.status === 'string' ? d.status : name,
    });
    if (res.error) throw toHttpError(res.error);
    const result = res.data as { ignored?: boolean; number?: string };
    if (result.ignored) {
      this.log.warn(`paystack ${name} matched no pending refund (order ${number ?? '?'}, refund ${refundRef ?? '?'}); check it in the Paystack dashboard`);
      return { received: true, ignored: 'no-pending-refund' };
    }
    if (outcome !== 'succeeded') this.log.error(`Paystack refund for ${result.number} ${outcome === 'failed' ? 'FAILED' : 'needs attention'}: the customer may not have been repaid`);
    return { received: true, result };
  }
}
