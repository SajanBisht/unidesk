import { describe, expect, it, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { AdminService } from './admin.service.js';

describe('AdminService analytics', () => {
  it('returns grouped database metrics for the requested UTC date range', async () => {
    const userPeriods = [{ period: new Date('2026-01-01T00:00:00Z'), count: 2 }];
    const incidentPeriods = [{ period: new Date('2026-01-01T00:00:00Z'), created: 4, resolved: 3 }];
    const priority = [{ priority: 'HIGH', averageMinutes: 120, count: 2 }];
    const resolutionPeriods = [{ period: new Date('2026-01-01T00:00:00Z'), averageMinutes: 120, count: 2 }];
    const sla = [{ total: 5, resolved: 4, resolvedWithin: 3, breached: 1, atRisk: 1 }];
    const prisma = { $queryRaw: vi.fn()
      .mockResolvedValueOnce(userPeriods)
      .mockResolvedValueOnce(incidentPeriods)
      .mockResolvedValueOnce(priority)
      .mockResolvedValueOnce(resolutionPeriods)
      .mockResolvedValueOnce(sla) };
    const service = new AdminService(prisma as never);

    const result = await service.analytics({
      startDate: '2026-01-01',
      endDate: '2026-01-07',
      grouping: 'day',
    });

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(5);
    expect(result).toMatchObject({
      startDate: '2026-01-01',
      endDate: '2026-01-07',
      incidentTrend: [{ created: 4, resolved: 3 }],
      sla: { total: 5, resolvedWithin: 3, breached: 1, atRisk: 1, compliance: 75 },
      resolution: { averageMinutes: 120 },
    });
  });

  it('rejects reversed date ranges before querying the database', async () => {
    const prisma = { $queryRaw: vi.fn() };
    const service = new AdminService(prisma as never);

    await expect(service.analytics({ startDate: '2026-01-08', endDate: '2026-01-07' }))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });
});
