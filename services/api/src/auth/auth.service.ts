import {
  BadRequestException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';
import type { User } from '@prisma/client';
import { EmailService } from '../email/email.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private email: EmailService,
  ) {}

  async login(rawIdentifier: string, password: string) {
    const identifier = rawIdentifier.trim();
    const email = identifier.toLowerCase();
    const institutionalId = identifier.toUpperCase();
    const user = await this.prisma.user.findFirst({
      where: { OR: [{ email }, { institutionalId }] },
    });
    if (!user || !user.isActive || !(await argon2.verify(user.passwordHash, password))) throw new UnauthorizedException('Invalid credentials');
    const updatedUser = await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });
    return this.issue(updatedUser);
  }

  async register(input: { email: string; password: string; firstName: string; lastName: string }) {
    if (input.password.length < 8) throw new BadRequestException('Password must be at least 8 characters');
    const existing = await this.prisma.user.findUnique({ where: { email: input.email.toLowerCase() } });
    if (existing) throw new BadRequestException('An account with this email already exists');
    const passwordHash = await argon2.hash(input.password);
    const user = await this.prisma.user.create({ data: { email: input.email.toLowerCase(), passwordHash, firstName: input.firstName, lastName: input.lastName, role: 'STUDENT' } });
    return this.issue(user);
  }

  async me(id: string) {
    return this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        pendingEmail: true,
        emailVerifiedAt: true,
        institutionalId: true,
        firstName: true,
        lastName: true,
        role: true,
        department: { select: { id: true, name: true, code: true } },
        mustChangePassword: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async changePassword(id: string, currentPassword: string, newPassword: string) {
    const user = await this.prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      email: true,
      institutionalId: true,
      firstName: true,
      lastName: true,
      role: true,
      passwordHash: true,
      passwordVersion: true,
      mustChangePassword: true,
    },
    });
    if (!user || !(await argon2.verify(user.passwordHash, currentPassword))) {
    throw new UnauthorizedException('Current password is incorrect');
    }
    if (currentPassword === newPassword) {
    throw new BadRequestException('Choose a password different from your current password');
    }

    const passwordHash = await argon2.hash(newPassword);
    const updatedUser = await this.prisma.$transaction(async (tx) => {
    const updated = await tx.user.updateMany({
      where: { id, passwordHash: user.passwordHash },
      data: {
        passwordHash,
        passwordVersion: { increment: 1 },
        mustChangePassword: false,
      },
    });
    if (updated.count !== 1) {
      throw new UnauthorizedException('Password changed. Sign in again to continue.');
    }

    const now = new Date();
    await tx.refreshToken.updateMany({
      where: { userId: id, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.auditLog.create({
      data: {
        actorId: id,
        action: 'PASSWORD_CHANGED',
        entityType: 'User',
        entityId: id,
        metadata: { forcedAtFirstLogin: user.mustChangePassword },
      },
    });
    return tx.user.findUniqueOrThrow({
      where: { id },
      select: {
        id: true,
        email: true,
        institutionalId: true,
        firstName: true,
        lastName: true,
        role: true,
        passwordVersion: true,
        mustChangePassword: true,
      },
    });
    });

    return {
    ...(await this.issue(updatedUser)),
    message: 'Password updated. Your other sessions have been signed out.',
    };
  }

  async forgotPassword(rawEmail: string) {
    const email = rawEmail.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, firstName: true, isActive: true },
    });

    if (user?.isActive) {
      try {
        await this.deliverPasswordReset(user);
      } catch {
        this.logger.warn('Password reset email could not be delivered.');
      }
    }

    return {
      message:
        'If an active account matches that email and delivery is available, password reset instructions will be sent.',
    };
  }

  async sendPasswordResetToUser(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, firstName: true, isActive: true },
    });
    if (!user || !user.isActive) {
      throw new BadRequestException('Password reset is available only for active accounts');
    }
    await this.deliverPasswordReset(user);
    return { message: 'Password reset email accepted for delivery.' };
  }

  async resetPassword(rawToken: string, password: string) {
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const passwordHash = await argon2.hash(password);
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      const reset = await tx.passwordResetToken.findUnique({
        where: { tokenHash },
        select: { id: true, userId: true, expiresAt: true, usedAt: true, user: { select: { isActive: true } } },
      });
      if (!reset || reset.usedAt || reset.expiresAt <= now || !reset.user.isActive) {
        throw new BadRequestException('Invalid or expired password reset link');
      }

      const claimed = await tx.passwordResetToken.updateMany({
        where: { id: reset.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) {
        throw new BadRequestException('Invalid or expired password reset link');
      }

      await tx.passwordResetToken.updateMany({
        where: { userId: reset.userId, id: { not: reset.id }, usedAt: null },
        data: { usedAt: now },
      });
      await tx.user.update({
        where: { id: reset.userId },
        data: { passwordHash, passwordVersion: { increment: 1 } },
      });
      await tx.refreshToken.updateMany({
        where: { userId: reset.userId, revokedAt: null },
        data: { revokedAt: now },
      });
    });

    return { message: 'Password has been reset. Sign in with your new password.' };
  }

  private async issue(user: Pick<User, 'id' | 'email' | 'institutionalId' | 'firstName' | 'lastName' | 'role' | 'passwordVersion' | 'mustChangePassword'>) {
    const payload = { sub: user.id, email: user.email, role: user.role, passwordVersion: user.passwordVersion };
    return { accessToken: await this.jwt.signAsync(payload), user: { id: user.id, email: user.email, institutionalId: user.institutionalId, firstName: user.firstName, lastName: user.lastName, role: user.role, mustChangePassword: user.mustChangePassword } };
  }

  private async deliverPasswordReset(user: {
    id: string;
    email: string;
    firstName: string;
  }) {
    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: now },
      });
      await tx.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt: new Date(now.getTime() + 15 * 60 * 1000),
        },
      });
    });

    try {
      await this.email.sendPasswordResetEmail(user.email, user.firstName, token);
    } catch (error) {
      await this.prisma.passwordResetToken.updateMany({
        where: { tokenHash, usedAt: null },
        data: { usedAt: new Date() },
      });
      throw error;
    }
  }
}
