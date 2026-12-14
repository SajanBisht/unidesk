import { BadRequestException, Injectable } from '@nestjs/common';
import { IncidentStatus, Prisma, RequestStatus, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { AdminAnalyticsQueryDto } from './dto/admin-analytics-query.dto.js';
import { ListAuditLogsDto } from './dto/list-audit-logs.dto.js';

const CLOSED_STATUSES: IncidentStatus[] = [
  IncidentStatus.RESOLVED,
  IncidentStatus.CLOSED,
  IncidentStatus.CANCELLED,
];

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async dashboard() {
    const [
      totalUsers,
      activeUsers,
      inactiveUsers,
      byRole,
      departments,
      totalDepartments,
      activeSupportTeams,
      totalSupportTeams,
      assets,
      openIncidents,
      incidentStats,
      pendingServiceRequests,
      slaBreaches,
      recentActivities,
      recentUsers,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { isActive: true } }),
      this.prisma.user.count({ where: { isActive: false } }),
      this.prisma.user.groupBy({ by: ['role'], _count: { _all: true } }),
      this.prisma.department.findMany({
        select: {
          id: true,
          name: true,
          isActive: true,
          _count: { select: { users: true, incidents: true } },
        },
        orderBy: { name: 'asc' },
      }),
      this.prisma.department.count(),
      this.prisma.supportTeam.count({ where: { isActive: true } }),
      this.prisma.supportTeam.count(),
      this.prisma.asset.count(),
      this.prisma.incident.count({ where: { status: { notIn: CLOSED_STATUSES } } }),
      this.prisma.incident.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.serviceRequest.count({
        where: { status: { in: [RequestStatus.SUBMITTED, RequestStatus.IN_PROGRESS] } },
      }),
      this.prisma.sLATracking.count({ where: { breached: true } }),
      this.prisma.auditLog.findMany({
        take: 12,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          createdAt: true,
          actor: { select: { id: true, firstName: true, lastName: true, email: true, role: true } },
        },
      }),
      this.prisma.user.findMany({
        take: 8,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          role: true,
          isActive: true,
          createdAt: true,
        },
      }),
    ]);

    const roleCounts = new Map(byRole.map((row) => [row.role, row._count._all]));
    const roleDistribution = Object.values(Role).map((role) => ({
      role,
      count: roleCounts.get(role) ?? 0,
    }));

    return {
      users: { total: totalUsers, active: activeUsers, inactive: inactiveUsers },
      roleDistribution,
      departments: { total: totalDepartments, distribution: departments },
      supportTeams: { total: totalSupportTeams, active: activeSupportTeams },
      assets,
      incidents: {
        open: openIncidents,
        byStatus: Object.values(IncidentStatus).map((status) => ({
          status,
          count: incidentStats.find((row) => row.status === status)?._count._all ?? 0,
        })),
      },
      pendingServiceRequests,
      slaBreaches,
      recentActivities,
      recentUsers,
    };
  }

  async analytics(query: Partial<AdminAnalyticsQueryDto> = {}) {
    if (Boolean(query.startDate) !== Boolean(query.endDate)) {
      throw new BadRequestException('Both analytics date range boundaries are required');
    }
    const now = new Date();
    const endExclusive = query.endDate ? new Date(`${query.endDate}T00:00:00.000Z`) : new Date(now);
    if (query.endDate) endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
    else endExclusive.setUTCHours(24, 0, 0, 0);
    const start = query.startDate
      ? new Date(`${query.startDate}T00:00:00.000Z`)
      : new Date(endExclusive.getTime() - 30 * 24 * 60 * 60 * 1000);
    if (query.startDate && query.endDate && start >= endExclusive) {
      throw new BadRequestException('Analytics start date must be before end date');
    }
    const grouping = query.grouping ?? 'day';
    const [userRows, trendRows, resolutionByPriority, resolutionSeries, slaRows] = await Promise.all([
      this.prisma.$queryRaw<Array<{ period: Date; count: number }>>`
        SELECT date_trunc(${grouping}, "createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS period, COUNT(*)::int AS count
        FROM "User" WHERE "createdAt" >= ${start} AND "createdAt" < ${endExclusive}
        GROUP BY 1 ORDER BY 1`,
      this.prisma.$queryRaw<Array<{ period: Date; created: number; resolved: number }>>`
        WITH created AS (
          SELECT date_trunc(${grouping}, "createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS period, COUNT(*)::int AS count
          FROM "Incident" WHERE "createdAt" >= ${start} AND "createdAt" < ${endExclusive}
          GROUP BY 1
        ), resolved AS (
          SELECT date_trunc(${grouping}, "resolvedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS period, COUNT(*)::int AS count
          FROM "Incident" WHERE "resolvedAt" >= ${start} AND "resolvedAt" < ${endExclusive}
          GROUP BY 1
        )
        SELECT COALESCE(created.period, resolved.period) AS period,
          COALESCE(created.count, 0)::int AS created, COALESCE(resolved.count, 0)::int AS resolved
        FROM created FULL OUTER JOIN resolved USING (period) ORDER BY period`,
      this.prisma.$queryRaw<Array<{ priority: string; averageMinutes: number; count: number }>>`
        SELECT "priority", ROUND(AVG(EXTRACT(EPOCH FROM ("resolvedAt" - "createdAt")) / 60)::numeric, 1)::float AS "averageMinutes",
          COUNT(*)::int AS count
        FROM "Incident" WHERE "resolvedAt" IS NOT NULL AND "resolvedAt" >= "createdAt" AND "resolvedAt" >= ${start} AND "resolvedAt" < ${endExclusive}
        GROUP BY "priority" ORDER BY "priority"`,
      this.prisma.$queryRaw<Array<{ period: Date; averageMinutes: number; count: number }>>`
        SELECT date_trunc(${grouping}, "resolvedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS period,
          ROUND(AVG(EXTRACT(EPOCH FROM ("resolvedAt" - "createdAt")) / 60)::numeric, 1)::float AS "averageMinutes",
          COUNT(*)::int AS count
        FROM "Incident" WHERE "resolvedAt" IS NOT NULL AND "resolvedAt" >= "createdAt" AND "resolvedAt" >= ${start} AND "resolvedAt" < ${endExclusive}
        GROUP BY 1 ORDER BY 1`,
      this.prisma.$queryRaw<Array<{ total: number; resolved: number; resolvedWithin: number; breached: number; atRisk: number }>>`
        SELECT COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE incident."resolvedAt" IS NOT NULL)::int AS resolved,
          COUNT(*) FILTER (WHERE incident."resolvedAt" IS NOT NULL AND incident."resolvedAt" <= tracking."resolutionDueAt" AND tracking."breached" = FALSE)::int AS "resolvedWithin",
          COUNT(*) FILTER (WHERE tracking."breached" = TRUE OR (incident."resolvedAt" IS NOT NULL AND incident."resolvedAt" > tracking."resolutionDueAt") OR (incident."resolvedAt" IS NULL AND tracking."resolutionDueAt" < ${now}))::int AS breached,
          COUNT(*) FILTER (WHERE incident."resolvedAt" IS NULL AND incident."status" NOT IN ('RESOLVED', 'CLOSED', 'CANCELLED') AND tracking."resolutionDueAt" >= ${now} AND tracking."resolutionDueAt" <= ${new Date(now.getTime() + 24 * 60 * 60 * 1000)})::int AS "atRisk"
        FROM "SLATracking" tracking
        JOIN "Incident" incident ON incident.id = tracking."incidentId"
        WHERE incident."createdAt" >= ${start} AND incident."createdAt" < ${endExclusive}`,
    ]);

    const sla = slaRows[0] ?? { total: 0, resolved: 0, resolvedWithin: 0, breached: 0, atRisk: 0 };
    const compliance = sla.resolved ? Math.round((sla.resolvedWithin / sla.resolved) * 1000) / 10 : null;
    return {
      startDate: start.toISOString().slice(0, 10),
      endDate: new Date(endExclusive.getTime() - 1).toISOString().slice(0, 10),
      grouping,
      userGrowth: userRows.map((row) => ({ date: row.period.toISOString(), count: row.count })),
      incidentTrend: trendRows.map((row) => ({ date: row.period.toISOString(), created: row.created, resolved: row.resolved })),
      sla: { total: sla.total, resolvedWithin: sla.resolvedWithin, breached: sla.breached, atRisk: sla.atRisk, compliance },
      resolution: {
        averageMinutes: resolutionByPriority.length
          ? Math.round((resolutionByPriority.reduce((sum, row) => sum + row.averageMinutes * row.count, 0) / resolutionByPriority.reduce((sum, row) => sum + row.count, 0)) * 10) / 10
          : null,
        byPriority: resolutionByPriority,
        overTime: resolutionSeries,
      },
    };
  }

  async auditLogs(query: ListAuditLogsDto) {
    const where: Prisma.AuditLogWhereInput = {
      ...(query.action ? { action: { contains: query.action, mode: 'insensitive' } } : {}),
      ...(query.actorId ? { actorId: query.actorId } : {}),
      ...(query.entityType
        ? { entityType: { contains: query.entityType, mode: 'insensitive' } }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          metadata: true,
          createdAt: true,
          actor: { select: { id: true, firstName: true, lastName: true, email: true, role: true } },
        },
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return { items, total, page: query.page, pageSize: query.pageSize };
  }
}
