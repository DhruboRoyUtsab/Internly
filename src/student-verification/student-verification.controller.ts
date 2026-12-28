import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { StudentVerificationService } from './student-verification.service.js';
import { CreateStudentVerificationDto } from './dto/create-student-verification.dto.js';
import { StudentVerifications } from './entity/student-verification.entity.js';
import { ReviewStudentVerificationDto } from './dto/review-student-verification.dto.js';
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
    description: 'Students: for themselves (userId optional). Admins: userId required.',
  })
  @Roles(UserRole.STUDENT, UserRole.ADMIN)
  @Post()
  createVerification(
    @CurrentUser() user: AuthenticatedUser,
    @Body() verification: CreateStudentVerificationDto,
  ): Promise<StudentVerifications> {
    return this.studentVerificationService.createStudentVerification(
      user,
      verification,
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
      user.id,
    );
  }

  @ApiOperation({ summary: 'Hard delete a verification request (admin only)' })
  @Roles(UserRole.ADMIN)
  @Delete(':id')
  deleteVerification(@Param('id', ParseUUIDPipe) id: string): Promise<string> {
    return this.studentVerificationService.deleteStudentVerification(id);
  }

  @ApiOperation({ summary: 'Soft delete a verification request (admin only)' })
  @Roles(UserRole.ADMIN)
  @Delete('soft/:id')
  deleteVerificationSoft(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<string> {
    return this.studentVerificationService.deleteStudentVerificationSoft(id);
  }
}
