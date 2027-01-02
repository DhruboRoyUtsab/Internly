import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { RecruitersController } from './recruiters.controller.js';
import { UserRole } from '../common/enums/user-role.enum.js';

const owner = { id: 'user-1', email: 'r@x.test', role: UserRole.RECRUITER };
const other = { id: 'user-2', email: 'o@x.test', role: UserRole.RECRUITER };
const admin = { id: 'admin-1', email: 'a@x.test', role: UserRole.ADMIN };

describe('RecruitersController ownership', () => {
  let service: any;
  let controller: RecruitersController;

  beforeEach(() => {
    service = {
      getRecruiterProfile: vi.fn().mockResolvedValue({ id: 'profile-1' }),
      updateRecruiterProfile: vi.fn(),
      saveImage: vi.fn(),
      removeImage: vi.fn(),
    };
    controller = new RecruitersController(service);
  });

  it('lets the recruiter and an admin in', async () => {
    await expect(controller.getRecruiterProfile(owner, owner.id)).resolves.toBeDefined();
    await expect(controller.getRecruiterProfile(admin, owner.id)).resolves.toBeDefined();
  });

  it('keeps other recruiters out of every action', async () => {
    const attempts = [
      () => controller.getRecruiterProfile(other, owner.id),
      () => controller.updateRecruiterProfile(other, owner.id, { bio: 'x' }),
      () => controller.uploadImage(other, owner.id),
      () => controller.removeImage(other, owner.id),
    ];
    for (const attempt of attempts) {
      await expect(attempt()).rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(service.updateRecruiterProfile).not.toHaveBeenCalled();
    expect(service.saveImage).not.toHaveBeenCalled();
    expect(service.removeImage).not.toHaveBeenCalled();
  });
});
