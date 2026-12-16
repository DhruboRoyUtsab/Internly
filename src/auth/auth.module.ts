import { Module } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { AuthController } from './auth.controller.js';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Users } from '../users/entity/user.entity.js';
import { RecruiterProfileEntities } from '../recruiters/entities/recruiter.profile.entities.js';
import { StudentProfiles } from '../student-profile/entity/student-profile.entity.js';
import { UsersModule } from '../users/users.module.js';
import { JwtModule } from '@nestjs/jwt';
import { JwtStrategy } from './jwtStrategy.strategy.js';
import { MailModule } from '../mail/mail.module.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Users,
      RecruiterProfileEntities,
      StudentProfiles,
    ]),
    UsersModule,
    MailModule,
    JwtModule.register({}),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy],
})
export class AuthModule {}