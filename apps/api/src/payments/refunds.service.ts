import { BadGatewayException, Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import type { RefundOrderInput } from '@septer-m/shared';
import { toHttpError } from '../common/db-errors';
import { OrderNotifier } from '../emails/order-notifier.service';
import { SupabaseService } from '../supabase/supabase.service';
import { RefundError, type ProviderRefund } from './payments.types';
import { PaystackService } from './paystack.service';
import { StripeService } from './stripe.service';

interface Begun {
  refundId: string;
  provider: 'stripe' | 'paystack' | 'manual';
  providerRef: string | null;
  amount: number;
  currency: string;
}

export interface RefundResult {
  number: string;
  status: 'refunded';
  provider: Begun['provider'];
  /** `pending` when the provider accepted it but the money has not reached the customer yet. */
  refundStatus: 'pending' | 'succeeded';
}

/**
 * Returns a paid order's money through the provider it was paid with, then marks the order refunded.
 * The claim (begin_refund) happens first and is atomic, so a double click can never ask the provider twice.
 */
@Injectable()
export class RefundsService {
  private readonly log = new Logger('Refunds');

  constructor(
    private readonly supabase: SupabaseService,
    private readonly stripe: StripeService,
    private readonly paystack: PaystackService,
    private readonly notifier: OrderNotifier,
  ) {}

  private async rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const res = await this.supabase.admin.rpc(fn, args);
    if (res.error) throw toHttpError(res.error);
    return res.data as T;
  }

  async refund(number: string, opts: RefundOrderInput, actorId: string): Promise<RefundResult> {
    const begun = await this.rpc<Begun>('begin_refund', {
      p_order_number: number, p_manual: opts.alreadyRefunded, p_restock: opts.restock, p_note: opts.note ?? null, p_actor: actorId,
    });

    let outcome: ProviderRefund;
    if (begun.provider === 'manual') {
      outcome = { ref: `manual-${begun.refundId}`, status: 'succeeded' };
    } else {
      try {
        outcome = await this.callProvider(begun, number);
      } catch (e) {
        const who = begun.provider === 'stripe' ? 'Stripe' : 'Paystack';
        // No answer, or a server error, does not mean no refund: keep the claim so the money can't be sent twice.
        if (!(e instanceof RefundError) || (e.status ?? 0) >= 500) {
          this.log.error(`Refund for ${number} has an unknown outcome: ${(e as Error).message}`);
          throw new BadGatewayException({
            code: 'REFUND_UNCONFIRMED',
            message: `${who} didn’t confirm the refund. Check your ${who} dashboard. If the money went back, wait 2 minutes and tick “already refunded”. If it didn’t, try again in 10 minutes.`,
          });
        }
        const reason = e.message;
        // Nothing was refunded, so release the claim and let the admin try again.
        await this.supabase.admin.rpc('fail_refund', { p_refund_id: begun.refundId, p_reason: reason });
        throw new BadGatewayException({ code: 'REFUND_FAILED', message: `${who} didn’t refund this order: ${reason} Nothing has changed, so you can try again.` });
      }
    }

    const done = await this.supabase.admin.rpc('complete_refund', { p_refund_id: begun.refundId, p_provider_ref: outcome.ref, p_status: outcome.status, p_raw: { provider: begun.provider } });
    if (done.error) {
      // The provider has the instruction but we could not record it: say so loudly and do NOT release the claim.
      this.log.error(`Refund ${begun.refundId} for ${number} was accepted by ${begun.provider} (${outcome.ref}) but could not be recorded: ${done.error.message}`);
      throw new InternalServerErrorException({
        code: 'REFUND_NOT_RECORDED',
        message: 'The refund was sent to the payment provider but could not be saved here. Do not refund again: check the order in a minute, then tick “already refunded” to record it.',
      });
    }
    const result = done.data as { duplicate?: boolean };
    if (!result.duplicate) await this.notifier.refunded(number);
    return { number, status: 'refunded', provider: begun.provider, refundStatus: outcome.status };
  }

  private callProvider(begun: Begun, number: string): Promise<ProviderRefund> {
    if (!begun.providerRef) throw new RefundError(begun.provider as 'stripe', 'The original payment reference is missing.');
    return begun.provider === 'stripe'
      ? this.stripe.refund(begun.providerRef, number, begun.refundId)
      : this.paystack.refund(begun.providerRef, number);
  }
}
