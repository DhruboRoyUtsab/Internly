import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';
import { SavedInternshipsService } from './saved-internships.service.js';

const student: AuthenticatedUser = { id: 'student-1', email: 's@x.test', role: UserRole.STUDENT };
const mine = { studentProfileId: 'profile-1', internshipId: 'int-1' };

describe('SavedInternshipsService', () => {
  let service: SavedInternshipsService;
  let savedRepo: any;
  let internshipsRepo: any;
  let profilesRepo: any;

  beforeEach(() => {
    savedRepo = {
      findOne: vi.fn().mockResolvedValue(null),
      findAndCount: vi.fn().mockResolvedValue([[{ id: 'saved-1' }], 11]),
      create: vi.fn((data) => data),
      save: vi.fn((data) => Promise.resolve({ id: 'saved-1', ...data })),
      delete: vi.fn().mockResolvedValue({ affected: 1 }),
    };
    internshipsRepo = { findOne: vi.fn().mockResolvedValue({ id: 'int-1' }) };
    profilesRepo = { findOne: vi.fn().mockResolvedValue({ id: 'profile-1' }) };
    service = new SavedInternshipsService(savedRepo, internshipsRepo, profilesRepo);
  });

  it('saves an internship for the signed-in student', async () => {
    expect(await service.save(student, 'int-1')).toEqual({ id: 'saved-1', ...mine });
    expect(profilesRepo.findOne).toHaveBeenCalledWith({ where: { userId: student.id } });
  });

  it('refuses an unknown internship, and one that is already saved', async () => {
    internshipsRepo.findOne.mockResolvedValueOnce(null);
    await expect(service.save(student, 'nope')).rejects.toThrow(NotFoundException);
    savedRepo.findOne.mockResolvedValueOnce({ id: 'saved-1' });
    await expect(service.save(student, 'int-1')).rejects.toThrow(ConflictException);
    expect(savedRepo.save).not.toHaveBeenCalled();
  });

  it('lists the newest first with the internship, but without its Premium details', async () => {
    expect(await service.findAll(student, { page: 2, limit: 5 })).toEqual({
      items: [{ id: 'saved-1' }],
      total: 11,
      page: 2,
      limit: 5,
      totalPages: 3,
    });
    const [options] = savedRepo.findAndCount.mock.calls[0];
    expect(options).toMatchObject({
      where: { studentProfileId: 'profile-1' },
      relations: { internship: true },
      order: { savedAt: 'DESC' },
      skip: 5,
      take: 5,
    });
    expect(options.select.internship).toMatchObject({ title: true, companyName: true });
    for (const field of ['description', 'stipend', 'openings', 'skills']) {
      expect(options.select.internship).not.toHaveProperty(field);
    }
  });

  it('shows ten per page by default', async () => {
    expect(await service.findAll(student, {})).toMatchObject({ page: 1, limit: 10, totalPages: 2 });
  });

  it('removes only what this student saved', async () => {
    await service.remove(student, 'int-1');
    expect(savedRepo.delete).toHaveBeenCalledWith(mine);
    savedRepo.delete.mockResolvedValue({ affected: 0 });
    await expect(service.remove(student, 'int-1')).rejects.toThrow(NotFoundException);
  });

  it('needs a student profile for everything', async () => {
    profilesRepo.findOne.mockResolvedValue(null);
    await expect(service.save(student, 'int-1')).rejects.toThrow(ForbiddenException);
    await expect(service.findAll(student, {})).rejects.toThrow(ForbiddenException);
    await expect(service.remove(student, 'int-1')).rejects.toThrow(ForbiddenException);
    expect(savedRepo.delete).not.toHaveBeenCalled();
  });
});
