import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { InternshipsService } from './internships.service.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { CreateInternshipDto } from './dtos/create.internship.dto.js';
import { UpdateInternshipDto } from './dtos/update.internship.dto.js';
import { InternshipListQueryDto } from './dtos/internship-list-query.dto.js';
import { Internship } from './entities/internship.entity.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';


@ApiTags('Internships')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN, UserRole.RECRUITER)
@Controller('internships')
export class InternshipsController {
  constructor(private readonly internshipsService: InternshipsService) {}

  @ApiOperation({
    summary: 'Every internship on the platform (admin)',
    description:
      'Paginated and filtered, with the applicant count of each and a summary of totals. ' +
      'Recruiters use GET /internships/mine.',
  })
  @Roles(UserRole.ADMIN)
  @Get()
  async getInternships(@Query() query: InternshipListQueryDto) {
    return this.internshipsService.listInternships(query);
  }

  // Declared before ':id', or "mine" would be read as an id.
  @ApiOperation({
    summary: 'The internships you posted (recruiter)',
    description:
      'Paginated and filtered, with the applicant count of each and a summary of your totals.',
  })
  @Roles(UserRole.RECRUITER)
  @Get('mine')
  async getMyInternships(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: InternshipListQueryDto,
  ) {
    return this.internshipsService.listInternships(query, user.id);
  }

  @ApiOperation({ summary: 'One internship, for its recruiter or an admin' })
  @Get(':id')
  async getInternship(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Internship> {
    return this.internshipsService.getInternship(user, id);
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
