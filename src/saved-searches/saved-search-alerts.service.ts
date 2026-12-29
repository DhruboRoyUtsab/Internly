import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { AlertPreferencesService } from '../alert-preferences/alert-preferences.service.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import { EmailIntegrationService } from '../email-integration/email-integration.service.js';
import { Internship } from '../internships/entities/internship.entity.js';
import { InternshipStatus } from '../internships/enums/internships.enum.js';
import { Notification } from '../notifications/entities/notification.entity.js';
import { StudentProfiles } from '../student-profile/entity/student-profile.entity.js';
import { Users } from '../users/entity/user.entity.js';
import { SavedSearch } from './entities/saved-search.entity.js';
import { matchesFilters } from './match-internship.js';

interface SearchRow {
  name: string;
  filters: Record<string, unknown>;
  profileId: string;
  userId: string;
  email: string;
  fullName: string;
}

@Injectable()
export class SavedSearchAlertsService {
  private readonly logger = new Logger(SavedSearchAlertsService.name);

  constructor(
    @InjectRepository(SavedSearch)
    private readonly savedSearchesRepository: Repository<SavedSearch>,
    @InjectRepository(Internship)
    private readonly internshipsRepository: Repository<Internship>,
    @InjectRepository(Notification)
    private readonly notificationsRepository: Repository<Notification>,
    private readonly alertPreferences: AlertPreferencesService,
    private readonly emailIntegrationService: EmailIntegrationService,
  ) {}

  /** Runs after the recruiter got their answer, so a failure is logged and not thrown. */
  async announce(internshipId: string): Promise<void> {
    try {
      await this.send(internshipId);
    } catch (error) {
      this.logger.error(`Failed to send alerts for internship ${internshipId}: ${String(error)}`);
    }
  }

  private async send(internshipId: string): Promise<void> {
    const internship = await this.internshipsRepository.findOneBy({ id: internshipId });
    if (
      !internship ||
      internship.status !== InternshipStatus.ACTIVE ||
      internship.deadline.getTime() < Date.now()
    ) {
      return;
    }

    // One alert per student, however many of their searches match: the oldest names it.
    const matches = new Map<string, SearchRow>();
    for (const search of await this.searchesWithAlerts()) {
      if (!matches.has(search.profileId) && matchesFilters(internship, search.filters)) {
        matches.set(search.profileId, search);
      }
    }
    const channels = await this.alertPreferences.channelsFor(
      [...matches.keys()],
      'internshipAlerts',
    );
    const students = [...matches.values()];

    const notifications = students
      .filter(({ profileId }) => channels.get(profileId)?.inApp)
      .map(({ userId, name }) => ({
        recipientUserId: userId,
        type: 'INTERNSHIP_MATCH',
        title: 'New internship matches your search',
        message: `"${internship.title}" at ${internship.companyName} matches your saved search "${name}".`,
        relatedEntityId: internship.id,
      }));
    if (notifications.length > 0) {
      await this.notificationsRepository.insert(notifications);
    }

    // One after another, because mail servers refuse many at once.
    for (const { profileId, email, fullName, name } of students) {
      if (channels.get(profileId)?.email) {
        await this.emailIntegrationService.sendInternshipMatchEmail(email, {
          studentName: fullName,
          internshipId: internship.id,
          internshipTitle: internship.title,
          companyName: internship.companyName,
          searchName: name,
          deadline: internship.deadline,
        });
      }
    }
  }

  private searchesWithAlerts(): Promise<SearchRow[]> {
    return this.savedSearchesRepository
      .createQueryBuilder('s')
      .innerJoin(StudentProfiles, 'p', 'p.id = s.studentProfileId AND p.deleteAt IS NULL')
      .innerJoin(Users, 'u', 'u.id = p.userId AND u.deleteAt IS NULL')
      .where('s.alertEnabled = true')
      .andWhere('u.status = :status', { status: 'ACTIVE' })
      .andWhere('u.role = :role', { role: UserRole.STUDENT })
      .orderBy('s.createdAt', 'ASC')
      .select('s.name', 'name')
      .addSelect('s.filters', 'filters')
      .addSelect('p.id', 'profileId')
      .addSelect('u.id', 'userId')
      .addSelect('u.email', 'email')
      .addSelect('u.fullName', 'fullName')
      .getRawMany<SearchRow>();
  }
}
