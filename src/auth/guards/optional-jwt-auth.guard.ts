import { ExecutionContext, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Request } from 'express';

/**
 * Lets anonymous requests through (request.user stays undefined) while still
 * authenticating callers that send a bearer token. A token that is present but
 * invalid or expired is rejected with 401, so clients notice a stale session
 * instead of silently getting the anonymous view.
 */
@Injectable()
export class OptionalJwtAuthGuard extends AuthGuard('jwt') {
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request>();
    if (!request.headers.authorization) {
      return true;
    }
    return super.canActivate(context);
  }
}
