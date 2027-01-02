import { Body, Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AuthService } from './auth.service.js';
import { RegisterStudentDto } from './dto/register-student.dto.js';
import { Users } from '../users/entity/user.entity.js';
import { RegisterRecruiterDto } from './dto/register-recruiter.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { RefreshTokenDto } from './dto/refresh-token.dto.js';
import { VerifyEmailDto } from './dto/verify-email.dto.js';
import { ResendVerificationDto } from './dto/resend-verification.dto.js';
import { ForgotPasswordDto } from './dto/forgot-password.dto.js';
import { ResetPasswordDto } from './dto/reset-password.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { LimitAttempts, LimitEmails, LimitPasswordChecks } from './auth-throttle.js';
import type { AuthenticatedRequest } from './jwtStrategy.strategy.js';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @ApiOperation({ summary: 'Register a new student account' })
  @LimitAttempts()
  @Post('register/student')
  registerStudent(@Body() student: RegisterStudentDto): Promise<Users> {
    return this.authService.registerStudent(student);
  }

  @ApiOperation({ summary: 'Register a new recruiter account' })
  @LimitAttempts()
  @Post('register/recruiter')
  registerRecruiter(@Body() recruiter: RegisterRecruiterDto): Promise<Users> {
    return this.authService.registerRecruiter(recruiter);
  }

  @ApiOperation({ summary: 'Log in — returns access + refresh tokens' })
  @LimitAttempts()
  @Post('login')
  login(
    @Body() log: LoginDto,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    return this.authService.login(log);
  }

  @ApiOperation({ summary: 'Rotate tokens using a refresh token' })
  @Post('refresh')
  refresh(
    @Body() ref: RefreshTokenDto,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    return this.authService.refreshToken(ref);
  }

  @ApiOperation({ summary: 'Log out: ends the session of this refresh token' })
  @HttpCode(200)
  @Post('logout')
  logout(@Body() ref: RefreshTokenDto): Promise<string> {
    return this.authService.logout(ref);
  }

  @ApiOperation({ summary: 'Verify the account email with the mailed token' })
  @Post('verify-email')
  verifyEmail(@Body() verify: VerifyEmailDto): Promise<{ email: string }> {
    return this.authService.verifyEmail(verify);
  }

  @ApiOperation({ summary: 'Re-send the verification email (for unverified accounts)' })
  @LimitEmails()
  @Post('resend-verification')
  resendVerification(
    @Body() resend: ResendVerificationDto,
  ): Promise<string> {
    return this.authService.resendVerificationEmail(resend);
  }

  @ApiOperation({ summary: 'Request a password reset token by email' })
  @LimitEmails()
  @Post('forgot-password')
  forgotPassword(@Body() forgot: ForgotPasswordDto): Promise<string> {
    return this.authService.forgotPassword(forgot);
  }

  @ApiOperation({ summary: 'Set a new password using the reset token' })
  @Post('reset-password')
  resetPassword(@Body() reset: ResetPasswordDto): Promise<string> {
    return this.authService.resetPassword(reset);
  }

  @ApiOperation({ summary: 'Change password (requires login)' })
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, ThrottlerGuard)
  @LimitPasswordChecks()
  @Post('change-password')
  changePassword(
    @Body() change: ChangePasswordDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<string> {
    return this.authService.changePassword(change, req.user, req.sessionId);
  }
}
