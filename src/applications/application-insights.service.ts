import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

import type { RejectionReason } from './constants/rejection-reason.constant.js';

/** A recruiter gets this long to reply before an application counts. */
export const DAYS_TO_REPLY = 7;
/** Older applications say little about how the recruiter works now. */
export const DAYS_COUNTED = 180;
/** With fewer applications, one of them would change the result too much. */
export const MIN_APPLICATIONS = 5;

export interface ReplyStats {
  /** False when there are too few applications to say anything. */
  enoughData: boolean;
  applications: number;
  replied: number;
  /** Days until half of the replies were sent, rounded up. Null without dated replies. */
  medianDays: number | null;
}

/** How many of a student's applications ever got this far. */
export interface ApplicationProgress {
  applied: number;
  reviewed: number;
  shortlisted: number;
  offered: number;
  /** Why they were rejected, the most common reason first. */
  rejectionReasons: { reason: RejectionReason; count: number }[];
}

/** Numbers from the dates that every status change leaves behind. */
@Injectable()
export class ApplicationInsightsService {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * How often and how fast the recruiter of this internship replies, over all of their
   * internships. A reply is the first status change, which the student is told about.
   * This is per recruiter and not per company name, because anyone can type a name.
   */
  async replyStats(internshipId: string): Promise<ReplyStats> {
    const [internship]: { recruiter_id: string }[] =
      await this.dataSource.query(
        'SELECT recruiter_id FROM internships WHERE id = $1',
        [internshipId],
      );
    if (!internship) throw new NotFoundException('Internship not found.');

    const [row]: {
      applications: number;
      replied: number;
      days: number | null;
    }[] = await this.dataSource.query(
      `SELECT count(*)::int AS applications,
                (count(*) FILTER (WHERE a.status <> 'APPLIED'))::int AS replied,
                percentile_cont(0.5) WITHIN GROUP (
                  ORDER BY extract(epoch FROM reply.sent_at - a.applied_at) / 86400
                )::float AS days
           FROM applications a
           JOIN internships i ON i.id = a.internship_id
           LEFT JOIN LATERAL (
             SELECT min(h.created_at) AS sent_at
               FROM application_status_history h
              WHERE h.application_id = a.id AND h.to_status <> 'APPLIED'
           ) reply ON true
          WHERE i.recruiter_id = $1
            AND a.applied_at BETWEEN now() - make_interval(days => $2)
                                 AND now() - make_interval(days => $3)`,
      [internship.recruiter_id, DAYS_COUNTED, DAYS_TO_REPLY],
    );
    return {
      enoughData: row.applications >= MIN_APPLICATIONS,
      applications: row.applications,
      replied: row.replied,
      medianDays: row.days === null ? null : Math.max(1, Math.ceil(row.days)),
    };
  }

  /** The steps the user's applications reached, also when they were rejected later. */
  async progress(userId: string): Promise<ApplicationProgress> {
    const [row]: Omit<ApplicationProgress, 'rejectionReasons'>[] = await this.dataSource.query(
      `SELECT count(*)::int AS applied,
              (count(*) FILTER (WHERE a.status <> 'APPLIED'))::int AS reviewed,
              (count(*) FILTER (WHERE a.status IN ('SHORTLISTED', 'OFFERED') OR EXISTS (
                SELECT 1 FROM application_status_history h
                 WHERE h.application_id = a.id AND h.to_status = 'SHORTLISTED'
              )))::int AS shortlisted,
              (count(*) FILTER (WHERE a.status = 'OFFERED'))::int AS offered
         FROM applications a
         JOIN student_profiles p ON p.id = a.student_profile_id
        WHERE p.user_id = $1 AND p.deleted_at IS NULL`,
      [userId],
    );
    const rejectionReasons: ApplicationProgress['rejectionReasons'] =
      await this.dataSource.query(
        `SELECT h.reason, count(*)::int AS count
           FROM application_status_history h
           JOIN applications a ON a.id = h.application_id
           JOIN student_profiles p ON p.id = a.student_profile_id
          WHERE p.user_id = $1 AND p.deleted_at IS NULL AND h.reason IS NOT NULL
          GROUP BY h.reason
          ORDER BY count DESC, h.reason`,
        [userId],
      );
    return { ...row, rejectionReasons };
  }
}
