import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StudentProfileService } from './student-profile.service.js';
import { StudentProfileController } from './student-profile.controller.js';
import { StudentProfiles } from './entity/student-profile.entity.js';
import { Users } from '../users/entity/user.entity.js';
import { Application } from '../applications/entities/application.entity.js';
import { Internship } from '../internships/entities/internship.entity.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([StudentProfiles, Users, Application, Internship]),
  ],
  controllers: [StudentProfileController],
  providers: [StudentProfileService],
})
export class StudentProfileModule {}
