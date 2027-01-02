import { Module } from '@nestjs/common';
import { RecruiterDashboardController } from './recruiter-dashboard.controller.js';
import { RecruiterDashboardService } from './recruiter-dashboard.service.js';

@Module({
  controllers: [RecruiterDashboardController],
  providers: [RecruiterDashboardService],
})
export class RecruiterDashboardModule {}
