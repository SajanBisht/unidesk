import { BadRequestException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Role } from '@prisma/client';
import * as argon2 from 'argon2';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../common/auth.decorator.js';
import { EmailService } from '../email/email.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import { UpdateMyProfileDto } from './dto/update-my-profile.dto.js';
import { UsersService } from './users.service.js';

vi.mock('argon2', () => ({
  hash: vi.fn(),
  verify: vi.fn(),
}));

describe('UsersService account updates', () => {
  const tx = {
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      count: vi.fn(),
      findUniqueOrThrow: vi.fn(),
    },
    refreshToken: { updateMany: vi.fn() },
    auditLog: { create: vi.fn() },
    supportTeamMember: { updateMany: vi.fn() },
    supportTeam: { updateMany: vi.fn() },
    emailVerificationToken: {
      updateMany: vi.fn(),
      create: vi.fn(),
      findUnique: vi.fn(),
    },
  };
  const prisma = {
    user: { findUnique: vi.fn() },
    department: { findUnique: vi.fn() },
    $transaction: vi.fn(
      async (operation: (transaction: typeof tx) => Promise<unknown>) => operation(tx),
    ),
  };
  const emailService = { sendEmailVerification: vi.fn() };
  let service: UsersService;
  const actor: AuthenticatedUser = {
    sub: 'admin-id',
    email: 'admin@university.edu',
    role: Role.SUPER_ADMIN,
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: PrismaService, useValue: prisma },
        { provide: EmailService, useValue: emailService },
      ],
    }).compile();
    service = moduleRef.get(UsersService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not invalidate sessions for a name-only edit', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'target-id', email: 'user@university.edu' });
    tx.user.findUnique.mockResolvedValue({ role: Role.STUDENT, isActive: true });
    tx.user.update.mockResolvedValue({ id: 'target-id' });
    tx.auditLog.create.mockResolvedValue({});
    const input = Object.assign(new UpdateUserDto(), { firstName: 'Updated' });

    await service.update('target-id', actor, input);

    expect(tx.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.not.objectContaining({ passwordVersion: expect.anything() }) }),
    );
    expect(tx.refreshToken.updateMany).not.toHaveBeenCalled();
  });

  it('does not allow administrator profile updates to bypass email verification', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'target-id', email: 'user@university.edu' });
    const input = Object.assign(new UpdateUserDto(), { email: 'new@university.edu' });

    await expect(service.update('target-id', actor, input)).rejects.toThrow(
      'Email changes must be completed through email verification in Account Settings',
    );

    expect(tx.user.update).not.toHaveBeenCalled();
    expect(tx.refreshToken.updateMany).not.toHaveBeenCalled();
  });

  it('prevents demoting the last active Super Admin inside the transaction', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'target-id', email: 'admin@university.edu' });
    tx.user.findUnique.mockResolvedValue({ role: Role.SUPER_ADMIN, isActive: true });
    tx.user.count.mockResolvedValue(0);
    const input = Object.assign(new UpdateUserDto(), { role: Role.TECHNICIAN });

    await expect(service.update('target-id', actor, input)).rejects.toBeInstanceOf(
      BadRequestException,
    );

    expect(tx.user.update).not.toHaveBeenCalled();
    expect(prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: 'Serializable' },
    );
  });

  it('only updates self-service profile fields and records an audit event', async () => {
    tx.user.update.mockResolvedValue({
      id: 'target-id',
      firstName: 'New',
      lastName: 'Name',
      institutionalId: 'ID001',
    });
    tx.auditLog.create.mockResolvedValue({});

    await service.updateMyProfile(
      'target-id',
      Object.assign(new UpdateMyProfileDto(), {
        firstName: ' New ',
        lastName: 'Name',
        institutionalId: 'id001',
      }),
    );

    expect(tx.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'target-id' },
        data: { firstName: 'New', lastName: 'Name', institutionalId: 'ID001' },
      }),
    );
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'USER_PROFILE_UPDATED', actorId: 'target-id' }),
      }),
    );
  });

  it('stores only a hash and emails a single-use token for a pending email change', async () => {
    prisma.user.findUnique
      .mockResolvedValueOnce({
        id: 'target-id',
        email: 'old@university.edu',
        firstName: 'Ada',
        passwordHash: 'stored-hash',
        isActive: true,
      })
      .mockResolvedValueOnce(null);
    vi.mocked(argon2.verify).mockResolvedValue(true);
    tx.user.updateMany.mockResolvedValue({ count: 1 });
    tx.emailVerificationToken.updateMany.mockResolvedValue({ count: 0 });
    tx.emailVerificationToken.create.mockResolvedValue({});
    tx.auditLog.create.mockResolvedValue({});
    emailService.sendEmailVerification.mockResolvedValue(undefined);

    await service.changeMyEmail('target-id', ' NEW@UNIVERSITY.EDU ', 'current-password');

    const storedToken = tx.emailVerificationToken.create.mock.calls[0]?.[0].data;
    const mailedToken = emailService.sendEmailVerification.mock.calls[0]?.[2];
    expect(storedToken.email).toBe('new@university.edu');
    expect(storedToken.tokenHash).not.toBe(mailedToken);
    expect(storedToken.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(emailService.sendEmailVerification).toHaveBeenCalledWith(
      'new@university.edu',
      'Ada',
      expect.any(String),
    );
    expect(tx.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'target-id', passwordHash: 'stored-hash' },
        data: { pendingEmail: 'new@university.edu' },
      }),
    );
  });

  it('rejects invalid or reused email verification tokens before changing the profile', async () => {
    tx.emailVerificationToken.findUnique.mockResolvedValue({
      id: 'token-id',
      userId: 'target-id',
      email: 'new@university.edu',
      expiresAt: new Date(Date.now() + 60_000),
      usedAt: null,
      user: { isActive: true },
    });
    tx.emailVerificationToken.updateMany.mockResolvedValue({ count: 0 });

    await expect(service.verifyMyEmail('raw-token')).rejects.toThrow(
      'Invalid or expired email verification link',
    );

    expect(tx.user.updateMany).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('verifies the address bound to the token and marks other outstanding tokens used', async () => {
    tx.emailVerificationToken.findUnique.mockResolvedValue({
      id: 'token-id',
      userId: 'target-id',
      email: 'new@university.edu',
      expiresAt: new Date(Date.now() + 60_000),
      usedAt: null,
      user: { isActive: true },
    });
    tx.emailVerificationToken.updateMany.mockResolvedValue({ count: 1 });
    tx.user.updateMany.mockResolvedValue({ count: 1 });
    tx.auditLog.create.mockResolvedValue({});

    await expect(service.verifyMyEmail('raw-token')).resolves.toEqual({
      message: 'Email address verified successfully.',
    });

    expect(tx.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'target-id', pendingEmail: 'new@university.edu', isActive: true },
        data: expect.objectContaining({
          email: 'new@university.edu',
          pendingEmail: null,
          emailVerifiedAt: expect.any(Date),
        }),
      }),
    );
    expect(tx.emailVerificationToken.updateMany).toHaveBeenCalledTimes(2);
  });
});
