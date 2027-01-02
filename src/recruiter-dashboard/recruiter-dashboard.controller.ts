import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';
import { RecruiterDashboardService } from './recruiter-dashboard.service.js';

@ApiTags('Recruiters')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.RECRUITER)
@Controller('recruiters/dashboard')
export class RecruiterDashboardController {
  constructor(private readonly dashboard: RecruiterDashboardService) {}

  @ApiOperation({ summary: 'Totals and application charts for your own internships' })
  @Get()
  async getDashboard(@CurrentUser() user: AuthenticatedUser) {
    return this.dashboard.getDashboard(user.id);
  }
}
