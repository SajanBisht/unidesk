import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import type { AuthenticatedUser } from '../common/auth.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AddTeamMemberDto } from './dto/add-team-member.dto.js';
import { CreateSupportTeamDto } from './dto/create-support-team.dto.js';
import { UpdateSupportTeamDto } from './dto/update-support-team.dto.js';

const memberSelect = {
  id: true,
  userId: true,
  role: true,
  isActive: true,
  user: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      role: true,
      isActive: true,
    },
  },
} satisfies Prisma.SupportTeamMemberSelect;

@Injectable()
export class SupportTeamsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll() {
    const teams = await this.prisma.supportTeam.findMany({
      include: {
        lead: { select: { id: true, firstName: true, lastName: true } },
        members: { where: { isActive: true }, select: memberSelect },
        _count: { select: { incidents: true } },
      },
      orderBy: { name: 'asc' },
    });
    return teams.map(({ members, ...team }) => ({
      ...team,
      members,
      memberCount: members.length,
      workload: team._count.incidents,
    }));
  }

  async findOne(id: string) {
    const team = await this.prisma.supportTeam.findUnique({
      where: { id },
      include: {
        lead: { select: { id: true, firstName: true, lastName: true, email: true } },
        members: { where: { isActive: true }, select: memberSelect, orderBy: { user: { lastName: 'asc' } } },
        incidents: {
          select: {
            id: true,
            number: true,
            title: true,
            status: true,
            priority: true,
            createdAt: true,
            assignee: { select: { id: true, firstName: true, lastName: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 50,
        },
        _count: { select: { incidents: true } },
      },
    });
    if (!team) throw new NotFoundException('Support team not found');
    return { ...team, workload: team._count.incidents };
  }

  async create(actor: AuthenticatedUser, input: CreateSupportTeamDto) {
    const lead = input.leadId ? await this.requireActiveTechnician(input.leadId) : null;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const team = await tx.supportTeam.create({
          data: {
            name: input.name.trim(),
            description: input.description?.trim(),
            leadId: lead?.id,
            ...(lead
              ? { members: { create: { userId: lead.id, role: 'LEAD', isActive: true } } }
              : {}),
          },
          include: { lead: { select: { id: true, firstName: true, lastName: true } } },
        });
        await tx.auditLog.create({
          data: {
            actorId: actor.sub,
            action: 'SUPPORT_TEAM_CREATED',
            entityType: 'SupportTeam',
            entityId: team.id,
            metadata: { name: team.name, leadId: team.leadId },
          },
        });
        return team;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new BadRequestException('Support team name is already in use');
      }
      throw error;
    }
  }

  async update(id: string, actor: AuthenticatedUser, input: UpdateSupportTeamDto) {
    const current = await this.prisma.supportTeam.findUnique({
      where: { id },
      select: { id: true, leadId: true },
    });
    if (!current) throw new NotFoundException('Support team not found');
    const lead = input.leadId ? await this.requireActiveTechnician(input.leadId) : null;
    if (lead) {
      const activeMember = await this.prisma.supportTeamMember.findUnique({
        where: { teamId_userId: { teamId: id, userId: lead.id } },
        select: { isActive: true },
      });
      if (!activeMember?.isActive) {
        throw new BadRequestException('Add the technician to this team before assigning them as lead');
      }
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const team = await tx.supportTeam.update({
          where: { id },
          data: {
            ...(input.name !== undefined ? { name: input.name.trim() } : {}),
            ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
            ...(input.leadId !== undefined ? { leadId: input.leadId || null } : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          },
          include: { lead: { select: { id: true, firstName: true, lastName: true } } },
        });
        if (input.leadId !== undefined && current.leadId !== input.leadId) {
          if (current.leadId) {
            await tx.supportTeamMember.updateMany({
              where: { teamId: id, userId: current.leadId, role: 'LEAD' },
              data: { role: 'MEMBER' },
            });
          }
          if (input.leadId) {
            await tx.supportTeamMember.updateMany({
              where: { teamId: id, userId: input.leadId, isActive: true },
              data: { role: 'LEAD' },
            });
          }
        }
        await tx.auditLog.create({
          data: {
            actorId: actor.sub,
            action: input.isActive === false ? 'SUPPORT_TEAM_DEACTIVATED' : 'SUPPORT_TEAM_UPDATED',
            entityType: 'SupportTeam',
            entityId: id,
            metadata: { changes: Object.keys(input) },
          },
        });
        return team;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new BadRequestException('Support team name is already in use');
      }
      throw error;
    }
  }

  async addMember(id: string, actor: AuthenticatedUser, input: AddTeamMemberDto) {
    const team = await this.prisma.supportTeam.findUnique({
      where: { id },
      select: { id: true, isActive: true, leadId: true },
    });
    if (!team) throw new NotFoundException('Support team not found');
    if (!team.isActive) throw new BadRequestException('Cannot add members to an inactive team');
    const technician = await this.requireActiveTechnician(input.userId);

    return this.prisma.$transaction(async (tx) => {
      const member = await tx.supportTeamMember.upsert({
        where: { teamId_userId: { teamId: id, userId: technician.id } },
        create: {
          teamId: id,
          userId: technician.id,
          isActive: true,
          role: team.leadId === technician.id ? 'LEAD' : 'MEMBER',
        },
        update: {
          isActive: true,
          role: team.leadId === technician.id ? 'LEAD' : 'MEMBER',
        },
        select: memberSelect,
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.sub,
          action: 'SUPPORT_TEAM_MEMBER_ADDED',
          entityType: 'SupportTeam',
          entityId: id,
          metadata: { userId: technician.id },
        },
      });
      return member;
    });
  }

  async removeMember(id: string, userId: string, actor: AuthenticatedUser) {
    const team = await this.prisma.supportTeam.findUnique({
      where: { id },
      select: { id: true, leadId: true },
    });
    if (!team) throw new NotFoundException('Support team not found');
    const membership = await this.prisma.supportTeamMember.findUnique({
      where: { teamId_userId: { teamId: id, userId } },
      select: { id: true, isActive: true },
    });
    if (!membership || !membership.isActive) {
      throw new NotFoundException('Active team membership not found');
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.supportTeamMember.update({
        where: { id: membership.id },
        data: { isActive: false },
      });
      if (team.leadId === userId) {
        await tx.supportTeam.update({ where: { id }, data: { leadId: null } });
      }
      await tx.auditLog.create({
        data: {
          actorId: actor.sub,
          action: 'SUPPORT_TEAM_MEMBER_REMOVED',
          entityType: 'SupportTeam',
          entityId: id,
          metadata: { userId },
        },
      });
      return { id, userId, isActive: false };
    });
  }

  private async requireActiveTechnician(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, role: true, isActive: true },
    });
    if (!user || !user.isActive || user.role !== Role.TECHNICIAN) {
      throw new BadRequestException('Team leads and members must be active technicians');
    }
    return user;
  }
}
