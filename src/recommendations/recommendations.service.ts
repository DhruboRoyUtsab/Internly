import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Application } from '../applications/entities/application.entity.js';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { Internship } from '../internships/entities/internship.entity.js';
import {
  InternshipStatus,
  WorkMode,
} from '../internships/enums/internships.enum.js';
import { RECRUITER_ACTIVE } from '../internships/recruiter-active.js';
import { StudentProfiles } from '../student-profile/entity/student-profile.entity.js';
import { mentions, skillsByKey, splitList } from './skill-match.js';

const MAX_RECOMMENDATIONS = 10;
const MAX_GROUPS = 5;

/** Below this many answers, percentages say little and could point to one person. */
export const MIN_APPLICANTS = 5;
/** A university or skill of a single applicant is never shown. */
const MIN_GROUP_SIZE = 2;

export interface RecommendationItem {
  internshipId: string;
  title: string;
  companyName: string;
  location: string | null;
  workMode: WorkMode;
  deadline: Date;
  /** Share of the internship's listed skills that the student has, from 1 to 100. */
  matchScore: number;
  matchingSkills: string[];
  missingSkills: string[];
  explanation: string;
}

export interface InternshipInsights {
  internshipId: string;
  totalApplicants: number;
  openings: number;
  /** Applicants per opening: below 5 is LOW, below 15 is MEDIUM. */
  competitionLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  /** False when both lists are empty because too few applicants filled in their profile. */
  hasEnoughData: boolean;
  topUniversities: { university: string; percentage: number }[];
  topSkillsInPool: { skill: string; percentage: number }[];
  insightsNote: string;
}

function percent(part: number, whole: number): number {
  return Math.round((part / whole) * 100);
}

/** The most common entries. Each map holds what one applicant filled in, by key. */
function mostCommon(
  answers: Map<string, string>[],
): { name: string; percentage: number }[] {
  const given = answers.filter((answer) => answer.size > 0);
  if (given.length < MIN_APPLICANTS) return [];

  const groups = new Map<string, { name: string; count: number }>();
  for (const answer of given) {
    for (const [key, name] of answer) {
      const group = groups.get(key) ?? { name, count: 0 };
      group.count += 1;
      groups.set(key, group);
    }
  }
  return [...groups.values()]
    .filter(({ count }) => count >= MIN_GROUP_SIZE)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, MAX_GROUPS)
    .map(({ name, count }) => ({
      name,
      percentage: percent(count, given.length),
    }));
}

function universityByKey(
  institution: string | null | undefined,
): Map<string, string> {
  const name = (institution ?? '').trim().replace(/\s+/g, ' ');
  return new Map(name ? [[name.toLowerCase(), name]] : []);
}

