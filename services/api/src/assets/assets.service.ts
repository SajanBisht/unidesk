import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AssetStatus, Role } from '@prisma/client';
import { AuthenticatedUser } from '../common/auth.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AssignAssetDto } from './dto/assign-asset.dto.js';

@Injectable()
export class AssetsService {
  constructor(private prisma: PrismaService) {}

  findAll(user: AuthenticatedUser) {
    const where =
      user.role === Role.STUDENT || user.role === Role.FACULTY
        ? {
            assignments: {
              some: { assigneeId: user.sub, returnedAt: null },
            },
          }
        : {};
    return this.prisma.asset.findMany({
      where,
      include: {
        category: true,
        assignments: {
          where: { returnedAt: null },
          include: {
            assignee: {
              select: { id: true, firstName: true, lastName: true },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: string, user: AuthenticatedUser) {
    const asset = await this.prisma.asset.findUnique({
      where: { id },
      include: {
        category: true,
        assignments: {
          where:
            user.role === Role.STUDENT || user.role === Role.FACULTY
              ? { assigneeId: user.sub }
              : undefined,
          include: {
            assignee: {
              select: { id: true, firstName: true, lastName: true },
            },
          },
          orderBy: { assignedAt: 'desc' },
        },
        histories: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!asset) throw new NotFoundException('Asset not found');
    if (
      (user.role === Role.STUDENT || user.role === Role.FACULTY) &&
      !asset.assignments.some(
        (assignment) => assignment.assigneeId === user.sub && assignment.returnedAt === null,
      )
    ) {
      throw new NotFoundException('Asset not found');
    }
    return asset;
  }

  async assign(id: string, actor: AuthenticatedUser, input: AssignAssetDto) {
    return this.prisma.$transaction(async (tx) => {
      const asset = await tx.asset.findUnique({ where: { id } });
      if (!asset) throw new NotFoundException('Asset not found');
      if (asset.status !== AssetStatus.AVAILABLE) {
        throw new BadRequestException('Only available assets can be assigned');
      }

      const assignee = await tx.user.findUnique({
        where: { id: input.assigneeId },
        select: { id: true, isActive: true, role: true },
      });
      if (!assignee || !assignee.isActive) {
        throw new BadRequestException('Assignee must be an active user');
      }

      const updated = await tx.asset.updateMany({
        where: { id, status: AssetStatus.AVAILABLE },
        data: { status: AssetStatus.ASSIGNED },
      });
      if (updated.count !== 1) {
        throw new BadRequestException('Asset is no longer available for assignment');
      }

      const assignment = await tx.assetAssignment.create({
        data: { assetId: id, assigneeId: input.assigneeId, notes: input.notes?.trim() },
      });
      await tx.assetHistory.create({
        data: {
          assetId: id,
          action: 'ASSIGNED',
          details: `Assigned to ${assignee.role.toLowerCase()} ${assignee.id}.`,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.sub,
          action: 'ASSET_ASSIGNED',
          entityType: 'Asset',
          entityId: id,
          metadata: { assigneeId: input.assigneeId },
        },
      });
      await tx.notification.create({
        data: {
          userId: input.assigneeId,
          title: 'Asset assigned to you',
          body: `${asset.assetTag}: ${asset.name}`,
          link: `/assets/${id}`,
        },
      });
      return assignment;
    });
  }

  async returnAsset(id: string, actor: AuthenticatedUser) {
    return this.prisma.$transaction(async (tx) => {
      const asset = await tx.asset.findUnique({ where: { id } });
      if (!asset) throw new NotFoundException('Asset not found');
      const active = await tx.assetAssignment.findFirst({
        where: { assetId: id, returnedAt: null },
        orderBy: { assignedAt: 'desc' },
      });
      if (!active || asset.status !== AssetStatus.ASSIGNED) {
        throw new BadRequestException('Asset has no active assignment');
      }
      await tx.assetAssignment.update({
        where: { id: active.id },
        data: { returnedAt: new Date() },
      });
      await tx.asset.update({
        where: { id },
        data: { status: AssetStatus.AVAILABLE },
      });
      await tx.assetHistory.create({
        data: {
          assetId: id,
          action: 'RETURNED',
          details: `Returned by ${active.assigneeId}.`,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.sub,
          action: 'ASSET_RETURNED',
          entityType: 'Asset',
          entityId: id,
        },
      });
      return { id, status: AssetStatus.AVAILABLE };
    });
  }
}
