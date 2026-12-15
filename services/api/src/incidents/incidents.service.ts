import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AssignmentState,
  IncidentStatus,
  Priority,
  Prisma,
  Role,
} from '@prisma/client';
import type { AuthenticatedUser } from '../common/auth.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AddIncidentCommentDto } from './dto/add-incident-comment.dto.js';
import { CreateIncidentDto } from './dto/create-incident.dto.js';
import { ListIncidentsDto } from './dto/list-incidents.dto.js';
import { UpdateIncidentStatusDto } from './dto/update-incident-status.dto.js';

const STAFF_ROLES = [Role.TECHNICIAN, Role.ADMINISTRATOR, Role.SUPER_ADMIN] as const;
const REQUESTER_ROLES = [Role.STUDENT, Role.FACULTY] as const;
const ADMIN_ROLES = [Role.ADMINISTRATOR, Role.SUPER_ADMIN] as const;
const ASSIGNABLE_STATUSES = [IncidentStatus.NEW, IncidentStatus.ACCEPTED, IncidentStatus.PENDING] as const;
const STAFF_STATUS_TARGETS = [IncidentStatus.IN_PROGRESS, IncidentStatus.PENDING, IncidentStatus.RESOLVED] as const;
const RESOLUTION_STATUSES = [IncidentStatus.RESOLVED] as const;
const OPEN_STATUSES = [
  IncidentStatus.NEW,
  IncidentStatus.ACCEPTED,
  IncidentStatus.IN_PROGRESS,
  IncidentStatus.PENDING,
] as const;
const STATUS_TRANSITIONS: Record<IncidentStatus, readonly IncidentStatus[]> = {
  [IncidentStatus.NEW]: [IncidentStatus.ACCEPTED, IncidentStatus.CANCELLED],
  [IncidentStatus.ACCEPTED]: [IncidentStatus.IN_PROGRESS, IncidentStatus.PENDING, IncidentStatus.RESOLVED, IncidentStatus.CANCELLED],
  [IncidentStatus.IN_PROGRESS]: [IncidentStatus.PENDING, IncidentStatus.RESOLVED, IncidentStatus.CANCELLED],
  [IncidentStatus.PENDING]: [IncidentStatus.IN_PROGRESS, IncidentStatus.RESOLVED, IncidentStatus.CANCELLED],
  [IncidentStatus.RESOLVED]: [IncidentStatus.IN_PROGRESS, IncidentStatus.CLOSED],
  [IncidentStatus.CLOSED]: [],
  [IncidentStatus.CANCELLED]: [],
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
      await this.notifyAdministrators(tx, {
        title: `New incident ${incident.number}`,
        body: incident.title,
        link: this.incidentLink(incident.id),
      });
      await tx.notification.create({
        data: {
          userId: reporter.id,
          title: `Incident ${incident.number} submitted`,
          body: incident.title,
          link: this.incidentLink(incident.id),
        },
      });
      return incident;
    }, { maxWait: 5_000, timeout: 15_000 });
    return result;
  }

  async findAll(user: AuthenticatedUser, query: ListIncidentsDto, assignedOnly = false) {
    const conditions: Prisma.IncidentWhereInput[] = [];
    if (assignedOnly) {
      if (user.role !== Role.TECHNICIAN && user.role !== Role.FACULTY) {
        throw new ForbiddenException('You cannot view assigned incidents');
      }
      conditions.push({ assigneeId: user.sub });
    } else if (REQUESTER_ROLES.includes(user.role as (typeof REQUESTER_ROLES)[number])) {
      conditions.push({ requesterId: user.sub });
    } else if (user.role === Role.TECHNICIAN) {
      conditions.push({
        OR: [
          { assigneeId: user.sub },
          {
            assigneeId: null,
            team: { members: { some: { userId: user.sub, isActive: true } } },
          },
        ],
      });
    }

    if (query.status) conditions.push({ status: query.status });
    if (query.openOnly) conditions.push({ status: { notIn: [IncidentStatus.RESOLVED, IncidentStatus.CLOSED, IncidentStatus.CANCELLED] } });
    if (query.priority) conditions.push({ priority: query.priority });
    if (query.categoryId) conditions.push({ categoryId: query.categoryId });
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
          assignmentHistory: {
            orderBy: { assignedAt: 'desc' },
            take: 1,
            select: { state: true, assignedAt: true, respondedAt: true, rejectionReason: true },
          },
        },
        orderBy: { [query.sortBy ?? 'createdAt']: query.sortOrder ?? 'desc' },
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
        assignmentHistory: {
          include: {
            assignee: { select: { id: true, firstName: true, lastName: true } },
            actor: { select: { id: true, firstName: true, lastName: true, role: true } },
            team: { select: { id: true, name: true } },
          },
          orderBy: { assignedAt: 'asc' },
        },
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
    const assignmentHistory = Array.isArray(incident.assignmentHistory)
      ? incident.assignmentHistory
      : [];
    const comments = Array.isArray(incident.comments) ? incident.comments : [];
    const activities = Array.isArray(incident.activities) ? incident.activities : [];
    const actorIds = [...new Set(activities.flatMap((activity) => activity.actorId ? [activity.actorId] : []))];
    const actors = actorIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, firstName: true, lastName: true, role: true },
        })
      : [];
    const actorById = new Map(actors.map((actor) => [actor.id, actor]));
    return {
      ...incident,
      assignmentHistory,
      comments,
      activities: activities.map((activity) => ({
        ...activity,
        actor: activity.actorId ? actorById.get(activity.actorId) ?? null : null,
      })),
    };
  }

  async assignmentHistory(id: string, user: AuthenticatedUser) {
    const incident = await this.prisma.incident.findUnique({
      where: { id },
      select: {
        id: true,
        requesterId: true,
        assigneeId: true,
        teamId: true,
        team: { select: { members: { select: { userId: true, isActive: true } } } },
        assignmentHistory: {
          include: {
            assignee: { select: { id: true, firstName: true, lastName: true } },
            actor: { select: { id: true, firstName: true, lastName: true, role: true } },
            team: { select: { id: true, name: true } },
          },
          orderBy: { assignedAt: 'asc' },
        },
      },
    });
    if (!incident) throw new NotFoundException('Incident not found');
    await this.assertCanAccess(incident, user);
    return Array.isArray(incident.assignmentHistory) ? incident.assignmentHistory : [];
  }

  async updateStatus(id: string, user: AuthenticatedUser, input: UpdateIncidentStatusDto) {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.incident.findUnique({
        where: { id },
        include: { assignmentHistory: { orderBy: { assignedAt: 'desc' }, take: 1 } },
      });
      if (!current) throw new NotFoundException('Incident not found');
      const isAdmin = ADMIN_ROLES.includes(user.role as (typeof ADMIN_ROLES)[number]);
      if (!isAdmin) {
        const latestAssignment = Array.isArray(current.assignmentHistory)
          ? current.assignmentHistory[0]
          : undefined;
        if (
          (user.role !== Role.TECHNICIAN && user.role !== Role.FACULTY) ||
          current.assigneeId !== user.sub ||
          (latestAssignment
            ? latestAssignment.state !== AssignmentState.ACCEPTED
            : current.assigneeId !== user.sub)
        ) {
          throw new ForbiddenException('Only the staff member who accepted this assignment can update its status');
        }
        if (!STAFF_STATUS_TARGETS.includes(input.status as (typeof STAFF_STATUS_TARGETS)[number])) {
          throw new ForbiddenException('Technical staff cannot close or cancel incidents');
        }
      }
      if (!STATUS_TRANSITIONS[current.status].includes(input.status)) throw new BadRequestException(`Cannot change incident status from ${current.status} to ${input.status}`);
      if (input.status === IncidentStatus.PENDING && !input.reason?.trim()) throw new BadRequestException('A reason is required when moving an incident to pending');
      if (input.status === IncidentStatus.CANCELLED && !input.reason?.trim()) throw new BadRequestException('A reason is required when cancelling an incident');
      if (RESOLUTION_STATUSES.includes(input.status as (typeof RESOLUTION_STATUSES)[number]) && !input.resolution?.trim()) throw new BadRequestException('Resolution notes are required to resolve an incident');
      if (input.status === IncidentStatus.CLOSED && !isAdmin) throw new ForbiddenException('Only administrators can close incidents');
      if (input.status === IncidentStatus.CANCELLED && !isAdmin) throw new ForbiddenException('Only administrators can cancel incidents');
      if (current.status === IncidentStatus.RESOLVED && input.status === IncidentStatus.IN_PROGRESS && !isAdmin) throw new ForbiddenException('Only administrators can reopen resolved incidents');
      const changedAt = new Date();
      const updateResult = await tx.incident.updateMany({
        where: { id, status: current.status },
        data: {
          status: input.status,
          ...(input.resolution?.trim() ? { resolution: input.resolution.trim() } : {}),
          resolvedAt: RESOLUTION_STATUSES.includes(
            input.status as (typeof RESOLUTION_STATUSES)[number],
          )
            ? changedAt
            : input.status === IncidentStatus.IN_PROGRESS ? null : undefined,
        },
      });
      if (updateResult.count !== 1) throw new BadRequestException('Incident status changed concurrently; reload and try again');
      const updated = await tx.incident.findUnique({ where: { id } });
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
          details: `Status changed from ${current.status} to ${input.status}${input.reason?.trim() ? ` — ${input.reason.trim()}` : ''}${input.resolution?.trim() ? ` — ${input.resolution.trim()}` : ''}`,
        },
      });
      await tx.notification.create({
        data: {
          userId: current.requesterId,
          title: `Incident ${current.number} updated`,
          body: `Status changed to ${input.status.replaceAll('_', ' ').toLowerCase()}.${input.reason?.trim() ? ` ${input.reason.trim()}` : ''}${input.resolution?.trim() ? ` ${input.resolution.trim()}` : ''}`,
          link: this.incidentLink(id),
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: user.sub,
          action: `INCIDENT_STATUS_${input.status}`,
          entityType: 'Incident',
          entityId: id,
          metadata: { previousStatus: current.status, newStatus: input.status, resolution: input.resolution, reason: input.reason },
        },
      });
      if (
        input.status === IncidentStatus.RESOLVED ||
        (current.status === IncidentStatus.RESOLVED && input.status === IncidentStatus.IN_PROGRESS)
      ) {
        await this.notifyAdministrators(tx, {
          title: input.status === IncidentStatus.RESOLVED ? `Incident ${current.number} resolved` : `Incident ${current.number} reopened`,
          body: input.resolution?.trim() ?? input.reason?.trim() ?? current.title,
          link: this.incidentLink(id),
        });
      }
      return updated;
    });
  }

  async assign(
    id: string,
    actor: AuthenticatedUser,
    input: { assigneeId?: string | null; teamId?: string | null; clearTeam?: boolean; reason?: string },
  ) {
    if (!ADMIN_ROLES.includes(actor.role as (typeof ADMIN_ROLES)[number])) {
      throw new ForbiddenException('Only administrators can change incident assignments');
    }
    return this.prisma.$transaction(async (tx) => {
      const incident = await tx.incident.findUnique({
        where: { id },
        select: { id: true, number: true, title: true, status: true, requesterId: true, assigneeId: true, teamId: true },
      });
      if (!incident) throw new NotFoundException('Incident not found');
      if (!ASSIGNABLE_STATUSES.includes(incident.status as (typeof ASSIGNABLE_STATUSES)[number])) {
        throw new BadRequestException('Assignments cannot be changed after work has started');
      }
      if (input.clearTeam && (input.teamId || input.assigneeId)) {
        throw new BadRequestException('A cleared team cannot have an assignee');
      }
      const teamId = input.clearTeam ? null : input.teamId ?? incident.teamId;
      const assigneeId = Object.hasOwn(input, 'assigneeId')
        ? input.assigneeId ?? null
        : teamId === incident.teamId ? incident.assigneeId : null;
      if (assigneeId && !teamId) throw new BadRequestException('A support team is required for technician assignment');
      if (teamId && !(await tx.supportTeam.findFirst({ where: { id: teamId, isActive: true }, select: { id: true } }))) {
        throw new BadRequestException('The selected support team is inactive or unavailable');
      }
      if (assigneeId && teamId) {
        const membership = await tx.supportTeamMember.findFirst({
          where: { teamId, userId: assigneeId, isActive: true, user: { isActive: true, role: { in: [Role.TECHNICIAN, Role.FACULTY] } } },
        });
        if (!membership) throw new BadRequestException('Assignee must be an active technical staff member in the selected team');
      }
      const previousTeamId = incident.teamId;
      const previousAssigneeId = incident.assigneeId;
      if (previousTeamId === teamId && previousAssigneeId === assigneeId) return incident;
      const updated = await tx.incident.updateMany({
        where: {
          id,
          status: { in: [...ASSIGNABLE_STATUSES] },
          assigneeId: incident.assigneeId,
          teamId: incident.teamId,
        },
        data: { teamId, assigneeId },
      });
      if (updated.count !== 1) throw new BadRequestException('Incident is no longer eligible for reassignment');
      const team = teamId
        ? await tx.supportTeam.findUnique({ where: { id: teamId }, select: { name: true } })
        : null;
      const assignee = assigneeId
        ? await tx.user.findUnique({ where: { id: assigneeId }, select: { firstName: true, lastName: true } })
        : null;
      const state = assigneeId ? previousAssigneeId ? AssignmentState.REASSIGNED : AssignmentState.ASSIGNED : AssignmentState.UNASSIGNED;
      await tx.incidentAssignmentHistory.create({
        data: {
          incidentId: id,
          assigneeId,
          teamId,
          actorId: actor.sub,
          state,
          reason: input.reason?.trim() || null,
          previousAssigneeId: previousAssigneeId,
          previousTeamId: previousTeamId,
        },
      });
      await tx.incidentActivity.create({
        data: {
          incidentId: id,
          actorId: actor.sub,
          action: assigneeId ? previousAssigneeId ? 'REASSIGNED' : 'ASSIGNED' : 'UNASSIGNED',
          details: assigneeId
            ? `${previousAssigneeId ? 'Reassigned' : 'Assigned'} to ${assignee?.firstName ?? ''} ${assignee?.lastName ?? ''} in ${team?.name ?? 'the selected team'}.`
            : `Assignment removed${team ? `; support team is ${team.name}` : ''}.`,
        },
      });
      if (assigneeId) {
        await tx.notification.create({
          data: { userId: assigneeId, title: `Incident ${incident.number} assigned`, body: incident.title, link: this.incidentLink(id) },
        });
      }
      if (previousAssigneeId && previousAssigneeId !== assigneeId && previousAssigneeId !== incident.requesterId) {
        await tx.notification.create({
          data: {
            userId: previousAssigneeId,
            title: `Incident ${incident.number} assignment changed`,
            body: assigneeId ? `Reassigned to ${assignee?.firstName ?? ''} ${assignee?.lastName ?? ''}.` : 'The incident assignment was removed.',
            link: this.incidentLink(id),
          },
        });
      }
      if (incident.requesterId !== assigneeId) {
        await tx.notification.create({
          data: {
            userId: incident.requesterId,
            title: `Incident ${incident.number} assignment updated`,
            body: assigneeId ? `Assigned to ${assignee?.firstName ?? ''} ${assignee?.lastName ?? ''}.` : 'The incident is currently unassigned.',
            link: this.incidentLink(id),
          },
        });
      }
      await tx.auditLog.create({
        data: {
          actorId: actor.sub,
          action: `INCIDENT_${state}`,
          entityType: 'Incident',
          entityId: id,
          metadata: { previousAssigneeId, previousTeamId, assigneeId, teamId, state },
        },
      });
      return tx.incident.findUnique({ where: { id } });
    });
  }

  async respondToAssignment(id: string, user: AuthenticatedUser, accepted: boolean, reason?: string) {
    if (user.role !== Role.TECHNICIAN && user.role !== Role.FACULTY) {
      throw new ForbiddenException('Only assigned technical staff can respond to an assignment');
    }
    const rejectionReason = accepted ? '' : reason?.trim() ?? '';
    if (!accepted && !rejectionReason) throw new BadRequestException('A reason is required to reject an assignment');
    return this.prisma.$transaction(async (tx) => {
      const incident = await tx.incident.findUnique({
        where: { id },
        include: { assignmentHistory: { orderBy: { assignedAt: 'desc' }, take: 1 } },
      });
      if (!incident) throw new NotFoundException('Incident not found');
      if (incident.assigneeId !== user.sub) throw new ForbiddenException('This incident is no longer assigned to you');
      if (!ASSIGNABLE_STATUSES.includes(incident.status as (typeof ASSIGNABLE_STATUSES)[number])) {
        throw new BadRequestException('This incident assignment is no longer awaiting a response');
      }
      const latest = Array.isArray(incident.assignmentHistory)
        ? incident.assignmentHistory[0]
        : undefined;
      if (
        !latest ||
        latest.assigneeId !== user.sub ||
        (latest.state !== AssignmentState.ASSIGNED && latest.state !== AssignmentState.REASSIGNED)
      ) {
        throw new BadRequestException('This incident assignment has already been answered');
      }
      const respondedAt = new Date();
      const responseUpdate = await tx.incidentAssignmentHistory.updateMany({
        where: { id: latest.id, state: { in: [AssignmentState.ASSIGNED, AssignmentState.REASSIGNED] } },
        data: {
          state: accepted ? AssignmentState.ACCEPTED : AssignmentState.REJECTED,
          respondedAt,
          rejectionReason: accepted ? null : rejectionReason,
        },
      });
      if (responseUpdate.count !== 1) throw new BadRequestException('Assignment was already answered');
      const incidentUpdate = await tx.incident.updateMany({
        where: { id, assigneeId: user.sub, status: { in: [...ASSIGNABLE_STATUSES] } },
        data: {
          ...(accepted && incident.status === IncidentStatus.NEW ? { status: IncidentStatus.ACCEPTED } : {}),
          ...(!accepted ? { assigneeId: null } : {}),
        },
      });
      if (incidentUpdate.count !== 1) throw new BadRequestException('Incident assignment changed concurrently; reload and try again');
      const updatedIncident = await tx.incident.findUnique({ where: { id } });
      if (accepted) {
        const tracking = await tx.sLATracking.findUnique({
          where: { incidentId: id },
          select: { responseDueAt: true, respondedAt: true, breached: true },
        });
        if (tracking && !tracking.respondedAt) {
          await tx.sLATracking.update({
            where: { incidentId: id },
            data: {
              respondedAt,
              ...(tracking.breached || respondedAt > tracking.responseDueAt ? { breached: true } : {}),
            },
          });
        }
      }
      await tx.incidentActivity.create({
        data: {
          incidentId: id,
          actorId: user.sub,
          action: accepted ? 'ASSIGNMENT_ACCEPTED' : 'ASSIGNMENT_REJECTED',
          details: accepted ? 'Assigned staff member accepted the assignment.' : `Assignment rejected: ${rejectionReason}`,
        },
      });
      await tx.notification.create({
        data: {
          userId: incident.requesterId,
          title: accepted ? `Incident ${incident.number} accepted` : `Incident ${incident.number} awaiting reassignment`,
          body: accepted ? 'The assigned staff member accepted the incident.' : `The assigned staff member rejected the incident: ${rejectionReason}`,
          link: this.incidentLink(id),
        },
      });
      if (!accepted) {
        await this.notifyAdministrators(tx, {
          title: `Incident ${incident.number} assignment rejected`,
          body: rejectionReason,
          link: this.incidentLink(id),
        });
      }
      await tx.auditLog.create({
        data: {
          actorId: user.sub,
          action: accepted ? 'INCIDENT_ASSIGNMENT_ACCEPTED' : 'INCIDENT_ASSIGNMENT_REJECTED',
          entityType: 'Incident',
          entityId: id,
          metadata: { assigneeId: user.sub, respondedAt: respondedAt.toISOString(), rejectionReason: accepted ? null : rejectionReason },
        },
      });
      if (accepted && incident.status === IncidentStatus.NEW) {
        await tx.incidentActivity.create({
          data: {
            incidentId: id,
            actorId: user.sub,
            action: 'STATUS_ACCEPTED',
            details: `Status changed from ${IncidentStatus.NEW} to ${IncidentStatus.ACCEPTED}.`,
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: user.sub,
            action: 'INCIDENT_STATUS_ACCEPTED',
            entityType: 'Incident',
            entityId: id,
            metadata: {
              previousStatus: IncidentStatus.NEW,
              newStatus: IncidentStatus.ACCEPTED,
              changedAt: respondedAt.toISOString(),
            },
          },
        });
      }
      return updatedIncident;
    });
  }

  async assignmentOptions(teamId?: string, departmentId?: string) {
    if (!teamId && !departmentId) throw new BadRequestException('A support team or department is required');
    const eligibleUserWhere: Prisma.UserWhereInput = {
      isActive: true,
      role: { in: [Role.TECHNICIAN, Role.FACULTY] },
      ...(!teamId && departmentId ? { departmentId } : {}),
    };
    let eligibleMembers: Array<{
      id: string;
      firstName: string;
      lastName: string;
      department: { id: string; name: string } | null;
      role: Role;
      isActive: boolean;
    }>;
    let teamIsActive = true;
    if (teamId) {
      const team = await this.prisma.supportTeam.findUnique({
        where: { id: teamId },
        select: {
          isActive: true,
          members: {
            where: { isActive: true },
            select: {
              user: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  role: true,
                  isActive: true,
                  department: { select: { id: true, name: true } },
                },
              },
            },
          },
        },
      });
      if (!team) throw new NotFoundException('Support team not found');
      teamIsActive = team.isActive;
      eligibleMembers = team.members.map(({ user }) => user);
    } else {
      const members = await this.prisma.supportTeamMember.findMany({
          where: {
            isActive: true,
            team: { isActive: true },
            user: eligibleUserWhere,
          },
          select: {
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                role: true,
                isActive: true,
                department: { select: { id: true, name: true } },
              },
            },
          },
        });
      eligibleMembers = members.map(({ user }) => user);
    }
    const workloads = await this.prisma.incident.groupBy({
      by: ['assigneeId'],
      where: {
        assigneeId: {
          in: eligibleMembers
            .filter(({ role, isActive }) => isActive && (role === Role.TECHNICIAN || role === Role.FACULTY))
            .map(({ id }) => id),
        },
        status: { in: [...OPEN_STATUSES] },
      },
      _count: { _all: true },
    });
    const workloadByUser = new Map(workloads.map((row) => [row.assigneeId, row._count._all]));
    return eligibleMembers
      .map((member) => {
        const isAssignable =
          teamIsActive &&
          member.isActive &&
          (member.role === Role.TECHNICIAN || member.role === Role.FACULTY);
        return {
          ...member,
          isAssignable,
          unavailableReason: isAssignable
            ? null
            : !teamIsActive
              ? 'Support team is inactive'
              : !member.isActive
                ? 'Account is inactive'
                : 'Account role is not eligible for incident assignment',
          openWorkload: workloadByUser.get(member.id) ?? 0,
        };
      })
      .sort((left, right) =>
        Number(right.isAssignable) - Number(left.isAssignable) ||
        left.openWorkload - right.openWorkload ||
        left.lastName.localeCompare(right.lastName),
      );
  }

  private incidentLink(id: string) {
    return `/?view=Incidents&incidentId=${encodeURIComponent(id)}`;
  }

  private async notifyAdministrators(
    tx: Prisma.TransactionClient,
    notification: { title: string; body: string; link: string },
  ) {
    const admins = await tx.user.findMany({
      where: { role: { in: [...ADMIN_ROLES] }, isActive: true },
      select: { id: true },
    });
    if (admins.length) {
      await tx.notification.createMany({
        data: admins.map(({ id }) => ({ userId: id, ...notification })),
      });
    }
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
            link: this.incidentLink(id),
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
      if (incident.requesterId === user.sub || (user.role === Role.FACULTY && incident.assigneeId === user.sub)) return;
      throw new ForbiddenException('You cannot access this incident');
    }
    if (user.role === Role.TECHNICIAN || user.role === Role.FACULTY) {
      if (user.role === Role.TECHNICIAN && incident.assigneeId && incident.assigneeId !== user.sub) {
        throw new ForbiddenException('You cannot access another technician’s assigned incident');
      }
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
