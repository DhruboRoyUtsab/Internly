import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RecruitersModule } from '../recruiters/recruiters.module.js';
import { InternshipsService } from './internships.service.js';
import { InternshipsController } from './internships.controller.js';
import { PublicInternshipsController } from './public-internships.controller.js';
import { Internship } from './entities/internship.entity.js';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Internship]),
    RecruitersModule,
    SubscriptionsModule,
  ],
  controllers: [PublicInternshipsController, InternshipsController],
  providers: [InternshipsService],
})
export class InternshipsModule {}
