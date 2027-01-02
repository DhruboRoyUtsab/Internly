import { Module } from '@nestjs/common';
import { RecruitersService } from './recruiters.service.js';
import { RecruitersController } from './recruiters.controller.js';
import { RecruiterProfileEntities } from './entities/recruiter.profile.entities.js';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Users } from '../users/entity/user.entity.js';
import { RecruiterImage } from './entities/recruiter-image.entity.js';
import { RecruiterImagesController } from './recruiter-images.controller.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      RecruiterProfileEntities,
      Users,
      RecruiterImage,
    ]),
  ],
  controllers: [RecruitersController, RecruiterImagesController],
  providers: [RecruitersService],
  exports: [RecruitersService],
})
export class RecruitersModule {}
