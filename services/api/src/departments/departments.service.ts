import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuthenticatedUser } from '../common/auth.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateDepartmentDto } from './dto/create-department.dto.js';
import { UpdateDepartmentDto } from './dto/update-department.dto.js';

@Injectable()
export class DepartmentsService {
  constructor(private readonly prisma: PrismaService) {}

  findAll() {
    return this.prisma.department.findMany({
      include: { _count: { select: { users: true, incidents: true } } },
      orderBy: { name: 'asc' },
    });
  }

  async findOne(id: string) {
    const department = await this.prisma.department.findUnique({
      where: { id },
      include: {
        users: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            institutionalId: true,
            role: true,
            isActive: true,
          },
          orderBy: { lastName: 'asc' },
        },
        incidents: {
          select: { id: true, number: true, title: true, status: true, priority: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
          take: 20,
        },
      },
    });
    if (!department) throw new NotFoundException('Department not found');
    const assignedAssets = await this.prisma.asset.findMany({
      where: {
        assignments: {
          some: {
            returnedAt: null,
            assignee: { departmentId: id },
          },
        },
      },
      select: { id: true, assetTag: true, name: true, status: true },
      orderBy: { assetTag: 'asc' },
      take: 100,
    });
    return { ...department, assignedAssets };
  }

  async create(actor: AuthenticatedUser, input: CreateDepartmentDto) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const department = await tx.department.create({
          data: {
            name: input.name.trim(),
            code: input.code.trim().toUpperCase(),
            type: input.type,
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: actor.sub,
            action: 'DEPARTMENT_CREATED',
            entityType: 'Department',
            entityId: department.id,
            metadata: { name: department.name, code: department.code },
          },
        });
        return department;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new BadRequestException('Department name or code is already in use');
      }
      throw error;
    }
  }

  async update(id: string, actor: AuthenticatedUser, input: UpdateDepartmentDto) {
    const existing = await this.prisma.department.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('Department not found');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const department = await tx.department.update({
          where: { id },
          data: {
            ...(input.name !== undefined ? { name: input.name.trim() } : {}),
            ...(input.code !== undefined ? { code: input.code.trim().toUpperCase() } : {}),
            ...(input.type !== undefined ? { type: input.type } : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: actor.sub,
            action: input.isActive === false ? 'DEPARTMENT_DEACTIVATED' : 'DEPARTMENT_UPDATED',
            entityType: 'Department',
            entityId: id,
            metadata: { changes: Object.keys(input) },
          },
        });
        return department;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new BadRequestException('Department name or code is already in use');
      }
      throw error;
    }
  }

  async assertActiveDepartment(id: string | null | undefined) {
    if (!id) return;
    const department = await this.prisma.department.findUnique({
      where: { id },
      select: { isActive: true },
    });
    if (!department) throw new BadRequestException('Department not found');
    if (!department.isActive) throw new BadRequestException('Department is inactive');
  }

  async roleCounts(id: string) {
    const [department, roleCounts] = await Promise.all([
      this.prisma.department.findUnique({ where: { id }, select: { id: true } }),
      this.prisma.user.groupBy({
        by: ['role'],
        where: { departmentId: id },
        _count: { _all: true },
      }),
    ]);
    if (!department) throw new NotFoundException('Department not found');
    return roleCounts.map((row) => ({ role: row.role, count: row._count._all }));
  }
}
