import { IsNull } from 'typeorm';
import type { FindOptionsWhere } from 'typeorm';
import type { Internship } from './entities/internship.entity.js';

/**
 * Internships of suspended or hidden recruiters are not shown to students. Nor are those of
 * people who are no longer recruiters, since nobody can review the applicants.
 */
export const RECRUITER_ACTIVE = {
  recruiter: { user: { status: 'ACTIVE', role: 'RECRUITER', deleteAt: IsNull() } },
} satisfies FindOptionsWhere<Internship>;
