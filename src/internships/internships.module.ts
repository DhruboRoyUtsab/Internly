import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RecruitersModule } from '../recruiters/recruiters.module.js';
import { InternshipsService } from './internships.service.js';
import { InternshipsController } from './internships.controller.js';
import { PublicInternshipsController } from './public-internships.controller.js';
import { Internship } from './entities/internship.entity.js';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module.js';
import { AlertPreferencesModule } from '../alert-preferences/alert-preferences.module.js';
import { Application } from '../applications/entities/application.entity.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Internship, Application]),
    RecruitersModule,
    SubscriptionsModule,
    AlertPreferencesModule,
  ],
  controllers: [PublicInternshipsController, InternshipsController],
  providers: [InternshipsService],
})
export class InternshipsModule {}
