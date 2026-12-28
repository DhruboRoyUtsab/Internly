import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  FindOptionsWhere,
  ILike,
  MoreThanOrEqual,
  Repository,
} from 'typeorm';
import { Internship } from './entities/internship.entity.js';
import { CreateInternshipDto } from './dtos/create.internship.dto.js';
import { UpdateInternshipDto } from './dtos/update.internship.dto.js';
import { PublicInternshipQueryDto } from './dtos/public-internship-query.dto.js';
import {
  InternshipSortBy,
  InternshipStatus,
} from './enums/internships.enum.js';
import {
  PublicAccessTier,
  PublicInternshipAccess,
  PublicInternshipView,
  buildAccess,
  toPublicView,
} from './public-internship.view.js';
import { RecruitersService } from '../recruiters/recruiters.service.js';
import { PremiumEntitlementService } from '../subscriptions/premium-entitlement.service.js';
import { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';
import { UserRole } from '../common/enums/user-role.enum.js';

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

@Injectable()
export class InternshipsService {
  constructor(
    @InjectRepository(Internship)
    private readonly repo: Repository<Internship>,
    private readonly recruitersService: RecruitersService,
    private readonly entitlementService: PremiumEntitlementService,
  ) {}

  /**
   * Works out what a (possibly anonymous) viewer may see on the public
   * endpoints: students need an active Premium subscription for full details.
   */
  async resolvePublicAccess(
    viewer?: AuthenticatedUser,
  ): Promise<PublicInternshipAccess> {
    if (!viewer) {
      return buildAccess(PublicAccessTier.GUEST);
    }
    if (viewer.role === UserRole.ADMIN || viewer.role === UserRole.RECRUITER) {
      return buildAccess(PublicAccessTier.STAFF);
    }
    const isPremium = await this.entitlementService.isStudentPremium(viewer.id);
    return buildAccess(isPremium ? PublicAccessTier.PREMIUM : PublicAccessTier.FREE);
  }

  async getPublicInternships(
    viewer: AuthenticatedUser | undefined,
    query: PublicInternshipQueryDto,
  ): Promise<{
    data: PublicInternshipView[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    access: PublicInternshipAccess;
  }> {
    const access = await this.resolvePublicAccess(viewer);
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;

    const base: FindOptionsWhere<Internship> = {
      status: InternshipStatus.ACTIVE,
      deadline: MoreThanOrEqual(new Date()),
      ...(query.workMode ? { workMode: query.workMode } : {}),
      ...(query.location?.trim()
        ? { location: ILike(`%${escapeLike(query.location.trim())}%`) }
        : {}),
    };

    const search = query.search?.trim();
    const where: FindOptionsWhere<Internship>[] = search
      ? (['title', 'companyName', 'skills'] as const).map((field) => ({
          ...base,
          [field]: ILike(`%${escapeLike(search)}%`),
        }))
      : [base];

    const [items, total] = await this.repo.findAndCount({
      where,
      relations: access.hasFullAccess ? { recruiter: { user: true } } : {},
      order:
        query.sortBy === InternshipSortBy.DEADLINE
          ? { deadline: 'ASC', createdAt: 'DESC' }
          : { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return {
      data: items.map((item) => toPublicView(item, access.hasFullAccess)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      access,
    };
  }

  async getPublicInternship(
    viewer: AuthenticatedUser | undefined,
    id: string,
  ): Promise<{ access: PublicInternshipAccess; internship: PublicInternshipView }> {
    const access = await this.resolvePublicAccess(viewer);
    const internship = await this.repo.findOne({
      where: { id, status: InternshipStatus.ACTIVE },
      relations: access.hasFullAccess ? { recruiter: { user: true } } : {},
    });
    if (!internship) {
      throw new NotFoundException('Internship not found');
    }
    return {
      access,
      internship: toPublicView(internship, access.hasFullAccess),
    };
  }

  async getInternships(): Promise<Internship[]> {
    return await this.repo.find({
      order: { createdAt: 'DESC' },
    });
  }

  async getInternship(id: string): Promise<Internship> {
    const internship = await this.repo.findOne({ where: { id } });
    if (!internship) {
      throw new NotFoundException('Internship not found');
    }
    return internship;
  }

  async createInternship(userId: string, dto: CreateInternshipDto): Promise<Internship> {
    const recruiterProfile = await this.recruitersService.getRecruiterProfile(userId);
    if (!recruiterProfile) {
      throw new NotFoundException('Recruiter profile not found');
    }

    const internship = this.repo.create({
      ...dto,
      deadline: new Date(dto.deadline),
      recruiter: recruiterProfile,
    });
    return await this.repo.save(internship);
  }

  async updateInternship(
    user: AuthenticatedUser,
    id: string,
    dto: UpdateInternshipDto,
  ): Promise<Internship | null> {
    const internship = await this.repo.findOne({
      where: { id },
      relations: { recruiter: true },
    });
    if (!internship) {
      throw new NotFoundException('Internship not found');
    }

    if (
      user.role !== UserRole.ADMIN &&
      internship.recruiter.userId !== user.id
    ) {
      throw new ForbiddenException('You can only update your own internships');
    }

    const { deadline, ...rest } = dto;
    const changes: Record<string, unknown> = Object.fromEntries(
      Object.entries(rest).filter(([, value]) => value !== undefined),
    );
    if (deadline !== undefined) {
      changes.deadline = new Date(deadline);
    }

    // An empty PATCH body would make TypeORM throw UpdateValuesMissingError (500).
    if (Object.keys(changes).length > 0) {
      await this.repo.update({ id }, changes);
    }

    return await this.repo.findOne({ where: { id } });
  }


  async deleteInternship(user: AuthenticatedUser, id: string): Promise<void> {
    const internship = await this.repo.findOne({
      where: { id },
      relations: { recruiter: true },
    });
    if (!internship) {
      throw new NotFoundException('Internship not found');
    }

    if (
      user.role !== UserRole.ADMIN &&
      internship.recruiter.userId !== user.id
    ) {
      throw new ForbiddenException('You can only delete your own internships');
    }

    await this.repo.delete({ id });
  }
}
