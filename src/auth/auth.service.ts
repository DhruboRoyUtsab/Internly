import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Users } from '../users/entity/user.entity.js';
import { RecruiterProfileEntities } from '../recruiters/entities/recruiter.profile.entities.js';
import { StudentProfiles } from '../student-profile/entity/student-profile.entity.js';
import { Repository } from 'typeorm';
import { JsonWebTokenError, JwtService } from '@nestjs/jwt';
import { RegisterStudentDto } from './dto/register-student.dto.js';
import { RegisterRecruiterDto } from './dto/register-recruiter.dto.js';
import bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import { LoginDto } from './dto/login.dto.js';
import {
  ACCESS_TOKEN_EXPIRES,
  ACCESS_TOKEN_SECRET,
  REFRESH_TOKEN_EXPIRES,
  REFRESH_TOKEN_SECRET,
} from './auth.constants.js';
import { JwtPayload } from './jwtStrategy.strategy.js';
import { RefreshTokenDto } from './dto/refresh-token.dto.js';
import { ResendVerificationDto } from './dto/resend-verification.dto.js';
import { VerifyEmailDto } from './dto/verify-email.dto.js';
import { randomToken, sha256 } from './token.util.js';
import { ForgotPasswordDto } from './dto/forgot-password.dto.js';
import { MailService } from '../mail/mail.service.js';
import { ResetPasswordDto } from './dto/reset-password.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { SessionsService } from './sessions.service.js';
import { resetPasswordEmail, verifyAccountEmail } from './auth-emails.js';

export const SUSPENDED_STATUS = 'SUSPENDED';
const SUSPENDED_MESSAGE = 'This account has been suspended. Contact support.';

