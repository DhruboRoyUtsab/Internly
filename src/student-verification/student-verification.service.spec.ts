import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';
import type { DocumentFile } from './document-file.js';
import { StudentVerifications } from './entity/student-verification.entity.js';
import { VerificationDocument } from './entity/verification-document.entity.js';
import { StudentVerificationService } from './student-verification.service.js';

const student: AuthenticatedUser = { id: 'student-1', email: 's@x.test', role: UserRole.STUDENT };
const other: AuthenticatedUser = { id: 'student-2', email: 'o@x.test', role: UserRole.STUDENT };
const admin: AuthenticatedUser = { id: 'admin-1', email: 'a@x.test', role: UserRole.ADMIN };
const file: DocumentFile = {
  fileName: 'id.pdf',
  mimeType: 'application/pdf',
  size: 5,
  data: Buffer.from('%PDF-'),
};

describe('StudentVerificationService', () => {
  let service: StudentVerificationService;
  let manager: any;
  let verifyRepo: any;
  let documentRepo: any;
  let userRepo: any;
  let auditLogs: any;
  let notifications: any;

  const existing = (values: object) => {
    const request = { id: 'ver-1', userId: student.id, status: 'PENDING', deleteAt: null, ...values };
    verifyRepo.findOne.mockResolvedValue(request);
    return request;
  };

  beforeEach(() => {
    manager = {
      update: vi.fn(),
      upsert: vi.fn(),
      create: vi.fn((_entity, data) => data),
      save: vi.fn((data) => Promise.resolve({ id: 'ver-new', ...data })),
    };
    verifyRepo = {
      findOne: vi.fn().mockResolvedValue(null),
      find: vi.fn().mockResolvedValue([]),
      update: vi.fn(),
      delete: vi.fn(),
      softDelete: vi.fn(),
      manager: { transaction: vi.fn((work) => work(manager)) },
    };
    documentRepo = { findOne: vi.fn().mockResolvedValue(file) };
    userRepo = { findOneBy: vi.fn(({ id }) => Promise.resolve({ id, role: UserRole.STUDENT })) };
    auditLogs = { log: vi.fn() };
    notifications = { insert: vi.fn() };
    service = new StudentVerificationService(
      verifyRepo,
      documentRepo,
      userRepo,
      auditLogs,
      notifications,
    );
  });

  describe('submitting', () => {
    it('stores a first request with its document', async () => {
      verifyRepo.findOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 'ver-new', status: 'PENDING' });

      const result = await service.createStudentVerification(student, {}, file);

      expect(manager.create).toHaveBeenCalledWith(StudentVerifications, { userId: student.id });
      expect(manager.upsert).toHaveBeenCalledWith(
        VerificationDocument,
        expect.objectContaining({ verificationId: 'ver-new', ...file }),
        ['verificationId'],
      );
      expect(result).toMatchObject({ id: 'ver-new', status: 'PENDING' });
    });

    it.each([
      ['rejected', { status: 'REJECTED', adminNote: 'Blurry' }],
      ['deleted', { status: 'APPROVED', deleteAt: new Date() }],
    ])('reuses a %s request and clears its old review', async (_case, values) => {
      existing(values);

      await service.createStudentVerification(student, {}, file);

      expect(manager.save).not.toHaveBeenCalled();
      expect(manager.update).toHaveBeenCalledWith(
        StudentVerifications,
        { id: 'ver-1' },
        {
          status: 'PENDING',
          documentUrl: null,
          adminNote: null,
          reviewedBy: null,
          reviewedAt: null,
          deleteAt: null,
        },
      );
      expect(manager.upsert.mock.calls[0][1]).toMatchObject({ verificationId: 'ver-1' });
    });

    it.each(['PENDING', 'APPROVED'])('refuses a second request while one is %s', async (status) => {
      existing({ status });
      await expect(service.createStudentVerification(student, {}, file)).rejects.toThrow(
        ConflictException,
      );
      expect(verifyRepo.manager.transaction).not.toHaveBeenCalled();
    });

    it('refuses a student who names someone else', async () => {
      await expect(
        service.createStudentVerification(student, { userId: other.id }, file),
      ).rejects.toThrow(ForbiddenException);
    });

    it('makes admins name the student', async () => {
      await expect(service.createStudentVerification(admin, {}, file)).rejects.toThrow(
        BadRequestException,
      );
      await service
        .createStudentVerification(admin, { userId: student.id }, file)
        .catch(() => undefined);
      expect(userRepo.findOneBy).toHaveBeenCalledWith({ id: student.id });
    });

    it('refuses unknown users and accounts that are not students', async () => {
      userRepo.findOneBy.mockResolvedValueOnce(null);
      await expect(service.createStudentVerification(student, {}, file)).rejects.toThrow(
        NotFoundException,
      );
      userRepo.findOneBy.mockResolvedValueOnce({ id: 'r-1', role: UserRole.RECRUITER });
      await expect(
        service.createStudentVerification(admin, { userId: 'r-1' }, file),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('reading', () => {
    it('shows a request and its document to the owner and to admins', async () => {
      const request = existing({});
      for (const viewer of [student, admin]) {
        expect(await service.getStudentVerificationForViewer(viewer, 'ver-1')).toBe(request);
        expect(await service.getDocument(viewer, 'ver-1')).toBe(file);
      }
    });

    it('hides both from other students', async () => {
      existing({});
      await expect(service.getStudentVerificationForViewer(other, 'ver-1')).rejects.toThrow(
        ForbiddenException,
      );
      await expect(service.getVerificationByUserForViewer(other, student.id)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(service.getDocument(other, 'ver-1')).rejects.toThrow(ForbiddenException);
      expect(documentRepo.findOne).not.toHaveBeenCalled();
    });

    it('answers 404 for a missing request or an old one without a file', async () => {
      await expect(service.getDocument(admin, 'nope')).rejects.toThrow(NotFoundException);
      existing({ documentUrl: 'https://example.test/id.pdf' });
      documentRepo.findOne.mockResolvedValue(null);
      await expect(service.getDocument(admin, 'ver-1')).rejects.toThrow(NotFoundException);
    });
  });

  describe('reviewing', () => {
    it.each(['APPROVED', 'REJECTED'])('saves %s and writes an audit log', async (status) => {
      existing({ adminNote: null });

      await service.reviewStudentVerification('ver-1', { status, adminNote: 'Checked' }, admin);

      expect(verifyRepo.update).toHaveBeenCalledWith(
        { id: 'ver-1' },
        { status, adminNote: 'Checked', reviewedBy: admin.id, reviewedAt: expect.any(Date) },
      );
      expect(auditLogs.log).toHaveBeenCalledExactlyOnceWith({
        actorId: admin.id,
        actorEmail: admin.email,
        actorRole: 'ADMIN',
        action: `VERIFICATION_${status}`,
        entityName: 'StudentVerification',
        entityId: 'ver-1',
        oldValues: { status: 'PENDING', adminNote: null },
        newValues: { status, adminNote: 'Checked', userId: student.id },
      });
      expect(notifications.insert).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          recipientUserId: student.id,
          type: `VERIFICATION_${status}`,
          message: expect.stringContaining('Checked'),
        }),
      );
    });

    it('does not tell the student the same result twice', async () => {
      existing({ status: 'APPROVED' });
      await service.reviewStudentVerification('ver-1', { status: 'APPROVED' }, admin);
      expect(notifications.insert).not.toHaveBeenCalled();
    });

    it('logs nothing when the request does not exist', async () => {
      await expect(
        service.reviewStudentVerification('nope', { status: 'APPROVED' }, admin),
      ).rejects.toThrow(NotFoundException);
      expect(auditLogs.log).not.toHaveBeenCalled();
    });
  });

  it('logs a delete only when it removed something', async () => {
    existing({ status: 'REJECTED' });
    verifyRepo.delete.mockResolvedValueOnce({ affected: 1 }).mockResolvedValueOnce({ affected: 0 });
    verifyRepo.softDelete.mockResolvedValueOnce({ affected: 1 });
    expect(await service.deleteStudentVerification('ver-1', admin)).toContain('Deleted');
    await expect(service.deleteStudentVerification('ver-1', admin)).rejects.toThrow(
      NotFoundException,
    );
    expect(await service.deleteStudentVerificationSoft('ver-1', admin)).toContain('Deleted');
    expect(auditLogs.log.mock.calls.map(([entry]: any) => entry.action)).toEqual([
      'VERIFICATION_DELETED',
      'VERIFICATION_HIDDEN',
    ]);
    expect(auditLogs.log.mock.calls[0][0]).toMatchObject({
      actorId: admin.id,
      entityId: 'ver-1',
      oldValues: { status: 'REJECTED', userId: student.id },
    });
  });
});
