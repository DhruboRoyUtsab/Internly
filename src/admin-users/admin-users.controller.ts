import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { AdminUsersService } from './admin-users.service.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';
import { Users } from '../users/entity/user.entity.js';
import { UpdateUserRoleDto } from '../users/dto/update-user-role.dto.js';
import {
  AdminListUserDto,
  PaginationMeta,
} from '../users/dto/admin-list-users.dto.js';

@ApiTags('Admin: Users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
@Controller('admin/users')
export class AdminUsersController {
  constructor(private readonly adminUsersService: AdminUsersService) {}

  @ApiOperation({ summary: 'List users with search, role/status filters and pagination' })
  @Get()
  listUsers(
    @Query() query: AdminListUserDto,
  ): Promise<{ items: Users[]; meta: PaginationMeta }> {
    return this.adminUsersService.listUsers(query);
  }

  @ApiOperation({ summary: 'Change a user role (admins cannot change their own)' })
  @Patch(':id/role')
  updateRole(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateUserRoleDto,
    @CurrentUser() admin: AuthenticatedUser,
  ): Promise<Users> {
    return this.adminUsersService.updateRole(id, body.role, admin);
  }

  @ApiOperation({ summary: 'Suspend a user (admins cannot suspend themselves)' })
  @Patch(':id/suspend')
  suspend(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() admin: AuthenticatedUser,
  ): Promise<Users> {
    return this.adminUsersService.setStatus(id, 'SUSPENDED', admin);
  }

  @ApiOperation({ summary: 'Reactivate a suspended user' })
  @Patch(':id/activate')
  activate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() admin: AuthenticatedUser,
  ): Promise<Users> {
    return this.adminUsersService.setStatus(id, 'ACTIVE', admin);
  }
}
