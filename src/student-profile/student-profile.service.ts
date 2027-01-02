import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { StudentProfiles } from './entity/student-profile.entity.js';
import { Repository } from 'typeorm';
import { Users } from '../users/entity/user.entity.js';
import { CreateStudentProfileDto } from './dto/create-student-profile.dto.js';
import { UpdateStudentProfileDto } from './dto/update-student-profile.dto.js';
import { Application } from '../applications/entities/application.entity.js';
import { Internship } from '../internships/entities/internship.entity.js';
import { actorOf } from '../audit-logs/actor.js';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';

/** What a hidden profile looks like once the student starts over. */
const BLANK_PROFILE = {
  institution: null,
  degreeProgram: null,
  department: null,
  studyYear: null,
  graduationYear: null,
  skills: null,
  interests: null,
  portfolioUrl: null,
  deleteAt: null,
};

@Injectable()
export class StudentProfileService {
  constructor(
    @InjectRepository(StudentProfiles)
    private readonly profileRepo: Repository<StudentProfiles>,
    @InjectRepository(Users) private readonly userRepo: Repository<Users>,
    @InjectRepository(Application)
    private readonly applicationRepo: Repository<Application>,
    private readonly auditLogs: AuditLogsService,
  ) {}

  /**
   * Students act on their own profile (userId may be omitted). Admins must
   * name the student. Anyone else naming another user is refused.
   */
  private resolveTargetUserId(viewer: AuthenticatedUser, userId?: string): string {
    if (viewer.role === UserRole.ADMIN) {
      if (!userId) {
        throw new BadRequestException('userId is required when an admin creates a profile');
      }
      return userId;
    }
    if (userId && userId !== viewer.id) {
      throw new ForbiddenException('You can only manage your own student profile');
    }
    return viewer.id;
  }

  private async assertCanView(viewer: AuthenticatedUser, profile: StudentProfiles): Promise<void> {
    if (viewer.role === UserRole.ADMIN || profile.userId === viewer.id) {
      return;
    }
    if (viewer.role === UserRole.RECRUITER) {
      // Recruiters may see applicants to their own internships only.
      const applied = await this.applicationRepo
        .createQueryBuilder('a')
        .innerJoin(Internship, 'i', 'i.id = a.internshipId')
        .innerJoin('i.recruiter', 'r')
        .where('a.studentProfileId = :profileId', { profileId: profile.id })
        .andWhere('r.userId = :userId', { userId: viewer.id })
        .getCount();
      if (applied > 0) {
        return;
      }
    }
    throw new ForbiddenException('You can only view your own student profile');
  }

  private assertCanEdit(viewer: AuthenticatedUser, profile: StudentProfiles): void {
    if (viewer.role !== UserRole.ADMIN && profile.userId !== viewer.id) {
      throw new ForbiddenException('You can only update your own student profile');
    }
  }

  async createStudentProfile(
    viewer: AuthenticatedUser,
    profile: CreateStudentProfileDto,
  ): Promise<StudentProfiles> {
    const userId = this.resolveTargetUserId(viewer, profile.userId);
    const user = await this.userRepo.findOneBy({ id: userId });

    if (!user) {
      throw new NotFoundException('User not Found!');
    }
    if (user.role !== UserRole.STUDENT) {
      throw new BadRequestException('Student profiles can only belong to student accounts');
    }

    const { userId: _userId, ...fields } = profile;
    const updates = Object.fromEntries(
      Object.entries(fields).filter(([, value]) => value !== undefined),
    );

    // user_id is unique even for hidden rows, so a hidden profile must be found here and
    // reused. It starts empty, and the student's applications stay linked to it.
    const exist = await this.profileRepo.findOne({ where: { userId }, withDeleted: true });
    if (exist?.deleteAt) {
      await this.profileRepo.update(exist.id, { ...BLANK_PROFILE, ...updates } as object);
      return this.getStudentProfileById(exist.id);
    }
    if (exist) {
      // Registration provisions an empty profile, so treat this endpoint
      // as an upsert: fill in / update the existing profile instead of failing.
      if (Object.keys(updates).length > 0) {
        await this.profileRepo.update(exist.id, updates);
      }
      return this.getStudentProfileById(exist.id);
    }

    return this.profileRepo.save(this.profileRepo.create({ ...updates, userId }));
  }

  async getAllStudentProfiles(): Promise<StudentProfiles[]> {
    return this.profileRepo.find({
      relations: { user: true },
      order: { createdAt: 'DESC' },
    });
  }

  async getStudentProfileById(id: string): Promise<StudentProfiles> {
    const profile = await this.profileRepo.findOne({
      where: { id },
      relations: { user: true },
    });

    if (!profile) {
      throw new NotFoundException('Student profile not found!');
    }
    return profile;
  }

  async getStudentProfileForViewer(
    viewer: AuthenticatedUser,
    id: string,
  ): Promise<StudentProfiles> {
    const profile = await this.getStudentProfileById(id);
    await this.assertCanView(viewer, profile);
    return profile;
  }

  async getMyStudentProfile(viewer: AuthenticatedUser): Promise<StudentProfiles> {
    const profile = await this.profileRepo.findOne({
      where: { userId: viewer.id },
      relations: { user: true },
    });
    if (!profile) {
      throw new NotFoundException('Student profile not found!');
    }
    return profile;
  }

  async updateStudentProfile(
    viewer: AuthenticatedUser,
    id: string,
    updateProfile: UpdateStudentProfileDto,
  ): Promise<StudentProfiles> {
    const profile = await this.getStudentProfileById(id);
    this.assertCanEdit(viewer, profile);

    const { userId, ...fields } = updateProfile;
    if (userId && userId !== profile.userId) {
      throw new ConflictException('User ID can not be Changed!!');
    }

    const updates = Object.fromEntries(
      Object.entries(fields).filter(([, value]) => value !== undefined),
    );
    if (Object.keys(updates).length > 0) {
      await this.profileRepo.update(id, updates);
    }
    return this.getStudentProfileById(id);
  }

  async replaceStudentProfile(
    viewer: AuthenticatedUser,
    id: string,
    updateProfile: UpdateStudentProfileDto,
  ): Promise<StudentProfiles> {
    return this.updateStudentProfile(viewer, id, updateProfile);
  }

  async deleteStudentProfile(id: string, admin: AuthenticatedUser): Promise<string> {
    const profile = await this.profileRepo.findOne({ where: { id }, withDeleted: true });
    const res = (await this.profileRepo.delete(id)).affected;

    if (profile && res != null && res > 0) {
      await this.logRemoval(admin, 'STUDENT_PROFILE_DELETED', profile);
      return `Student profile Deleted Successfully id ${id}`;
    }
    throw new NotFoundException('Student profile not found!');
  }

  async deleteStudentProfileSoft(id: string, admin: AuthenticatedUser): Promise<string> {
    const profile = await this.profileRepo.findOne({ where: { id } });
    const res = (await this.profileRepo.softDelete(id)).affected;

    if (profile && res != null && res > 0) {
      await this.logRemoval(admin, 'STUDENT_PROFILE_HIDDEN', profile);
      return `Student profile Deleted Successfully id ${id}`;
    }
    throw new NotFoundException('Student profile not found!');
  }

  private async logRemoval(
    admin: AuthenticatedUser,
    action: string,
    profile: StudentProfiles,
  ): Promise<void> {
    await this.auditLogs.log({
      ...actorOf(admin),
      action,
      entityName: 'StudentProfile',
      entityId: profile.id,
      oldValues: { userId: profile.userId },
    });
  }
}
