import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RecruitersService } from './recruiters.service.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import { RecruiterProfileDto } from './dtos/recruiter.profile.dto.js';
import { RecruiterProfileEntities } from './entities/recruiter.profile.entities.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';

@ApiTags('Recruiters')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.RECRUITER, UserRole.ADMIN)
@Controller('recruiters/profile')
export class RecruitersController {
  constructor(private readonly recruitersService: RecruitersService) {}

  private assertOwnerOrAdmin(user: AuthenticatedUser, userId: string): void {
    if (user.role !== UserRole.ADMIN && user.id !== userId) {
      throw new ForbiddenException('You can only access your own recruiter profile');
    }
  }

  @ApiOperation({ summary: 'Get a recruiter profile by the recruiter user id (own profile, or admin)' })
  @Get(':id')
  async getRecruiterProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<RecruiterProfileEntities> {
    this.assertOwnerOrAdmin(user, id);
    const profile = await this.recruitersService.getRecruiterProfile(id);
    if (!profile) {
      throw new NotFoundException('Recruiter profile not found');
    }
    return profile;
  }

  @ApiOperation({ summary: 'Update a recruiter profile by the recruiter user id (own profile, or admin)' })
  @Patch(':id')
  async updateRecruiterProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecruiterProfileDto,
  ): Promise<RecruiterProfileEntities | null> {
    this.assertOwnerOrAdmin(user, id);
    return await this.recruitersService.updateRecruiterProfile(id, dto);
  }
}
