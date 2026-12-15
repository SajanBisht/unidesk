import { Role } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../common/auth.decorator.js';
import { AnalyticsController } from './analytics.controller.js';

describe('AnalyticsController', () => {
  it('limits technician metrics to incidents assigned to that technician', async () => {
    const prisma = {
      incident: {
        count: vi.fn().mockResolvedValue(0),
        groupBy: vi.fn().mockResolvedValue([]),
        findMany: vi.fn().mockResolvedValue([]),
      },
      asset: { count: vi.fn().mockResolvedValue(0) },
      user: { count: vi.fn().mockResolvedValue(0) },
      serviceRequest: { count: vi.fn() },
      sLATracking: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const controller = new AnalyticsController(prisma as never);
    const technician: AuthenticatedUser = {
      sub: 'technician-id',
      email: 'tech@university.edu',
      role: Role.TECHNICIAN,
    };

    await controller.overview(technician);

    expect(prisma.incident.count).toHaveBeenCalledWith({
      where: { assigneeId: technician.sub },
    });
    expect(prisma.incident.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: { assigneeId: technician.sub } }),
    );
    expect(prisma.serviceRequest.count).not.toHaveBeenCalled();
  });
});
