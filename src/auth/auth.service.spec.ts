import { describe, it, expect, beforeEach, vi } from 'vitest';
import { BadRequestException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { JsonWebTokenError } from '@nestjs/jwt';
import bcrypt from 'bcrypt';
import { AuthService } from './auth.service.js';
import { JwtStrategy } from './jwtStrategy.strategy.js';
import { SessionsService } from './sessions.service.js';
import { sha256 } from './token.util.js';
import { applicationStatusUpdatedTemplate } from '../email-integration/templates/email-templates.js';

describe('AuthService', () => {
  let service: AuthService;
  let userRepo: any;
  let jwtService: any;
  let mailService: any;
  let sessions: any;

  beforeEach(() => {
    userRepo = {
      findOne: vi.fn(),
      findOneBy: vi.fn(),
      update: vi.fn().mockResolvedValue({ affected: 1 }),
    };
    jwtService = {
      sign: vi.fn().mockReturnValue('token'),
      verify: vi.fn(),
      decode: vi.fn().mockReturnValue({ exp: 2_000_000_000 }),
    };
    sessions = {
      open: vi.fn(),
      rotate: vi.fn(async (_sid, _userId, { to }) => to),
      close: vi.fn(),
      closeAll: vi.fn(),
    };
    mailService = { send: vi.fn().mockResolvedValue(undefined) };
    service = new AuthService(
      userRepo,
      {} as any,
      {} as any,
      jwtService,
      mailService,
      sessions,
    );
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

    it('checks a password even when the email has no account, so both take as long', async () => {
      userRepo.findOne.mockResolvedValue(null);
      const compare = vi.spyOn(bcrypt, 'compare');
      await expect(service.login({ email: 'a@x.test', password: 'x' })).rejects.toThrow(
        'Invalid Email or Password',
      );
      expect(compare).toHaveBeenCalledExactlyOnceWith('x', expect.stringMatching(/^\$2b\$12\$/));
      compare.mockRestore();
    });

    it('opens a session and puts its id in both tokens', async () => {
      userRepo.findOne.mockResolvedValue({
        id: 'u1',
        email: 'a@x.test',
        status: 'ACTIVE',
        passwordHash: await bcrypt.hash('Passw0rdX', 4),
      });

      await service.login({ email: 'a@x.test', password: 'Passw0rdX' });

      const [sid, userId, tokenId, expiresAt] = sessions.open.mock.calls[0];
      expect(userId).toBe('u1');
      // Only the refresh token has an id of its own.
      expect(jwtService.sign.mock.calls.map((call: any) => call[1].jwtid)).toEqual([undefined, tokenId]);
      expect(expiresAt).toEqual(new Date(2_000_000_000_000));
      expect(jwtService.sign.mock.calls.map((call: any) => call[0].sid)).toEqual([sid, sid]);
    });
  });

  describe('refreshToken', () => {
    it('rejects suspended accounts', async () => {
      jwtService.verify.mockReturnValue({ id: 'u1', email: 'a@x.test', sid: 's1' });
      userRepo.findOneBy.mockResolvedValue({ id: 'u1', status: 'SUSPENDED' });
      await expect(service.refreshToken({ refreshToken: 'r' })).rejects.toThrow(ForbiddenException);
    });

    it('rejects a session that was ended', async () => {
      jwtService.verify.mockReturnValue({ id: 'u1', email: 'a@x.test', sid: 's1' });
      userRepo.findOneBy.mockResolvedValue({ id: 'u1', status: 'ACTIVE' });
      sessions.rotate.mockResolvedValue(null);
      await expect(service.refreshToken({ refreshToken: 'r' })).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('rejects tokens from before sessions existed', async () => {
      jwtService.verify.mockReturnValue({ id: 'u1', email: 'a@x.test' });
      await expect(service.refreshToken({ refreshToken: 'r' })).rejects.toThrow(
        UnauthorizedException,
      );
      expect(sessions.rotate).not.toHaveBeenCalled();
    });
  });

  describe('logout', () => {
    it('ends the session of the refresh token', async () => {
      jwtService.verify.mockReturnValue({ id: 'u1', sid: 's1' });
      await service.logout({ refreshToken: 'r' });
      expect(sessions.close).toHaveBeenCalledWith('s1');
    });

    it('succeeds for an invalid token but not when the database fails', async () => {
      jwtService.verify.mockImplementationOnce(() => {
        throw new JsonWebTokenError('invalid signature');
      });
      await expect(service.logout({ refreshToken: 'r' })).resolves.toBeDefined();
      expect(sessions.close).not.toHaveBeenCalled();

      jwtService.verify.mockReturnValue({ id: 'u1', sid: 's1' });
      sessions.close.mockRejectedValue(new Error('db down'));
      await expect(service.logout({ refreshToken: 'r' })).rejects.toThrow('db down');
    });
  });

  describe('changePassword', () => {
    it('signs out the other devices only', async () => {
      userRepo.findOne.mockResolvedValue({
        id: 'u1',
        passwordHash: await bcrypt.hash('Passw0rdX', 4),
      });
      await service.changePassword(
        { currentPassword: 'Passw0rdX', newPassword: 'N3wPassword' },
        { id: 'u1' } as any,
        's1',
      );
      expect(sessions.closeAll).toHaveBeenCalledExactlyOnceWith('u1', 's1');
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
      expect(sessions.closeAll).toHaveBeenCalledExactlyOnceWith('u1');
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
    const strategy = new JwtStrategy(users as any, { isActive: vi.fn() } as any);
    await expect(
      strategy.validate({} as any, { id: 'u1', email: 'a@x.test', sid: 's1' }),
    ).rejects.toThrow('suspended');
  });

  it('accepts only tokens of an active session', async () => {
    const user = { id: 'u1', status: 'ACTIVE' };
    const sessions = { isActive: vi.fn().mockResolvedValue(true) };
    const strategy = new JwtStrategy(
      { getUserById: vi.fn().mockResolvedValue(user) } as any,
      sessions as any,
    );
    const payload = { id: 'u1', email: 'a@x.test', sid: 's1' };
    const req = {} as any;

    await expect(strategy.validate(req, payload)).resolves.toBe(user);
    expect(req.sessionId).toBe('s1');

    sessions.isActive.mockResolvedValue(false);
    await expect(strategy.validate({} as any, payload)).rejects.toThrow(UnauthorizedException);
    await expect(
      strategy.validate({} as any, { id: 'u1', email: 'a@x.test' }),
    ).rejects.toThrow(UnauthorizedException);
  });
});

describe('SessionsService', () => {
  // The app ignores undefined in where clauses, so these would otherwise match every row.
  it('never queries without a session or user id', async () => {
    const repo = { existsBy: vi.fn(), update: vi.fn(), delete: vi.fn() };
    const service = new SessionsService(repo as any);

    await expect(service.isActive(undefined, 'u1')).resolves.toBe(false);
    const change = { from: null, to: 't1', expiresAt: new Date() };
    await expect(service.rotate(undefined, 'u1', change)).resolves.toBeNull();
    await service.close(undefined);
    await service.closeAll(undefined as any);

    expect(repo.existsBy).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
    expect(repo.delete).not.toHaveBeenCalled();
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
