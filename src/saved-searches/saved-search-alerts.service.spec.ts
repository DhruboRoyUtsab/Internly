import { Logger } from '@nestjs/common';
import { NewInternshipSubscriber } from './new-internship.subscriber.js';
import { SavedSearchAlertsService } from './saved-search-alerts.service.js';

const row = (student: number, name: string, filters: object = { search: 'react' }) => ({
  name,
  filters,
  profileId: `profile-${student}`,
  userId: `user-${student}`,
  email: `s${student}@x.test`,
  fullName: `Student ${student}`,
});

describe('SavedSearchAlertsService', () => {
  let service: SavedSearchAlertsService;
  let internship: any;
  let rows: object[];
  let channels: Record<string, { inApp: boolean; email: boolean }>;
  let notifications: any;
  let emails: any;

  beforeEach(() => {
    internship = {
      id: 'int-1',
      title: 'React Intern',
      companyName: 'Cloudline',
      skills: null,
      location: null,
      workMode: 'REMOTE',
      status: 'ACTIVE',
      deadline: new Date(Date.now() + 86_400_000),
    };
    rows = [];
    channels = {};
    const query: any = { getRawMany: () => Promise.resolve(rows) };
    for (const step of ['innerJoin', 'where', 'andWhere', 'orderBy', 'select', 'addSelect']) {
      query[step] = () => query;
    }
    notifications = { insert: vi.fn() };
    emails = { sendInternshipMatchEmail: vi.fn() };
    const preferences = {
      channelsFor: vi.fn((ids: string[]) =>
        Promise.resolve(
          new Map(ids.map((id) => [id, channels[id] ?? { inApp: true, email: true }])),
        ),
      ),
    };
    service = new SavedSearchAlertsService(
      { createQueryBuilder: () => query } as any,
      { findOneBy: vi.fn(() => Promise.resolve(internship)) } as any,
      notifications,
      preferences as any,
      emails,
    );
  });

  it('tells each matching student once, and names their oldest search', async () => {
    rows = [row(1, 'First'), row(1, 'Second'), row(2, 'Python', { search: 'python' })];
    await service.announce('int-1');

    expect(notifications.insert).toHaveBeenCalledExactlyOnceWith([
      {
        recipientUserId: 'user-1',
        type: 'INTERNSHIP_MATCH',
        title: 'New internship matches your search',
        message: '"React Intern" at Cloudline matches your saved search "First".',
        relatedEntityId: 'int-1',
      },
    ]);
    expect(emails.sendInternshipMatchEmail).toHaveBeenCalledExactlyOnceWith('s1@x.test', {
      studentName: 'Student 1',
      internshipId: 'int-1',
      internshipTitle: 'React Intern',
      companyName: 'Cloudline',
      searchName: 'First',
      deadline: internship.deadline,
    });
  });

  it('uses only the channels each student wants', async () => {
    rows = [row(1, 'A'), row(2, 'B'), row(3, 'C')];
    channels = {
      'profile-1': { inApp: true, email: false },
      'profile-2': { inApp: false, email: true },
      'profile-3': { inApp: false, email: false },
    };
    await service.announce('int-1');
    expect(notifications.insert.mock.calls[0][0]).toMatchObject([{ recipientUserId: 'user-1' }]);
    expect(emails.sendInternshipMatchEmail.mock.calls.map(([to]: any) => to)).toEqual([
      's2@x.test',
    ]);
  });

  it.each([
    ['nobody searches for it', () => (rows = [])],
    ['it is closed', () => (internship.status = 'INACTIVE')],
    ['its deadline has passed', () => (internship.deadline = new Date(0))],
    ['it is already deleted', () => (internship = null)],
  ])('sends nothing when %s', async (_case, arrange) => {
    rows = [row(1, 'A')];
    arrange();
    await service.announce('int-1');
    expect(notifications.insert).not.toHaveBeenCalled();
    expect(emails.sendInternshipMatchEmail).not.toHaveBeenCalled();
  });

  it('logs a failure instead of throwing it', async () => {
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    rows = [row(1, 'A')];
    notifications.insert.mockRejectedValue(new Error('database is down'));
    await expect(service.announce('int-1')).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('database is down'));
    log.mockRestore();
  });
});

describe('NewInternshipSubscriber', () => {
  it('announces after the outer commit, once, and forgets undone work', () => {
    const alerts = { announce: vi.fn() };
    const dataSource = { subscribers: [] as unknown[] };
    const subscriber = new NewInternshipSubscriber(dataSource as any, alerts as any);
    expect(dataSource.subscribers).toEqual([subscriber]);

    const queryRunner: any = { isTransactionActive: true };
    const insert = (id: string) =>
      subscriber.afterInsert({ entity: { id }, queryRunner } as any);
    insert('int-1');
    insert('int-2');
    // A nested transaction ends while the outer one goes on.
    subscriber.afterTransactionCommit({ queryRunner } as any);
    expect(alerts.announce).not.toHaveBeenCalled();

    queryRunner.isTransactionActive = false;
    subscriber.afterTransactionCommit({ queryRunner } as any);
    subscriber.afterTransactionCommit({ queryRunner } as any);
    expect(alerts.announce.mock.calls).toEqual([['int-1'], ['int-2']]);

    insert('int-3');
    subscriber.afterTransactionRollback({ queryRunner } as any);
    subscriber.afterTransactionCommit({ queryRunner } as any);
    expect(alerts.announce).toHaveBeenCalledTimes(2);
  });
});
