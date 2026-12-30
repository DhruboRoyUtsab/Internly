import { ForbiddenException } from '@nestjs/common';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';
import { AlertPreferencesService } from './alert-preferences.service.js';

const student: AuthenticatedUser = { id: 'student-1', email: 's@x.test', role: UserRole.STUDENT };
const defaults = {
  emailEnabled: true,
  inAppEnabled: true,
  applicationUpdates: true,
  internshipAlerts: true,
};

describe('AlertPreferencesService', () => {
  let service: AlertPreferencesService;
  let repo: any;
  let profilesRepo: any;

  beforeEach(() => {
    repo = {
      findOne: vi.fn().mockResolvedValue(null),
      findBy: vi.fn().mockResolvedValue([]),
      create: vi.fn((data) => data),
      save: vi.fn((data) => Promise.resolve({ ...defaults, ...data })),
    };
    profilesRepo = { findOne: vi.fn().mockResolvedValue({ id: 'profile-1' }) };
    service = new AlertPreferencesService(repo, profilesRepo);
  });

  it('creates the defaults on the first visit only', async () => {
    const created = await service.findOne(student);
    expect(created).toEqual({ ...defaults, studentProfileId: 'profile-1' });
    repo.findOne.mockResolvedValue(created);
    expect(await service.findOne(student)).toBe(created);
    expect(repo.save).toHaveBeenCalledOnce();
  });

  it('changes only what was sent', async () => {
    repo.findOne.mockResolvedValue({ ...defaults, studentProfileId: 'profile-1' });
    const updated = await service.update(student, {
      emailEnabled: false,
      inAppEnabled: undefined,
    });
    expect(updated).toEqual({ ...defaults, studentProfileId: 'profile-1', emailEnabled: false });
    expect(repo.save).toHaveBeenCalledWith(updated);
  });

  it('needs a student profile', async () => {
    profilesRepo.findOne.mockResolvedValue(null);
    await expect(service.findOne(student)).rejects.toThrow(ForbiddenException);
    await expect(service.update(student, {})).rejects.toThrow(ForbiddenException);
  });

  describe('channelsFor', () => {
    it.each([
      [{}, { email: true, inApp: true }],
      [{ emailEnabled: false }, { email: false, inApp: true }],
      [{ inAppEnabled: false }, { email: true, inApp: false }],
      [{ internshipAlerts: false }, { email: false, inApp: false }],
      [{ applicationUpdates: false }, { email: true, inApp: true }],
    ])('reads %j as %j for internship alerts', async (values, expected) => {
      repo.findBy.mockResolvedValue([{ ...defaults, studentProfileId: 'profile-1', ...values }]);
      const channels = await service.channelsFor(['profile-1'], 'internshipAlerts');
      expect(channels.get('profile-1')).toEqual(expected);
    });

    it('keeps students apart, and has everything on for those without a choice', async () => {
      repo.findBy.mockResolvedValue([
        { ...defaults, studentProfileId: 'profile-1', applicationUpdates: false },
      ]);
      const channels = await service.channelsFor(['profile-1', 'profile-2'], 'applicationUpdates');
      expect([...channels]).toEqual([
        ['profile-1', { email: false, inApp: false }],
        ['profile-2', { email: true, inApp: true }],
      ]);
    });
  });
});
