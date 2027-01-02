import { UsersService } from '../users/users.service.js';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { Request } from 'express';
import { ACCESS_TOKEN_SECRET } from './auth.constants.js';
import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Users } from '../users/entity/user.entity.js';
import { SessionsService } from './sessions.service.js';

export type JwtPayload = {
  id: string;
  email: string;
  /** Session id. Missing in tokens issued before sessions existed. */
  sid?: string;
  /** Id of this refresh token, which works once. Not in access tokens. */
  jti?: string;
};

/** What a request looks like after JwtAuthGuard. */
export type AuthenticatedRequest = Request & { user: Users; sessionId: string };

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    private readonly userService: UsersService,
    private readonly sessions: SessionsService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: ACCESS_TOKEN_SECRET,
      passReqToCallback: true,
    });
  }

  async validate(
    req: Pick<AuthenticatedRequest, 'sessionId'>,
    payload: JwtPayload,
  ): Promise<Users> {
    try {
      const user = await this.userService.getUserById(payload.id);
      // Suspension must take effect immediately, not when the token expires.
      if (user.status === 'SUSPENDED') {
        throw new UnauthorizedException('This account has been suspended');
      }
      // The same goes for logout and password changes.
      if (
        !payload.sid ||
        !(await this.sessions.isActive(payload.sid, payload.id))
      ) {
        throw new UnauthorizedException(
          'This session has ended. Please log in again',
        );
      }
      req.sessionId = payload.sid;
      return user;
    } catch (error) {
      // Token for a deleted user: that is an auth failure (401), not a 404.
      if (error instanceof NotFoundException) {
        throw new UnauthorizedException('User for this token no longer exists');
      }
      throw error;
    }
  }
}
