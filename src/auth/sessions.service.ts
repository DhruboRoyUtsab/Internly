import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Not, Repository } from 'typeorm';
import { Session } from './entity/session.entity.js';

@Injectable()
export class SessionsService {
  constructor(
    @InjectRepository(Session)
    private readonly sessionRepo: Repository<Session>,
  ) {}

  async open(id: string, userId: string, expiresAt: Date): Promise<void> {
    await this.sessionRepo.delete({ userId, expiresAt: LessThan(new Date()) });
    await this.sessionRepo.insert({ id, userId, expiresAt });
  }

  // The app ignores `undefined` in where clauses, which would match any row, so a
  // token without a session id (issued before sessions existed) is refused first.

  async isActive(id: string | undefined, userId: string): Promise<boolean> {
    if (!id || !userId) return false;
    return this.sessionRepo.existsBy({ id, userId });
  }

  /** Returns false when the session was ended in the meantime. */
  async extend(
    id: string | undefined,
    userId: string,
    expiresAt: Date,
  ): Promise<boolean> {
    if (!id || !userId) return false;
    const { affected } = await this.sessionRepo.update(
      { id, userId },
      { expiresAt },
    );
    return affected === 1;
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
