import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { InternshipsService } from './internships.service.js';
import {
  InternshipSortBy,
  InternshipStatus,
  InternshipVisibility,
  WorkMode,
} from './enums/internships.enum.js';
import { PublicAccessTier } from './public-internship.view.js';
import { UserRole } from '../common/enums/user-role.enum.js';

const internship = () => ({
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Backend Engineering Intern',
  companyName: 'Acme',
  description: 'Build and maintain NestJS services. '.repeat(10),
  location: 'Dhaka',
  workMode: WorkMode.HYBRID,
  duration: '3 months',
  stipend: '15000.00',
  openings: 2,
  skills: 'TypeScript, PostgreSQL',
  status: InternshipStatus.ACTIVE,
  visibility: InternshipVisibility.PREMIUM_EXCLUSIVE,
  deadline: new Date(Date.now() + 86_400_000),
  createdAt: new Date(),
  updatedAt: new Date(),
  recruiter: {
    bio: 'Hiring lead',
    ImageURL: null,
    user: { fullName: 'Rita Recruiter' },
  },
});

const student = { id: 'student-1', email: 's@x.test', role: UserRole.STUDENT };

describe('InternshipsService (public endpoints)', () => {
  let service: InternshipsService;
  let repo: { findAndCount: ReturnType<typeof vi.fn>; findOne: ReturnType<typeof vi.fn> };
  let entitlement: { isStudentPremium: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    repo = {
      findAndCount: vi.fn().mockResolvedValue([[internship()], 1]),
      findOne: vi.fn().mockResolvedValue(internship()),
    };
    entitlement = { isStudentPremium: vi.fn().mockResolvedValue(false) };
    service = new InternshipsService(repo as any, {} as any, entitlement as any, {} as any);
  });

  it('gives guests a locked preview without premium-only fields', async () => {
    const res = await service.getPublicInternships(undefined, {});

    expect(res.access.tier).toBe(PublicAccessTier.GUEST);
    expect(res.access.hasFullAccess).toBe(false);
    expect(entitlement.isStudentPremium).not.toHaveBeenCalled();

    const [item] = res.data as any[];
    expect(item.isLocked).toBe(true);
    expect(item.isPremiumExclusive).toBe(true);
    expect(item.descriptionPreview.length).toBeLessThanOrEqual(161);
    for (const field of ['description', 'stipend', 'openings', 'skills', 'recruiter']) {
      expect(item).not.toHaveProperty(field);
    }
    expect(res.total).toBe(1);
    expect(res.totalPages).toBe(1);
  });

  it('gives free students a locked preview', async () => {
    const res = await service.getPublicInternship(student, internship().id);

    expect(entitlement.isStudentPremium).toHaveBeenCalledWith('student-1');
    expect(res.access.tier).toBe(PublicAccessTier.FREE);
    expect(res.access.upgradeMessage).toMatch(/Premium/);
    expect(res.internship.isLocked).toBe(true);
    expect(res.internship).not.toHaveProperty('stipend');
  });

  it('gives premium students full details with numeric stipend and recruiter', async () => {
    entitlement.isStudentPremium.mockResolvedValue(true);

    const res = await service.getPublicInternship(student, internship().id);

    expect(res.access.tier).toBe(PublicAccessTier.PREMIUM);
    expect(res.internship).toMatchObject({
      isLocked: false,
      stipend: 15000,
      openings: 2,
      skills: 'TypeScript, PostgreSQL',
      recruiter: { fullName: 'Rita Recruiter', bio: 'Hiring lead', imageUrl: null },
    });
    expect(repo.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ relations: { recruiter: { user: true } } }),
    );
  });

  it('gives recruiters and admins full details without a subscription lookup', async () => {
    for (const role of [UserRole.RECRUITER, UserRole.ADMIN]) {
      const res = await service.getPublicInternships({ ...student, role }, {});
      expect(res.access.tier).toBe(PublicAccessTier.STAFF);
      expect((res.data[0] as any).isLocked).toBe(false);
    }
    expect(entitlement.isStudentPremium).not.toHaveBeenCalled();
  });

  it('only lists active, unexpired internships and applies filters, search and paging', async () => {
    await service.getPublicInternships(undefined, {
      page: 2,
      limit: 5,
      search: '50%_off',
      workMode: WorkMode.REMOTE,
      sortBy: InternshipSortBy.DEADLINE,
    });

    const options = repo.findAndCount.mock.calls[0][0];
    expect(options.skip).toBe(5);
    expect(options.take).toBe(5);
    expect(options.order).toEqual({ deadline: 'ASC', createdAt: 'DESC' });
    expect(options.where).toHaveLength(3);
    for (const clause of options.where) {
      expect(clause.status).toBe(InternshipStatus.ACTIVE);
      expect(clause.workMode).toBe(WorkMode.REMOTE);
      expect(clause.deadline).toBeDefined();
    }
    // LIKE wildcards in the user's search text are escaped.
    expect(options.where[0].title.value).toBe('%50\\%\\_off%');
  });

  it('returns 404 for a missing or inactive internship', async () => {
    repo.findOne.mockResolvedValue(null);
    await expect(service.getPublicInternship(undefined, 'x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('InternshipsService (recruiter and admin lists)', () => {
  const owner = { id: 'user-1', email: 'r@x.test', role: UserRole.RECRUITER };
  const admin = { id: 'admin-1', email: 'a@x.test', role: UserRole.ADMIN };
  const owned = () => ({ ...internship(), recruiter: { userId: owner.id } });
  let repo: any;
  let applications: any;
  let service: InternshipsService;

  beforeEach(() => {
    repo = {
      findAndCount: vi.fn().mockResolvedValue([[owned()], 11]),
      count: vi.fn().mockResolvedValueOnce(5).mockResolvedValueOnce(3),
      findOne: vi.fn().mockResolvedValue(owned()),
    };
    applications = {
      find: vi.fn().mockResolvedValue([
        { id: 'a', internshipId: owned().id },
        { id: 'b', internshipId: owned().id },
      ]),
      count: vi.fn().mockResolvedValue(7),
    };
    service = new InternshipsService(repo, {} as any, {} as any, applications);
  });

  it('limits a recruiter to their own posts, with counts and a summary', async () => {
    const res = await service.listInternships(
      { page: 2, limit: 5, search: 'dev', status: InternshipStatus.ACTIVE },
      owner.id,
    );

    const options = repo.findAndCount.mock.calls[0][0];
    expect(options.skip).toBe(5);
    for (const clause of options.where) {
      expect(clause.recruiter).toEqual({ userId: owner.id });
      expect(clause.status).toBe(InternshipStatus.ACTIVE);
    }
    expect(res.data[0].applicantCount).toBe(2);
    expect(res.totalPages).toBe(3);
    expect(res.summary).toEqual({ all: 5, open: 3, closed: 2, applicants: 7 });
  });

  it('lists every recruiter’s posts when no recruiter is given', async () => {
    await service.listInternships({});

    expect(repo.findAndCount.mock.calls[0][0].where).toEqual([{}]);
  });

  it('shows one internship only to its recruiter or an admin', async () => {
    await expect(service.getInternship(owner, 'x')).resolves.not.toHaveProperty('recruiter');
    await expect(service.getInternship(admin, 'x')).resolves.toBeDefined();
    await expect(
      service.getInternship({ ...owner, id: 'someone-else' }, 'x'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
