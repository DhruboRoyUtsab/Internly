import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../common/decorators/roles.decorator.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { AdminDashboardService } from './admin-dashboard.service.js';
import type { CurrencyRevenue, MonthlySignUps } from './admin-dashboard.service.js';

// One route per chart, so a chart that fails does not take the others with it.
@ApiTags('Admin: Dashboard')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('admin/dashboard')
export class AdminDashboardController {
  constructor(private readonly dashboard: AdminDashboardService) {}

  @ApiOperation({ summary: 'New accounts per month, last 6 months' })
  @Get('sign-ups')
  signUps(): Promise<MonthlySignUps[]> {
    return this.dashboard.signUpsPerMonth();
  }

  @ApiOperation({ summary: 'Payments minus refunds per month, last 6 months' })
  @Get('revenue')
  revenue(): Promise<CurrencyRevenue[]> {
    return this.dashboard.revenuePerMonth();
  }
}
