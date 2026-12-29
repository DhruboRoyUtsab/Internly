import {
  Body,
  Controller,
  Delete,
  Get,
  ParseUUIDPipe,
  Post,
  Param,
  Patch,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { StudentProfileService } from './student-profile.service.js';
import { CreateStudentProfileDto } from './dto/create-student-profile.dto.js';
import { StudentProfiles } from './entity/student-profile.entity.js';
import { UpdateStudentProfileDto } from './dto/update-student-profile.dto.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';

@ApiTags('Student Profiles')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('student-profile')
export class StudentProfileController {
  constructor(private readonly studentProfileService: StudentProfileService) {}

  @ApiOperation({
    summary: 'Create or fill in a student profile',
    description: 'Students: own profile (userId optional). Admins: userId required.',
  })
  @Roles(UserRole.STUDENT, UserRole.ADMIN)
  @Post()
  createProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() profile: CreateStudentProfileDto,
  ): Promise<StudentProfiles> {
    return this.studentProfileService.createStudentProfile(user, profile);
  }

  @ApiOperation({ summary: 'My student profile' })
  @Roles(UserRole.STUDENT)
  @Get('me')
  getMyProfile(@CurrentUser() user: AuthenticatedUser): Promise<StudentProfiles> {
    return this.studentProfileService.getMyStudentProfile(user);
  }

  @ApiOperation({
    summary: 'Get one student profile by id',
    description: 'Owner, admin, or a recruiter the student applied to.',
  })
  @Get(':id')
  getProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<StudentProfiles> {
    return this.studentProfileService.getStudentProfileForViewer(user, id);
  }

  @ApiOperation({ summary: 'List all student profiles, newest first (admin only)' })
  @Roles(UserRole.ADMIN)
  @Get()
  getAllProfiles(): Promise<StudentProfiles[]> {
    return this.studentProfileService.getAllStudentProfiles();
  }

  @ApiOperation({ summary: 'Partially update a student profile (owner or admin)' })
  @Roles(UserRole.STUDENT, UserRole.ADMIN)
  @Patch(':id')
  updateProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateProfile: UpdateStudentProfileDto,
  ): Promise<StudentProfiles> {
    return this.studentProfileService.updateStudentProfile(user, id, updateProfile);
  }

  @ApiOperation({ summary: 'Replace a student profile (owner or admin)' })
  @Roles(UserRole.STUDENT, UserRole.ADMIN)
  @Put(':id')
  replaceProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() replaceProfile: UpdateStudentProfileDto,
  ): Promise<StudentProfiles> {
    return this.studentProfileService.replaceStudentProfile(user, id, replaceProfile);
  }

  @ApiOperation({ summary: 'Hard delete a student profile (admin only)' })
  @Roles(UserRole.ADMIN)
  @Delete(':id')
  deleteProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<string> {
    return this.studentProfileService.deleteStudentProfile(id, user);
  }

  @ApiOperation({ summary: 'Soft delete a student profile (admin only)' })
  @Roles(UserRole.ADMIN)
  @Delete('soft/:id')
  deleteProfileSoft(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<string> {
    return this.studentProfileService.deleteStudentProfileSoft(id, user);
  }
}
