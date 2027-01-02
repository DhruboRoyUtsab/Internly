import { BadRequestException, NotFoundException } from '@nestjs/common';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';
import { UsersService } from './users.service.js';

const admin: AuthenticatedUser = { id: 'admin-1', email: 'a@x.test', role: UserRole.ADMIN };
const user = { id: 'user-1', email: 'u@x.test', role: 'STUDENT', status: 'ACTIVE' };

describe('UsersService', () => {
  let service: UsersService;
  let userRepo: any;
  let auditLogs: any;
  let subscriptions: any;

  beforeEach(() => {
    userRepo = {
      findOneBy: vi.fn().mockResolvedValue(user),
      findOne: vi.fn().mockResolvedValue(user),
      delete: vi.fn().mockResolvedValue({ affected: 1 }),
      softDelete: vi.fn().mockResolvedValue({ affected: 1 }),
    };
    auditLogs = { log: vi.fn() };
    subscriptions = { stopBilling: vi.fn(), stopBillingAfterChange: vi.fn() };
    service = new UsersService(userRepo, auditLogs, subscriptions);
  });

  it('answers 404 for an unknown user', async () => {
    expect(await service.getUserById('user-1')).toBe(user);
    userRepo.findOneBy.mockResolvedValue(null);
    await expect(service.getUserById('nope')).rejects.toThrow(NotFoundException);
  });

  it('does not erase a user whose subscription would go on charging', async () => {
    subscriptions.stopBilling.mockRejectedValue(new BadRequestException('Stripe error'));
    await expect(service.deleteUser('user-1', admin)).rejects.toThrow('Stripe error');
    expect(userRepo.delete).not.toHaveBeenCalled();
  });

  describe.each([
    ['deleteUser', 'delete', 'USER_DELETED'],
    ['deleteUserSoft', 'softDelete', 'USER_HIDDEN'],
  ] as const)('%s', (method, repoMethod, action) => {
    it('removes the user and logs who it was', async () => {
      expect(await service[method]('user-1', admin)).toContain('deleted Successfully');
      expect(userRepo[repoMethod]).toHaveBeenCalledWith('user-1');
      expect(auditLogs.log).toHaveBeenCalledExactlyOnceWith({
        actorId: admin.id,
        actorEmail: admin.email,
        actorRole: 'ADMIN',
        action,
        entityName: 'User',
        entityId: 'user-1',
        oldValues: { email: user.email, role: 'STUDENT', status: 'ACTIVE' },
      });
    });

    it('answers 404 and logs nothing when there was nobody to remove', async () => {
      userRepo.findOne.mockResolvedValue(null);
      userRepo[repoMethod].mockResolvedValue({ affected: 0 });
      await expect(service[method]('nope', admin)).rejects.toThrow(NotFoundException);
      expect(auditLogs.log).not.toHaveBeenCalled();
    });

    it('refuses the admin themself', async () => {
      await expect(service[method](admin.id, admin)).rejects.toThrow(BadRequestException);
      expect(userRepo[repoMethod]).not.toHaveBeenCalled();
    });
  });
});
