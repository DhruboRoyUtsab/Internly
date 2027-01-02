import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';
import { Notification } from '../notifications/entities/notification.entity.js';
import type { DocumentFile } from '../student-verification/document-file.js';
import { ApplicationsService } from './applications.service.js';
import { APPLICATION_STATUSES } from './constants/application-status.constant.js';
import type { RejectionReason } from './constants/rejection-reason.constant.js';
import { ApplicationStatusHistory } from './entities/application-status-history.entity.js';
import { Application } from './entities/application.entity.js';
import { ResumeFile } from './entities/resume-file.entity.js';

const account = (id: string, role: UserRole): AuthenticatedUser => ({
  id,
  email: `${id}@x.test`,
  role,
});
const student = account('student-1', UserRole.STUDENT);
const otherStudent = account('student-2', UserRole.STUDENT);
const recruiter = account('recruiter-1', UserRole.RECRUITER);
const otherRecruiter = account('recruiter-2', UserRole.RECRUITER);
const admin = account('admin-1', UserRole.ADMIN);

const resume: DocumentFile = {
  fileName: 'cv.pdf',
  mimeType: 'application/pdf',
  size: 5,
  data: Buffer.from('%PDF-'),
};
const letter = { coverLetterText: 'I would like to join your team.' };

describe('ApplicationsService', () => {
  let service: ApplicationsService;
  let queryRunner: any;
  let applicationsRepo: any;
  let historyRepo: any;
  let resumeRepo: any;
  let internshipsRepo: any;
  let profilesRepo: any;
  let verificationsRepo: any;
  let preferences: any;
  let emails: any;
  let entitlement: any;
  let internship: any;

  /** What was written in the transaction, by table. */
  const saved = (entity: unknown): any[] =>
    queryRunner.manager.save.mock.calls
      .filter(([target]: unknown[]) => target === entity)
      .map(([, row]: unknown[]) => row);
  const wants = (channels: { inApp: boolean; email: boolean }) =>
    preferences.channelsFor.mockResolvedValue(new Map([['profile-1', channels]]));
  const application = (values: object = {}) => {
    const row = {
      id: 'app-1',
      studentProfileId: 'profile-1',
      internshipId: 'int-1',
      resumeFileId: 'resume-1',
      status: 'APPLIED',
      ...values,
    };
    applicationsRepo.findOne.mockResolvedValue(row);
    return row;
  };
  const submit = (file: DocumentFile | null = null) =>
    service.submitApplication(student, 'int-1', letter, file);

  beforeEach(() => {
    internship = {
      id: 'int-1',
      title: 'Backend Intern',
      companyName: 'Novatech',
      status: 'ACTIVE',
      visibility: 'STANDARD',
      deadline: new Date(Date.now() + 86_400_000),
      recruiter: { userId: recruiter.id, user: { status: 'ACTIVE', role: UserRole.RECRUITER } },
    };
    const ids = new Map<unknown, string>([
      [Application, 'app-1'],
      [ResumeFile, 'resume-1'],
    ]);
    queryRunner = {
      connect: vi.fn(),
      startTransaction: vi.fn(),
      commitTransaction: vi.fn(),
      rollbackTransaction: vi.fn(),
      release: vi.fn(),
      manager: {
        create: vi.fn((_entity, data) => data),
        save: vi.fn((target, row) => Promise.resolve({ id: ids.get(target), ...row })),
        update: vi.fn().mockResolvedValue({ affected: 1 }),
      },
    };
    applicationsRepo = {
      findOne: vi.fn().mockResolvedValue(null),
      findOneOrFail: vi.fn().mockResolvedValue({ id: 'app-1', internship: {} }),
      findAndCount: vi.fn().mockResolvedValue([[{ id: 'app-1' }], 21]),
    };
    historyRepo = { find: vi.fn().mockResolvedValue([]) };
    resumeRepo = { findOne: vi.fn().mockResolvedValue(resume) };
    internshipsRepo = { findOne: vi.fn(() => Promise.resolve(internship)) };
    profilesRepo = {
      findOne: vi.fn(({ where }) =>
        Promise.resolve(
          where.userId === otherStudent.id
            ? { id: 'profile-2', userId: otherStudent.id }
            : {
                id: 'profile-1',
                userId: student.id,
                user: { fullName: 'Sam Student', email: student.email },
              },
        ),
      ),
    };
    verificationsRepo = { findOne: vi.fn().mockResolvedValue({ status: 'APPROVED' }) };
    preferences = { channelsFor: vi.fn() };
    wants({ inApp: true, email: true });
    emails = {
      sendApplicationSubmittedEmail: vi.fn(),
      sendApplicationStatusUpdatedEmail: vi.fn(),
    };
    entitlement = { isStudentPremium: vi.fn().mockResolvedValue(false) };
    service = new ApplicationsService(
      applicationsRepo,
      historyRepo,
      resumeRepo,
      internshipsRepo,
      profilesRepo,
      verificationsRepo,
      {} as any,
      { createQueryRunner: () => queryRunner } as any,
      preferences,
      emails,
      entitlement,
    );
  });

  describe('submitting', () => {
    it('saves the application, its first history entry and both notifications', async () => {
      expect(await submit()).toMatchObject({ id: 'app-1', resumeFileId: null, ...letter });

      expect(saved(Application)).toEqual([
        { studentProfileId: 'profile-1', internshipId: 'int-1', resumeFileId: null, ...letter },
      ]);
      expect(saved(ApplicationStatusHistory)).toEqual([
        { applicationId: 'app-1', fromStatus: null, toStatus: 'APPLIED' },
      ]);
      expect(saved(Notification)).toEqual([
        {
          recipientUserId: student.id,
          type: 'APPLICATION_SUBMITTED',
          title: 'Application Submitted',
          message: 'Your application for "Backend Intern" at Novatech was submitted successfully.',
          relatedEntityId: 'app-1',
        },
        {
          recipientUserId: recruiter.id,
          type: 'APPLICATION_RECEIVED',
          title: 'New applicant',
          message: 'Sam Student applied to "Backend Intern".',
          relatedEntityId: 'app-1',
        },
      ]);
      expect(queryRunner.commitTransaction).toHaveBeenCalledOnce();
      expect(queryRunner.release).toHaveBeenCalledOnce();
      expect(emails.sendApplicationSubmittedEmail).toHaveBeenCalledExactlyOnceWith(student.email, {
        studentName: 'Sam Student',
        applicationId: 'app-1',
        internshipTitle: 'Backend Intern',
        companyName: 'Novatech',
      });
    });

    it('links a resume to the application and its student', async () => {
      expect(await submit(resume)).toMatchObject({ resumeFileId: 'resume-1' });
      expect(saved(ResumeFile)).toEqual([{ ...resume, studentProfileId: 'profile-1' }]);
    });

    it('follows the preferences of the student, but always tells the recruiter', async () => {
      wants({ inApp: false, email: false });
      await submit();
      expect(preferences.channelsFor).toHaveBeenCalledWith(['profile-1'], 'applicationUpdates');
      expect(saved(Notification).map((row) => row.recipientUserId)).toEqual([recruiter.id]);
      expect(emails.sendApplicationSubmittedEmail).not.toHaveBeenCalled();
    });

    it('works for an internship without a recruiter account', async () => {
      internship.recruiter = null;
      await submit();
      expect(saved(Notification)).toHaveLength(1);
    });

    it('undoes everything and sends no email when saving fails', async () => {
      const failure = new Error('database is down');
      queryRunner.manager.save.mockRejectedValue(failure);
      await expect(submit(resume)).rejects.toBe(failure);
      expect(queryRunner.rollbackTransaction).toHaveBeenCalledOnce();
      expect(queryRunner.commitTransaction).not.toHaveBeenCalled();
      expect(queryRunner.release).toHaveBeenCalledOnce();
      expect(emails.sendApplicationSubmittedEmail).not.toHaveBeenCalled();
    });

    it.each([
      ['has no profile', () => profilesRepo.findOne.mockResolvedValue(null), ForbiddenException],
      [
        'never asked for verification',
        () => verificationsRepo.findOne.mockResolvedValue(null),
        ForbiddenException,
      ],
      [
        'is not verified yet',
        () => verificationsRepo.findOne.mockResolvedValue({ status: 'PENDING' }),
        ForbiddenException,
      ],
      ['names an unknown internship', () => (internship = null), NotFoundException],
      ['is late', () => (internship.deadline = new Date(Date.now() - 1000)), ConflictException],
      ['picks a closed one', () => (internship.status = 'INACTIVE'), ConflictException],
      [
        'picks one of a suspended recruiter',
        () => (internship.recruiter.user.status = 'SUSPENDED'),
        ConflictException,
      ],
      [
        'picks one of somebody who is no longer a recruiter',
        () => (internship.recruiter.user.role = UserRole.STUDENT),
        ConflictException,
      ],
      [
        'picks one of a hidden recruiter',
        () => (internship.recruiter.user = null),
        ConflictException,
      ],
      [
        'picks a Premium one without Premium',
        () => (internship.visibility = 'PREMIUM_EXCLUSIVE'),
        ForbiddenException,
      ],
      ['applied before', () => application(), ConflictException],
    ])('refuses a student who %s', async (_case, arrange, error) => {
      arrange();
      await expect(submit()).rejects.toThrow(error);
      expect(queryRunner.startTransaction).not.toHaveBeenCalled();
    });

    it('opens Premium internships to Premium students', async () => {
      internship.visibility = 'PREMIUM_EXCLUSIVE';
      entitlement.isStudentPremium.mockResolvedValue(true);
      expect(await submit()).toMatchObject({ id: 'app-1' });
      expect(entitlement.isStudentPremium).toHaveBeenCalledWith(student.id);
    });
  });

  describe('listing', () => {
    it('gives students their own applications, page by page', async () => {
      const result = await service.findStudentApplications(student, {
        page: 3,
        limit: 5,
        status: 'APPLIED',
      });
      expect(result).toEqual({
        items: [{ id: 'app-1' }],
        total: 21,
        page: 3,
        limit: 5,
        totalPages: 5,
      });
      expect(applicationsRepo.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { studentProfileId: 'profile-1', status: 'APPLIED' },
          relations: { internship: true, resumeFile: true },
          order: { appliedAt: 'DESC' },
          skip: 10,
          take: 5,
        }),
      );
    });

    it('starts with the first ten of every status', async () => {
      await service.findStudentApplications(student, {});
      expect(applicationsRepo.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({ where: { studentProfileId: 'profile-1' }, skip: 0, take: 10 }),
      );
    });

    it('needs a student profile', async () => {
      profilesRepo.findOne.mockResolvedValue(null);
      await expect(service.findStudentApplications(recruiter, {})).rejects.toThrow(
        ForbiddenException,
      );
    });

    it.each([recruiter, admin])('shows applicants to $id', async (viewer) => {
      const { total } = await service.findInternshipApplications(viewer, 'int-1', {});
      expect(total).toBe(21);
      expect(applicationsRepo.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { internshipId: 'int-1' },
          relations: { studentProfile: { user: true }, resumeFile: true },
        }),
      );
    });

    it('hides applicants from other recruiters', async () => {
      await expect(
        service.findInternshipApplications(otherRecruiter, 'int-1', {}),
      ).rejects.toThrow(ForbiddenException);
      internship = null;
      await expect(service.findInternshipApplications(recruiter, 'nope', {})).rejects.toThrow(
        NotFoundException,
      );
      expect(applicationsRepo.findAndCount).not.toHaveBeenCalled();
    });

    it('never reads Premium details, passwords or the file itself', async () => {
      await service.findStudentApplications(student, {});
      await service.findInternshipApplications(recruiter, 'int-1', {});
      const [[mine], [applicants]] = applicationsRepo.findAndCount.mock.calls;
      for (const field of ['description', 'stipend', 'openings', 'skills']) {
        expect(mine.select.internship).not.toHaveProperty(field);
      }
      expect(mine.select.resumeFile).not.toHaveProperty('data');
      expect(applicants.select.studentProfile.user).toEqual({
        id: true,
        fullName: true,
        email: true,
      });
    });
  });

  describe('opening one', () => {
    const reads = {
      detail: (viewer: AuthenticatedUser) => service.findApplicationDetail(viewer, 'app-1'),
      history: (viewer: AuthenticatedUser) => service.findApplicationHistory(viewer, 'app-1'),
      resume: (viewer: AuthenticatedUser) => service.getResume(viewer, 'app-1'),
    };

    it.each(Object.entries(reads))(
      'shows the %s to the student, the recruiter who posted and admins only',
      async (_name, read) => {
        application();
        for (const viewer of [student, recruiter, admin]) {
          await expect(read(viewer)).resolves.toBeDefined();
        }
        for (const viewer of [otherStudent, otherRecruiter]) {
          await expect(read(viewer)).rejects.toThrow(ForbiddenException);
        }
        applicationsRepo.findOne.mockResolvedValue(null);
        await expect(read(admin)).rejects.toThrow(NotFoundException);
      },
    );

    it('stays open for the student when the internship was deleted', async () => {
      application();
      internship = null;
      for (const read of Object.values(reads)) {
        await expect(read(student)).resolves.toBeDefined();
        await expect(read(otherStudent)).rejects.toThrow(ForbiddenException);
      }
    });

    it('lists the history from old to new', async () => {
      application();
      await service.findApplicationHistory(student, 'app-1');
      expect(historyRepo.find).toHaveBeenCalledWith({
        where: { applicationId: 'app-1' },
        order: { createdAt: 'ASC' },
      });
    });

    it('answers 404 when there is no resume', async () => {
      application({ resumeFileId: null });
      await expect(service.getResume(student, 'app-1')).rejects.toThrow(NotFoundException);
      expect(resumeRepo.findOne).not.toHaveBeenCalled();
    });
  });

  describe('changing the status', () => {
    const move = (
      status: string,
      by = recruiter,
      note?: string,
      reason: RejectionReason | undefined = status === 'REJECTED' ? 'POSITION_FILLED' : undefined,
    ) => service.updateStatus(by, 'app-1', { status, note, reason });

    const allowed = [
      'APPLIED > UNDER_REVIEW',
      'APPLIED > REJECTED',
      'UNDER_REVIEW > SHORTLISTED',
      'UNDER_REVIEW > REJECTED',
      'SHORTLISTED > OFFERED',
      'SHORTLISTED > REJECTED',
    ];
    const steps = APPLICATION_STATUSES.flatMap((from) =>
      APPLICATION_STATUSES.map((to) => [from, to] as const),
    );

    it.each(steps)('from %s to %s follows the workflow', async (from, to) => {
      application({ status: from });
      if (allowed.includes(`${from} > ${to}`)) {
        expect(await move(to)).toMatchObject({ status: to });
        expect(queryRunner.commitTransaction).toHaveBeenCalledOnce();
      } else {
        await expect(move(to)).rejects.toThrow(ConflictException);
        expect(queryRunner.startTransaction).not.toHaveBeenCalled();
      }
    });

    it('records the step with its note and tells the student', async () => {
      application();
      await move('UNDER_REVIEW', recruiter, 'Nice project');

      expect(saved(ApplicationStatusHistory)).toEqual([
        {
          applicationId: 'app-1',
          fromStatus: 'APPLIED',
          toStatus: 'UNDER_REVIEW',
          note: 'Nice project',
          reason: null,
        },
      ]);
      expect(saved(Notification)).toMatchObject([
        { recipientUserId: student.id, type: 'APPLICATION_STATUS_UPDATED', relatedEntityId: 'app-1' },
      ]);
      expect(emails.sendApplicationStatusUpdatedEmail).toHaveBeenCalledExactlyOnceWith(
        student.email,
        expect.objectContaining({ newStatus: 'UNDER_REVIEW', note: 'Nice project' }),
      );
    });

    it.each([
      [{ inApp: true, email: false }, 1, 0],
      [{ inApp: false, email: true }, 0, 1],
    ])('sends a student who wants %j just that', async (channels, notifications, mails) => {
      application();
      wants(channels);
      await move('REJECTED');
      expect(saved(Notification)).toHaveLength(notifications);
      expect(emails.sendApplicationStatusUpdatedEmail).toHaveBeenCalledTimes(mails);
    });

    it('saves and sends the reason of a rejection', async () => {
      application();
      await move('REJECTED', recruiter, 'We need Docker.', 'MISSING_SKILL');
      const told = { note: 'We need Docker.', reason: 'MISSING_SKILL' };
      expect(saved(ApplicationStatusHistory)).toMatchObject([told]);
      expect(emails.sendApplicationStatusUpdatedEmail).toHaveBeenCalledWith(
        student.email,
        expect.objectContaining(told),
      );
    });

    it('does not reject without an explanation', async () => {
      const reject = (note?: string, reason?: RejectionReason) => {
        application();
        return service.updateStatus(recruiter, 'app-1', { status: 'REJECTED', note, reason });
      };
      await expect(reject('Sorry')).rejects.toThrow(BadRequestException);
      await expect(reject('  ', 'OTHER')).rejects.toThrow(BadRequestException);
      expect(saved(ApplicationStatusHistory)).toEqual([]);
      expect(await reject('We stopped the project.', 'OTHER')).toMatchObject({
        status: 'REJECTED',
      });
    });

    it('keeps no reason for another status', async () => {
      application();
      await move('UNDER_REVIEW', recruiter, undefined, 'OTHER');
      expect(saved(ApplicationStatusHistory)).toMatchObject([{ reason: null }]);
    });

    it('still works when the student is gone', async () => {
      application();
      profilesRepo.findOne.mockResolvedValue(null);
      expect(await move('REJECTED')).toMatchObject({ status: 'REJECTED' });
      expect(saved(Notification)).toEqual([]);
      expect(emails.sendApplicationStatusUpdatedEmail).not.toHaveBeenCalled();
    });

    it('is only for the recruiter who posted', async () => {
      application();
      await expect(move('UNDER_REVIEW', otherRecruiter)).rejects.toThrow(ForbiddenException);
      internship = null;
      await expect(move('UNDER_REVIEW')).rejects.toThrow(NotFoundException);
      applicationsRepo.findOne.mockResolvedValue(null);
      await expect(move('UNDER_REVIEW')).rejects.toThrow(NotFoundException);
    });

    it('refuses when somebody else changed the status in the meantime', async () => {
      application();
      queryRunner.manager.update.mockResolvedValue({ affected: 0 });
      await expect(move('UNDER_REVIEW')).rejects.toThrow(ConflictException);
      expect(queryRunner.manager.update).toHaveBeenCalledWith(
        Application,
        { id: 'app-1', status: 'APPLIED' },
        { status: 'UNDER_REVIEW' },
      );
      expect(queryRunner.rollbackTransaction).toHaveBeenCalledOnce();
      expect(saved(ApplicationStatusHistory)).toEqual([]);
      expect(emails.sendApplicationStatusUpdatedEmail).not.toHaveBeenCalled();
    });

    it('undoes the step and sends no email when saving fails', async () => {
      application();
      const failure = new Error('database is down');
      queryRunner.manager.save.mockRejectedValue(failure);
      await expect(move('UNDER_REVIEW')).rejects.toBe(failure);
      expect(queryRunner.rollbackTransaction).toHaveBeenCalledOnce();
      expect(queryRunner.release).toHaveBeenCalledOnce();
      expect(emails.sendApplicationStatusUpdatedEmail).not.toHaveBeenCalled();
    });
  });
});
