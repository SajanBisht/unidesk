import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import * as argon2 from 'argon2';
import { createHash, randomBytes } from 'node:crypto';
import type { AuthenticatedUser } from '../common/auth.decorator.js';
import { EmailService } from '../email/email.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateUserDto } from './dto/create-user.dto.js';
import { ListUsersDto } from './dto/list-users.dto.js';
import { UpdateMyProfileDto } from './dto/update-my-profile.dto.js';
import { UpdateUserDto } from './dto/update-user.dto.js';

const publicUserSelect = {
  id: true,
  email: true,
  institutionalId: true,
  firstName: true,
  lastName: true,
  role: true,
  department: { select: { id: true, name: true, code: true } },
  isActive: true,
  emailVerifiedAt: true,
  lastLoginAt: true,
  mustChangePassword: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
  ) {}

  async getMyProfile(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        ...publicUserSelect,
        pendingEmail: true,
        department: { select: { id: true, name: true, code: true } },
      },
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async updateMyProfile(id: string, input: UpdateMyProfileDto) {
    if (
      (input.firstName !== undefined && !input.firstName.trim()) ||
      (input.lastName !== undefined && !input.lastName.trim())
    ) {
      throw new BadRequestException('First and last names cannot be blank');
    }
    const data: Prisma.UserUpdateInput = {
      ...(input.firstName !== undefined ? { firstName: input.firstName.trim() } : {}),
      ...(input.lastName !== undefined ? { lastName: input.lastName.trim() } : {}),
      ...(input.institutionalId !== undefined
        ? { institutionalId: input.institutionalId?.trim().toUpperCase() || null }
        : {}),
    };
    if (Object.keys(data).length === 0) {
      throw new BadRequestException('Provide at least one profile field to update');
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const updated = await tx.user.update({
          where: { id },
          data,
          select: {
            ...publicUserSelect,
            pendingEmail: true,
            department: { select: { id: true, name: true, code: true } },
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: id,
            action: 'USER_PROFILE_UPDATED',
            entityType: 'User',
            entityId: id,
            metadata: { changes: Object.keys(input) },
          },
        });
        return updated;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Institutional ID is already in use');
      }
      throw error;
    }
  }

  async changeMyEmail(id: string, rawEmail: string, currentPassword: string) {
    const email = rawEmail.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, email: true, firstName: true, passwordHash: true, isActive: true },
    });
    if (!user || !user.isActive || !(await argon2.verify(user.passwordHash, currentPassword))) {
      throw new UnauthorizedException('Current password is incorrect');
    }
    if (email === user.email) {
      throw new BadRequestException('That email address is already on your account');
    }
    const existing = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing && existing.id !== id) {
      throw new ConflictException('Email address is already in use');
    }

    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const now = new Date();
    try {
      await this.prisma.$transaction(async (tx) => {
        const updated = await tx.user.updateMany({
          where: { id, passwordHash: user.passwordHash },
          data: { pendingEmail: email },
        });
        if (updated.count !== 1) {
          throw new UnauthorizedException('Password changed. Sign in again to continue.');
        }
        await tx.emailVerificationToken.updateMany({
          where: { userId: id, usedAt: null },
          data: { usedAt: now },
        });
        await tx.emailVerificationToken.create({
          data: {
            userId: id,
            email,
            tokenHash,
            expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: id,
            action: 'USER_EMAIL_CHANGE_REQUESTED',
            entityType: 'User',
            entityId: id,
            metadata: { previousEmail: user.email, requestedEmail: email },
          },
        });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Email address is already in use or pending verification');
      }
      throw error;
    }

    try {
      await this.emailService.sendEmailVerification(email, user.firstName, token);
    } catch (error) {
      await this.prisma.emailVerificationToken.updateMany({
        where: { tokenHash, usedAt: null },
        data: { usedAt: new Date() },
      });
      throw error;
    }
    return { message: 'A verification link has been sent to the requested email address.' };
  }

  async verifyMyEmail(rawToken: string) {
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const now = new Date();
    try {
      return await this.prisma.$transaction(async (tx) => {
        const verification = await tx.emailVerificationToken.findUnique({
          where: { tokenHash },
          select: {
            id: true,
            userId: true,
            email: true,
            expiresAt: true,
            usedAt: true,
            user: { select: { isActive: true } },
          },
        });
        if (
          !verification ||
          !verification.user.isActive ||
          verification.usedAt ||
          verification.expiresAt <= now
        ) {
          throw new BadRequestException('Invalid or expired email verification link');
        }

        const claimed = await tx.emailVerificationToken.updateMany({
          where: {
            id: verification.id,
            userId: verification.userId,
            usedAt: null,
            expiresAt: { gt: now },
          },
          data: { usedAt: now },
        });
        if (claimed.count !== 1) {
          throw new BadRequestException('Invalid or expired email verification link');
        }

        const updated = await tx.user.updateMany({
          where: { id: verification.userId, pendingEmail: verification.email, isActive: true },
          data: {
            email: verification.email,
            pendingEmail: null,
            emailVerifiedAt: now,
          },
        });
        if (updated.count !== 1) {
          throw new BadRequestException('This email change is no longer pending');
        }
        await tx.emailVerificationToken.updateMany({
          where: { userId: verification.userId, id: { not: verification.id }, usedAt: null },
          data: { usedAt: now },
        });
        await tx.auditLog.create({
          data: {
            actorId: verification.userId,
            action: 'USER_EMAIL_VERIFIED',
            entityType: 'User',
            entityId: verification.userId,
            metadata: { email: verification.email },
          },
        });
        return { message: 'Email address verified successfully.' };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Email address is already in use');
      }
      throw error;
    }
  }

  async findAll(actor: AuthenticatedUser, query: ListUsersDto) {
    const where: Prisma.UserWhereInput = {};
    if (actor.role !== Role.SUPER_ADMIN) where.role = { not: Role.SUPER_ADMIN };
    if (query.role) {
      if (query.role === Role.SUPER_ADMIN && actor.role !== Role.SUPER_ADMIN) {
        throw new ForbiddenException('You cannot view Super Admin accounts');
      }
      where.role = query.role;
    }
    if (query.departmentId) where.departmentId = query.departmentId;
    if (query.isActive !== undefined) where.isActive = query.isActive;
    if (query.createdFrom || query.createdTo) {
      where.createdAt = {
        ...(query.createdFrom ? { gte: new Date(`${query.createdFrom}T00:00:00.000Z`) } : {}),
        ...(query.createdTo
          ? { lt: new Date(new Date(`${query.createdTo}T00:00:00.000Z`).getTime() + 24 * 60 * 60 * 1000) }
          : {}),
      };
    }
    if (query.search) {
      where.OR = [
        { firstName: { contains: query.search, mode: 'insensitive' } },
        { lastName: { contains: query.search, mode: 'insensitive' } },
        { email: { contains: query.search, mode: 'insensitive' } },
        { institutionalId: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const orderBy: Prisma.UserOrderByWithRelationInput | Prisma.UserOrderByWithRelationInput[] =
      query.sortBy === 'name'
        ? [{ lastName: query.sortOrder }, { firstName: query.sortOrder }]
        : { [query.sortBy]: query.sortOrder };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        select: publicUserSelect,
        orderBy,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  async findOne(id: string, actor: AuthenticatedUser) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        ...publicUserSelect,
        incidents: {
          select: { id: true, number: true, title: true, status: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
        serviceRequests: {
          select: { id: true, number: true, status: true, createdAt: true, item: { select: { name: true } } },
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
        assetAssignments: {
          where: { returnedAt: null },
          select: {
            id: true,
            assignedAt: true,
            asset: { select: { id: true, assetTag: true, name: true, status: true } },
          },
          orderBy: { assignedAt: 'desc' },
        },
        auditLogs: {
          select: { id: true, action: true, entityType: true, entityId: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
      },
    });
    if (!user) throw new NotFoundException('User not found');
    this.assertCanManageTarget(actor, user.role);
    return user;
  }

  async create(actor: AuthenticatedUser, input: CreateUserDto) {
    if (input.role === Role.SUPER_ADMIN && actor.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException('Only a Super Admin can create a Super Admin account');
    }
    if (input.passwordMethod === 'provided' && !input.temporaryPassword) {
      throw new BadRequestException('A temporary password is required');
    }
    if (input.passwordMethod === 'generated' && input.temporaryPassword) {
      throw new BadRequestException('Do not supply a password when using generated mode');
    }

    const temporaryPassword =
      input.passwordMethod === 'generated'
        ? `${randomBytes(24).toString('base64url')}Aa1!`
        : input.temporaryPassword!;
    const passwordHash = await argon2.hash(temporaryPassword);
    const email = input.email.trim().toLowerCase();
    const institutionalId = input.institutionalId?.trim().toUpperCase() || null;

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        if (input.departmentId) {
          const department = await tx.department.findUnique({
            where: { id: input.departmentId },
            select: { id: true, isActive: true },
          });
          if (!department) throw new BadRequestException('Department not found');
          if (!department.isActive) throw new BadRequestException('Department is inactive');
        }

        const user = await tx.user.create({
          data: {
            email,
            institutionalId,
            firstName: input.firstName.trim(),
            lastName: input.lastName.trim(),
            role: input.role,
            departmentId: input.departmentId,
            passwordHash,
            mustChangePassword: true,
          },
          select: publicUserSelect,
        });
        await tx.auditLog.create({
          data: {
            actorId: actor.sub,
            action: 'USER_CREATED',
            entityType: 'User',
            entityId: user.id,
            metadata: { role: user.role, email: user.email },
          },
        });
        return user;
      });
      return {
        user: created,
        ...(input.passwordMethod === 'generated' ? { temporaryPassword } : {}),
      };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new BadRequestException('Email or institutional ID is already in use');
      }
      if (error instanceof BadRequestException) throw error;
      this.logger.error('Failed to create a user account.');
      throw error;
    }
  }

  async update(id: string, actor: AuthenticatedUser, input: UpdateUserDto) {
    const current = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, email: true },
    });
    if (!current) throw new NotFoundException('User not found');
    const normalizedEmail = input.email?.trim().toLowerCase();
    if (normalizedEmail !== undefined && normalizedEmail !== current.email) {
      throw new BadRequestException('Email changes must be completed through email verification in Account Settings');
    }
    if (input.departmentId) {
      const department = await this.prisma.department.findUnique({
        where: { id: input.departmentId },
        select: { id: true, isActive: true },
      });
      if (!department) throw new BadRequestException('Department not found');
      if (!department.isActive) throw new BadRequestException('Department is inactive');
    }

    const data: Prisma.UserUpdateInput = {
      ...(input.firstName !== undefined ? { firstName: input.firstName.trim() } : {}),
      ...(input.lastName !== undefined ? { lastName: input.lastName.trim() } : {}),
      ...(input.institutionalId !== undefined
        ? { institutionalId: input.institutionalId?.trim().toUpperCase() || null }
        : {}),
      ...(input.role !== undefined ? { role: input.role } : {}),
      ...(input.departmentId !== undefined
        ? { department: input.departmentId ? { connect: { id: input.departmentId } } : { disconnect: true } }
        : {}),
    };

    try {
      return await this.prisma.$transaction(async (tx) => {
        const fresh = await tx.user.findUnique({
          where: { id },
          select: { role: true, isActive: true },
        });
        if (!fresh) throw new NotFoundException('User not found');
        this.assertCanManageTarget(actor, fresh.role);
        if (input.role === Role.SUPER_ADMIN && actor.role !== Role.SUPER_ADMIN) {
          throw new ForbiddenException('Only a Super Admin can assign the Super Admin role');
        }
        if (
          fresh.role === Role.SUPER_ADMIN &&
          input.role !== undefined &&
          input.role !== Role.SUPER_ADMIN &&
          fresh.isActive
        ) {
          await this.assertNotLastActiveSuperAdmin(tx, id);
        }
        const securitySensitiveChange =
          input.role !== undefined || input.institutionalId !== undefined;
        const updated = await tx.user.update({
          where: { id },
          data: {
            ...data,
            ...(securitySensitiveChange ? { passwordVersion: { increment: 1 } } : {}),
          },
          select: publicUserSelect,
        });
        if (fresh.role === Role.TECHNICIAN && input.role !== undefined && input.role !== Role.TECHNICIAN) {
          await tx.supportTeamMember.updateMany({
            where: { userId: id, isActive: true },
            data: { isActive: false },
          });
          await tx.supportTeam.updateMany({
            where: { leadId: id },
            data: { leadId: null },
          });
        }
        if (securitySensitiveChange) {
          await tx.refreshToken.updateMany({
            where: { userId: id, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }
        await tx.auditLog.create({
          data: {
            actorId: actor.sub,
            action: input.role && input.role !== fresh.role ? 'USER_ROLE_UPDATED' : 'USER_UPDATED',
            entityType: 'User',
            entityId: id,
            metadata: { changes: Object.keys(input) },
          },
        });
        return updated;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new BadRequestException('Email or institutional ID is already in use');
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('This account changed concurrently. Reload and try again.');
      }
      throw error;
    }
  }

  async deactivate(id: string, actor: AuthenticatedUser, reason?: string) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        if (id === actor.sub) throw new BadRequestException('You cannot deactivate your own account');
        const target = await tx.user.findUnique({
          where: { id },
          select: { id: true, role: true, isActive: true },
        });
        if (!target) throw new NotFoundException('User not found');
        this.assertCanManageTarget(actor, target.role);
        if (!target.isActive) return { id, isActive: false };
        if (target.role === Role.SUPER_ADMIN) {
          await this.assertNotLastActiveSuperAdmin(tx, id);
        }

        const updated = await tx.user.update({
          where: { id },
          data: { isActive: false, passwordVersion: { increment: 1 } },
          select: publicUserSelect,
        });
        if (target.role === Role.TECHNICIAN) {
          await tx.supportTeamMember.updateMany({
            where: { userId: id, isActive: true },
            data: { isActive: false },
          });
          await tx.supportTeam.updateMany({
            where: { leadId: id },
            data: { leadId: null },
          });
        }
        await tx.refreshToken.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await tx.auditLog.create({
          data: {
            actorId: actor.sub,
            action: 'USER_DEACTIVATED',
            entityType: 'User',
            entityId: id,
            metadata: reason ? { reason } : undefined,
          },
        });
        return updated;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('This account changed concurrently. Reload and try again.');
      }
      throw error;
    }
  }

  async reactivate(id: string, actor: AuthenticatedUser) {
    const target = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, role: true, isActive: true },
    });
    if (!target) throw new NotFoundException('User not found');
    this.assertCanManageTarget(actor, target.role);
    if (target.isActive) return this.prisma.user.findUnique({ where: { id }, select: publicUserSelect });

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id },
        data: { isActive: true, passwordVersion: { increment: 1 } },
        select: publicUserSelect,
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.sub,
          action: 'USER_REACTIVATED',
          entityType: 'User',
          entityId: id,
        },
      });
      return updated;
    });
  }

  private assertCanManageTarget(actor: AuthenticatedUser, targetRole: Role) {
    if (targetRole === Role.SUPER_ADMIN && actor.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException('Administrators cannot manage Super Admin accounts');
    }
  }

  private async assertNotLastActiveSuperAdmin(tx: Prisma.TransactionClient, id: string) {
    const activeCount = await tx.user.count({
      where: { role: Role.SUPER_ADMIN, isActive: true, id: { not: id } },
    });
    if (activeCount === 0) {
      throw new BadRequestException('The last active Super Admin cannot be deactivated or demoted');
    }
  }
}
