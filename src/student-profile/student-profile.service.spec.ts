import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';
import { StudentProfileService } from './student-profile.service.js';

const viewer = (id: string, role: UserRole): AuthenticatedUser => ({
  id,
  email: `${id}@x.test`,
  role,
});
const student = viewer('student-1', UserRole.STUDENT);
const other = viewer('student-2', UserRole.STUDENT);
const recruiter = viewer('recruiter-1', UserRole.RECRUITER);
const admin = viewer('admin-1', UserRole.ADMIN);

describe('StudentProfileService', () => {
  let service: StudentProfileService;
  let qb: any;
  let profileRepo: any;
  let userRepo: any;
  let auditLogs: any;
  const profile = { id: 'profile-1', userId: student.id };

  beforeEach(() => {
    qb = { getCount: vi.fn().mockResolvedValue(0) };
    for (const method of ['innerJoin', 'where', 'andWhere']) {
      qb[method] = vi.fn().mockReturnValue(qb);
    }
    profileRepo = {
      findOne: vi.fn().mockResolvedValue(profile),
      find: vi.fn().mockResolvedValue([profile]),
      create: vi.fn((data) => data),
      save: vi.fn((data) => Promise.resolve({ id: 'profile-new', ...data })),
      update: vi.fn(),
      delete: vi.fn(),
      softDelete: vi.fn(),
    };
    userRepo = { findOneBy: vi.fn(({ id }) => Promise.resolve({ id, role: UserRole.STUDENT })) };
    auditLogs = { log: vi.fn() };
    service = new StudentProfileService(
      profileRepo,
      userRepo,
      { createQueryBuilder: () => qb } as any,
      auditLogs,
    );
  });

  describe('creating', () => {
    it('fills in the profile made at sign-up, with only the given fields', async () => {
      const dto = { userId: student.id, department: 'CSE', institution: undefined };
      expect(await service.createStudentProfile(student, dto as any)).toBe(profile);
      expect(profileRepo.update).toHaveBeenCalledWith('profile-1', { department: 'CSE' });
      expect(profileRepo.save).not.toHaveBeenCalled();
    });

    it('creates one when there is none', async () => {
      profileRepo.findOne.mockResolvedValue(null);
      expect(await service.createStudentProfile(student, { department: 'CSE' } as any)).toEqual({
        id: 'profile-new',
        userId: student.id,
        department: 'CSE',
      });
    });

    it('starts over with a profile that an admin hid', async () => {
      profileRepo.findOne.mockResolvedValueOnce({ ...profile, deleteAt: new Date() });
      await service.createStudentProfile(student, { department: 'CSE' } as any);
      expect(profileRepo.update).toHaveBeenCalledWith(
        'profile-1',
        expect.objectContaining({ department: 'CSE', skills: null, deleteAt: null }),
      );
      expect(profileRepo.save).not.toHaveBeenCalled();
    });

    it('refuses a student who names someone else', async () => {
      await expect(
        service.createStudentProfile(student, { userId: other.id } as any),
      ).rejects.toThrow(ForbiddenException);
    });

    it('makes admins name an existing student', async () => {
      await expect(service.createStudentProfile(admin, {} as any)).rejects.toThrow(
        BadRequestException,
      );
      userRepo.findOneBy.mockResolvedValueOnce(null);
      await expect(service.createStudentProfile(admin, { userId: 'x' } as any)).rejects.toThrow(
        NotFoundException,
      );
      userRepo.findOneBy.mockResolvedValueOnce({ id: 'x', role: UserRole.RECRUITER });
      await expect(service.createStudentProfile(admin, { userId: 'x' } as any)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('viewing', () => {
    it('is allowed for the owner and for admins', async () => {
      expect(await service.getStudentProfileForViewer(student, 'profile-1')).toBe(profile);
      expect(await service.getStudentProfileForViewer(admin, 'profile-1')).toBe(profile);
    });

    it('is allowed for a recruiter only when the student applied to them', async () => {
      await expect(service.getStudentProfileForViewer(recruiter, 'profile-1')).rejects.toThrow(
        ForbiddenException,
      );
      qb.getCount.mockResolvedValue(1);
      expect(await service.getStudentProfileForViewer(recruiter, 'profile-1')).toBe(profile);
      expect(qb.where).toHaveBeenCalledWith(expect.any(String), { profileId: 'profile-1' });
      expect(qb.andWhere).toHaveBeenCalledWith(expect.any(String), { userId: recruiter.id });
    });

    it('is refused for other students', async () => {
      await expect(service.getStudentProfileForViewer(other, 'profile-1')).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('answers 404 when there is no profile', async () => {
      profileRepo.findOne.mockResolvedValue(null);
      await expect(service.getMyStudentProfile(student)).rejects.toThrow(NotFoundException);
      await expect(service.getStudentProfileForViewer(admin, 'nope')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('updating', () => {
    it('saves only the given fields, for the owner or an admin', async () => {
      const dto = { studyYear: 3, department: undefined } as any;
      for (const editor of [student, admin]) {
        await service.updateStudentProfile(editor, 'profile-1', dto);
        expect(profileRepo.update).toHaveBeenLastCalledWith('profile-1', { studyYear: 3 });
      }
    });

    it('skips the database when nothing was sent', async () => {
      expect(await service.updateStudentProfile(student, 'profile-1', {})).toBe(profile);
      expect(profileRepo.update).not.toHaveBeenCalled();
    });

    it('refuses other students, recruiters and a change of owner', async () => {
      for (const stranger of [other, recruiter]) {
        await expect(service.updateStudentProfile(stranger, 'profile-1', {})).rejects.toThrow(
          ForbiddenException,
        );
      }
      await expect(
        service.updateStudentProfile(student, 'profile-1', { userId: other.id }),
      ).rejects.toThrow(ConflictException);
      expect(profileRepo.update).not.toHaveBeenCalled();
    });
  });

  it('logs a delete only when it removed something', async () => {
    profileRepo.delete.mockResolvedValueOnce({ affected: 1 }).mockResolvedValueOnce({ affected: 0 });
    profileRepo.softDelete.mockResolvedValueOnce({ affected: 1 });
    expect(await service.deleteStudentProfile('profile-1', admin)).toContain('Deleted');
    await expect(service.deleteStudentProfile('profile-1', admin)).rejects.toThrow(
      NotFoundException,
    );
    expect(await service.deleteStudentProfileSoft('profile-1', admin)).toContain('Deleted');
    expect(auditLogs.log.mock.calls.map(([entry]: any) => entry.action)).toEqual([
      'STUDENT_PROFILE_DELETED',
      'STUDENT_PROFILE_HIDDEN',
    ]);
    expect(auditLogs.log.mock.calls[0][0]).toMatchObject({
      actorId: admin.id,
      entityId: 'profile-1',
      oldValues: { userId: student.id },
    });
  });
});
