import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { APPLICATION_STATUSES } from '../applications/constants/application-status.constant.js';

export interface RecruiterDashboard {
  open: number;
  closed: number;
  applicants: number;
  /** Applications nobody has looked at yet. */
  waiting: number;
  /** The last six weeks, oldest first; `week` is the Monday, "2026-11-16". */
  weekly: { week: string; count: number }[];
  byStatus: { status: string; count: number }[];
}

// Weeks start at midnight on Monday in Bangladesh, not in the server's time zone.
const TIME_ZONE = 'Asia/Dhaka';

/** Applications to the internships of the recruiter whose user id is $1. */
const OWN_APPLICATIONS = `
  SELECT a.status, a.applied_at
  FROM applications a
  JOIN internships i ON i.id = a.internship_id
  JOIN recruiter_profile r ON r.id = i.recruiter_id
  WHERE r.user_id = $1`;

@Injectable()
export class RecruiterDashboardService {
  constructor(private readonly dataSource: DataSource) {}

  async getDashboard(userId: string): Promise<RecruiterDashboard> {
    const [[internships], statuses, weekly] = await Promise.all([
      this.dataSource.query(
        `
        SELECT
          COUNT(*) FILTER (WHERE i.status = 'ACTIVE' AND i.deadline >= now())::int AS open,
          COUNT(*) FILTER (WHERE i.status <> 'ACTIVE' OR i.deadline < now())::int AS closed
        FROM internships i
        JOIN recruiter_profile r ON r.id = i.recruiter_id
        WHERE r.user_id = $1`,
        [userId],
      ),
      this.dataSource.query(
        `SELECT status, COUNT(*)::int AS count FROM (${OWN_APPLICATIONS}) own GROUP BY status`,
        [userId],
      ),
      this.dataSource.query(
        `
        SELECT to_char(w.start, 'YYYY-MM-DD') AS week, COUNT(own.applied_at)::int AS count
        FROM generate_series(
          date_trunc('week', now() AT TIME ZONE '${TIME_ZONE}') - interval '5 weeks',
          date_trunc('week', now() AT TIME ZONE '${TIME_ZONE}'),
          interval '1 week'
        ) AS w(start)
        LEFT JOIN (${OWN_APPLICATIONS}) own
          ON date_trunc('week', own.applied_at AT TIME ZONE '${TIME_ZONE}') = w.start
        GROUP BY w.start
        ORDER BY w.start`,
        [userId],
      ),
    ]);

    const counts = new Map<string, number>(
      (statuses as { status: string; count: number }[]).map((row) => [row.status, row.count]),
    );
    const byStatus = APPLICATION_STATUSES.map((status) => ({
      status,
      count: counts.get(status) ?? 0,
    }));

    return {
      open: internships.open,
      closed: internships.closed,
      applicants: byStatus.reduce((sum, { count }) => sum + count, 0),
      waiting: counts.get('APPLIED') ?? 0,
      weekly,
      byStatus,
    };
  }
}
