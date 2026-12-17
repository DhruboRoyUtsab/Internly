import { describe, it, expect, beforeEach, vi } from 'vitest';
import { BadRequestException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import bcrypt from 'bcrypt';
import { AuthService } from './auth.service.js';
import { JwtStrategy } from './jwtStrategy.strategy.js';
import { sha256 } from './token.util.js';
import { applicationStatusUpdatedTemplate } from '../email-integration/templates/email-templates.js';

describe('AuthService', () => {
  let service: AuthService;
  let userRepo: any;
  let jwtService: any;
  let mailService: any;

  beforeEach(() => {
    userRepo = {
      findOne: vi.fn(),
      findOneBy: vi.fn(),
      update: vi.fn().mockResolvedValue({ affected: 1 }),
    };
    jwtService = { sign: vi.fn().mockReturnValue('token'), verify: vi.fn() };
    mailService = { send: vi.fn().mockResolvedValue(undefined) };
    service = new AuthService(userRepo, {} as any, {} as any, jwtService, mailService);
  });

  describe('login', () => {
    it('rejects suspended accounts even with the right password', async () => {
      userRepo.findOne.mockResolvedValue({
        id: 'u1',
        email: 'a@x.test',
        role: 'STUDENT',
        status: 'SUSPENDED',
        passwordHash: await bcrypt.hash('Passw0rdX', 4),
      });

      await expect(service.login({ email: 'a@x.test', password: 'Passw0rdX' })).rejects.toThrow(
        ForbiddenException,
      );
      expect(jwtService.sign).not.toHaveBeenCalled();
    });

    it('selects status so the suspension check can see it', async () => {
      userRepo.findOne.mockResolvedValue(null);
      await expect(service.login({ email: 'a@x.test', password: 'x' })).rejects.toThrow(
        UnauthorizedException,
      );
      expect(userRepo.findOne.mock.calls[0][0].select.status).toBe(true);
    });
  });

  describe('refreshToken', () => {
    it('rejects suspended accounts', async () => {
      jwtService.verify.mockReturnValue({ id: 'u1', email: 'a@x.test' });
      userRepo.findOneBy.mockResolvedValue({ id: 'u1', status: 'SUSPENDED' });
      await expect(service.refreshToken({ refreshToken: 'r' })).rejects.toThrow(ForbiddenException);
    });
  });

  describe('password reset', () => {
    it('stores the reset token in its own columns, not the email-verification ones', async () => {
      userRepo.findOneBy.mockResolvedValue({ id: 'u1', email: 'a@x.test' });
      await service.forgotPassword({ email: 'a@x.test' });

      const changes = userRepo.update.mock.calls[0][1];
      expect(changes.passwordResetTokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(changes.passwordResetExpiresAt).toBeInstanceOf(Date);
      expect(changes).not.toHaveProperty('emailVerificationTokenHash');
    });

    it('still answers normally when the reset email cannot be sent', async () => {
      userRepo.findOneBy.mockResolvedValue({ id: 'u1', email: 'a@x.test' });
      mailService.send.mockRejectedValue(new Error('550 rate limit'));
      await expect(service.forgotPassword({ email: 'a@x.test' })).resolves.toBe(
        'A Reset token has been sent',
      );
    });

    it('accepts a valid token (selects the hidden expiry column) and clears it', async () => {
      userRepo.findOne.mockResolvedValue({
        id: 'u1',
        passwordResetExpiresAt: new Date(Date.now() + 60_000),
      });

      await expect(
        service.resetPassword({ token: 'abc', password: 'N3wPassword' }),
      ).resolves.toBe('Password has been reset Successfully!');

      const query = userRepo.findOne.mock.calls[0][0];
      expect(query.where).toEqual({ passwordResetTokenHash: sha256('abc') });
      expect(query.select.passwordResetExpiresAt).toBe(true);
      expect(userRepo.update.mock.calls[0][1]).toMatchObject({
        passwordResetTokenHash: null,
        passwordResetExpiresAt: null,
      });
    });

    it('rejects an expired token', async () => {
      userRepo.findOne.mockResolvedValue({
        id: 'u1',
        passwordResetExpiresAt: new Date(Date.now() - 1),
      });
      await expect(
        service.resetPassword({ token: 'abc', password: 'N3wPassword' }),
      ).rejects.toThrow(BadRequestException);
    });
  });
});

describe('JwtStrategy', () => {
  it('rejects tokens of suspended users', async () => {
    const users = { getUserById: vi.fn().mockResolvedValue({ id: 'u1', status: 'SUSPENDED' }) };
    const strategy = new JwtStrategy(users as any);
    await expect(strategy.validate({ id: 'u1', email: 'a@x.test' })).rejects.toThrow(
      UnauthorizedException,
    );
  });
});

describe('email templates', () => {
  it('escapes user-supplied text', () => {
    const html = applicationStatusUpdatedTemplate({
      studentName: '<b>Eve</b>',
      internshipTitle: 'Intern <a href="http://evil.test">click</a>',
      companyName: 'A & B',
      newStatus: 'REJECTED',
      note: '<script>x</script>',
    });
    expect(html).not.toContain('<a href');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;a href=&quot;http://evil.test&quot;&gt;');
    expect(html).toContain('A &amp; B');
  });
});
