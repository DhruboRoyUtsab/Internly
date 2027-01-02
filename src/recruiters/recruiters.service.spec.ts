import { describe, it, expect, beforeEach, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { RecruitersService } from './recruiters.service.js';
import { MAX_IMAGE_BYTES, readProfileImage } from './profile-image.js';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const profile = () => ({ id: 'profile-1', userId: 'user-1', user: { id: 'user-1' } });

describe('RecruitersService', () => {
  let repo: any;
  let users: any;
  let images: any;
  let service: RecruitersService;

  beforeEach(() => {
    repo = { findOne: vi.fn().mockResolvedValue(profile()), update: vi.fn() };
    users = { update: vi.fn() };
    images = { delete: vi.fn(), findOne: vi.fn() };
    service = new RecruitersService(repo, users, images);
  });

  it('saves the name on the account and the rest on the profile', async () => {
    await service.updateRecruiterProfile('user-1', {
      fullname: 'Rita',
      phone: '+880 1700 000000',
      bio: 'Hiring lead',
    });

    expect(users.update).toHaveBeenCalledWith('user-1', { fullName: 'Rita' });
    expect(repo.update).toHaveBeenCalledWith('profile-1', {
      phone: '+880 1700 000000',
      bio: 'Hiring lead',
    });
    expect(images.delete).not.toHaveBeenCalled();
  });

  it('drops the uploaded photo when a link replaces it', async () => {
    await service.updateRecruiterProfile('user-1', { ImageUrl: 'https://example.com/a.jpg' });

    expect(images.delete).toHaveBeenCalledWith({ recruiterProfileId: 'profile-1' });
    expect(repo.update).toHaveBeenCalledWith('profile-1', {
      ImageURL: 'https://example.com/a.jpg',
    });
  });

  it('refuses to change a profile that does not exist', async () => {
    repo.findOne.mockResolvedValue(null);

    await expect(service.updateRecruiterProfile('nobody', { bio: 'x' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.removeImage('nobody')).rejects.toBeInstanceOf(NotFoundException);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('accepts a real image only', () => {
    expect(readProfileImage({ buffer: PNG })).toMatchObject({ mimeType: 'image/png', size: 9 });
    expect(() => readProfileImage({ buffer: Buffer.from('<svg/>') })).toThrow(BadRequestException);
    expect(() => readProfileImage(undefined)).toThrow(BadRequestException);
    expect(MAX_IMAGE_BYTES).toBe(2 * 1024 * 1024);
  });
});
