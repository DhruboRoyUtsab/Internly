import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { InternshipsService } from './internships.service.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { CreateInternshipDto } from './dtos/create.internship.dto.js';
import { UpdateInternshipDto } from './dtos/update.internship.dto.js';
import { Internship } from './entities/internship.entity.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';


@ApiTags('Internships')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN, UserRole.RECRUITER)
@Controller('internships')
export class InternshipsController {
  constructor(private readonly internshipsService: InternshipsService) {}

  @Get()
  async getInternships(): Promise<Internship[]> {
    return this.internshipsService.getInternships();
  }

  @Get(':id')
  async getInternship(@Param('id', ParseUUIDPipe) id: string): Promise<Internship> {
    return this.internshipsService.getInternship(id);
  }

  @Post()
  async createInternship(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateInternshipDto,
  ): Promise<Internship> {
    return this.internshipsService.createInternship(user.id, dto);
  }

  @Patch(':id')
  async updateInternship(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateInternshipDto,
  ): Promise<Internship | null> {
    return this.internshipsService.updateInternship(user, id, dto);
  }

  @Delete(':id')
  async deleteInternship(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.internshipsService.deleteInternship(user, id);
  }
  
}
