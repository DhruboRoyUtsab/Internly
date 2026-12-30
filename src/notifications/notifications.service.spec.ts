import { NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';
import { NotificationQueryDto } from './dto/notification-query.dto.js';
import { NotificationsService } from './notifications.service.js';

const user: AuthenticatedUser = { id: 'user-1', email: 'u@x.test', role: UserRole.RECRUITER };

describe('NotificationsService', () => {
  let service: NotificationsService;
  let repo: any;

  beforeEach(() => {
    repo = {
      findAndCount: vi.fn().mockResolvedValue([[{ id: 'n-1' }], 11]),
      findOne: vi.fn().mockResolvedValue(null),
      count: vi.fn().mockResolvedValue(3),
      save: vi.fn(),
      update: vi.fn().mockResolvedValue({ affected: 3 }),
      delete: vi.fn().mockResolvedValue({ affected: 1 }),
    };
    service = new NotificationsService(repo);
  });

  it('lists the notifications of this user, newest first', async () => {
    expect(await service.findAll(user, { page: 2, limit: 5 })).toEqual({
      items: [{ id: 'n-1' }],
      total: 11,
      page: 2,
      limit: 5,
      totalPages: 3,
    });
    expect(repo.findAndCount).toHaveBeenCalledWith({
      where: { recipientUserId: user.id },
      order: { createdAt: 'DESC' },
      skip: 5,
      take: 5,
    });
  });

  it.each([
    [{}, {}],
    [{ isRead: 'true' }, { isRead: true }],
    [{ isRead: 'false' }, { isRead: false }],
  ])('turns the query %j into the filter %j', async (query, filter) => {
    await service.findAll(user, plainToInstance(NotificationQueryDto, query));
    expect(repo.findAndCount.mock.calls[0][0].where).toEqual({
      recipientUserId: user.id,
      ...filter,
    });
  });

  it('counts the unread ones', async () => {
    expect(await service.unreadCount(user)).toEqual({ unreadCount: 3 });
    expect(repo.count).toHaveBeenCalledWith({
      where: { recipientUserId: user.id, isRead: false },
    });
  });

  it('marks one as read, and keeps the first time', async () => {
    const notification = { id: 'n-1', isRead: false, readAt: null as Date | null };
    repo.findOne.mockResolvedValue(notification);

    const first = await service.markAsRead(user, 'n-1');
    expect(first).toMatchObject({ isRead: true, readAt: expect.any(Date) });
    const { readAt } = first;
    expect((await service.markAsRead(user, 'n-1')).readAt).toBe(readAt);
    expect(repo.save).toHaveBeenCalledOnce();
    expect(repo.findOne).toHaveBeenCalledWith({
      where: { id: 'n-1', recipientUserId: user.id },
    });
  });

  it('marks all unread ones as read', async () => {
    expect(await service.markAllAsRead(user)).toMatchObject({ updated: 3 });
    expect(repo.update).toHaveBeenCalledWith(
      { recipientUserId: user.id, isRead: false },
      { isRead: true, readAt: expect.any(Date) },
    );
  });

  it('answers 404 for a notification of somebody else', async () => {
    await expect(service.markAsRead(user, 'n-2')).rejects.toThrow(NotFoundException);
    expect(repo.save).not.toHaveBeenCalled();

    await service.remove(user, 'n-1');
    expect(repo.delete).toHaveBeenCalledWith({ id: 'n-1', recipientUserId: user.id });
    repo.delete.mockResolvedValue({ affected: 0 });
    await expect(service.remove(user, 'n-2')).rejects.toThrow(NotFoundException);
  });
});
