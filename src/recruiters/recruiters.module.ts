import { Module } from '@nestjs/common';
import { RecruitersService } from './recruiters.service.js';
import { RecruitersController } from './recruiters.controller.js';
import { RecruiterProfileEntities } from './entities/recruiter.profile.entities.js';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Users } from '../users/entity/user.entity.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      RecruiterProfileEntities,
      Users,
    ]),
  ],
  controllers: [RecruitersController],
  providers: [RecruitersService],
  exports: [RecruitersService],
})
export class RecruitersModule {}
