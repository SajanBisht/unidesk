import { BadRequestException, Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from '../common/jwt.guard.js';
import { AllowForcedPasswordChange, CurrentUser } from '../common/auth.decorator.js';
import type { AuthenticatedUser } from '../common/auth.decorator.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import { ForgotPasswordDto } from './dto/forgot-password.dto.js';
import { ResetPasswordDto } from './dto/reset-password.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}
  @Post('login') login(@Body() body: LoginDto) { return this.auth.login(body.identifier, body.password); }
  @Post('register') register(@Body() body: RegisterDto) { return this.auth.register(body); }
  @Post('forgot-password')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  forgotPassword(@Body() body: ForgotPasswordDto) {
    return this.auth.forgotPassword(body.email);
  }
  @Post('reset-password')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  resetPassword(@Body() body: ResetPasswordDto) {
    return this.auth.resetPassword(body.token, body.password);
  }
  @Get('me')
  @UseGuards(JwtAuthGuard)
  @AllowForcedPasswordChange()
  me(@CurrentUser() user: AuthenticatedUser) { return this.auth.me(user.sub); }

  @Post('change-password')
  @UseGuards(JwtAuthGuard)
  @AllowForcedPasswordChange()
  changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: ChangePasswordDto,
  ) {
    if (body.newPassword !== body.confirmPassword) {
      throw new BadRequestException('Password confirmation does not match');
    }
    return this.auth.changePassword(user.sub, body.currentPassword, body.newPassword);
  }
}
