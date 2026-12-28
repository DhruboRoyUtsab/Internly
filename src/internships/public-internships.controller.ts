import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { InternshipsService } from './internships.service.js';
import { PublicInternshipQueryDto } from './dtos/public-internship-query.dto.js';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';

const ACCESS_NOTE =
  'Open to everyone; the bearer token is optional. Guests and free students get a preview ' +
  '(title, company, location, work mode, duration, deadline, short description). Students with an ' +
  'active Premium subscription, recruiters and admins also get the full description, stipend, ' +
  'openings, skills and recruiter details. A token that is sent but invalid or expired returns 401.';

@ApiTags('Public Internships')
@ApiBearerAuth()
@UseGuards(OptionalJwtAuthGuard)
@Controller('public/internships')
export class PublicInternshipsController {
  constructor(private readonly internshipsService: InternshipsService) {}

  @ApiOperation({
    summary: 'Browse open internships (full details for Premium)',
    description: `Lists ACTIVE internships whose deadline has not passed. ${ACCESS_NOTE}`,
  })
  @Get()
  listInternships(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: PublicInternshipQueryDto,
  ) {
    return this.internshipsService.getPublicInternships(user, query);
  }

  @ApiOperation({
    summary: 'View one internship (full details for Premium)',
    description: `Returns an ACTIVE internship. ${ACCESS_NOTE}`,
  })
  @Get(':id')
  getInternship(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.internshipsService.getPublicInternship(user, id);
  }
}
