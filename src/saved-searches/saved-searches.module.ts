import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SavedSearchesService } from './saved-searches.service.js';
import { SavedSearchesController } from './saved-searches.controller.js';
import { SavedSearch } from './entities/saved-search.entity.js';
import { SavedSearchAlertsService } from './saved-search-alerts.service.js';
import { NewInternshipSubscriber } from './new-internship.subscriber.js';
import { AlertPreferencesModule } from '../alert-preferences/alert-preferences.module.js';
import { EmailIntegrationModule } from '../email-integration/email-integration.module.js';
import { Internship } from '../internships/entities/internship.entity.js';
import { Notification } from '../notifications/entities/notification.entity.js';
import { StudentProfiles } from '../student-profile/entity/student-profile.entity.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      SavedSearch,
      StudentProfiles,
      Internship,
      Notification,
    ]),
    AlertPreferencesModule,
    EmailIntegrationModule,
  ],
  controllers: [SavedSearchesController],
  providers: [
    SavedSearchesService,
    SavedSearchAlertsService,
    NewInternshipSubscriber,
  ],
})
export class SavedSearchesModule {}
