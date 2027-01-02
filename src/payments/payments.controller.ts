import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  UseGuards,
  ParseUUIDPipe,
  NotFoundException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { PaymentsService } from './payments.service.js';
import { CreateCheckoutSessionDto } from './dto/create-checkout-session.dto.js';
import { DemoPayDto } from './dto/demo-pay.dto.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import { CurrentUser, AuthenticatedUserPayload } from '../common/decorators/current-user.decorator.js';

@ApiTags('Payments')
@ApiBearerAuth('JWT-auth')
@Controller('payments')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Roles(UserRole.STUDENT)
  @Post('demo-pay')
  @ApiOperation({
    summary: '1-Click Demo Payment ($4.99)',
    description:
      'Simulates a successful $4.99 payment for live demo/grading. Immediately activates Premium, populates the stripe_events idempotency table, and creates an audit log.',
  })
  async demoPay(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Body() dto: DemoPayDto,
  ) {
    return await this.paymentsService.processDemoPayment(user.id, dto);
  }

  @Roles(UserRole.STUDENT)
  @Post('checkout-session')
  async createCheckoutSession(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Body() dto: CreateCheckoutSessionDto,
  ) {
    return await this.paymentsService.createCheckoutSession(user.id, dto);
  }

  @Get('history')
  async getMyPaymentHistory(@CurrentUser() user: AuthenticatedUserPayload) {
    return await this.paymentsService.findUserPayments(user.id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'One of my payments (admins can view any)' })
  async getPaymentById(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const payment = await this.paymentsService.findOne(id);
    // Any signed-in user could read anyone's payment (and its user record).
    // Answer 404 rather than 403 so payment ids can't be probed.
    if (user.role !== 'ADMIN' && payment.userId !== user.id) {
      throw new NotFoundException(`Payment record with ID "${id}" was not found.`);
    }
    return payment;
  }
}
