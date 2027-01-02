import {
  Controller,
  Get,
  Header,
  Post,
  Patch,
  Param,
  ParseUUIDPipe,
  Body,
  Query,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';

import { ApplicationInsightsService } from './application-insights.service.js';
import { ApplicationsService } from './applications.service.js';
import { CreateApplicationDto } from './dto/create-application.dto.js';
import { UpdateApplicationStatusDto } from './dto/update-application-status.dto.js';
import { ApplicationQueryDto } from './dto/application-query.dto.js';
import { readResume } from './resume-file.js';
import {
  MAX_DOCUMENT_BYTES,
  contentDisposition,
} from '../student-verification/document-file.js';
import type { UploadedDocument } from '../student-verification/document-file.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';

@ApiTags('Applications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class ApplicationsController {
  constructor(
    private readonly applicationsService: ApplicationsService,
    private readonly insights: ApplicationInsightsService,
  ) {}

  @ApiOperation({
    summary: 'Apply to an internship (transaction)',
    description:
      'Multipart form with an optional resume (PDF up to 5 MB). Without a resume, JSON works too.',
  })
  @ApiConsumes('multipart/form-data', 'application/json')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['coverLetterText'],
      properties: {
        coverLetterText: { type: 'string' },
        resume: { type: 'string', format: 'binary' },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor('resume', {
      limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1 },
      defParamCharset: 'utf8',
    }),
  )
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.STUDENT)
  @Post('internships/:internshipId/applications')
  submit(
    @CurrentUser() user: AuthenticatedUser,
    @Param('internshipId', ParseUUIDPipe) internshipId: string,
    @Body() dto: CreateApplicationDto,
    @UploadedFile() file?: UploadedDocument,
  ) {
    return this.applicationsService.submitApplication(
      user,
      internshipId,
      dto,
      readResume(file),
    );
  }

  @ApiOperation({ summary: 'List my applications' })
  @Get('applications/me')
  findMyApplications(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ApplicationQueryDto,
  ) {
    return this.applicationsService.findStudentApplications(user, query);
  }

  @ApiOperation({ summary: 'How far my applications got' })
  @UseGuards(RolesGuard)
  @Roles(UserRole.STUDENT)
  @Get('applications/me/progress')
  getMyProgress(@CurrentUser() user: AuthenticatedUser) {
    return this.insights.progress(user.id);
  }

  @ApiOperation({
    summary: 'How often and how fast the recruiter of an internship replies',
  })
  @Get('internships/:internshipId/reply-stats')
  getReplyStats(@Param('internshipId', ParseUUIDPipe) internshipId: string) {
    return this.insights.replyStats(internshipId);
  }

  @ApiOperation({ summary: 'Application detail' })
  @Get('applications/:id')
  findApplication(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.applicationsService.findApplicationDetail(user, id);
  }

  @ApiOperation({
    summary: 'Open the resume (the student, the owning recruiter or an admin)',
  })
  @ApiProduces('application/pdf')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'private, no-store')
  @Get('applications/:id/resume')
  async getResume(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<StreamableFile> {
    const file = await this.applicationsService.getResume(user, id);
    return new StreamableFile(file.data, {
      type: file.mimeType,
      length: file.size,
      disposition: contentDisposition(file.fileName),
    });
  }

  @ApiOperation({ summary: 'Application status history' })
  @Get('applications/:id/history')
  findApplicationHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.applicationsService.findApplicationHistory(user, id);
  }

  @ApiOperation({ summary: 'List applicants for an internship' })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.RECRUITER, UserRole.ADMIN)
  @Get('internships/:internshipId/applications')
  findApplicants(
    @CurrentUser() user: AuthenticatedUser,
    @Param('internshipId', ParseUUIDPipe) internshipId: string,
    @Query() query: ApplicationQueryDto,
  ) {
    return this.applicationsService.findInternshipApplications(
      user,
      internshipId,
      query,
    );
  }

  @ApiOperation({
    summary: 'Change application status',
    description:
      'A rejection needs a `reason`. The reason OTHER also needs a `note`.',
  })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.RECRUITER)
  @Patch('applications/:id/status')
  updateStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateApplicationStatusDto,
  ) {
    return this.applicationsService.updateStatus(user, id, dto);
  }
}
