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
import { ThrottlerModule } from '@nestjs/throttler';
import { Session } from './entity/session.entity.js';
import { SessionsService } from './sessions.service.js';
import { throttlerOptions } from './auth-throttle.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Users,
      RecruiterProfileEntities,
      StudentProfiles,
      Session,
    ]),
    UsersModule,
    MailModule,
    JwtModule.register({}),
    ThrottlerModule.forRoot(throttlerOptions),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy, SessionsService],
})
export class AuthModule {}