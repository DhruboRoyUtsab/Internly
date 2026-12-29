import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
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
import { StudentVerificationService } from './student-verification.service.js';
import { CreateStudentVerificationDto } from './dto/create-student-verification.dto.js';
import { StudentVerifications } from './entity/student-verification.entity.js';
import { ReviewStudentVerificationDto } from './dto/review-student-verification.dto.js';
import { MAX_DOCUMENT_BYTES, contentDisposition, readDocument } from './document-file.js';
import type { UploadedDocument } from './document-file.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';

@ApiTags('Student Verifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('student-verification')
export class StudentVerificationController {
  constructor(
    private readonly studentVerificationService: StudentVerificationService,
  ) {}

  @ApiOperation({
    summary: 'Submit a verification request (ID document)',
    description:
      'Multipart form. PDF, JPG or PNG up to 5 MB. Students: for themselves (userId optional). Admins: userId required.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['document'],
      properties: {
        document: { type: 'string', format: 'binary' },
        userId: { type: 'string', format: 'uuid' },
      },
    },
  })
  @Roles(UserRole.STUDENT, UserRole.ADMIN)
  @UseInterceptors(
    FileInterceptor('document', {
      limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1 },
      defParamCharset: 'utf8',
    }),
  )
  @Post()
  createVerification(
    @CurrentUser() user: AuthenticatedUser,
    @Body() verification: CreateStudentVerificationDto,
    @UploadedFile() file?: UploadedDocument,
  ): Promise<StudentVerifications> {
    return this.studentVerificationService.createStudentVerification(
      user,
      verification,
      readDocument(file),
    );
  }

  @ApiOperation({ summary: 'My verification request' })
  @Roles(UserRole.STUDENT)
  @Get('me')
  getMyVerification(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<StudentVerifications> {
    return this.studentVerificationService.getVerificationByUser(user.id);
  }

  @ApiOperation({ summary: 'Get one verification request by id (owner or admin)' })
  @Roles(UserRole.STUDENT, UserRole.ADMIN)
  @Get(':id')
  getVerification(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<StudentVerifications> {
    return this.studentVerificationService.getStudentVerificationForViewer(user, id);
  }

  @ApiOperation({ summary: 'Open the uploaded document (owner or admin)' })
  @ApiProduces('application/pdf', 'image/jpeg', 'image/png')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'private, no-store')
  @Roles(UserRole.STUDENT, UserRole.ADMIN)
  @Get(':id/document')
  async getDocument(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<StreamableFile> {
    const file = await this.studentVerificationService.getDocument(user, id);
    return new StreamableFile(file.data, {
      type: file.mimeType,
      length: file.size,
      disposition: contentDisposition(file.fileName),
    });
  }

  @ApiOperation({ summary: 'Get the verification request of one user (owner or admin)' })
  @Roles(UserRole.STUDENT, UserRole.ADMIN)
  @Get('user/:userId')
  getVerificationByUser(
    @CurrentUser() user: AuthenticatedUser,
    @Param('userId', ParseUUIDPipe) userId: string,
  ): Promise<StudentVerifications> {
    return this.studentVerificationService.getVerificationByUserForViewer(user, userId);
  }

  @ApiOperation({ summary: 'List all verification requests, newest first (admin only)' })
  @Roles(UserRole.ADMIN)
  @Get()
  getAllVerification(): Promise<StudentVerifications[]> {
    return this.studentVerificationService.getAllStudentVerifications();
  }

  @ApiOperation({ summary: 'Admin review — approve or reject (sets reviewed_by/at)' })
  @Roles(UserRole.ADMIN)
  @Patch(':id/review')
  reviewVerification(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() review: ReviewStudentVerificationDto,
  ): Promise<StudentVerifications> {
    return this.studentVerificationService.reviewStudentVerification(
      id,
      review,
      user,
    );
  }

  @ApiOperation({ summary: 'Hard delete a verification request (admin only)' })
  @Roles(UserRole.ADMIN)
  @Delete(':id')
  deleteVerification(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<string> {
    return this.studentVerificationService.deleteStudentVerification(id, user);
  }

  @ApiOperation({ summary: 'Soft delete a verification request (admin only)' })
  @Roles(UserRole.ADMIN)
  @Delete('soft/:id')
  deleteVerificationSoft(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<string> {
    return this.studentVerificationService.deleteStudentVerificationSoft(id, user);
  }
}
