import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { StudentVerifications } from './entity/student-verification.entity.js';
import { Repository } from 'typeorm';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';
import { Users } from '../users/entity/user.entity.js';
import { CreateStudentVerificationDto } from './dto/create-student-verification.dto.js';
import { ReviewStudentVerificationDto } from './dto/review-student-verification.dto.js';

@Injectable()
export class StudentVerificationService {
  constructor(
    @InjectRepository(StudentVerifications)
    private readonly verifyRepo: Repository<StudentVerifications>,
    @InjectRepository(Users) private readonly userRepo: Repository<Users>,
  ) {}
  /** Students act for themselves; admins may act for anyone (userId required). */
  private resolveTargetUserId(viewer: AuthenticatedUser, userId?: string): string {
    if (viewer.role === UserRole.ADMIN) {
      if (!userId) {
        throw new BadRequestException('userId is required when an admin submits a verification');
      }
      return userId;
    }
    if (userId && userId !== viewer.id) {
      throw new ForbiddenException('You can only submit a verification request for yourself');
    }
    return viewer.id;
  }

  private assertOwnerOrAdmin(viewer: AuthenticatedUser, userId: string): void {
    if (viewer.role !== UserRole.ADMIN && viewer.id !== userId) {
      throw new ForbiddenException('You can only view your own verification request');
    }
  }

  async createStudentVerification(
    viewer: AuthenticatedUser,
    verification: CreateStudentVerificationDto,
  ): Promise<StudentVerifications> {
    const userId = this.resolveTargetUserId(viewer, verification.userId);
    const user = await this.userRepo.findOneBy({ id: userId });
    if (!user) {
      throw new NotFoundException('User not Found!');
    }
    if (user.role !== UserRole.STUDENT) {
      throw new BadRequestException('Only student accounts can be verified');
    }

    // user_id is unique even for soft-deleted rows, so a hidden request must be
    // found here and reused. Inserting a second row would fail with a 409.
    const exist = await this.verifyRepo.findOne({
      where: { userId },
      withDeleted: true,
    });

    if (exist && !exist.deleteAt && exist.status !== 'REJECTED') {
      throw new ConflictException(
        'This user already has a verification request!',
      );
    }

    if (exist) {
      await this.verifyRepo.update(
        {
          id: exist.id,
        },
        {
          status: 'PENDING',
          documentUrl: verification.documentUrl,
          adminNote: null,
          reviewedBy: null,
          reviewedAt: null,
          deleteAt: null,
        },
      );
      return this.getStudentVerificationById(exist.id);
    }
    const newVerification = this.verifyRepo.create({
      userId,
      documentUrl: verification.documentUrl,
    });
    return this.verifyRepo.save(newVerification);
  }

  async getStudentVerificationForViewer(
    viewer: AuthenticatedUser,
    id: string,
  ): Promise<StudentVerifications> {
    const verify = await this.getStudentVerificationById(id);
    this.assertOwnerOrAdmin(viewer, verify.userId);
    return verify;
  }

  async getVerificationByUserForViewer(
    viewer: AuthenticatedUser,
    userId: string,
  ): Promise<StudentVerifications> {
    this.assertOwnerOrAdmin(viewer, userId);
    return this.getVerificationByUser(userId);
  }

  async getAllStudentVerifications(): Promise<StudentVerifications[]> {
    return this.verifyRepo.find({ order: { createdAt: 'DESC' } });
  }

  async getStudentVerificationById(id: string): Promise<StudentVerifications> {
    const verify = await this.verifyRepo.findOneBy({ id });
    if (!verify) {
      throw new NotFoundException('Verification request not found!');
    }
    return verify;
  }

  async getVerificationByUser(userId: string): Promise<StudentVerifications> {
    const verify = await this.verifyRepo.findOneBy({ userId });

    if (!verify) {
      throw new NotFoundException('Verification request not Found!');
    }

    return verify;
  }

  async reviewStudentVerification(
    id: string,
    review: ReviewStudentVerificationDto,
    adminId: string,
  ): Promise<StudentVerifications> {
    const verify = await this.getStudentVerificationById(id);

    await this.verifyRepo.update(
      { id: verify.id },
      {
        status: review.status,
        adminNote: review.adminNote ?? null,
        reviewedBy: adminId,
        reviewedAt: new Date(),
      },
    );
    return this.getStudentVerificationById(id);
  }

  async deleteStudentVerification(id: string): Promise<string> {
    const res = (await this.verifyRepo.delete(id)).affected;
    if (res != null && res > 0) {
      return `Verification request Deleted Successfully id ${id}`;
    }
    return 'Verification request not Found';
  }

  async deleteStudentVerificationSoft(id: string): Promise<string> {
    const res = (await this.verifyRepo.softDelete(id)).affected;
    if (res != null && res > 0) {
      return `Verification request Deleted Successfully id ${id}`;
    }
    return 'Verification request not Found';
  }
}
