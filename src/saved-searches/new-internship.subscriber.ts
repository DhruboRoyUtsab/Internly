import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type {
  EntitySubscriberInterface,
  InsertEvent,
  QueryRunner,
  TransactionCommitEvent,
  TransactionRollbackEvent,
} from 'typeorm';

import { Internship } from '../internships/entities/internship.entity.js';
import { SavedSearchAlertsService } from './saved-search-alerts.service.js';

/** Announces each new internship once it is really saved, wherever it was created. */
@Injectable()
export class NewInternshipSubscriber implements EntitySubscriberInterface<Internship> {
  private readonly created = new WeakMap<QueryRunner, string[]>();

  constructor(
    dataSource: DataSource,
    private readonly alerts: SavedSearchAlertsService,
  ) {
    dataSource.subscribers.push(this);
  }

  listenTo() {
    return Internship;
  }

  afterInsert({ entity, queryRunner }: InsertEvent<Internship>): void {
    this.created.set(queryRunner, [...(this.created.get(queryRunner) ?? []), entity.id]);
  }

  afterTransactionCommit({ queryRunner }: TransactionCommitEvent): void {
    // Still active means that only a nested transaction ended.
    if (queryRunner.isTransactionActive) return;
    const ids = this.created.get(queryRunner) ?? [];
    this.created.delete(queryRunner);
    // Not awaited: the recruiter should not wait for the emails.
    for (const id of ids) void this.alerts.announce(id);
  }

  afterTransactionRollback({ queryRunner }: TransactionRollbackEvent): void {
    if (!queryRunner.isTransactionActive) this.created.delete(queryRunner);
  }
}
