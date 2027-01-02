import { Injectable, Logger } from '@nestjs/common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { Notification } from '../notifications/entities/notification.entity.js';
import { DAYS_COUNTED, DAYS_TO_REPLY } from './application-insights.service.js';

const HOUR = 3_600_000;

interface WaitingApplication {
  user_id: string;
  internship_id: string;
  title: string;
}

/**
 * Tells recruiters which applications still wait for a first reply.
 *
 * Looks every hour, and once when the app starts, because a fixed time of day would be
 * missed whenever the server is off. What was sent is kept in `applications.reminded_at`,
 * so a restart or a second server does not send it again.
 */
@Injectable()
export class ReplyRemindersService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(ReplyRemindersService.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly dataSource: DataSource) {}

  async onApplicationBootstrap() {
    this.timer = setInterval(() => void this.run(), HOUR);
    this.timer.unref();
    await this.run();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** A failure is logged and tried again an hour later. */
  private async run() {
    try {
      await this.sendReminders();
    } catch (error) {
      this.logger.error(`Failed to send reply reminders: ${String(error)}`);
    }
  }

  /**
   * One notification per recruiter with everything that waits, at most once a day, and only
   * one time for each application. Returns how many recruiters were reminded.
   */
  async sendReminders(): Promise<number> {
    return this.dataSource.transaction(async (manager) => {
      const waiting: WaitingApplication[] = await manager.query(
        `WITH reminded AS (
           UPDATE applications a
              SET reminded_at = now()
             FROM internships i, recruiter_profile r, users recruiter,
                  student_profiles p, users student
            WHERE i.id = a.internship_id
              AND r.id = i.recruiter_id
              AND recruiter.id = r.user_id AND recruiter.deleted_at IS NULL
              AND p.id = a.student_profile_id AND p.deleted_at IS NULL
              AND student.id = p.user_id AND student.deleted_at IS NULL
              AND a.status = 'APPLIED'
              AND a.reminded_at IS NULL
              AND a.applied_at BETWEEN now() - make_interval(days => $1)
                                   AND now() - make_interval(days => $2)
              AND NOT EXISTS (
                SELECT 1
                  FROM applications other
                  JOIN internships posted ON posted.id = other.internship_id
                 WHERE posted.recruiter_id = r.id
                   AND other.reminded_at > now() - interval '1 day'
              )
           RETURNING r.user_id, i.id AS internship_id, i.title, a.applied_at
         )
         SELECT user_id, internship_id, title FROM reminded ORDER BY applied_at`,
        [DAYS_COUNTED, DAYS_TO_REPLY],
      );

      const byRecruiter = new Map<string, WaitingApplication[]>();
      for (const application of waiting) {
        const { user_id } = application;
        byRecruiter.set(user_id, [
          ...(byRecruiter.get(user_id) ?? []),
          application,
        ]);
      }
      await manager.save(
        Notification,
        [...byRecruiter].map(([recipientUserId, applications]) =>
          manager.create(Notification, {
            recipientUserId,
            type: 'APPLICATIONS_WAITING',
            title: 'Waiting for your reply',
            message: reminderMessage(applications),
            // The internship to start with: the one with the oldest application.
            relatedEntityId: applications[0].internship_id,
          }),
        ),
      );
      return byRecruiter.size;
    });
  }
}

/** For applications of one recruiter, the oldest first. */
export function reminderMessage(
  applications: Pick<WaitingApplication, 'internship_id' | 'title'>[],
): string {
  const [oldest] = applications;
  const count = applications.length;
  const waited = `waited at least ${DAYS_TO_REPLY} days for your reply.`;
  if (
    applications.every(
      ({ internship_id }) => internship_id === oldest.internship_id,
    )
  ) {
    return count === 1
      ? `1 application for "${oldest.title}" has ${waited}`
      : `${count} applications for "${oldest.title}" have ${waited}`;
  }
  return `${count} applications have ${waited} The oldest is for "${oldest.title}".`;
}
