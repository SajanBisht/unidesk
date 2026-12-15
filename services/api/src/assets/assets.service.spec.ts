import { BadRequestException } from '@nestjs/common';
import { AssetStatus, Role } from '@prisma/client';
import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLES_KEY } from '../common/auth.decorator.js';
import type { AuthenticatedUser } from '../common/auth.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AssetsController } from './assets.controller.js';
import { AssetsService } from './assets.service.js';

describe('AssetsController administrator routes', () => {
  it('restricts inventory management routes to administrator roles', () => {
    const methods: Array<keyof AssetsController> = [
      'findCategories',
      'createCategory',
      'updateCategory',
      'deleteCategory',
      'findAllForAdmin',
      'create',
      'findOneForAdmin',
      'update',
      'updateStatus',
      'assignForAdmin',
      'returnForAdmin',
    ];
    for (const method of methods) {
      expect(Reflect.getMetadata(ROLES_KEY, AssetsController.prototype[method])).toEqual([
        'ADMINISTRATOR',
        'SUPER_ADMIN',
      ]);
    }
  });
});

describe('AssetsService administrator status management', () => {
  const tx = {
    asset: { updateMany: vi.fn() },
    assetHistory: { create: vi.fn() },
    auditLog: { create: vi.fn() },
  };
  const prisma = {
    asset: { findUnique: vi.fn() },
    async $transaction<T>(callback: (transaction: typeof tx) => Promise<T>) {
      return callback(tx);
    },
  };
  const service = new AssetsService(prisma as unknown as PrismaService);
  const actor: AuthenticatedUser = {
    sub: 'administrator-id',
    email: 'admin@example.edu',
    role: Role.ADMINISTRATOR,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    prisma.asset.findUnique.mockResolvedValue({
      id: 'asset-id',
      assetTag: 'UD-001',
      status: AssetStatus.AVAILABLE,
    });
    tx.asset.updateMany.mockResolvedValue({ count: 1 });
    tx.assetHistory.create.mockResolvedValue({});
    tx.auditLog.create.mockResolvedValue({});
  });

  it('records status changes in inventory history and the audit log', async () => {
    const result = await service.updateStatus('asset-id', actor, AssetStatus.MAINTENANCE);

    expect(result).toEqual({ id: 'asset-id', status: AssetStatus.MAINTENANCE });
    expect(tx.asset.updateMany).toHaveBeenCalledWith({
      where: { id: 'asset-id', status: AssetStatus.AVAILABLE },
      data: { status: AssetStatus.MAINTENANCE },
    });
    expect(tx.assetHistory.create).toHaveBeenCalledWith({
      data: {
        assetId: 'asset-id',
        action: 'STATUS_CHANGED',
        details: 'AVAILABLE → MAINTENANCE.',
      },
    });
    expect(tx.auditLog.create).toHaveBeenCalledOnce();
  });

  it('requires an assignment workflow to set an asset as assigned', async () => {
    await expect(
      service.updateStatus('asset-id', actor, AssetStatus.ASSIGNED),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.asset.updateMany).not.toHaveBeenCalled();
  });

  it('requires the current assignment to be returned before status changes', async () => {
    prisma.asset.findUnique.mockResolvedValue({
      id: 'asset-id',
      assetTag: 'UD-001',
      status: AssetStatus.ASSIGNED,
    });

    await expect(
      service.updateStatus('asset-id', actor, AssetStatus.MAINTENANCE),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.asset.updateMany).not.toHaveBeenCalled();
  });

  it('rejects concurrent status changes rather than overwriting them', async () => {
    tx.asset.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.updateStatus('asset-id', actor, AssetStatus.MAINTENANCE),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.assetHistory.create).not.toHaveBeenCalled();
  });
});
