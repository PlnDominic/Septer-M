import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '../common/http.service';
import { getEnv } from '../config/env';
import { PaymentInitError, RefundError, type PayableOrder, type ProviderRefund } from './payments.types';

/** Hosted Stripe Checkout (cards, plus Apple Pay and Google Pay when enabled in the Stripe dashboard). */
@Injectable()
export class StripeService {
  private readonly log = new Logger('Stripe');

  constructor(private readonly http: HttpService) {}

  async createCheckoutSession(order: PayableOrder, webUrl: string): Promise<{ id: string; url: string }> {
    const key = getEnv().STRIPE_SECRET_KEY;
    if (!key) throw new PaymentInitError('stripe');

    const q = new URLSearchParams({ order: order.number, token: order.token });
    const form = new URLSearchParams();
    form.set('mode', 'payment');
    form.set('client_reference_id', order.number);
    form.set('customer_email', order.email);
    form.set('metadata[order_number]', order.number);
    form.set('payment_intent_data[metadata][order_number]', order.number);
    form.set('line_items[0][quantity]', '1');
    form.set('line_items[0][price_data][currency]', order.currency.toLowerCase());
    form.set('line_items[0][price_data][unit_amount]', String(order.total));
    form.set('line_items[0][price_data][product_data][name]', `Septer-M order ${order.number}`);
    form.set('success_url', `${webUrl}/checkout/confirmation?${q}`);
    form.set('cancel_url', `${webUrl}/checkout?${new URLSearchParams({ payment: 'cancelled', order: order.number, token: order.token })}`);
    // Stripe needs at least 30 minutes; our unpaid orders are released after 30, so stay just above.
    // Derived from the same minute as the idempotency key, so a repeat within that minute sends identical parameters.
    const minute = Math.floor(Date.now() / 60_000);
    form.set('expires_at', String(minute * 60 + 32 * 60));

    const res = await this.http.fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': `${order.number}-${minute}`,
      },
      body: form.toString(),
    });
    if (!res.ok) {
      this.log.error(`Checkout session for ${order.number} refused (HTTP ${res.status})`);
      throw new PaymentInitError('stripe', res.status);
    }
    const json = (await res.json()) as { id?: string; url?: string };
    if (!json.id || !json.url) throw new PaymentInitError('stripe');
    return { id: json.id, url: json.url };
  }

  /** Where an earlier Checkout Session stands, or null when Stripe could not be asked. */
  async getSession(sessionId: string): Promise<{ status?: string; payment_status?: string; url?: string } | null> {
    const key = getEnv().STRIPE_SECRET_KEY;
    if (!key) return null;
    try {
      const res = await this.http.fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, { headers: { Authorization: `Bearer ${key}` } });
      return res.ok ? ((await res.json()) as { status?: string; payment_status?: string; url?: string }) : null;
    } catch {
      return null;
    }
  }

  /** Closes an open Checkout Session so it can no longer be paid. */
  async expireSession(sessionId: string): Promise<boolean> {
    const key = getEnv().STRIPE_SECRET_KEY;
    if (!key) return false;
    try {
      const res = await this.http.fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}/expire`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}` },
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  /** Refunds the whole payment behind a Checkout Session (we store the session id, Stripe refunds against its payment intent). */
  async refund(sessionId: string, orderNumber: string, refundId: string): Promise<ProviderRefund> {
    const key = getEnv().STRIPE_SECRET_KEY;
    if (!key) throw new RefundError('stripe', 'Stripe is not configured on the server.');
    const auth = { Authorization: `Bearer ${key}` };

    const sessionRes = await this.http
      .fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, { headers: auth })
      .catch(() => {
        throw new RefundError('stripe', 'Stripe could not be reached.');
      });
    const session = (await sessionRes.json().catch(() => ({}))) as { payment_intent?: string | null; error?: { message?: string } };
    if (!sessionRes.ok || !session.payment_intent) {
      this.log.error(`Could not find the payment for session ${sessionId} (HTTP ${sessionRes.status})`);
      throw new RefundError('stripe', session.error?.message ?? 'Stripe could not find the payment for this order.');
    }

    const form = new URLSearchParams({ payment_intent: session.payment_intent, reason: 'requested_by_customer', 'metadata[order_number]': orderNumber });
    const res = await this.http.fetch('https://api.stripe.com/v1/refunds', {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/x-www-form-urlencoded', 'Idempotency-Key': `septer-refund-${refundId}` },
      body: form.toString(),
    });
    const json = (await res.json().catch(() => ({}))) as { id?: string; status?: string; error?: { message?: string } };
    if (!res.ok || !json.id) {
      this.log.error(`Refund for ${orderNumber} refused (HTTP ${res.status}): ${json.error?.message ?? 'no message'}`);
      throw new RefundError('stripe', json.error?.message ?? 'Stripe refused the refund.', res.status);
    }
    if (json.status === 'failed' || json.status === 'canceled') throw new RefundError('stripe', `Stripe could not complete the refund (${json.status}).`);
    return { ref: json.id, status: json.status === 'succeeded' ? 'succeeded' : 'pending' };
  }
}
