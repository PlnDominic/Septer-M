import { Module } from '@nestjs/common';
import { PaymentsService } from './payments.service';
import { RefundsService } from './refunds.service';
import { PaystackService } from './paystack.service';
import { StripeService } from './stripe.service';
import { WebhooksController } from './webhooks.controller';

@Module({
  controllers: [WebhooksController],
  providers: [PaymentsService, RefundsService, StripeService, PaystackService],
  exports: [PaymentsService, RefundsService],
})
export class PaymentsModule {}
