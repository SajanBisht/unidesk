import { UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { JwtAuthGuard } from './jwt.guard.js';

describe('JwtAuthGuard password-version invalidation', () => {
  const request = { headers: { authorization: 'Bearer access-token' } };
  const jwt = { verify: vi.fn() };
  const reflector = {
    getAllAndOverride: vi.fn<(key: string) => boolean | undefined>(
      (key) => key === 'allowForcedPasswordChange' ? true : undefined,
    ),
  };
  const prisma = { user: { findUnique: vi.fn() } };
  let guard: JwtAuthGuard;

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        JwtAuthGuard,
        { provide: JwtService, useValue: jwt },
        { provide: Reflector, useValue: reflector },
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();
    guard = moduleRef.get(JwtAuthGuard);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function executionContext(requestValue: { headers: { authorization?: string } } = request) {
    const context = new ExecutionContextHost(
      [requestValue],
      class TestController {},
      () => undefined,
    );
    context.setType('http');
    return context;
  }

  it('rejects access tokens issued before a password reset', async () => {
    jwt.verify.mockReturnValue({ sub: 'user-id', role: 'STUDENT', passwordVersion: 0 });
    prisma.user.findUnique.mockResolvedValue({
      passwordVersion: 1,
      isActive: true,
      role: 'STUDENT',
      mustChangePassword: false,
    });

    await expect(guard.canActivate(executionContext())).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects requests without bearer credentials', async () => {
    await expect(
      guard.canActivate(executionContext({ headers: { authorization: undefined } })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(jwt.verify).not.toHaveBeenCalled();
  });

  it('rejects expired bearer credentials without querying the account', async () => {
    jwt.verify.mockImplementation(() => {
      throw new Error('expired');
    });

    await expect(guard.canActivate(executionContext())).rejects.toThrow('Invalid or expired session');
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('rejects tokens missing a valid password version', async () => {
    jwt.verify.mockReturnValue({ sub: 'user-id' });

    await expect(guard.canActivate(executionContext())).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('accepts a token with the current password version', async () => {
    jwt.verify.mockReturnValue({ sub: 'user-id', role: 'STUDENT', passwordVersion: 1 });
    prisma.user.findUnique.mockResolvedValue({
      passwordVersion: 1,
      isActive: true,
      role: 'STUDENT',
      mustChangePassword: false,
    });

    await expect(guard.canActivate(executionContext())).resolves.toBe(true);
  });

  it('blocks protected routes while a forced password change is pending', async () => {
    jwt.verify.mockReturnValue({ sub: 'user-id', role: 'STUDENT', passwordVersion: 1 });
    prisma.user.findUnique.mockResolvedValue({
      passwordVersion: 1,
      isActive: true,
      role: 'STUDENT',
      mustChangePassword: true,
    });
    reflector.getAllAndOverride.mockImplementation((key: string) =>
      key === 'allowForcedPasswordChange' ? false : undefined,
    );

    await expect(guard.canActivate(executionContext())).rejects.toThrow(
      'You must change your password before continuing',
    );
  });

  it('allows the email-verification endpoint to authenticate with its single-use token', async () => {
    reflector.getAllAndOverride.mockImplementation(
      (key: string) => key === 'allowEmailVerification',
    );

    await expect(guard.canActivate(executionContext())).resolves.toBe(true);
    expect(jwt.verify).not.toHaveBeenCalled();
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });
});
