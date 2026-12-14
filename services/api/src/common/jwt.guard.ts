import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import {
  ALLOW_EMAIL_VERIFICATION_KEY,
  ALLOW_FORCED_PASSWORD_CHANGE_KEY,
  ROLES_KEY,
} from './auth.decorator.js';
import type { AuthenticatedUser } from './auth.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private jwt: JwtService,
    private reflector: Reflector,
    private prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const tokenVerifiesEmail = this.reflector.getAllAndOverride<boolean>(
      ALLOW_EMAIL_VERIFICATION_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (tokenVerifiesEmail) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const auth = request.headers.authorization;
    if (!auth?.startsWith('Bearer ')) throw new UnauthorizedException('Authentication required');
    let payload: { sub?: unknown; passwordVersion?: unknown };
    try {
      payload = this.jwt.verify<{ sub?: unknown; passwordVersion?: unknown }>(auth.slice(7));
    } catch {
      throw new UnauthorizedException('Invalid or expired session');
    }

    const userId = typeof payload.sub === 'string' ? payload.sub : null;
    const tokenVersion = payload.passwordVersion;
    if (!userId || typeof tokenVersion !== 'number' || !Number.isSafeInteger(tokenVersion)) {
      throw new UnauthorizedException('Invalid or expired session');
    }
    const account = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { passwordVersion: true, isActive: true, role: true, mustChangePassword: true, email: true },
    });
    if (!account || !account.isActive || account.passwordVersion !== tokenVersion) {
      throw new UnauthorizedException('Invalid or expired session');
    }

    const canChangeForcedPassword = this.reflector.getAllAndOverride<boolean>(
      ALLOW_FORCED_PASSWORD_CHANGE_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (account.mustChangePassword && !canChangeForcedPassword) {
      throw new ForbiddenException('You must change your password before continuing');
    }

    request.user = { sub: userId, email: account.email, role: account.role };
    const roles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [context.getHandler(), context.getClass()]);
    if (roles?.length && !roles.includes(account.role)) throw new ForbiddenException('Insufficient permissions');
    return true;
  }
}
