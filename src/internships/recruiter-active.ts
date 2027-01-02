import { IsNull } from 'typeorm';
import type { FindOptionsWhere } from 'typeorm';
import type { Internship } from './entities/internship.entity.js';

/** Internships of suspended or hidden recruiters are not shown to students. */
export const RECRUITER_ACTIVE = {
  recruiter: { user: { status: 'ACTIVE', deleteAt: IsNull() } },
} satisfies FindOptionsWhere<Internship>;
