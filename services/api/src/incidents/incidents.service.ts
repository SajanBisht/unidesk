import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  IncidentStatus,
  Priority,
  Prisma,
  Role,
} from '@prisma/client';
import { AuthenticatedUser } from '../common/auth.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AddIncidentCommentDto } from './dto/add-incident-comment.dto.js';
import { CreateIncidentDto } from './dto/create-incident.dto.js';
import { ListIncidentsDto } from './dto/list-incidents.dto.js';
import { UpdateIncidentStatusDto } from './dto/update-incident-status.dto.js';

const STAFF_ROLES = [Role.TECHNICIAN, Role.ADMINISTRATOR, Role.SUPER_ADMIN] as const;
const REQUESTER_ROLES = [Role.STUDENT, Role.FACULTY] as const;
const RESOLUTION_STATUSES = [IncidentStatus.RESOLVED, IncidentStatus.CLOSED] as const;
const OPEN_STATUSES = [
  IncidentStatus.NEW,
  IncidentStatus.ACCEPTED,
  IncidentStatus.IN_PROGRESS,
  IncidentStatus.PENDING,
] as const;
const STATUS_TRANSITIONS: Record<IncidentStatus, readonly IncidentStatus[]> = {
  [IncidentStatus.NEW]: [IncidentStatus.ACCEPTED, IncidentStatus.CANCELLED],
  [IncidentStatus.ACCEPTED]: [IncidentStatus.NEW, IncidentStatus.IN_PROGRESS, IncidentStatus.PENDING, IncidentStatus.RESOLVED, IncidentStatus.CLOSED, IncidentStatus.CANCELLED],
  [IncidentStatus.IN_PROGRESS]: [IncidentStatus.NEW, IncidentStatus.ACCEPTED, IncidentStatus.PENDING, IncidentStatus.RESOLVED, IncidentStatus.CLOSED, IncidentStatus.CANCELLED],
  [IncidentStatus.PENDING]: [IncidentStatus.NEW, IncidentStatus.ACCEPTED, IncidentStatus.IN_PROGRESS, IncidentStatus.RESOLVED, IncidentStatus.CLOSED, IncidentStatus.CANCELLED],
  [IncidentStatus.RESOLVED]: [IncidentStatus.IN_PROGRESS, IncidentStatus.CLOSED],
  [IncidentStatus.CLOSED]: [IncidentStatus.IN_PROGRESS],
  [IncidentStatus.CANCELLED]: [IncidentStatus.NEW],
};
const INCIDENT_NUMBER_LOCK = 741902;

@Injectable()
export class IncidentsService {
  constructor(private prisma: PrismaService) {}

  categories() {
    return this.prisma.incidentCategory.findMany({
      select: { id: true, name: true, description: true },
      orderBy: { name: 'asc' },
    });
  }

