import {
  Controller,
  Post,
  Req,
  Headers,
  HttpCode,
  HttpStatus,
  BadRequestException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { PaymentsService } from './payments.service.js';

@ApiTags('Webhooks')
// Stripe sends bursts from a few addresses, and a refused event would be a lost payment.
@SkipThrottle({ api: true })
@Controller('webhooks/stripe')
export class WebhooksController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  async handleStripeWebhook(
    @Req() req: any,
    @Headers('stripe-signature') signature: string,
  ) {
    const rawBody = req.rawBody || req.body;

    if (!rawBody) {
      throw new BadRequestException('Missing raw body in webhook request.');
    }

    return await this.paymentsService.handleWebhook(rawBody, signature || '');
  }
}
