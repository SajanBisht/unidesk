import { BadRequestException } from '@nestjs/common';
import { AssignmentState, IncidentStatus, Role } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../common/auth.decorator.js';
import { IncidentsService } from './incidents.service.js';

const admin: AuthenticatedUser = {
  sub: 'administrator-id',
  email: 'admin@university.edu',
  role: Role.ADMINISTRATOR,
};

const technician: AuthenticatedUser = {
  sub: 'technician-id',
  email: 'tech@university.edu',
  role: Role.TECHNICIAN,
};

const student: AuthenticatedUser = {
  sub: 'student-id',
  email: 'student@university.edu',
  role: Role.STUDENT,
};

describe('IncidentsService assignment and status management', () => {
  it.each([undefined, null, []])('returns an empty history for legacy or history-free incidents (%s)', async (history) => {
    const prisma = {
      incident: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'incident-id',
          requesterId: student.sub,
          assigneeId: null,
          teamId: null,
          assignmentHistory: history,
          comments: [],
          activities: [],
        }),
      },
      user: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const service = new IncidentsService(prisma as never);

    const detail = await service.findOne('incident-id', student);

    expect(detail.assignmentHistory).toEqual([]);
    expect(detail.comments).toEqual([]);
    expect(detail.activities).toEqual([]);
  });

  it('rejects disallowed status transitions without writing records', async () => {
    const tx = {
      incident: {
        findUnique: vi.fn().mockResolvedValue({
          status: IncidentStatus.NEW,
          assignmentHistory: [],
        }),
        updateMany: vi.fn(),
      },
    };
    const prisma = {
      $transaction: vi.fn((work: (transaction: typeof tx) => Promise<unknown>) => work(tx)),
    };
    const service = new IncidentsService(prisma as never);

    await expect(service.updateStatus('incident-id', admin, {
      status: IncidentStatus.CLOSED,
      resolution: 'Completed by administrator.',
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.incident.updateMany).not.toHaveBeenCalled();
  });

  it('records status changes and updates SLA tracking in one transaction', async () => {
    const current = {
      id: 'incident-id',
      number: 'INC-2026-00001',
      requesterId: 'reporter-id',
      status: IncidentStatus.IN_PROGRESS,
      assignmentHistory: [],
    };
    const tx = {
      incident: {
        findUnique: vi.fn().mockResolvedValueOnce(current).mockResolvedValueOnce({
          ...current,
          status: IncidentStatus.RESOLVED,
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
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
      user: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const prisma = {
      $transaction: vi.fn((work: (transaction: typeof tx) => Promise<unknown>) => work(tx)),
    };
    const service = new IncidentsService(prisma as never);

    await service.updateStatus('incident-id', admin, {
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

  it('shows every active team membership and disables ineligible accounts', async () => {
    const prisma = {
      supportTeam: {
        findUnique: vi.fn().mockResolvedValue({
          isActive: true,
          members: [
            { user: { id: 'busy-tech', firstName: 'Alex', lastName: 'Busy', role: Role.TECHNICIAN, isActive: true, department: null } },
            { user: { id: 'available-tech', firstName: 'Sam', lastName: 'Available', role: Role.TECHNICIAN, isActive: true, department: null } },
            { user: { id: 'inactive-tech', firstName: 'Taylor', lastName: 'Inactive', role: Role.TECHNICIAN, isActive: false, department: null } },
          ],
        }),
      },
      incident: {
        groupBy: vi.fn().mockResolvedValue([
          { assigneeId: 'busy-tech', _count: { _all: 5 } },
          { assigneeId: 'available-tech', _count: { _all: 1 } },
        ]),
      },
    };
    const service = new IncidentsService(prisma as never);

    const suggestions = await service.assignmentOptions('team-id', 'incident-department-id');

    expect(suggestions[0]).toEqual(expect.objectContaining({
      id: 'available-tech',
      openWorkload: 1,
      isAssignable: true,
    }));
    expect(suggestions).toHaveLength(3);
    expect(suggestions.find(({ id }) => id === 'inactive-tech')).toEqual(expect.objectContaining({
      isAssignable: false,
      unavailableReason: 'Account is inactive',
    }));
    expect(prisma.supportTeam.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'team-id' },
      select: expect.objectContaining({
        isActive: true,
        members: expect.objectContaining({
          where: { isActive: true },
        }),
      }),
    }));
    expect(prisma.incident.groupBy).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ assigneeId: { in: ['busy-tech', 'available-tech'] } }),
    }));
  });

  it('validates team membership and records reassignment atomically', async () => {
    const tx = {
      incident: {
        findUnique: vi.fn()
          .mockResolvedValueOnce({
            id: 'incident-id',
            number: 'INC-2026-00002',
            title: 'Network issue',
            status: IncidentStatus.ACCEPTED,
            requesterId: 'reporter-id',
            assigneeId: 'old-tech',
            teamId: 'team-id',
          })
          .mockResolvedValueOnce({ id: 'incident-id', assigneeId: 'new-tech', teamId: 'team-id' }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      supportTeam: {
        findFirst: vi.fn().mockResolvedValue({ id: 'team-id' }),
        findUnique: vi.fn().mockResolvedValue({ name: 'Network Support' }),
      },
      supportTeamMember: { findFirst: vi.fn().mockResolvedValue({ id: 'membership-id' }) },
      user: { findUnique: vi.fn().mockResolvedValue({ firstName: 'New', lastName: 'Technician' }) },
      incidentAssignmentHistory: { create: vi.fn().mockResolvedValue({}) },
      incidentActivity: { create: vi.fn().mockResolvedValue({}) },
      notification: { create: vi.fn().mockResolvedValue({}) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: vi.fn((work: (transaction: typeof tx) => Promise<unknown>) => work(tx)),
    };
    const service = new IncidentsService(prisma as never);

    await service.assign('incident-id', admin, { teamId: 'team-id', assigneeId: 'new-tech' });

    expect(tx.supportTeamMember.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        teamId: 'team-id',
        userId: 'new-tech',
        isActive: true,
        user: { isActive: true, role: { in: [Role.TECHNICIAN, Role.FACULTY] } },
      }),
    }));
    expect(tx.incidentAssignmentHistory.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ state: AssignmentState.REASSIGNED, actorId: admin.sub }),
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

  it('accepts a current assignment and advances a new incident to accepted', async () => {
    const tx = {
      incident: {
        findUnique: vi.fn().mockResolvedValueOnce({
          id: 'incident-id',
          number: 'INC-2026-00003',
          status: IncidentStatus.NEW,
          requesterId: 'reporter-id',
          assigneeId: technician.sub,
          assignmentHistory: [{ id: 'assignment-id', state: AssignmentState.ASSIGNED, assigneeId: technician.sub }],
        }).mockResolvedValueOnce({ id: 'incident-id', status: IncidentStatus.ACCEPTED }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      incidentAssignmentHistory: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      incidentActivity: { create: vi.fn().mockResolvedValue({}) },
      notification: { create: vi.fn().mockResolvedValue({}) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
      sLATracking: {
        findUnique: vi.fn().mockResolvedValue({
          responseDueAt: new Date(0),
          respondedAt: null,
          breached: false,
        }),
        update: vi.fn().mockResolvedValue({}),
      },
    };
    const prisma = {
      $transaction: vi.fn((work: (transaction: typeof tx) => Promise<unknown>) => work(tx)),
    };
    const service = new IncidentsService(prisma as never);

    await service.respondToAssignment('incident-id', technician, true);

    expect(tx.incidentAssignmentHistory.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'assignment-id', state: { in: [AssignmentState.ASSIGNED, AssignmentState.REASSIGNED] } },
      data: expect.objectContaining({ state: AssignmentState.ACCEPTED, respondedAt: expect.any(Date) }),
    }));
    expect(tx.incident.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'incident-id', assigneeId: technician.sub }),
      data: { status: IncidentStatus.ACCEPTED },
    }));
    expect(tx.incidentActivity.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'ASSIGNMENT_ACCEPTED', actorId: technician.sub }),
    }));
    expect(tx.incidentActivity.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        action: 'STATUS_ACCEPTED',
        details: expect.stringContaining('NEW to ACCEPTED'),
      }),
    }));
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        action: 'INCIDENT_STATUS_ACCEPTED',
        metadata: expect.objectContaining({ previousStatus: IncidentStatus.NEW, newStatus: IncidentStatus.ACCEPTED }),
      }),
    }));
    expect(tx.sLATracking.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ respondedAt: expect.any(Date), breached: true }),
    }));
  });

  it('requires a rejection reason and clears rejected assignee without cancelling the incident', async () => {
    const tx = {
      incident: {
        findUnique: vi.fn().mockResolvedValueOnce({
          id: 'incident-id',
          number: 'INC-2026-00004',
          status: IncidentStatus.ACCEPTED,
          requesterId: 'reporter-id',
          assigneeId: technician.sub,
          assignmentHistory: [{ id: 'assignment-id', state: AssignmentState.ASSIGNED, assigneeId: technician.sub }],
        }).mockResolvedValueOnce({ id: 'incident-id', status: IncidentStatus.ACCEPTED, assigneeId: null }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      incidentAssignmentHistory: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      incidentActivity: { create: vi.fn().mockResolvedValue({}) },
      notification: { create: vi.fn().mockResolvedValue({}), createMany: vi.fn().mockResolvedValue({ count: 1 }) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
      user: { findMany: vi.fn().mockResolvedValue([{ id: admin.sub }]) },
    };
    const prisma = {
      $transaction: vi.fn((work: (transaction: typeof tx) => Promise<unknown>) => work(tx)),
    };
    const service = new IncidentsService(prisma as never);

    await expect(service.respondToAssignment('incident-id', technician, false, 'Outside my support scope.'))
      .resolves.toEqual(expect.objectContaining({ status: IncidentStatus.ACCEPTED, assigneeId: null }));
    expect(tx.incidentAssignmentHistory.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        state: AssignmentState.REJECTED,
        rejectionReason: 'Outside my support scope.',
      }),
    }));
    expect(tx.incident.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'incident-id', assigneeId: technician.sub }),
      data: { assigneeId: null },
    }));
    expect(tx.incidentActivity.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'ASSIGNMENT_REJECTED' }),
    }));
    expect(tx.user.findMany).toHaveBeenCalled();
  });

  it('does not open a transaction when assignment rejection has no reason', async () => {
    const prisma = { $transaction: vi.fn() };
    const service = new IncidentsService(prisma as never);

    await expect(service.respondToAssignment('incident-id', technician, false, '   '))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects assignment responses from requesters before querying the database', async () => {
    const prisma = { $transaction: vi.fn() };
    const service = new IncidentsService(prisma as never);

    await expect(service.respondToAssignment('incident-id', student, true))
      .rejects.toThrow('Only assigned technical staff can respond to an assignment');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('refuses reassignment after work has started', async () => {
    const tx = {
      incident: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'incident-id',
          status: IncidentStatus.IN_PROGRESS,
          requesterId: 'reporter-id',
          assigneeId: 'technician-id',
          teamId: 'team-id',
        }),
      },
    };
    const prisma = {
      $transaction: vi.fn((work: (transaction: typeof tx) => Promise<unknown>) => work(tx)),
    };
    const service = new IncidentsService(prisma as never);

    await expect(service.assign('incident-id', admin, { assigneeId: 'other-tech' }))
      .rejects.toThrow('Assignments cannot be changed after work has started');
  });

  it('does not expose another technician’s assigned work through list or detail APIs', async () => {
    const assignedToOther = {
      id: 'incident-id',
      requesterId: 'student-id',
      assigneeId: 'other-technician-id',
      teamId: 'team-id',
    };
    const prisma = {
      incident: {
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
        findUnique: vi.fn().mockResolvedValue(assignedToOther),
      },
      supportTeamMember: { findFirst: vi.fn() },
      $transaction: vi.fn(async (queries: Promise<unknown>[]) => Promise.all(queries)),
    };
    const service = new IncidentsService(prisma as never);

    await service.findAll(technician, {} as never);
    const query = prisma.incident.findMany.mock.calls[0]?.[0] as {
      where: { AND: Array<{ OR: Array<Record<string, unknown>> }> };
    };
    expect(query.where.AND[0]?.OR).toEqual([
      { assigneeId: technician.sub },
      { assigneeId: null, team: { members: { some: { userId: technician.sub, isActive: true } } } },
    ]);

    await expect(service.findOne('incident-id', technician))
      .rejects.toThrow('You cannot access another technician’s assigned incident');
    expect(prisma.supportTeamMember.findFirst).not.toHaveBeenCalled();
  });
});
