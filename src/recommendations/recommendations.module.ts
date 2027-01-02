import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Application } from '../applications/entities/application.entity.js';
import { Internship } from '../internships/entities/internship.entity.js';
import { StudentProfiles } from '../student-profile/entity/student-profile.entity.js';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module.js';
import { RecommendationsService } from './recommendations.service.js';
import { RecommendationsController } from './recommendations.controller.js';
import { InsightsController } from './insights.controller.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([StudentProfiles, Internship, Application]),
    SubscriptionsModule,
  ],
  controllers: [RecommendationsController, InsightsController],
  providers: [RecommendationsService],
  exports: [RecommendationsService],
})
export class RecommendationsModule {}
