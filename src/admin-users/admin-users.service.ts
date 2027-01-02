import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Users } from '../users/entity/user.entity.js';
import { RecruiterProfileEntities } from '../recruiters/entities/recruiter.profile.entities.js';
import { StudentProfiles } from '../student-profile/entity/student-profile.entity.js';
import { actorOf } from '../audit-logs/actor.js';
import { BLANK_PROFILE } from '../student-profile/blank-profile.js';
import { SubscriptionsService } from '../subscriptions/subscriptions.service.js';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';
import {
  AdminListUserDto,
  PaginationMeta,
} from '../users/dto/admin-list-users.dto.js';

@Injectable()
export class AdminUsersService {
  constructor(
    @InjectRepository(Users) private readonly userRepo: Repository<Users>,
    @InjectRepository(RecruiterProfileEntities)
    private readonly recruiterRepo: Repository<RecruiterProfileEntities>,
    @InjectRepository(StudentProfiles)
    private readonly studentProfileRepo: Repository<StudentProfiles>,
    private readonly auditLogs: AuditLogsService,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  async listUsers(
    query: AdminListUserDto,
  ): Promise<{ items: Users[]; meta: PaginationMeta }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;

    const qb = this.userRepo
      .createQueryBuilder('u')
      .orderBy('u.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (query.role) {
      qb.andWhere('u.role = :role', { role: query.role });
    }
    if (query.status) {
      qb.andWhere('u.status = :status', { status: query.status });
    }
    if (query.q) {
      // Escape LIKE wildcards so "_" or "%" in a search match literally.
      const q = query.q.replace(/[\\%_]/g, (ch) => `\\${ch}`);
      qb.andWhere('(u.email ILIKE :q OR u.fullName ILIKE :q)', {
        q: `%${q}%`,
      });
    }
    const [users, total] = await qb.getManyAndCount();

    return {
      items: users,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async updateRole(id: string, role: string, admin: AuthenticatedUser): Promise<Users> {
    if (id === admin.id) {
      throw new BadRequestException('You can not change your own role');
    }
    const user = await this.getById(id);

    // Signup creates a profile for the chosen role; a role change didn't, so a
    // user promoted to RECRUITER got "Recruiter profile not found" when posting
    // internships (and a new STUDENT couldn't apply or save anything).
    if (role === 'RECRUITER' && !(await this.recruiterRepo.existsBy({ userId: id }))) {
      await this.recruiterRepo.save(
        this.recruiterRepo.create({
          userId: id,
          recruiterId: `REC-${Math.floor(1000 + Math.random() * 9000)}`,
        }),
      );
    }
    if (role === 'STUDENT') {
      // user_id is unique even for hidden rows, so a hidden profile is reused, empty.
      const profile = await this.studentProfileRepo.findOne({
        where: { userId: id },
        withDeleted: true,
      });
      if (!profile) {
        await this.studentProfileRepo.save(this.studentProfileRepo.create({ userId: id }));
      } else if (profile.deleteAt) {
        await this.studentProfileRepo.update(profile.id, BLANK_PROFILE as object);
      }
    }
    // After the profile, so that nobody ends up with a role but no profile for it.
    await this.userRepo.update({ id }, { role });

    if (user.role !== role) {
      await this.logChange(admin, id, 'USER_ROLE_CHANGED', { role: user.role }, { role });
    }
    // Premium is for students, and only they can open the page to cancel it.
    if (role !== 'STUDENT') await this.subscriptions.stopBillingAfterChange(id, admin);
    return this.getById(id);
  }

  async setStatus(id: string, status: string, admin: AuthenticatedUser): Promise<Users> {
    if (id === admin.id && status === 'SUSPENDED') {
      throw new BadRequestException('You cannot suspend your own account');
    }
    const user = await this.getById(id);

    await this.userRepo.update({ id }, { status });

    if (user.status !== status) {
      const action = status === 'SUSPENDED' ? 'USER_SUSPENDED' : 'USER_ACTIVATED';
      await this.logChange(admin, id, action, { status: user.status }, { status });
    }
    if (status === 'SUSPENDED') await this.subscriptions.stopBillingAfterChange(id, admin);
    return this.getById(id);
  }

  private async logChange(
    admin: AuthenticatedUser,
    userId: string,
    action: string,
    oldValues: Record<string, string>,
    newValues: Record<string, string>,
  ): Promise<void> {
    await this.auditLogs.log({
      ...actorOf(admin),
      action,
      entityName: 'User',
      entityId: userId,
      oldValues,
      newValues,
    });
  }

  private async getById(id: string): Promise<Users> {
    const user = await this.userRepo.findOneBy({ id });

    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }
}
