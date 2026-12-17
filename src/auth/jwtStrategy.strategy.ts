import { UsersService } from '../users/users.service.js';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ACCESS_TOKEN_SECRET } from './auth.constants.js';
import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Users } from '../users/entity/user.entity.js';

export type JwtPayload = {
  id: string;
  email: string;
};

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(private readonly userService: UsersService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: ACCESS_TOKEN_SECRET,
    });
  }

  async validate(payload: JwtPayload): Promise<Users> {
    try {
      return await this.userService.getUserById(payload.id);
    } catch (error) {
      // Token for a deleted user: that is an auth failure (401), not a 404.
      if (error instanceof NotFoundException) {
        throw new UnauthorizedException('User for this token no longer exists');
      }
      throw error;
    }
  }
}
