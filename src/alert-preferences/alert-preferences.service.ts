import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';

import { sentFields } from '../common/utils/sent-fields.js';
import { AlertPreference } from './entities/alert-preference.entity.js';
import { StudentProfiles } from '../student-profile/entity/student-profile.entity.js';
import { UpdateAlertPreferenceDto } from './dto/update-alert-preference.dto.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';

/** What a message is about. Students switch each of these on or off. */
export type AlertTopic = 'applicationUpdates' | 'internshipAlerts';

export interface AlertChannels {
  email: boolean;
  inApp: boolean;
}

@Injectable()
export class AlertPreferencesService {
  constructor(
    @InjectRepository(AlertPreference)
    private readonly alertPreferencesRepository: Repository<AlertPreference>,
    @InjectRepository(StudentProfiles)
    private readonly studentProfilesRepository: Repository<StudentProfiles>,
  ) {}

  private async resolveProfile(user: AuthenticatedUser) {
    const profile = await this.studentProfilesRepository.findOne({
      where: { userId: user.id },
    });
    if (!profile) {
      throw new ForbiddenException(
        'You must create your student profile first.',
      );
    }
    return profile;
  }

  async findOne(user: AuthenticatedUser) {
    const profile = await this.resolveProfile(user);
    return this.findOrCreateDefaults(profile.id);
  }

  async update(user: AuthenticatedUser, dto: UpdateAlertPreferenceDto) {
    const profile = await this.resolveProfile(user);
    const preferences = await this.findOrCreateDefaults(profile.id);

    Object.assign(preferences, sentFields(dto));
    await this.alertPreferencesRepository.save(preferences);

    return preferences;
  }

  /**
   * How each of these students wants to hear about a topic, by student profile id.
   * Ask this before sending them an email or a notification.
   */
  async channelsFor(
    studentProfileIds: string[],
    topic: AlertTopic,
  ): Promise<Map<string, AlertChannels>> {
    const saved = await this.alertPreferencesRepository.findBy({
      studentProfileId: In(studentProfileIds),
    });
    const byProfile = new Map(saved.map((row) => [row.studentProfileId, row]));

    return new Map(
      studentProfileIds.map((id) => {
        const preferences = byProfile.get(id);
        // Everything is on until the student changes it.
        const wanted = preferences?.[topic] ?? true;
        return [
          id,
          {
            email: wanted && (preferences?.emailEnabled ?? true),
            inApp: wanted && (preferences?.inAppEnabled ?? true),
          },
        ];
      }),
    );
  }

  private async findOrCreateDefaults(studentProfileId: string) {
    const existing = await this.alertPreferencesRepository.findOne({
      where: { studentProfileId },
    });
    if (existing) {
      return existing;
    }

    return this.alertPreferencesRepository.save(
      this.alertPreferencesRepository.create({ studentProfileId }),
    );
  }
}
