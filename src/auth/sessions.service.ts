import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, LessThan, Not, Repository } from 'typeorm';
import { Session } from './entity/session.entity.js';

/** How long a replaced refresh token still works. */
const REUSE_GRACE_MS = 60_000;

@Injectable()
export class SessionsService {
  private readonly logger = new Logger(SessionsService.name);

  constructor(
    @InjectRepository(Session)
    private readonly sessionRepo: Repository<Session>,
  ) {}

  async open(id: string, userId: string, tokenId: string, expiresAt: Date): Promise<void> {
    await this.sessionRepo.delete({ userId, expiresAt: LessThan(new Date()) });
    await this.sessionRepo.insert({ id, userId, tokenId, expiresAt });
  }

  // The app ignores `undefined` in where clauses, which would match any row, so a
  // token without a session id (issued before sessions existed) is refused first.

  async isActive(id: string | undefined, userId: string): Promise<boolean> {
    if (!id || !userId) return false;
    return this.sessionRepo.existsBy({ id, userId });
  }

  /**
   * Replaces the refresh token `from` with `to`. Returns the id of the token that works
   * now, or null when the session has ended.
   *
   * An old token that comes back means that two people hold it, so the session ends for
   * both. Except shortly after the change: a browser can send several requests with the
   * same token at once, and those all get the new one.
   */
  async rotate(
    id: string | undefined,
    userId: string,
    { from, to, expiresAt }: { from: string | null; to: string; expiresAt: Date },
  ): Promise<string | null> {
    if (!id || !userId) return null;
    // One statement, so of several requests at once only the first changes the token.
    const { affected } = await this.sessionRepo.update(
      { id, userId, tokenId: from ?? IsNull() },
      { tokenId: to, previousTokenId: from, rotatedAt: new Date(), expiresAt },
    );
    if (affected === 1) return to;

    const session = await this.sessionRepo.findOneBy({ id, userId });
    if (!session) return null;
    const justReplaced =
      session.previousTokenId === from &&
      session.rotatedAt !== null &&
      Date.now() - session.rotatedAt.getTime() < REUSE_GRACE_MS;
    if (justReplaced) return session.tokenId;

    this.logger.warn(`Old refresh token used again: ended session ${id} of user ${userId}`);
    await this.close(id);
    return null;
  }

  async close(id: string | undefined): Promise<void> {
    if (id) await this.sessionRepo.delete({ id });
  }

  /** Signs the user out everywhere, except on `keepId` when given. */
  async closeAll(userId: string, keepId?: string): Promise<void> {
    if (!userId) return;
    await this.sessionRepo.delete(
      keepId ? { userId, id: Not(keepId) } : { userId },
    );
  }
}
