import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  FindOptionsWhere,
  ILike,
  In,
  IsNull,
  MoreThanOrEqual,
  Not,
  Repository,
} from 'typeorm';
import { Internship } from './entities/internship.entity.js';
import { InternshipListQueryDto } from './dtos/internship-list-query.dto.js';
import { AlertPreferencesService } from '../alert-preferences/alert-preferences.service.js';
import { Application } from '../applications/entities/application.entity.js';
import { Notification } from '../notifications/entities/notification.entity.js';
import { RECRUITER_ACTIVE } from './recruiter-active.js';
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

const dayInDhaka = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' });

/** A new deadline has to be still to come. An old posting may keep the day it has. */
function readDeadline(value: string, saved?: Date): Date {
  const deadline = new Date(value);
  if (Number.isNaN(deadline.getTime())) {
    throw new BadRequestException('deadline must be a valid ISO date string');
  }
  const kept = saved && dayInDhaka.format(saved) === dayInDhaka.format(deadline);
  if (deadline.getTime() <= Date.now() && !kept) {
    throw new BadRequestException('deadline must be in the future');
  }
  return deadline;
}

@Injectable()
export class InternshipsService {
  constructor(
    @InjectRepository(Internship)
    private readonly repo: Repository<Internship>,
    private readonly recruitersService: RecruitersService,
    private readonly entitlementService: PremiumEntitlementService,
    @InjectRepository(Application)
    private readonly applications: Repository<Application>,
    private readonly alertPreferences: AlertPreferencesService,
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
      ...RECRUITER_ACTIVE,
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
      where: { ...RECRUITER_ACTIVE, id, status: InternshipStatus.ACTIVE },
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

  /**
   * One page of internships with the number of applicants on each: those of one
   * recruiter, or everyone's when `recruiterUserId` is left out (admin). The summary
   * counts the whole scope, whatever the filters are.
   */
  async listInternships(query: InternshipListQueryDto, recruiterUserId?: string) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;
    const scope: FindOptionsWhere<Internship> = recruiterUserId
      ? { recruiter: { userId: recruiterUserId } }
      : {};

    const base: FindOptionsWhere<Internship> = {
      ...scope,
      ...(query.status ? { status: query.status } : {}),
      ...(query.workMode ? { workMode: query.workMode } : {}),
      ...(query.visibility ? { visibility: query.visibility } : {}),
    };
    const search = query.search?.trim();
    const where: FindOptionsWhere<Internship>[] = search
      ? (['title', 'companyName'] as const).map((field) => ({
          ...base,
          [field]: ILike(`%${escapeLike(search)}%`),
        }))
      : [base];

    const [items, total] = await this.repo.findAndCount({
      where,
      order:
        query.sortBy === InternshipSortBy.DEADLINE
          ? { deadline: 'ASC', createdAt: 'DESC' }
          : { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    const [counts, all, open, applicants] = await Promise.all([
      this.countApplicants(items.map((item) => item.id)),
      this.repo.count({ where: scope }),
      this.repo.count({
        where: {
          ...scope,
          status: InternshipStatus.ACTIVE,
          deadline: MoreThanOrEqual(new Date()),
        },
      }),
      // Applications to deleted internships are not counted.
      this.applications.count({
        where: { internship: recruiterUserId ? scope : { id: Not(IsNull()) } },
      }),
    ]);

    return {
      data: items.map((item) => ({
        ...item,
        applicantCount: counts.get(item.id) ?? 0,
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      summary: { all, open, closed: all - open, applicants },
    };
  }

  private async countApplicants(ids: string[]): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const rows = await this.applications.find({
      where: { internshipId: In(ids) },
      select: { id: true, internshipId: true },
    });
    const counts = new Map<string, number>();
    for (const { internshipId } of rows) {
      counts.set(internshipId, (counts.get(internshipId) ?? 0) + 1);
    }
    return counts;
  }

  /** For editing: recruiters may only open their own. */
  async getInternship(user: AuthenticatedUser, id: string): Promise<Internship> {
    const internship = await this.repo.findOne({
      where: { id },
      relations: { recruiter: true },
    });
    if (!internship) {
      throw new NotFoundException('Internship not found');
    }
    if (user.role !== UserRole.ADMIN && internship.recruiter.userId !== user.id) {
      throw new ForbiddenException('You can only view your own internships here');
    }
    const { recruiter: _recruiter, ...rest } = internship;
    return rest as Internship;
  }

  async createInternship(userId: string, dto: CreateInternshipDto): Promise<Internship> {
    const recruiterProfile = await this.recruitersService.getRecruiterProfile(userId);
    if (!recruiterProfile) {
      throw new NotFoundException('Recruiter profile not found');
    }

    const internship = this.repo.create({
      ...dto,
      deadline: readDeadline(dto.deadline),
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
      changes.deadline = readDeadline(deadline, internship.deadline);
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

    const notifications = await this.removalNotices(internship);
    await this.repo.manager.transaction(async (manager) => {
      await manager.delete(Internship, { id });
      if (notifications.length > 0) await manager.insert(Notification, notifications);
    });
  }

  /** Tells the applicants in the app, unless they switched application updates off. */
  private async removalNotices({ id, title, companyName }: Internship) {
    const applications = await this.applications.find({
      where: { internshipId: id },
      relations: { studentProfile: true },
      select: { id: true, studentProfileId: true, studentProfile: { id: true, userId: true } },
    });
    const channels = await this.alertPreferences.channelsFor(
      applications.map(({ studentProfileId }) => studentProfileId),
      'applicationUpdates',
    );
    return applications.flatMap((application) =>
      application.studentProfile && channels.get(application.studentProfileId)?.inApp
        ? [
            {
              recipientUserId: application.studentProfile.userId,
              type: 'INTERNSHIP_REMOVED',
              title: 'Internship removed',
              message: `"${title}" at ${companyName} was removed. You can still open your application.`,
              relatedEntityId: application.id,
            },
          ]
        : [],
    );
  }
}
