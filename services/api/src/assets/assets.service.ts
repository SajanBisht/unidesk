import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AssetStatus, Prisma, Role } from '@prisma/client';
import type { AuthenticatedUser } from '../common/auth.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AssignAssetDto } from './dto/assign-asset.dto.js';
import { CreateAssetCategoryDto } from './dto/create-asset-category.dto.js';
import { CreateAssetDto } from './dto/create-asset.dto.js';
import { ListAssetsDto } from './dto/list-assets.dto.js';
import { UpdateAssetDto } from './dto/update-asset.dto.js';
import { UpdateAssetCategoryDto } from './dto/update-asset-category.dto.js';

@Injectable()
export class AssetsService {
  constructor(private prisma: PrismaService) {}

  findCategories() {
    return this.prisma.assetCategory.findMany({
      include: { _count: { select: { assets: true } } },
      orderBy: { name: 'asc' },
    });
  }

  async createCategory(actor: AuthenticatedUser, input: CreateAssetCategoryDto) {
    const name = input.name.trim();
    try {
      return await this.prisma.$transaction(async (tx) => {
        const category = await tx.assetCategory.create({ data: { name } });
        await tx.auditLog.create({
          data: {
            actorId: actor.sub,
            action: 'ASSET_CATEGORY_CREATED',
            entityType: 'AssetCategory',
            entityId: category.id,
            metadata: { name },
          },
        });
        return category;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new BadRequestException('Asset category name is already in use');
      }
      throw error;
    }
  }

  async updateCategory(id: string, actor: AuthenticatedUser, input: UpdateAssetCategoryDto) {
    const name = input.name.trim();
    const existing = await this.prisma.assetCategory.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Asset category not found');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const category = await tx.assetCategory.update({ where: { id }, data: { name } });
        await tx.auditLog.create({
          data: {
            actorId: actor.sub,
            action: 'ASSET_CATEGORY_UPDATED',
            entityType: 'AssetCategory',
            entityId: id,
            metadata: { previousName: existing.name, name },
          },
        });
        return category;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Asset category name is already in use');
      }
      throw error;
    }
  }

  async deleteCategory(id: string, actor: AuthenticatedUser) {
    const category = await this.prisma.assetCategory.findUnique({
      where: { id },
      include: { _count: { select: { assets: true } } },
    });
    if (!category) throw new NotFoundException('Asset category not found');
    if (category._count.assets > 0) {
      throw new ConflictException(`Asset category is in use by ${category._count.assets} asset${category._count.assets === 1 ? '' : 's'}`);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.assetCategory.delete({ where: { id } });
      await tx.auditLog.create({
        data: {
          actorId: actor.sub,
          action: 'ASSET_CATEGORY_DELETED',
          entityType: 'AssetCategory',
          entityId: id,
          metadata: { name: category.name },
        },
      });
    });
    return { message: 'Asset category deleted successfully.' };
  }

  async findAllForAdmin(query: ListAssetsDto) {
    const where: Prisma.AssetWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.location ? { location: { contains: query.location, mode: 'insensitive' } } : {}),
      ...(query.departmentId
        ? {
            assignments: {
              some: {
                returnedAt: null,
                assignee: { departmentId: query.departmentId },
              },
            },
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              { assetTag: { contains: query.search, mode: 'insensitive' } },
              { name: { contains: query.search, mode: 'insensitive' } },
              { serialNumber: { contains: query.search, mode: 'insensitive' } },
              { category: { name: { contains: query.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.asset.findMany({
        where,
        include: {
          category: true,
          assignments: {
            where: { returnedAt: null },
            include: {
              assignee: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  department: { select: { id: true, name: true } },
                },
              },
            },
          },
        },
        orderBy: { assetTag: 'asc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.asset.count({ where }),
    ]);
    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  async create(actor: AuthenticatedUser, input: CreateAssetDto) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const asset = await tx.asset.create({
          data: {
            assetTag: input.assetTag.trim(),
            name: input.name.trim(),
            categoryId: input.categoryId,
            serialNumber: input.serialNumber?.trim() || null,
            location: input.location?.trim() || null,
            purchaseDate: input.purchaseDate ? new Date(input.purchaseDate) : null,
            warrantyEnd: input.warrantyEnd ? new Date(input.warrantyEnd) : null,
          },
          include: { category: true },
        });
        await tx.assetHistory.create({
          data: { assetId: asset.id, action: 'CREATED', details: 'Asset added to inventory.' },
        });
        await tx.auditLog.create({
          data: {
            actorId: actor.sub,
            action: 'ASSET_CREATED',
            entityType: 'Asset',
            entityId: asset.id,
            metadata: { assetTag: asset.assetTag, name: asset.name },
          },
        });
        return asset;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new BadRequestException('Asset tag or serial number is already in use');
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
        throw new BadRequestException('Asset category does not exist');
      }
      throw error;
    }
  }

  async findOneForAdmin(id: string) {
    const asset = await this.prisma.asset.findUnique({
      where: { id },
      include: {
        category: true,
        assignments: {
          include: {
            assignee: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                role: true,
                department: { select: { id: true, name: true } },
              },
            },
          },
          orderBy: { assignedAt: 'desc' },
        },
        histories: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!asset) throw new NotFoundException('Asset not found');
    return asset;
  }

  async update(id: string, actor: AuthenticatedUser, input: UpdateAssetDto) {
    if (Object.keys(input).length === 0) {
      throw new BadRequestException('Provide at least one asset field to update');
    }
    const existing = await this.prisma.asset.findUnique({
      where: { id },
      select: { id: true, status: true, updatedAt: true },
    });
    if (!existing) throw new NotFoundException('Asset not found');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const updated = await tx.asset.updateMany({
          where: { id, updatedAt: existing.updatedAt },
          data: {
            ...(input.assetTag !== undefined ? { assetTag: input.assetTag.trim() } : {}),
            ...(input.name !== undefined ? { name: input.name.trim() } : {}),
            ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
            ...(input.serialNumber !== undefined
              ? { serialNumber: input.serialNumber?.trim() || null }
              : {}),
            ...(input.location !== undefined
              ? { location: input.location?.trim() || null }
              : {}),
            ...(input.purchaseDate !== undefined
              ? { purchaseDate: input.purchaseDate ? new Date(input.purchaseDate) : null }
              : {}),
            ...(input.warrantyEnd !== undefined
              ? { warrantyEnd: input.warrantyEnd ? new Date(input.warrantyEnd) : null }
              : {}),
          },
        });
        if (updated.count !== 1) {
          throw new BadRequestException('Asset changed before this update could be saved. Reload and try again.');
        }
        const asset = await tx.asset.findUniqueOrThrow({
          where: { id },
          include: { category: true },
        });
        await tx.assetHistory.create({
          data: { assetId: id, action: 'UPDATED', details: 'Asset details updated.' },
        });
        await tx.auditLog.create({
          data: {
            actorId: actor.sub,
            action: 'ASSET_UPDATED',
            entityType: 'Asset',
            entityId: id,
            metadata: { changes: Object.keys(input) },
          },
        });
        return asset;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new BadRequestException('Asset tag or serial number is already in use');
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
        throw new BadRequestException('Asset category does not exist');
      }
      throw error;
    }
  }

  async updateStatus(id: string, actor: AuthenticatedUser, status: AssetStatus) {
    const existing = await this.prisma.asset.findUnique({
      where: { id },
      select: { id: true, assetTag: true, status: true },
    });
    if (!existing) throw new NotFoundException('Asset not found');
    if (status === AssetStatus.ASSIGNED) {
      throw new BadRequestException('Assign the asset to a user to set it as assigned');
    }
    if (existing.status === AssetStatus.ASSIGNED) {
      throw new BadRequestException('Return the active assignment before changing asset status');
    }
    if (
      status === AssetStatus.AVAILABLE &&
      (existing.status === AssetStatus.RETIRED || existing.status === AssetStatus.LOST)
    ) {
      throw new BadRequestException('Retired or lost assets cannot be made available');
    }
    return this.prisma.$transaction(async (tx) => {
      const changed = await tx.asset.updateMany({
        where: { id, status: existing.status },
        data: { status },
      });
      if (changed.count !== 1) {
        throw new BadRequestException('Asset status changed before this update could be saved');
      }
      await tx.assetHistory.create({
        data: {
          assetId: id,
          action: 'STATUS_CHANGED',
          details: `${existing.status} → ${status}.`,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.sub,
          action: 'ASSET_STATUS_CHANGED',
          entityType: 'Asset',
          entityId: id,
          metadata: { from: existing.status, to: status },
        },
      });
      return { id, status };
    });
  }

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
          link: `/?view=Assets&assetId=${encodeURIComponent(id)}`,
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
      const assignmentUpdate = await tx.assetAssignment.updateMany({
        where: { id: active.id, returnedAt: null },
        data: { returnedAt: new Date() },
      });
      if (assignmentUpdate.count !== 1) {
        throw new BadRequestException('Asset assignment was already returned');
      }
      const assetUpdate = await tx.asset.updateMany({
        where: { id, status: AssetStatus.ASSIGNED },
        data: { status: AssetStatus.AVAILABLE },
      });
      if (assetUpdate.count !== 1) {
        throw new BadRequestException('Asset status changed before it could be returned');
      }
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
