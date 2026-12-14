import { Controller, Get, UseGuards } from '@nestjs/common';
import { IncidentStatus, Priority, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { JwtAuthGuard } from '../common/jwt.guard.js';
import { CurrentUser } from '../common/auth.decorator.js';
import type { AuthenticatedUser } from '../common/auth.decorator.js';

@Controller('analytics')
@UseGuards(JwtAuthGuard)
export class AnalyticsController {
  constructor(private prisma: PrismaService) {}
  @Get('overview')
  async overview(@CurrentUser() user: AuthenticatedUser) {
    const incidentWhere =
      user.role === Role.STUDENT || user.role === Role.FACULTY
        ? { requesterId: user.sub }
        : user.role === Role.TECHNICIAN
          ? {
              OR: [
                { assigneeId: user.sub },
                { team: { members: { some: { userId: user.sub, isActive: true } } } },
              ],
            }
          : {};
    const openWhere = {
      ...incidentWhere,
      status: { notIn: [IncidentStatus.RESOLVED, IncidentStatus.CLOSED, IncidentStatus.CANCELLED] },
    };
    const requestWhere =
      user.role === Role.STUDENT || user.role === Role.FACULTY
        ? { requesterId: user.sub }
        : {};
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const since = new Date(today);
    since.setUTCDate(since.getUTCDate() - 6);

    const [
      incidents,
      open,
      inProgress,
      critical,
      resolvedToday,
      assets,
      users,
      requests,
      tracks,
      byStatus,
      trendRows,
    ] = await Promise.all([
      this.prisma.incident.count({ where: incidentWhere }),
      this.prisma.incident.count({ where: openWhere }),
      this.prisma.incident.count({
        where: { ...incidentWhere, status: IncidentStatus.IN_PROGRESS },
      }),
      this.prisma.incident.count({ where: { ...openWhere, priority: Priority.CRITICAL } }),
      this.prisma.incident.count({
        where: { ...incidentWhere, resolvedAt: { gte: today } },
      }),
      this.prisma.asset.count(
        user.role === Role.STUDENT || user.role === Role.FACULTY
          ? { where: { assignments: { some: { assigneeId: user.sub, returnedAt: null } } } }
          : undefined,
      ),
      user.role === Role.ADMINISTRATOR || user.role === Role.SUPER_ADMIN
        ? this.prisma.user.count()
        : Promise.resolve(null),
      this.prisma.serviceRequest.count({
        where: { ...requestWhere, status: { in: ['SUBMITTED', 'IN_PROGRESS'] } },
      }),
      this.prisma.sLATracking.findMany({
        where: { incident: incidentWhere },
        select: { breached: true },
      }),
      this.prisma.incident.groupBy({
        by: ['status'],
        where: incidentWhere,
        _count: { _all: true },
      }),
      this.prisma.incident.findMany({
        where: {
          AND: [
            incidentWhere,
            { OR: [{ createdAt: { gte: since } }, { resolvedAt: { gte: since } }] },
          ],
        },
        select: { createdAt: true, resolvedAt: true },
      }),
    ]);

    const incidentTrend = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(since);
      date.setUTCDate(since.getUTCDate() + index);
      const dateKey = date.toISOString().slice(0, 10);
      return {
        date: dateKey,
        created: trendRows.filter((row) => row.createdAt.toISOString().slice(0, 10) === dateKey)
          .length,
        resolved: trendRows.filter(
          (row) => row.resolvedAt?.toISOString().slice(0, 10) === dateKey,
        ).length,
      };
    });
    const breached = tracks.filter((tracking) => tracking.breached).length;
    const slaCompliance = tracks.length
      ? Math.round(((tracks.length - breached) / tracks.length) * 1000) / 10
      : null;

    return {
      incidents,
      open,
      inProgress,
      critical,
      resolvedToday,
      assets,
      users,
      requests,
      breached,
      slaCompliance,
      byStatus: byStatus.map((row) => ({ status: row.status, count: row._count._all })),
      incidentTrend,
    };
  }
}
