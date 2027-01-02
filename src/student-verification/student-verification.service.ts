import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { StudentVerifications } from './entity/student-verification.entity.js';
import { VerificationDocument } from './entity/verification-document.entity.js';
import { Repository } from 'typeorm';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';
import { Users } from '../users/entity/user.entity.js';
import { CreateStudentVerificationDto } from './dto/create-student-verification.dto.js';
import { ReviewStudentVerificationDto } from './dto/review-student-verification.dto.js';
import { actorOf } from '../audit-logs/actor.js';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { Notification } from '../notifications/entities/notification.entity.js';
import type { DocumentFile } from './document-file.js';

@Injectable()
export class StudentVerificationService {
  constructor(
    @InjectRepository(StudentVerifications)
    private readonly verifyRepo: Repository<StudentVerifications>,
    @InjectRepository(VerificationDocument)
    private readonly documentRepo: Repository<VerificationDocument>,
    @InjectRepository(Users) private readonly userRepo: Repository<Users>,
    private readonly auditLogs: AuditLogsService,
    @InjectRepository(Notification)
    private readonly notificationRepo: Repository<Notification>,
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
    file: DocumentFile,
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

    // Together, so a request never exists without its document.
    const id = await this.verifyRepo.manager.transaction(async (manager) => {
      let verificationId = exist?.id;
      if (verificationId) {
        await manager.update(
          StudentVerifications,
          { id: verificationId },
          {
            status: 'PENDING',
            documentUrl: null,
            adminNote: null,
            reviewedBy: null,
            reviewedAt: null,
            deleteAt: null,
          },
        );
      } else {
        const created = await manager.save(manager.create(StudentVerifications, { userId }));
        verificationId = created.id;
      }
      await manager.upsert(
        VerificationDocument,
        { verificationId, ...file, uploadedAt: new Date() },
        ['verificationId'],
      );
      return verificationId;
    });
    return this.getStudentVerificationById(id);
  }

  /** The uploaded file itself, for its owner or an admin. */
  async getDocument(viewer: AuthenticatedUser, id: string): Promise<DocumentFile> {
    await this.getStudentVerificationForViewer(viewer, id);
    const document = await this.documentRepo.findOne({
      where: { verificationId: id },
      select: { verificationId: true, fileName: true, mimeType: true, size: true, data: true },
    });
    if (!document) {
      throw new NotFoundException('This request has no uploaded document');
    }
    return document;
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
    return this.verifyRepo.find({
      relations: { user: true, document: true },
      order: { createdAt: 'DESC' },
    });
  }

  async getStudentVerificationById(id: string): Promise<StudentVerifications> {
    const verify = await this.verifyRepo.findOne({
      where: { id },
      relations: { document: true },
    });
    if (!verify) {
      throw new NotFoundException('Verification request not found!');
    }
    return verify;
  }

  async getVerificationByUser(userId: string): Promise<StudentVerifications> {
    const verify = await this.verifyRepo.findOne({
      where: { userId },
      relations: { document: true },
    });

    if (!verify) {
      throw new NotFoundException('Verification request not Found!');
    }

    return verify;
  }

  async reviewStudentVerification(
    id: string,
    review: ReviewStudentVerificationDto,
    admin: AuthenticatedUser,
  ): Promise<StudentVerifications> {
    const verify = await this.getStudentVerificationById(id);

    await this.verifyRepo.update(
      { id: verify.id },
      {
        status: review.status,
        adminNote: review.adminNote ?? null,
        reviewedBy: admin.id,
        reviewedAt: new Date(),
      },
    );
    // Reviewing it again with the same result is no news.
    if (review.status !== verify.status) await this.notifyStudent(verify, review);
    await this.auditLogs.log({
      ...actorOf(admin),
      action: `VERIFICATION_${review.status}`,
      entityName: 'StudentVerification',
      entityId: verify.id,
      oldValues: { status: verify.status, adminNote: verify.adminNote },
      newValues: {
        status: review.status,
        adminNote: review.adminNote ?? null,
        userId: verify.userId,
      },
    });
    return this.getStudentVerificationById(id);
  }

  /** About the account itself, so alert preferences do not apply. */
  private async notifyStudent(
    { id, userId }: StudentVerifications,
    { status, adminNote }: ReviewStudentVerificationDto,
  ): Promise<void> {
    const approved = status === 'APPROVED';
    await this.notificationRepo.insert({
      recipientUserId: userId,
      type: `VERIFICATION_${status}`,
      title: approved ? 'Student document approved' : 'Student document rejected',
      message:
        (approved
          ? 'Your student document was approved. You can now apply to internships.'
          : 'Your student document was rejected. You can submit a new one.') +
        (adminNote ? ` Note: ${adminNote}` : ''),
      relatedEntityId: id,
    });
  }

  async deleteStudentVerification(id: string, admin: AuthenticatedUser): Promise<string> {
    const request = await this.verifyRepo.findOne({ where: { id }, withDeleted: true });
    const res = (await this.verifyRepo.delete(id)).affected;
    if (request && res != null && res > 0) {
      await this.logRemoval(admin, 'VERIFICATION_DELETED', request);
      return `Verification request Deleted Successfully id ${id}`;
    }
    throw new NotFoundException('Verification request not found!');
  }

  async deleteStudentVerificationSoft(id: string, admin: AuthenticatedUser): Promise<string> {
    const request = await this.verifyRepo.findOne({ where: { id } });
    const res = (await this.verifyRepo.softDelete(id)).affected;
    if (request && res != null && res > 0) {
      await this.logRemoval(admin, 'VERIFICATION_HIDDEN', request);
      return `Verification request Deleted Successfully id ${id}`;
    }
    throw new NotFoundException('Verification request not found!');
  }

  private async logRemoval(
    admin: AuthenticatedUser,
    action: string,
    request: StudentVerifications,
  ): Promise<void> {
    await this.auditLogs.log({
      ...actorOf(admin),
      action,
      entityName: 'StudentVerification',
      entityId: request.id,
      oldValues: { status: request.status, userId: request.userId },
    });
  }
}
