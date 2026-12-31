import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApplicationInsightsService } from './application-insights.service.js';
import { ApplicationsService } from './applications.service.js';
import { ApplicationsController } from './applications.controller.js';
import { ReplyRemindersService } from './reply-reminders.service.js';
import { Application } from './entities/application.entity.js';
import { ApplicationStatusHistory } from './entities/application-status-history.entity.js';
import { ResumeFile } from './entities/resume-file.entity.js';
import { Internship } from '../internships/entities/internship.entity.js';
import { StudentProfiles } from '../student-profile/entity/student-profile.entity.js';
import { StudentVerifications } from '../student-verification/entity/student-verification.entity.js';
import { Notification } from '../notifications/entities/notification.entity.js';
import { AlertPreferencesModule } from '../alert-preferences/alert-preferences.module.js';
import { EmailIntegrationModule } from '../email-integration/email-integration.module.js';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Application,
      ApplicationStatusHistory,
      ResumeFile,
      Internship,
      StudentProfiles,
      StudentVerifications,
      Notification,
    ]),
    AlertPreferencesModule,
    EmailIntegrationModule,
    SubscriptionsModule,
  ],
  controllers: [ApplicationsController],
  providers: [ApplicationsService, ApplicationInsightsService, ReplyRemindersService],
})
export class ApplicationsModule {}
