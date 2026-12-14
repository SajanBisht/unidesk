import { BadRequestException } from '@nestjs/common';
import { IncidentStatus, Role } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../common/auth.decorator.js';
import { IncidentsService } from './incidents.service.js';

const actor: AuthenticatedUser = {
  sub: 'administrator-id',
  email: 'admin@university.edu',
  role: Role.ADMINISTRATOR,
};

describe('IncidentsService assignment and status management', () => {
  it('rejects disallowed status transitions without writing records', async () => {
    const tx = {
      incident: { findUnique: vi.fn().mockResolvedValue({ status: IncidentStatus.NEW }), update: vi.fn() },
    };
    const prisma = {
      incident: { findUnique: vi.fn().mockResolvedValue({ id: 'incident-id', requesterId: 'reporter', assigneeId: null, teamId: null }) },
      $transaction: vi.fn((work: (transaction: typeof tx) => Promise<unknown>) => work(tx)),
    };
    const service = new IncidentsService(prisma as never);

    await expect(service.updateStatus('incident-id', actor, {
      status: IncidentStatus.CLOSED,
      resolution: 'Completed by administrator.',
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.incident.update).not.toHaveBeenCalled();
  });

  it('records previous and new status and marks breached SLA tracking atomically', async () => {
    const tx = {
      incident: {
        findUnique: vi.fn().mockResolvedValue({ status: IncidentStatus.IN_PROGRESS }),
        update: vi.fn().mockResolvedValue({ id: 'incident-id', status: IncidentStatus.RESOLVED }),
      },
      sLATracking: {
        findUnique: vi.fn().mockResolvedValue({
          responseDueAt: new Date(0),
          respondedAt: null,
          resolutionDueAt: new Date(0),
          breached: false,
        }),
        update: vi.fn().mockResolvedValue({}),
      },
      incidentActivity: { create: vi.fn().mockResolvedValue({}) },
      notification: { create: vi.fn().mockResolvedValue({}) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      incident: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'incident-id',
          number: 'INC-2026-00001',
          requesterId: 'reporter-id',
          assigneeId: null,
          teamId: null,
        }),
      },
      $transaction: vi.fn((work: (transaction: typeof tx) => Promise<unknown>) => work(tx)),
    };
    const service = new IncidentsService(prisma as never);

    await service.updateStatus('incident-id', actor, {
      status: IncidentStatus.RESOLVED,
      resolution: 'Network access restored.',
    });

    expect(tx.incidentActivity.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ details: expect.stringContaining('IN_PROGRESS to RESOLVED') }),
    }));
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        metadata: expect.objectContaining({ previousStatus: 'IN_PROGRESS', newStatus: 'RESOLVED' }),
      }),
    }));
    expect(tx.sLATracking.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ respondedAt: expect.any(Date), breached: true }),
    }));
  });

  it('ranks active eligible team technicians by open assigned workload', async () => {
    const prisma = {
      supportTeamMember: {
        findMany: vi.fn().mockResolvedValue([
          { user: { id: 'busy-tech', firstName: 'Alex', lastName: 'Busy' } },
          { user: { id: 'available-tech', firstName: 'Sam', lastName: 'Available' } },
        ]),
      },
      incident: {
        groupBy: vi.fn().mockResolvedValue([
          { assigneeId: 'busy-tech', _count: { _all: 5 } },
          { assigneeId: 'available-tech', _count: { _all: 1 } },
        ]),
      },
    };
    const service = new IncidentsService(prisma as never);

    const suggestions = await service.assignmentOptions('team-id');

    expect(suggestions[0]).toEqual(expect.objectContaining({ id: 'available-tech', openWorkload: 1 }));
    expect(prisma.supportTeamMember.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ teamId: 'team-id', isActive: true, team: { isActive: true } }),
    }));
  });

  it('validates team membership and audits a technician reassignment in one transaction', async () => {
    const tx = {
      incident: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'incident-id',
          number: 'INC-2026-00002',
          title: 'Network issue',
          requesterId: 'reporter-id',
          assigneeId: 'old-tech',
          teamId: 'team-id',
        }),
        update: vi.fn().mockResolvedValue({ id: 'incident-id', assigneeId: 'new-tech', teamId: 'team-id' }),
      },
      supportTeam: { findFirst: vi.fn().mockResolvedValue({ id: 'team-id' }) },
      supportTeamMember: { findFirst: vi.fn().mockResolvedValue({ id: 'membership-id' }) },
      incidentActivity: { create: vi.fn().mockResolvedValue({}) },
      notification: { create: vi.fn().mockResolvedValue({}) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: vi.fn((work: (transaction: typeof tx) => Promise<unknown>) => work(tx)),
    };
    const service = new IncidentsService(prisma as never);

    await service.assign('incident-id', actor, { teamId: 'team-id', assigneeId: 'new-tech' });

    expect(tx.supportTeamMember.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        teamId: 'team-id',
        userId: 'new-tech',
        isActive: true,
        user: { isActive: true, role: Role.TECHNICIAN },
      }),
    }));
    expect(tx.incidentActivity.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'REASSIGNED' }),
    }));
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        metadata: expect.objectContaining({ previousAssigneeId: 'old-tech', assigneeId: 'new-tech' }),
      }),
    }));
  });
});
