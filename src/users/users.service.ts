import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Users } from './entity/user.entity.js';
import { Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { actorOf } from '../audit-logs/actor.js';
import { SubscriptionsService } from '../subscriptions/subscriptions.service.js';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(Users) private readonly userRepo: Repository<Users>,
    private readonly auditLogs: AuditLogsService,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  async getUserById(id: string): Promise<Users> {
    const user = await this.userRepo.findOneBy({ id });

    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  async deleteUser(id: string, admin: AuthenticatedUser): Promise<string> {
    this.assertNotSelf(id, admin);
    const user = await this.userRepo.findOne({ where: { id }, withDeleted: true });
    // First, because the subscription is erased with the user.
    if (user) await this.subscriptions.stopBilling(id, admin, { now: true });
    const res = (await this.userRepo.delete(id)).affected;

    if (user && res != null && res > 0) {
      await this.logRemoval(admin, 'USER_DELETED', user);
      return `User deleted Successfully id ${id}`;
    }
    throw new NotFoundException('User not found');
  }

  async deleteUserSoft(id: string, admin: AuthenticatedUser): Promise<string> {
    this.assertNotSelf(id, admin);
    const user = await this.userRepo.findOne({ where: { id } });
    const res = (await this.userRepo.softDelete(id)).affected;

    if (user && res != null && res > 0) {
      await this.logRemoval(admin, 'USER_HIDDEN', user);
      await this.subscriptions.stopBillingAfterChange(id, admin);
      return `User deleted Successfully id ${id}`;
    }
    throw new NotFoundException('User not found');
  }

  /** Same rule as for roles and suspension. It also keeps the last admin in place. */
  private assertNotSelf(id: string, admin: AuthenticatedUser): void {
    if (id === admin.id) {
      throw new BadRequestException('You cannot delete your own account');
    }
  }

  private async logRemoval(admin: AuthenticatedUser, action: string, user: Users): Promise<void> {
    await this.auditLogs.log({
      ...actorOf(admin),
      action,
      entityName: 'User',
      entityId: user.id,
      // Without the email nobody could tell later which account this was.
      oldValues: { email: user.email, role: user.role, status: user.status },
    });
  }
}
