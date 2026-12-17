import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Users } from '../users/entity/user.entity.js';
import { RecruiterProfileEntities } from '../recruiters/entities/recruiter.profile.entities.js';
import { StudentProfiles } from '../student-profile/entity/student-profile.entity.js';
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

  async updateRole(id: string, role: string, adminId: string): Promise<Users> {
    if (id === adminId) {
      throw new BadRequestException('You can not change your own role');
    }
    await this.getById(id);
    await this.userRepo.update({ id }, { role });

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
    if (role === 'STUDENT' && !(await this.studentProfileRepo.existsBy({ userId: id }))) {
      await this.studentProfileRepo.save(this.studentProfileRepo.create({ userId: id }));
    }

    return this.getById(id);
  }

  async setStatus(id: string, status: string, adminId: string): Promise<Users> {
    if (id === adminId && status === 'SUSPENDED') {
      throw new BadRequestException('You cannot suspend your own account');
    }
    await this.getById(id);

    await this.userRepo.update({ id }, { status });

    return this.getById(id);
  }

  private async getById(id: string): Promise<Users> {
    const user = await this.userRepo.findOneBy({ id });

    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }
}
