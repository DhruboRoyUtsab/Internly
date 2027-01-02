import { BadRequestException, NotFoundException } from '@nestjs/common';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';
import { AdminUsersService } from './admin-users.service.js';

const admin: AuthenticatedUser = { id: 'admin-1', email: 'a@x.test', role: UserRole.ADMIN };

describe('AdminUsersService', () => {
  let service: AdminUsersService;
  let user: { id: string; role: string; status: string } | null;
  let qb: any;
  let userRepo: any;
  let recruiterRepo: any;
  let studentProfileRepo: any;
  let auditLogs: any;
  let subscriptions: any;

  const profileRepo = () => ({
    existsBy: vi.fn().mockResolvedValue(false),
    findOne: vi.fn().mockResolvedValue(null),
    update: vi.fn(),
    create: vi.fn((data) => data),
    save: vi.fn(),
  });

  beforeEach(() => {
    user = { id: 'user-1', role: 'STUDENT', status: 'ACTIVE' };
    qb = { getManyAndCount: vi.fn().mockResolvedValue([[user], 21]) };
    for (const method of ['orderBy', 'skip', 'take', 'andWhere']) {
      qb[method] = vi.fn().mockReturnValue(qb);
    }
    userRepo = {
      createQueryBuilder: vi.fn(() => qb),
      findOneBy: vi.fn(() => Promise.resolve(user && { ...user })),
      update: vi.fn((_where, values) => Promise.resolve(Object.assign(user!, values))),
    };
    recruiterRepo = profileRepo();
    studentProfileRepo = profileRepo();
    auditLogs = { log: vi.fn() };
    subscriptions = { stopBillingAfterChange: vi.fn() };
    service = new AdminUsersService(
      userRepo,
      recruiterRepo,
      studentProfileRepo,
      auditLogs,
      subscriptions,
    );
  });

  describe('listUsers', () => {
    it('returns the first ten users by default', async () => {
      expect(await service.listUsers({})).toEqual({
        items: [user],
        meta: { page: 1, limit: 10, total: 21, totalPages: 3 },
      });
      expect(qb.andWhere).not.toHaveBeenCalled();
    });

    it('applies the page and every filter', async () => {
      await service.listUsers({ page: 3, limit: 5, role: 'RECRUITER', status: 'SUSPENDED', q: 'ab' });
      expect(qb.skip).toHaveBeenCalledWith(10);
      expect(qb.take).toHaveBeenCalledWith(5);
      expect(qb.andWhere.mock.calls.map((call: unknown[]) => call[1])).toEqual([
        { role: 'RECRUITER' },
        { status: 'SUSPENDED' },
        { q: '%ab%' },
      ]);
    });

    it('searches for "%" and "_" literally', async () => {
      await service.listUsers({ q: '50%_\\' });
      expect(qb.andWhere.mock.calls[0][1]).toEqual({ q: '%50\\%\\_\\\\%' });
    });

    it('reports one page when nothing matches', async () => {
      qb.getManyAndCount.mockResolvedValue([[], 0]);
      expect((await service.listUsers({})).meta).toMatchObject({ total: 0, totalPages: 1 });
    });
  });

  describe('updateRole', () => {
    it('changes the role, creates the missing profile and writes an audit log', async () => {
      expect(await service.updateRole('user-1', 'RECRUITER', admin)).toMatchObject({
        role: 'RECRUITER',
      });
      expect(recruiterRepo.save).toHaveBeenCalledWith({
        userId: 'user-1',
        recruiterId: expect.stringMatching(/^REC-\d{4}$/),
      });
      expect(auditLogs.log).toHaveBeenCalledExactlyOnceWith({
        actorId: admin.id,
        actorEmail: admin.email,
        actorRole: 'ADMIN',
        action: 'USER_ROLE_CHANGED',
        entityName: 'User',
        entityId: 'user-1',
        oldValues: { role: 'STUDENT' },
        newValues: { role: 'RECRUITER' },
      });
    });

    it('keeps a profile that already exists', async () => {
      user!.role = 'RECRUITER';
      studentProfileRepo.findOne.mockResolvedValue({ id: 'profile-1', deleteAt: null });
      await service.updateRole('user-1', 'STUDENT', admin);
      expect(studentProfileRepo.save).not.toHaveBeenCalled();
      expect(studentProfileRepo.update).not.toHaveBeenCalled();
      expect(subscriptions.stopBillingAfterChange).not.toHaveBeenCalled();
    });

    it('brings a hidden student profile back, empty', async () => {
      user!.role = 'RECRUITER';
      studentProfileRepo.findOne.mockResolvedValue({ id: 'profile-1', deleteAt: new Date() });
      await service.updateRole('user-1', 'STUDENT', admin);
      expect(studentProfileRepo.update).toHaveBeenCalledWith(
        'profile-1',
        expect.objectContaining({ deleteAt: null, skills: null }),
      );
      expect(studentProfileRepo.save).not.toHaveBeenCalled();
    });

    it('stops the subscription of somebody who is no longer a student', async () => {
      await service.updateRole('user-1', 'RECRUITER', admin);
      expect(subscriptions.stopBillingAfterChange).toHaveBeenCalledWith('user-1', admin);
    });

    it('logs nothing when the role is the same', async () => {
      await service.updateRole('user-1', 'STUDENT', admin);
      expect(auditLogs.log).not.toHaveBeenCalled();
    });

    it('refuses the admin themself and unknown users', async () => {
      await expect(service.updateRole(admin.id, 'STUDENT', admin)).rejects.toThrow(
        BadRequestException,
      );
      user = null;
      await expect(service.updateRole('nope', 'ADMIN', admin)).rejects.toThrow(NotFoundException);
      expect(userRepo.update).not.toHaveBeenCalled();
      expect(auditLogs.log).not.toHaveBeenCalled();
    });
  });

  describe('setStatus', () => {
    it.each([
      ['ACTIVE', 'SUSPENDED', 'USER_SUSPENDED'],
      ['SUSPENDED', 'ACTIVE', 'USER_ACTIVATED'],
    ])('moves %s to %s and logs %s', async (from, to, action) => {
      user!.status = from;
      expect(await service.setStatus('user-1', to, admin)).toMatchObject({ status: to });
      expect(auditLogs.log).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          action,
          actorId: admin.id,
          entityId: 'user-1',
          oldValues: { status: from },
          newValues: { status: to },
        }),
      );
    });

    it('logs nothing when the status is the same', async () => {
      await service.setStatus('user-1', 'ACTIVE', admin);
      expect(auditLogs.log).not.toHaveBeenCalled();
    });

    it('stops admins from suspending themselves', async () => {
      await expect(service.setStatus(admin.id, 'SUSPENDED', admin)).rejects.toThrow(
        BadRequestException,
      );
      expect(userRepo.update).not.toHaveBeenCalled();
    });
  });
});
