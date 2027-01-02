import { NotFoundException } from '@nestjs/common';
import { RecommendationsService } from './recommendations.service.js';

const internship = (values: object) => ({
  id: 'i1',
  title: 'Backend Intern',
  companyName: 'Novatech',
  location: null,
  workMode: 'REMOTE',
  deadline: new Date('2099-01-01'),
  skills: 'Node.js, SQL',
  openings: 1,
  ...values,
});
const applicant = (
  institution: string | null,
  skills: string | null = null,
) => ({
  studentProfile: { institution, skills },
});

function setUp(data: {
  profile?: object | null;
  open?: object[];
  found?: object | null;
  applicants?: object[];
}) {
  const query: Record<string, unknown> = {
    getMany: async () => data.open ?? [],
  };
  for (const method of ['where', 'andWhere', 'setParameter'])
    query[method] = () => query;
  const createQueryBuilder = vi.fn(() => query);
  const log = vi.fn(async (_entry: object) => undefined);
  const service = new RecommendationsService(
    { findOneBy: async () => data.profile ?? null } as never,
    { createQueryBuilder, findOneBy: async () => data.found ?? null } as never,
    { find: async () => data.applicants ?? [] } as never,
    { log } as never,
  );
  return { service, createQueryBuilder, log };
}

describe('RecommendationsService', () => {
  describe('recommendations', () => {
    it('scores by the share of listed skills, best first, and explains it', async () => {
      const { service, log } = setUp({
        profile: { id: 'p1', skills: 'nodejs, sql', interests: 'Backend' },
        open: [
          internship({
            id: 'half',
            title: 'Web Intern',
            skills: 'SQL, Docker',
          }),
          internship({ id: 'none', skills: 'Figma' }),
          internship({ id: 'full' }),
        ],
      });
      const result = await service.getRecommendations('u1');

      expect(result).toMatchObject({ needsSkills: false, totalRecommended: 2 });
      expect(result.recommendations).toMatchObject([
        {
          internshipId: 'full',
          matchScore: 100,
          missingSkills: [],
          explanation:
            'You have every skill this internship lists: Node.js, SQL. It also fits your interest in Backend.',
        },
        {
          internshipId: 'half',
          matchScore: 50,
          matchingSkills: ['SQL'],
          missingSkills: ['Docker'],
          explanation:
            'You have 1 of the 2 skills this internship lists: SQL. Not in your profile: Docker.',
        },
      ]);
      expect(log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'VIEW_PREMIUM_RECOMMENDATIONS',
          newValues: { count: 2 },
        }),
      );
    });

    it('breaks ties by number of skills, then interest, then deadline', async () => {
      const { service } = setUp({
        profile: { id: 'p1', skills: 'Node, SQL', interests: 'databases' },
        open: [
          internship({ id: 'late', skills: 'SQL' }),
          internship({
            id: 'soon',
            skills: 'SQL',
            deadline: new Date('2098-01-01'),
          }),
          internship({
            id: 'interest',
            skills: 'SQL',
            title: 'Databases Intern',
          }),
          internship({ id: 'two' }),
        ],
      });
      const { recommendations } = await service.getRecommendations('u1');
      expect(recommendations.map((item) => item.internshipId)).toEqual([
        'two',
        'interest',
        'soon',
        'late',
      ]);
    });

    it('returns ten at most', async () => {
      const { service } = setUp({
        profile: { id: 'p1', skills: 'SQL' },
        open: Array.from({ length: 12 }, () => internship({})),
      });
      expect(
        (await service.getRecommendations('u1')).recommendations,
      ).toHaveLength(10);
    });

    it.each([null, { id: 'p1', skills: null }, { id: 'p1', skills: ' , ' }])(
      'asks for skills when the profile is %j',
      async (profile) => {
        const { service, createQueryBuilder } = setUp({ profile });
        expect(await service.getRecommendations('u1')).toMatchObject({
          needsSkills: true,
          recommendations: [],
        });
        expect(createQueryBuilder).not.toHaveBeenCalled();
      },
    );
  });

  describe('insights', () => {
    it('refuses an unknown internship and logs nothing', async () => {
      const { service, log } = setUp({ found: null });
      await expect(service.getInternshipInsights('x', 'u1')).rejects.toThrow(
        NotFoundException,
      );
      expect(log).not.toHaveBeenCalled();
    });

    it('counts applicants but hides who they are when there are few', async () => {
      const { service } = setUp({
        found: internship({}),
        applicants: Array.from({ length: 4 }, () =>
          applicant('BRAC University', 'SQL'),
        ),
      });
      expect(await service.getInternshipInsights('i1', 'u1')).toMatchObject({
        totalApplicants: 4,
        competitionLevel: 'LOW',
        hasEnoughData: false,
        topUniversities: [],
        topSkillsInPool: [],
        insightsNote:
          '4 students have applied for 1 opening. There is not enough data yet to show their universities and skills.',
      });
    });

    it('groups spellings, and leaves out empty profiles and groups of one', async () => {
      const { service } = setUp({
        found: internship({ openings: 2 }),
        applicants: [
          applicant('BRAC University', 'Node.js, SQL'),
          applicant('brac  university ', 'nodejs'),
          applicant('BRAC University', 'SQL'),
          applicant('North South University'),
          applicant('North South University'),
          applicant('AIUB'),
          applicant(null),
          { studentProfile: null },
        ],
      });
      expect(await service.getInternshipInsights('i1', 'u1')).toMatchObject({
        totalApplicants: 8,
        hasEnoughData: true,
        topUniversities: [
          { university: 'BRAC University', percentage: 50 },
          { university: 'North South University', percentage: 33 },
        ],
        // Only three applicants listed skills.
        topSkillsInPool: [],
        insightsNote: '8 students have applied for 2 openings.',
      });
    });

    it.each([
      [4, 1, 'LOW'],
      [5, 1, 'MEDIUM'],
      [15, 1, 'HIGH'],
      [15, 5, 'LOW'],
    ])(
      '%i applicants for %i openings is %s',
      async (count, openings, level) => {
        const { service } = setUp({
          found: internship({ openings }),
          applicants: Array.from({ length: count }, () => applicant(null)),
        });
        expect(
          (await service.getInternshipInsights('i1', 'u1')).competitionLevel,
        ).toBe(level);
      },
    );
  });
});