@Injectable()
export class RecommendationsService {
  constructor(
    @InjectRepository(StudentProfiles)
    private readonly profiles: Repository<StudentProfiles>,
    @InjectRepository(Internship)
    private readonly internships: Repository<Internship>,
    @InjectRepository(Application)
    private readonly applications: Repository<Application>,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  /**
   * Premium-only: open internships that list at least one of the student's skills, best
   * match first. Ones the student applied to are left out.
   */
  async getRecommendations(studentId: string): Promise<{
    studentId: string;
    /** True when the profile has no skills yet, so nothing can be matched. */
    needsSkills: boolean;
    totalRecommended: number;
    recommendations: RecommendationItem[];
  }> {
    const profile = await this.profiles.findOneBy({ userId: studentId });
    const skills = skillsByKey(profile?.skills);
    const interests = splitList(profile?.interests);

    const open =
      profile && skills.size > 0 ? await this.openInternships(profile.id) : [];
    const recommendations = open
      .map((internship) => this.match(internship, skills, interests))
      .filter((match) => match !== null)
      .sort(
        (a, b) =>
          b.item.matchScore - a.item.matchScore ||
          b.item.matchingSkills.length - a.item.matchingSkills.length ||
          Number(b.fitsInterest) - Number(a.fitsInterest) ||
          a.item.deadline.getTime() - b.item.deadline.getTime(),
      )
      .slice(0, MAX_RECOMMENDATIONS)
      .map(({ item }) => item);

    return {
      studentId,
      needsSkills: skills.size === 0,
      totalRecommended: recommendations.length,
      recommendations,
    };
  }

  /** Premium-only: how many students applied to an internship, and what they have in common. */
  async getInternshipInsights(
    internshipId: string,
    studentId: string,
  ): Promise<InternshipInsights> {
    // The same internships that GET /public/internships/:id shows.
    const internship = await this.internships.findOneBy({
      ...RECRUITER_ACTIVE,
      id: internshipId,
      status: InternshipStatus.ACTIVE,
    });
    if (!internship) {
      throw new NotFoundException('Internship not found');
    }

    const applications = await this.applications.find({
      select: {
        id: true,
        studentProfile: { id: true, institution: true, skills: true },
      },
      relations: { studentProfile: true },
      where: { internshipId },
      order: { appliedAt: 'ASC' },
    });
    const applicants = applications.map(({ studentProfile }) => studentProfile);
    const universities = mostCommon(
      applicants.map((a) => universityByKey(a?.institution)),
    );
    const skills = mostCommon(applicants.map((a) => skillsByKey(a?.skills)));

    const total = applications.length;
    const { openings } = internship;
    const perOpening = total / openings;
    const hasEnoughData = universities.length > 0 || skills.length > 0;
    const counts =
      `${total} ${total === 1 ? 'student has' : 'students have'} applied for ` +
      `${openings} ${openings === 1 ? 'opening' : 'openings'}.`;

    await this.auditLogsService.log({
      actorId: studentId,
      actorRole: 'STUDENT',
      action: 'VIEW_INTERNSHIP_INSIGHTS',
      entityName: 'Internship',
      entityId: internshipId,
    });

    return {
      internshipId,
      totalApplicants: total,
      openings,
      competitionLevel:
        perOpening < 5 ? 'LOW' : perOpening < 15 ? 'MEDIUM' : 'HIGH',
      hasEnoughData,
      topUniversities: universities.map(({ name, percentage }) => ({
        university: name,
        percentage,
      })),
      topSkillsInPool: skills.map(({ name, percentage }) => ({
        skill: name,
        percentage,
      })),
      insightsNote: hasEnoughData
        ? counts
        : `${counts} There is not enough data yet to show their universities and skills.`,
    };
  }

  private openInternships(studentProfileId: string): Promise<Internship[]> {
    return this.internships
      .createQueryBuilder('i')
      .innerJoin('i.recruiter', 'r')
      .innerJoin('r.user', 'u', "u.status = 'ACTIVE' AND u.role = 'RECRUITER' AND u.deleteAt IS NULL")
      .where('i.status = :status', { status: InternshipStatus.ACTIVE })
      .andWhere('i.deadline >= :now', { now: new Date() })
      .andWhere('i.skills IS NOT NULL')
      .andWhere((qb) => {
        const applied = qb
          .subQuery()
          .select('1')
          .from(Application, 'a')
          .where('a.internshipId = i.id')
          .andWhere('a.studentProfileId = :studentProfileId')
          .getQuery();
        return `NOT EXISTS ${applied}`;
      })
      .setParameter('studentProfileId', studentProfileId)
      .getMany();
  }

  private match(
    internship: Internship,
    studentSkills: Map<string, string>,
    interests: string[],
  ): { item: RecommendationItem; fitsInterest: boolean } | null {
    const listed = [...skillsByKey(internship.skills)];
    const matchingSkills = listed
      .filter(([key]) => studentSkills.has(key))
      .map(([, name]) => name);
    if (matchingSkills.length === 0) return null;

    const missingSkills = listed
      .filter(([key]) => !studentSkills.has(key))
      .map(([, name]) => name);
    const interest = interests.find((phrase) =>
      mentions(internship.title, phrase),
    );

    const explanation = [
      missingSkills.length === 0
        ? `You have every skill this internship lists: ${matchingSkills.join(', ')}.`
        : `You have ${matchingSkills.length} of the ${listed.length} skills this internship lists: ` +
          `${matchingSkills.join(', ')}. Not in your profile: ${missingSkills.join(', ')}.`,
      ...(interest ? [`It also fits your interest in ${interest}.`] : []),
    ].join(' ');

    return {
      fitsInterest: interest !== undefined,
      item: {
        internshipId: internship.id,
        title: internship.title,
        companyName: internship.companyName,
        location: internship.location,
        workMode: internship.workMode,
        deadline: internship.deadline,
        matchScore: percent(matchingSkills.length, listed.length),
        matchingSkills,
        missingSkills,
        explanation,
      },
    };
  }
}