  async create(actor: AuthenticatedUser, input: CreateIncidentDto) {
    const result = await this.prisma.$transaction(async (tx) => {
      const actingUser = await tx.user.findUnique({
        where: { id: actor.sub },
        select: {
          id: true,
          role: true,
          departmentId: true,
          institutionalId: true,
          firstName: true,
          lastName: true,
        },
      });
      if (!actingUser || actingUser.role !== actor.role) {
        throw new ForbiddenException('Authenticated account is no longer available');
      }

      let reporter = actingUser;
      if (input.reporterId) {
        if (!STAFF_ROLES.includes(actingUser.role as (typeof STAFF_ROLES)[number])) {
          if (input.reporterId !== actingUser.id) {
            throw new ForbiddenException('Only authorized staff can report on behalf of another user');
          }
        } else {
          const selectedReporter = await tx.user.findUnique({
            where: { id: input.reporterId },
            select: {
              id: true,
              role: true,
              departmentId: true,
              institutionalId: true,
              firstName: true,
              lastName: true,
            },
          });
          if (!selectedReporter) throw new NotFoundException('Reporter account not found');
          reporter = selectedReporter;
        }
      }

      const impact = input.impact ?? 2;
      const urgency = input.urgency ?? 2;
      const priority = this.calculatePriority(impact, urgency);
      const category = await tx.incidentCategory.findUnique({
        where: { id: input.categoryId },
        select: { id: true, defaultTeamId: true },
      });
      if (!category) throw new NotFoundException('Incident category not found');

      const team = category.defaultTeamId
        ? await tx.supportTeam.findUnique({
            where: { id: category.defaultTeamId },
            select: { id: true, isActive: true },
          })
        : null;
      const activeTeam = team?.isActive ? team : null;
      const policy = await tx.sLAPolicy.findFirst({
        where: { priority, active: true },
        orderBy: { name: 'asc' },
      });

      const now = new Date();
      const year = now.getUTCFullYear();
      const prefix = `INC-${year}-`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${INCIDENT_NUMBER_LOCK}::integer, ${year}::integer)`;
      const latestIncident = await tx.incident.findFirst({
        where: { number: { startsWith: prefix } },
        orderBy: { number: 'desc' },
        select: { number: true },
      });
      const previousSequence = latestIncident
        ? Number.parseInt(latestIncident.number.slice(prefix.length), 10)
        : 0;
      if (!Number.isSafeInteger(previousSequence)) {
        throw new Error(`Invalid incident number sequence for ${year}`);
      }
      const number = `${prefix}${String(previousSequence + 1).padStart(5, '0')}`;

      const incident = await tx.incident.create({
        data: {
          number,
          title: input.title.trim(),
          description: input.description.trim(),
          impact,
          urgency,
          priority,
          categoryId: category.id,
          requesterId: reporter.id,
          submittedById: actingUser.id,
          reporterInstitutionalId: reporter.institutionalId,
          reporterDepartmentId: reporter.departmentId,
          reporterRole: reporter.role,
          departmentId: reporter.departmentId,
          teamId: activeTeam?.id,
          assigneeId: null,
          activities: {
            create: {
              actorId: actingUser.id,
              action: 'CREATED',
              details: `Incident reported for ${reporter.firstName} ${reporter.lastName} (${reporter.institutionalId ?? 'no institutional ID'}).`,
            },
          },
          ...(policy
            ? {
                sla: {
                  create: {
                    policy: { connect: { id: policy.id } },
                    responseDueAt: new Date(now.getTime() + policy.responseMinutes * 60_000),
                    resolutionDueAt: new Date(now.getTime() + policy.resolutionMinutes * 60_000),
                  },
                },
              }
            : {}),
        },
        include: {
          category: true,
          requester: {
            select: { id: true, firstName: true, lastName: true, institutionalId: true },
          },
          assignee: { select: { id: true, firstName: true, lastName: true } },
          team: true,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: actingUser.id,
          action: 'INCIDENT_CREATED',
          entityType: 'Incident',
          entityId: incident.id,
          metadata: {
            number: incident.number,
            priority,
            requesterId: reporter.id,
            submittedById: actingUser.id,
            reporterInstitutionalId: reporter.institutionalId,
          },
        },
      });
      return incident;
    }, { maxWait: 5_000, timeout: 15_000 });
    return result;
  }

  async findAll(user: AuthenticatedUser, query: ListIncidentsDto) {
    const conditions: Prisma.IncidentWhereInput[] = [];
    if (REQUESTER_ROLES.includes(user.role as (typeof REQUESTER_ROLES)[number])) {
      conditions.push({ requesterId: user.sub });
    } else if (user.role === Role.TECHNICIAN) {
      conditions.push({
        OR: [
          { assigneeId: user.sub },
          { team: { members: { some: { userId: user.sub, isActive: true } } } },
        ],
      });
    }

    if (query.status) conditions.push({ status: query.status });
    if (query.openOnly) conditions.push({ status: { notIn: [IncidentStatus.RESOLVED, IncidentStatus.CLOSED, IncidentStatus.CANCELLED] } });
    if (query.priority) conditions.push({ priority: query.priority });
    if (query.createdFrom || query.createdTo) {
      conditions.push({ createdAt: { ...(query.createdFrom ? { gte: new Date(`${query.createdFrom}T00:00:00.000Z`) } : {}), ...(query.createdTo ? { lt: new Date(new Date(`${query.createdTo}T00:00:00.000Z`).getTime() + 24 * 60 * 60 * 1000) } : {}) } });
    }
    if (query.resolvedFrom || query.resolvedTo) {
      conditions.push({ resolvedAt: { not: null, ...(query.resolvedFrom ? { gte: new Date(`${query.resolvedFrom}T00:00:00.000Z`) } : {}), ...(query.resolvedTo ? { lt: new Date(new Date(`${query.resolvedTo}T00:00:00.000Z`).getTime() + 24 * 60 * 60 * 1000) } : {}) } });
    }
    if (query.resolvedOnly) conditions.push({ resolvedAt: { not: null } });
    if (query.slaBreached) conditions.push({ sla: { is: { breached: true } } });
    if (query.slaWithin) conditions.push({ resolvedAt: { not: null }, sla: { is: { breached: false } } });
    if (query.slaAtRisk) {
      conditions.push({
        status: { notIn: [IncidentStatus.RESOLVED, IncidentStatus.CLOSED, IncidentStatus.CANCELLED] },
        sla: { is: { breached: false, resolutionDueAt: { gte: new Date(), lte: new Date(Date.now() + 24 * 60 * 60 * 1000) } } },
      });
    }
    if (query.search) {
      conditions.push({
        OR: [
          { title: { contains: query.search, mode: 'insensitive' } },
          { number: { contains: query.search, mode: 'insensitive' } },
        ],
      });
    }

    const where: Prisma.IncidentWhereInput = conditions.length ? { AND: conditions } : {};
    const page = query.page ?? 1;
    const pageSize = Math.min(query.pageSize ?? 20, 100);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.incident.findMany({
        where,
        include: {
          category: true,
          requester: {
            select: { id: true, firstName: true, lastName: true, institutionalId: true },
          },
          assignee: { select: { id: true, firstName: true, lastName: true } },
          team: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.incident.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async findOne(id: string, user: AuthenticatedUser) {
    const incident = await this.prisma.incident.findUnique({
      where: { id },
      include: {
        category: true,
        requester: {
          select: { id: true, firstName: true, lastName: true, institutionalId: true },
        },
        assignee: { select: { id: true, firstName: true, lastName: true } },
        team: true,
        department: true,
        comments: {
          where: REQUESTER_ROLES.includes(user.role as (typeof REQUESTER_ROLES)[number])
            ? { isInternal: false }
            : undefined,
          include: {
            author: { select: { id: true, firstName: true, lastName: true, role: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
        activities: { orderBy: { createdAt: 'asc' } },
        sla: { include: { policy: true } },
      },
    });
    if (!incident) throw new NotFoundException('Incident not found');
    await this.assertCanAccess(incident, user);
    return incident;
  }

  async updateStatus(id: string, user: AuthenticatedUser, input: UpdateIncidentStatusDto) {
    const incident = await this.prisma.incident.findUnique({ where: { id } });
    if (!incident) throw new NotFoundException('Incident not found');
    await this.assertCanAccess(incident, user);

    if (RESOLUTION_STATUSES.includes(input.status as (typeof RESOLUTION_STATUSES)[number]) && !input.resolution?.trim()) {
      throw new BadRequestException('Resolution notes are required to resolve or close an incident');
    }

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.incident.findUnique({ where: { id }, select: { status: true } });
      if (!current) throw new NotFoundException('Incident not found');
      if (!STATUS_TRANSITIONS[current.status].includes(input.status)) {
        throw new BadRequestException(`Cannot change incident status from ${current.status} to ${input.status}`);
      }
      const changedAt = new Date();
      const updated = await tx.incident.update({
        where: { id },
        data: {
          status: input.status,
          resolution: input.resolution?.trim(),
          resolvedAt: RESOLUTION_STATUSES.includes(
            input.status as (typeof RESOLUTION_STATUSES)[number],
          )
            ? changedAt
            : input.status === IncidentStatus.IN_PROGRESS ? null : undefined,
        },
      });
      const tracking = await tx.sLATracking.findUnique({
        where: { incidentId: id },
        select: { responseDueAt: true, respondedAt: true, resolutionDueAt: true, breached: true },
      });
      if (tracking) {
        const lateResponse = input.status !== IncidentStatus.NEW && !tracking.respondedAt && changedAt > tracking.responseDueAt;
        const lateResolution = RESOLUTION_STATUSES.includes(input.status as (typeof RESOLUTION_STATUSES)[number]) && changedAt > tracking.resolutionDueAt;
        const trackingUpdate: Prisma.SLATrackingUpdateInput = {
          ...(input.status !== IncidentStatus.NEW && !tracking.respondedAt ? { respondedAt: changedAt } : {}),
          ...(tracking.breached || lateResponse || lateResolution ? { breached: true } : {}),
        };
        if (Object.keys(trackingUpdate).length) {
          await tx.sLATracking.update({ where: { incidentId: id }, data: trackingUpdate });
        }
      }
      await tx.incidentActivity.create({
        data: {
          incidentId: id,
          actorId: user.sub,
          action: `STATUS_${input.status}`,
          details: `Status changed from ${current.status} to ${input.status}${input.resolution?.trim() ? ` — ${input.resolution.trim()}` : ''}`,
        },
      });
      await tx.notification.create({
        data: {
          userId: incident.requesterId,
          title: `Incident ${incident.number} updated`,
          body: `Status changed to ${input.status.replaceAll('_', ' ').toLowerCase()}`,
          link: `/incidents/${id}`,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: user.sub,
          action: `INCIDENT_STATUS_${input.status}`,
          entityType: 'Incident',
          entityId: id,
          metadata: { previousStatus: current.status, newStatus: input.status, resolution: input.resolution },
        },
      });
      return updated;
    });
  }

  async assign(
    id: string,
    actor: AuthenticatedUser,
    input: { assigneeId?: string | null; teamId?: string | null; clearTeam?: boolean },
  ) {
    return this.prisma.$transaction(async (tx) => {
      const incident = await tx.incident.findUnique({
        where: { id },
        select: { id: true, number: true, title: true, requesterId: true, assigneeId: true, teamId: true },
      });
      if (!incident) throw new NotFoundException('Incident not found');
      await this.assertCanAccess(incident, actor);
      if (input.clearTeam && (input.teamId || input.assigneeId)) {
        throw new BadRequestException('A cleared team cannot have an assignee');
      }
      const teamId = input.clearTeam ? null : input.teamId ?? incident.teamId;
      if (input.assigneeId && !teamId) throw new BadRequestException('A support team is required for technician assignment');
      if (teamId && !(await tx.supportTeam.findFirst({ where: { id: teamId, isActive: true }, select: { id: true } }))) {
        throw new BadRequestException('The selected support team is inactive or unavailable');
      }
      if (input.assigneeId) {
        const membership = await tx.supportTeamMember.findFirst({
          where: { teamId: teamId!, userId: input.assigneeId, isActive: true, user: { isActive: true, role: Role.TECHNICIAN } },
        });
        if (!membership) throw new BadRequestException('Assignee must be an active technician in the selected team');
      }
      const previousTeamId = incident.teamId;
      const previousAssigneeId = incident.assigneeId;
      const result = await tx.incident.update({
        where: { id },
        data: { teamId: teamId ?? null, assigneeId: input.assigneeId ?? null },
      });
      await tx.incidentActivity.create({
        data: {
          incidentId: id,
          actorId: actor.sub,
          action: input.assigneeId ? 'REASSIGNED' : 'ASSIGNMENT_CHANGED',
          details: input.assigneeId
            ? `Assigned to technician ${input.assigneeId} in team ${teamId}.`
            : `Assignment removed${teamId ? `; support team set to ${teamId}` : ''}.`,
        },
      });
      if (input.assigneeId) await tx.notification.create({ data: { userId: input.assigneeId, title: `Incident ${incident.number} assigned`, body: incident.title, link: `/incidents/${id}` } });
      await tx.auditLog.create({
        data: {
          actorId: actor.sub,
          action: 'INCIDENT_ASSIGNMENT_CHANGED',
          entityType: 'Incident',
          entityId: id,
          metadata: { previousAssigneeId, previousTeamId, assigneeId: input.assigneeId ?? null, teamId: teamId ?? null },
        },
      });
      return result;
    });
  }

  async assignmentOptions(teamId: string) {
    if (!teamId) throw new BadRequestException('A support team is required');
    const members = await this.prisma.supportTeamMember.findMany({
      where: { teamId, isActive: true, team: { isActive: true }, user: { isActive: true, role: Role.TECHNICIAN } },
      select: { user: { select: { id: true, firstName: true, lastName: true } } },
    });
    const workloads = await this.prisma.incident.groupBy({
      by: ['assigneeId'],
      where: { assigneeId: { in: members.map(({ user }) => user.id) }, status: { in: [...OPEN_STATUSES] } },
      _count: { _all: true },
    });
    const workloadByUser = new Map(workloads.map((row) => [row.assigneeId, row._count._all]));
    return members
      .map(({ user }) => ({ ...user, openWorkload: workloadByUser.get(user.id) ?? 0 }))
      .sort((left, right) => left.openWorkload - right.openWorkload || left.lastName.localeCompare(right.lastName));
  }

  async comment(id: string, user: AuthenticatedUser, input: AddIncidentCommentDto) {
    const incident = await this.prisma.incident.findUnique({ where: { id } });
    if (!incident) throw new NotFoundException('Incident not found');
    await this.assertCanAccess(incident, user);

    const isInternal =
      STAFF_ROLES.includes(user.role as (typeof STAFF_ROLES)[number]) && input.isInternal === true;
    return this.prisma.$transaction(async (tx) => {
      const comment = await tx.incidentComment.create({
        data: {
          incidentId: id,
          authorId: user.sub,
          body: input.body.trim(),
          isInternal,
        },
        include: {
          author: { select: { id: true, firstName: true, lastName: true, role: true } },
        },
      });
      await tx.incidentActivity.create({
        data: {
          incidentId: id,
          actorId: user.sub,
          action: isInternal ? 'INTERNAL_COMMENT_ADDED' : 'COMMENT_ADDED',
          details: isInternal ? 'Internal note added' : 'Public comment added',
        },
      });
      if (!isInternal && user.sub !== incident.requesterId) {
        await tx.notification.create({
          data: {
            userId: incident.requesterId,
            title: `New update on ${incident.number}`,
            body: 'A support team member added a comment.',
            link: `/incidents/${id}`,
          },
        });
      }
      return comment;
    });
  }

  private calculatePriority(impact: number, urgency: number): Priority {
    if (impact >= 3 && urgency >= 3) return Priority.CRITICAL;
    if (impact + urgency >= 5) return Priority.HIGH;
    if (impact + urgency >= 3) return Priority.MEDIUM;
    return Priority.LOW;
  }

  private async assertCanAccess(
    incident: { requesterId: string; assigneeId: string | null; teamId: string | null },
    user: AuthenticatedUser,
  ) {
    if (REQUESTER_ROLES.includes(user.role as (typeof REQUESTER_ROLES)[number])) {
      if (incident.requesterId !== user.sub) throw new ForbiddenException('You cannot access this incident');
      return;
    }
    if (user.role === Role.TECHNICIAN) {
      const teamMember = incident.teamId
        ? await this.prisma.supportTeamMember.findFirst({
            where: { teamId: incident.teamId, userId: user.sub, isActive: true },
            select: { id: true },
          })
        : null;
      if (incident.assigneeId !== user.sub && !teamMember) {
        throw new ForbiddenException('You are not assigned to this incident or its team');
      }
    }
  }
}
