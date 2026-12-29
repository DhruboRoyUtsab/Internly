import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';
import { SavedSearchesService } from './saved-searches.service.js';

const student: AuthenticatedUser = { id: 'student-1', email: 's@x.test', role: UserRole.STUDENT };
const own = { id: 'search-1', studentProfileId: 'profile-1' };

describe('SavedSearchesService', () => {
  let service: SavedSearchesService;
  let searchesRepo: any;
  let profilesRepo: any;
  let search: any;

  beforeEach(() => {
    search = { ...own, name: 'React', filters: { search: 'react' }, alertEnabled: false };
    searchesRepo = {
      findOne: vi.fn(() => Promise.resolve(search)),
      findAndCount: vi.fn(() => Promise.resolve([[search], 12])),
      create: vi.fn((data) => data),
      save: vi.fn((data) => Promise.resolve(data)),
      delete: vi.fn().mockResolvedValue({ affected: 1 }),
    };
    profilesRepo = { findOne: vi.fn().mockResolvedValue({ id: 'profile-1' }) };
    service = new SavedSearchesService(searchesRepo, profilesRepo);
  });

  it.each([
    [undefined, false],
    [true, true],
  ])('creates a search with alerts %s as %s', async (alertEnabled, stored) => {
    const dto = { name: 'Remote', filters: { search: 'data' }, alertEnabled };
    expect(await service.create(student, dto)).toEqual({
      ...dto,
      studentProfileId: 'profile-1',
      alertEnabled: stored,
    });
  });

  it('lists the searches of this student, newest first', async () => {
    expect(await service.findAll(student, { page: 2, limit: 5 })).toEqual({
      items: [search],
      total: 12,
      page: 2,
      limit: 5,
      totalPages: 3,
    });
    expect(searchesRepo.findAndCount).toHaveBeenCalledWith({
      where: { studentProfileId: 'profile-1' },
      order: { createdAt: 'DESC' },
      skip: 5,
      take: 5,
    });
  });

  it('changes only the fields that were sent', async () => {
    const updated = await service.update(student, 'search-1', {
      name: 'React jobs',
      filters: undefined,
      alertEnabled: undefined,
    });
    expect(updated).toEqual({ ...search, name: 'React jobs', filters: { search: 'react' } });
    expect(searchesRepo.save).toHaveBeenCalledWith(updated);
  });

  it('switches alerts on and off again', async () => {
    expect((await service.toggleAlert(student, 'search-1')).alertEnabled).toBe(true);
    expect((await service.toggleAlert(student, 'search-1')).alertEnabled).toBe(false);
    expect(searchesRepo.save).toHaveBeenCalledTimes(2);
  });

  it('looks up and deletes with the owner, so other students get a 404', async () => {
    await service.findOne(student, 'search-1');
    expect(searchesRepo.findOne).toHaveBeenCalledWith({ where: own });
    await service.remove(student, 'search-1');
    expect(searchesRepo.delete).toHaveBeenCalledWith(own);

    search = null;
    searchesRepo.delete.mockResolvedValue({ affected: 0 });
    for (const attempt of [
      service.findOne(student, 'search-1'),
      service.update(student, 'search-1', { name: 'Mine now' }),
      service.toggleAlert(student, 'search-1'),
      service.remove(student, 'search-1'),
    ]) {
      await expect(attempt).rejects.toThrow(NotFoundException);
    }
    expect(searchesRepo.save).not.toHaveBeenCalled();
  });

  it('needs a student profile', async () => {
    profilesRepo.findOne.mockResolvedValue(null);
    await expect(service.findAll(student, {})).rejects.toThrow(ForbiddenException);
    await expect(service.create(student, { name: 'x', filters: {} })).rejects.toThrow(
      ForbiddenException,
    );
  });
});
