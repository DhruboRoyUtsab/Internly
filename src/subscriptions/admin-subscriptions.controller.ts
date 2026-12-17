import {
  Controller,
  Get,
  Post,
  Param,
  Query,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { SubscriptionsService } from './subscriptions.service.js';
import { QuerySubscriptionsDto } from './dto/query-subscriptions.dto.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import { CurrentUser, AuthenticatedUserPayload } from '../common/decorators/current-user.decorator.js';

@ApiTags('Admin - Subscriptions')
@ApiBearerAuth('JWT-auth')
@Controller('admin/subscriptions')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminSubscriptionsController {
  constructor(private readonly subscriptionsService: SubscriptionsService) {}

  // Raw query params were unvalidated: page=abc or an unknown status made
  // the database query fail with 500.
  @Get()
  async findAll(@Query() query: QuerySubscriptionsDto) {
    return await this.subscriptionsService.findAllAdmin({
      status: query.status,
      page: query.page ?? 1,
      limit: query.limit ?? 20,
    });
  }

  @Get(':id')
  async findOne(@Param('id', new ParseUUIDPipe()) id: string) {
    return await this.subscriptionsService.findOneAdmin(id);
  }

  @Post(':id/cancel')
  async forceCancel(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() admin: AuthenticatedUserPayload,
  ) {
    return await this.subscriptionsService.cancelAdmin(id, admin.id, admin.email);
  }
}
