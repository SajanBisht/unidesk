import { BadRequestException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash } from 'node:crypto';
import * as argon2 from 'argon2';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailService } from '../email/email.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuthService } from './auth.service.js';
import { JwtService } from '@nestjs/jwt';

describe('AuthService password reset', () => {
  const resetTokenModel = {
    updateMany: vi.fn(),
    create: vi.fn(),
    findUnique: vi.fn(),
  };
  const userModel = {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    findUniqueOrThrow: vi.fn(),
  };
  const refreshTokenModel = { updateMany: vi.fn() };
  const auditLogModel = { create: vi.fn() };
  const transaction = {
    passwordResetToken: resetTokenModel,
    user: userModel,
    refreshToken: refreshTokenModel,
    auditLog: auditLogModel,
  };
  const prisma = {
    user: userModel,
    passwordResetToken: resetTokenModel,
    $transaction: vi.fn(async (callback: (tx: typeof transaction) => unknown) => callback(transaction)),
  };
  const email = { sendPasswordResetEmail: vi.fn() };
  const jwt = { signAsync: vi.fn().mockResolvedValue('access-token') };
  let service: AuthService;

  beforeEach(async () => {
    vi.clearAllMocks();
    userModel.findUnique.mockResolvedValue({
      id: 'user-id',
      email: 'person@university.edu',
      firstName: 'Ada',
      isActive: true,
    });
    resetTokenModel.updateMany.mockResolvedValue({ count: 1 });
    resetTokenModel.create.mockResolvedValue({});
    resetTokenModel.findUnique.mockResolvedValue({
      id: 'reset-id',
      userId: 'user-id',
      expiresAt: new Date(Date.now() + 60_000),
      usedAt: null,
      user: { isActive: true },
    });
    userModel.update.mockResolvedValue({});
    userModel.updateMany.mockResolvedValue({ count: 1 });
    userModel.findUniqueOrThrow.mockResolvedValue({
      id: 'user-id',
      email: 'person@university.edu',
      institutionalId: null,
      firstName: 'Ada',
      lastName: 'Lovelace',
      role: 'SUPER_ADMIN',
      passwordVersion: 2,
      mustChangePassword: false,
    });
    refreshTokenModel.updateMany.mockResolvedValue({ count: 1 });
    auditLogModel.create.mockResolvedValue({});
    email.sendPasswordResetEmail.mockResolvedValue(undefined);

    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        { provide: JwtService, useValue: jwt },
        { provide: EmailService, useValue: email },
      ],
    }).compile();
    service = moduleRef.get(AuthService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns the same generic response for known and unknown addresses', async () => {
    const known = await service.forgotPassword('PERSON@university.edu');
    userModel.findUnique.mockResolvedValueOnce(null);
    const unknown = await service.forgotPassword('missing@university.edu');

    expect(known).toEqual(unknown);
    expect(email.sendPasswordResetEmail).toHaveBeenCalledTimes(1);
  });

  it('stores only the SHA-256 token hash and does not expose a failed delivery', async () => {
    email.sendPasswordResetEmail.mockRejectedValueOnce(new Error('provider rejection'));
    const response = await service.forgotPassword('person@university.edu');
    const rawToken = email.sendPasswordResetEmail.mock.calls[0]?.[2] as string;
    const savedHash = resetTokenModel.create.mock.calls[0]?.[0].data.tokenHash as string;

    expect(rawToken).toHaveLength(43);
    expect(savedHash).toBe(createHash('sha256').update(rawToken).digest('hex'));
    expect(savedHash).not.toBe(rawToken);
    expect(response.message).not.toContain(rawToken);
    expect(response.message).toMatch(/If an active account matches/);
  });

  it('sets reset tokens to expire in 15 minutes', async () => {
    const before = Date.now();
    await service.forgotPassword('person@university.edu');
    const expiresAt = resetTokenModel.create.mock.calls[0]?.[0].data.expiresAt as Date;
    expect(expiresAt.getTime()).toBeGreaterThanOrEqual(before + 15 * 60 * 1000);
    expect(expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 15 * 60 * 1000);
  });

  it.each([
    ['unknown token', null],
    [
      'expired token',
      {
        id: 'reset-id',
        userId: 'user-id',
        expiresAt: new Date(Date.now() - 1),
        usedAt: null,
        user: { isActive: true },
      },
    ],
    [
      'used token',
      {
        id: 'reset-id',
        userId: 'user-id',
        expiresAt: new Date(Date.now() + 60_000),
        usedAt: new Date(),
        user: { isActive: true },
      },
    ],
  ])('rejects an %s', async (_label, record) => {
    resetTokenModel.findUnique.mockResolvedValueOnce(record);
    await expect(service.resetPassword('a'.repeat(43), 'NewPassword123!')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(userModel.update).not.toHaveBeenCalled();
  });

  it('updates the password, consumes the token, revokes refresh tokens, and invalidates JWT versions', async () => {
    const oldPasswordHash = await argon2.hash('OldPassword123!');
    userModel.findFirst.mockImplementation(async () => ({
      id: 'user-id',
      email: 'person@university.edu',
      institutionalId: null,
      firstName: 'Ada',
      lastName: 'Lovelace',
      role: 'STUDENT',
      passwordVersion: 1,
      passwordHash: userModel.update.mock.calls[0]?.[0].data.passwordHash ?? oldPasswordHash,
      isActive: true,
    }));
    resetTokenModel.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });

    await service.resetPassword('a'.repeat(43), 'NewPassword123!');

    const updateData = userModel.update.mock.calls[0]?.[0].data;
    expect(await argon2.verify(updateData.passwordHash, 'NewPassword123!')).toBe(true);
    expect(updateData.passwordVersion).toEqual({ increment: 1 });
    expect(refreshTokenModel.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-id', revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      }),
    );
    expect(resetTokenModel.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'reset-id', usedAt: null, expiresAt: { gt: expect.any(Date) } },
      }),
    );
    await expect(service.login('person@university.edu', 'OldPassword123!')).rejects.toThrow(
      'Invalid credentials',
    );
    await expect(service.login('person@university.edu', 'NewPassword123!')).resolves.toMatchObject({
      accessToken: 'access-token',
    });
  });

  it('rejects a token that was concurrently consumed', async () => {
    resetTokenModel.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(service.resetPassword('a'.repeat(43), 'NewPassword123!')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(userModel.update).not.toHaveBeenCalled();
    expect(refreshTokenModel.updateMany).not.toHaveBeenCalled();
  });

  it('changes the authenticated user password and clears the first-login requirement', async () => {
    const oldPasswordHash = await argon2.hash('Temporary123!');
    userModel.findUnique.mockResolvedValueOnce({
      id: 'user-id',
      email: 'person@university.edu',
      institutionalId: null,
      firstName: 'Ada',
      lastName: 'Lovelace',
      role: 'SUPER_ADMIN',
      passwordHash: oldPasswordHash,
      passwordVersion: 0,
    });

    await expect(
      service.changePassword('user-id', 'Temporary123!', 'NewStrongPassword123!'),
    ).resolves.toMatchObject({ accessToken: 'access-token' });

    expect(userModel.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'user-id', passwordHash: oldPasswordHash },
        data: {
          passwordHash: expect.any(String),
          passwordVersion: { increment: 1 },
          mustChangePassword: false,
        },
      }),
    );
    const newHash = userModel.updateMany.mock.calls[0]?.[0].data.passwordHash as string;
    expect(await argon2.verify(newHash, 'NewStrongPassword123!')).toBe(true);
    expect(refreshTokenModel.updateMany).toHaveBeenCalled();
    expect(auditLogModel.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'PASSWORD_CHANGED', actorId: 'user-id' }),
      }),
    );
  });
});