const TOKEN_EXPIRES_MS = 7 * 24 * 60 * 60 * 1000;
const RESET_TOKEN_EXPIRES_MS = 60 * 60 * 1000;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  /** Compared with when an email has no account. Nobody knows its password. */
  private readonly unknownUserHash = bcrypt.hash(randomToken(), 12);

  constructor(
    @InjectRepository(Users) private readonly userRepo: Repository<Users>,
    @InjectRepository(RecruiterProfileEntities)
    private readonly recruiterRepo: Repository<RecruiterProfileEntities>,
    @InjectRepository(StudentProfiles)
    private readonly studentProfileRepo: Repository<StudentProfiles>,
    private readonly jwtService: JwtService,
    private readonly mailService: MailService,
    private readonly sessions: SessionsService,
  ) {}

  private async register(
    reg: RegisterStudentDto | RegisterRecruiterDto,
    role: string,
  ): Promise<Users> {
    // Hidden accounts keep their email, so they count too.
    const mail = await this.userRepo.findOne({
      where: { email: reg.email.toLowerCase() },
      withDeleted: true,
    });
    if (mail) {
      throw new ConflictException('Email already Exists!');
    }

    const token = randomToken();
    let saved: Users;
    try {
      const passwordHash = await bcrypt.hash(reg.password, 12);
      // User and profile are created together, so a failed profile insert
      // cannot leave behind a user without a profile.
      saved = await this.userRepo.manager.transaction(async (em) => {
        const user = await em.save(
          em.create(Users, {
            fullName: reg.fullName,
            email: reg.email.toLowerCase(),
            passwordHash,
            role,
            emailVerificationTokenHash: sha256(token),
            emailVerificationExpiresAt: new Date(Date.now() + TOKEN_EXPIRES_MS),
          }),
        );

        if (role === 'RECRUITER') {
          await em.save(
            em.create(RecruiterProfileEntities, {
              userId: user.id,
              recruiterId: `REC-${Math.floor(1000 + Math.random() * 9000)}`,
            }),
          );
        }

        if (role === 'STUDENT') {
          await em.save(em.create(StudentProfiles, { userId: user.id }));
        }

        return user;
      });
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      // Somebody signed up with this email since the check above.
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException('Email already Exists!');
      }
      this.logger.error(
        `Registration failed for ${reg.email.toLowerCase()}`,
        error instanceof Error ? error.stack : String(error),
      );
      throw new InternalServerErrorException(
        'The account could not be created. Please try again.',
      );
    }

    // The account already exists at this point. A mail outage must not turn
    // into a failed registration (the client would retry and hit 409); the
    // user can request a new token via POST /auth/resend-verification.
    try {
      const { subject, html } = verifyAccountEmail(saved.fullName, token);
      await this.mailService.send(saved.email, subject, html);
    } catch (error) {
      this.logger.warn(
        `Verification email to ${saved.email} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    const {
      passwordHash: _hash,
      emailVerificationTokenHash: _token,
      emailVerificationExpiresAt: _expires,
      passwordResetTokenHash: _reset,
      passwordResetExpiresAt: _resetExpires,
      ...safeUser
    } = saved;
    return safeUser as Users;
  }
  async registerStudent(stu: RegisterStudentDto): Promise<Users> {
    return this.register(stu, 'STUDENT');
  }

  async registerRecruiter(stu: RegisterRecruiterDto): Promise<Users> {
    return this.register(stu, 'RECRUITER');
  }

  async login(
    log: LoginDto,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const user = await this.userRepo.findOne({
      where: { email: log.email.toLowerCase() },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        status: true,
        passwordHash: true,
      },
    });
    // Always compared, because a faster answer would reveal that an email has no account.
    const matchPass = await bcrypt.compare(
      log.password,
      user?.passwordHash ?? (await this.unknownUserHash),
    );
    if (!user || !matchPass) {
      throw new UnauthorizedException('Invalid Email or Password');
    }
    if (user.status === SUSPENDED_STATUS) {
      throw new ForbiddenException(SUSPENDED_MESSAGE);
    }

    const sid = randomUUID();
    const tokenId = randomUUID();
    const { tokens, expiresAt } = this.issueToken(user, sid, tokenId);
    await this.sessions.open(sid, user.id, tokenId, expiresAt);
    return tokens;
  }

  async refreshToken(
    ref: RefreshTokenDto,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    let payload: JwtPayload;

    try {
      payload = this.jwtService.verify<JwtPayload>(ref.refreshToken, {
        secret: REFRESH_TOKEN_SECRET,
      });
    } catch {
      throw new UnauthorizedException('Invalid or Expired Refresh Token!');
    }
    if (!payload.sid) {
      throw new UnauthorizedException('This session has ended. Please log in again');
    }

    const user = await this.userRepo.findOneBy({ id: payload.id });

    if (!user) {
      throw new UnauthorizedException('User no longer exists');
    }
    if (user.status === SUSPENDED_STATUS) {
      throw new ForbiddenException(SUSPENDED_MESSAGE);
    }

    const next = randomUUID();
    const { tokens, expiresAt } = this.issueToken(user, payload.sid, next);
    const current = await this.sessions.rotate(payload.sid, user.id, {
      // Missing in tokens issued before each one worked only once.
      from: payload.jti ?? null,
      to: next,
      expiresAt,
    });
    if (!current) {
      throw new UnauthorizedException('This session has ended. Please log in again');
    }
    // Another request with the same token was first: hand out the token that one got.
    return current === next ? tokens : this.issueToken(user, payload.sid, current).tokens;
  }

  /**
   * Ends the session the refresh token belongs to; its access tokens stop working too.
   * Always succeeds: if the token is invalid or expired there is nothing left to end.
   */
  async logout(ref: RefreshTokenDto): Promise<string> {
    try {
      const { sid } = this.jwtService.verify<JwtPayload>(ref.refreshToken, {
        secret: REFRESH_TOKEN_SECRET,
      });
      await this.sessions.close(sid);
    } catch (error) {
      if (!(error instanceof JsonWebTokenError)) throw error;
    }
    return 'Logged out Successfully';
  }

  async verifyEmail(mail: VerifyEmailDto): Promise<{ email: string }> {
    const user = await this.userRepo.findOne({
      where: { emailVerificationTokenHash: sha256(mail.token) },
      select: {
        id: true,
        email: true,
        fullName: true,
        emailVerified: true,
        emailVerificationTokenHash: true,
        emailVerificationExpiresAt: true,
      },
    });

    if (!user) {
      throw new BadRequestException('Invalid or Expired Token!');
    }
    if (
      !user.emailVerificationExpiresAt ||
      user.emailVerificationExpiresAt < new Date()
    ) {
      throw new BadRequestException('Verification Token has Expired!');
    }

    await this.userRepo.update(
      {
        id: user.id,
      },
      {
        emailVerified: true,
        emailVerificationTokenHash: null,
        emailVerificationExpiresAt: null,
      },
    );
    return { email: user.email };
  }

  async forgotPassword(pass: ForgotPasswordDto): Promise<string> {
    const user = await this.userRepo.findOneBy({
      email: pass.email.toLowerCase(),
    });

    if (user) {
      const token = randomToken();
      await this.userRepo.update(
        {
          id: user.id,
        },
        {
          passwordResetTokenHash: sha256(token),
          passwordResetExpiresAt: new Date(Date.now() + RESET_TOKEN_EXPIRES_MS),
        },
      );
      try {
        const { subject, html } = resetPasswordEmail(token);
        await this.mailService.send(user.email, subject, html);
      } catch (error) {
        // Same answer either way, so the response never reveals which emails exist.
        this.logger.warn(
          `Password reset email to ${user.email} failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    return 'A Reset token has been sent';
  }

  async resendVerificationEmail(dto: ResendVerificationDto): Promise<string> {
    const user = await this.userRepo.findOneBy({
      email: dto.email.toLowerCase(),
    });

    // One answer for all, so the response never reveals which emails exist.
    if (!user || user.emailVerified) {
      return 'If that email exists, a verification token has been sent';
    }

    const token = randomToken();
    await this.userRepo.update(
      { id: user.id },
      {
        emailVerificationTokenHash: sha256(token),
        emailVerificationExpiresAt: new Date(Date.now() + TOKEN_EXPIRES_MS),
      },
    );

    try {
      const { subject, html } = verifyAccountEmail(user.fullName, token);
      await this.mailService.send(user.email, subject, html);
    } catch (error) {
      // An error here would reveal that the email has an account.
      this.logger.warn(
        `Verification email to ${user.email} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    return 'If that email exists, a verification token has been sent';
  }

  async resetPassword(reset: ResetPasswordDto): Promise<string> {
    // The token columns are select:false, so they must be selected explicitly;
    // otherwise expiresAt is undefined and every token looks expired.
    const user = await this.userRepo.findOne({
      where: { passwordResetTokenHash: sha256(reset.token) },
      select: { id: true, passwordResetExpiresAt: true },
    });

    if (!user) {
      throw new BadRequestException('Invalid or Expired Token!');
    }
    if (
      !user.passwordResetExpiresAt ||
      user.passwordResetExpiresAt < new Date()
    ) {
      throw new BadRequestException('Reset Token has Expired!');
    }

    await this.userRepo.update(
      {
        id: user.id,
      },
      {
        passwordHash: await bcrypt.hash(reset.password, 12),
        passwordResetTokenHash: null,
        passwordResetExpiresAt: null,
      },
    );
    // Whoever knew the old password must not stay signed in.
    await this.sessions.closeAll(user.id);
    return 'Password has been reset Successfully!';
  }

  async changePassword(
    change: ChangePasswordDto,
    user: Users,
    sessionId: string,
  ): Promise<string> {
    const found = await this.userRepo.findOne({
      where: { id: user.id },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        passwordHash: true,
      },
    });
    if (!found) {
      throw new UnauthorizedException('User no longer Exists!');
    }
    const matchPass = await bcrypt.compare(
      change.currentPassword,
      found.passwordHash,
    );
    if (!matchPass) {
      throw new BadRequestException('Current password is Incorrect!');
    }
    await this.userRepo.update(
      { id: found.id },
      { passwordHash: await bcrypt.hash(change.newPassword, 12) },
    );
    // Sign out every other device; the one making the change stays signed in.
    await this.sessions.closeAll(found.id, sessionId);

    return 'Password updated Successfully';
  }

  private issueToken(
    user: Users,
    sid: string,
    tokenId: string,
  ): {
    tokens: { accessToken: string; refreshToken: string };
    expiresAt: Date;
  } {
    const payload: JwtPayload = { id: user.id, email: user.email, sid };

    const accessToken = this.jwtService.sign(payload, {
      secret: ACCESS_TOKEN_SECRET,
      expiresIn: ACCESS_TOKEN_EXPIRES,
    });

    const refreshToken = this.jwtService.sign(payload, {
      secret: REFRESH_TOKEN_SECRET,
      expiresIn: REFRESH_TOKEN_EXPIRES,
      jwtid: tokenId,
    });

    const { exp } = this.jwtService.decode<{ exp: number }>(refreshToken);
    return { tokens: { accessToken, refreshToken }, expiresAt: new Date(exp * 1000) };
  }
}