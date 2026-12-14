import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from '../common/jwt.guard.js';
import { EmailModule } from '../email/email.module.js';
import { ThrottlerModule } from '@nestjs/throttler';

const jwtSecret =
  process.env.JWT_SECRET ??
  (process.env.NODE_ENV === 'production'
    ? undefined
    : 'development-only-secret-change-me');

if (!jwtSecret) {
  throw new Error('JWT_SECRET must be configured when NODE_ENV=production');
}

@Module({
  imports: [
    JwtModule.register({ secret: jwtSecret, signOptions: { expiresIn: '8h' } }),
    EmailModule,
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10 }]),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtAuthGuard],
  exports: [JwtModule, JwtAuthGuard, AuthService]
})
export class AuthModule {}
