import { Test } from '@nestjs/testing';
import { Role } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../common/auth.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateIncidentDto } from './dto/create-incident.dto.js';
import { IncidentsService } from './incidents.service.js';

describe('IncidentsService incident number generation', () => {
  const createdNumbers: string[] = [];
  let lockQueue = Promise.resolve();

  const tx = {
    $executeRaw: vi.fn(),
    user: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
    incidentCategory: {
      findUnique: vi.fn(),
    },
    supportTeam: {
      findUnique: vi.fn(),
    },
    supportTeamMember: {
      findFirst: vi.fn(),
    },
    sLAPolicy: {
      findFirst: vi.fn(),
    },
    incident: {
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
    notification: {
      create: vi.fn(),
      createMany: vi.fn(),
    },
  };
  let transactionOptions: { maxWait: number; timeout: number } | undefined;
  let transactionActive = false;

  const prisma = {
    notification: { create: vi.fn() },
    async $transaction<T>(
      callback: (transaction: typeof tx) => Promise<T>,
      options?: { maxWait: number; timeout: number },
    ) {
      transactionOptions = options;
      const initialCount = createdNumbers.length;
      transactionActive = true;
      let releaseLock = () => {};
      const executeRaw = vi.fn();
      executeRaw.mockImplementation(async (strings: TemplateStringsArray, ...values: number[]) => {
          const previousLock = lockQueue;
          lockQueue = new Promise<void>((resolve) => {
            releaseLock = resolve;
          });
          await previousLock;
          return tx.$executeRaw(strings, ...values);
      });
      const transaction = { ...tx, $executeRaw: executeRaw };
      try {
        return await callback(transaction);
      } catch (error) {
        createdNumbers.splice(initialCount);
        throw error;
      } finally {
        transactionActive = false;
        releaseLock();
      }
    },
  };

  let service: IncidentsService;
  const actor: AuthenticatedUser = {
    sub: 'student-id',
    email: 'student@university.edu',
    role: Role.STUDENT,
  };
  const input = Object.assign(new CreateIncidentDto(), {
    title: 'Cannot connect to campus Wi-Fi',
    description: 'The campus network connection fails in the library building.',
    categoryId: 'category-id',
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    createdNumbers.length = 0;
    lockQueue = Promise.resolve();
    tx.user.findUnique.mockResolvedValue({
      id: actor.sub,
      role: Role.STUDENT,
      departmentId: 'department-id',
      institutionalId: 'STU000001',
      firstName: 'Test',
      lastName: 'Student',
    });
    tx.incidentCategory.findUnique.mockResolvedValue({
      id: 'category-id',
      defaultTeamId: null,
    });
    tx.sLAPolicy.findFirst.mockResolvedValue(null);
    tx.user.findMany.mockResolvedValue([]);
    prisma.notification.create.mockImplementation(async () => {
      if (transactionActive) throw new Error('Notification must run after transaction commit');
      return {};
    });
    tx.$executeRaw.mockImplementation(
      async (strings: TemplateStringsArray, lockKey: number, lockYear: number) => {
        expect(strings.join('?')).toContain(
          'pg_advisory_xact_lock(?::integer, ?::integer)',
        );
        expect(lockKey).toBe(741902);
        expect(Number.isInteger(lockYear)).toBe(true);
        await new Promise((resolve) => setTimeout(resolve, 10));
        return 0;
      },
    );
    tx.incident.findFirst.mockImplementation(async ({ where }: { where: { number: { startsWith: string } } }) => {
      const matching = createdNumbers
        .filter((number) => number.startsWith(where.number.startsWith))
        .sort()
        .at(-1);
      return matching ? { number: matching } : null;
    });
    tx.incident.create.mockImplementation(async ({ data }: { data: { number: string } }) => {
      createdNumbers.push(data.number);
      return { id: `incident-${createdNumbers.length}`, ...data };
    });
    tx.auditLog.create.mockResolvedValue({});

    const moduleRef = await Test.createTestingModule({
      providers: [IncidentsService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = moduleRef.get(IncidentsService);
  });

  it('uses the valid two-integer advisory-lock signature', async () => {
    await service.create(actor, input);

    expect(tx.$executeRaw).toHaveBeenCalledOnce();
    expect(tx.incident.create).toHaveBeenCalledOnce();
    expect(tx.notification.create).toHaveBeenCalledOnce();
    expect(transactionOptions).toEqual({ maxWait: 5_000, timeout: 15_000 });
  });

  it('serializes concurrent creations so they receive distinct sequential numbers', async () => {
    const [first, second] = await Promise.all([
      service.create(actor, input),
      service.create(actor, input),
    ]);

    expect([first.number, second.number].sort()).toEqual([
      `INC-${new Date().getUTCFullYear()}-00001`,
      `INC-${new Date().getUTCFullYear()}-00002`,
    ]);
    expect(new Set(createdNumbers).size).toBe(2);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
  });

  it('creates SLA tracking and activity atomically with the incident', async () => {
    tx.sLAPolicy.findFirst.mockResolvedValue({
      id: 'policy-id',
      responseMinutes: 30,
      resolutionMinutes: 240,
    });

    await service.create(actor, input);

    const createArgs = tx.incident.create.mock.calls[0]?.[0];
    expect(createArgs.data.activities.create).toEqual(
      expect.objectContaining({ action: 'CREATED', actorId: actor.sub }),
    );
    expect(createArgs.data.sla.create).toEqual(
      expect.objectContaining({
        policy: { connect: { id: 'policy-id' } },
        responseDueAt: expect.any(Date),
        resolutionDueAt: expect.any(Date),
      }),
    );
  });

  it('does not automatically assign a technician when a category has a default team', async () => {
    tx.incidentCategory.findUnique.mockResolvedValue({
      id: 'category-id',
      defaultTeamId: 'team-id',
    });
    tx.supportTeam.findUnique.mockResolvedValue({ id: 'team-id', isActive: true });
    await service.create(actor, input);

    expect(tx.incident.create.mock.calls[0]?.[0].data).toEqual(
      expect.objectContaining({ teamId: 'team-id', assigneeId: null }),
    );
    expect(prisma.notification.create).not.toHaveBeenCalled();
    expect(tx.notification.create).toHaveBeenCalledOnce();
  });

  it('rolls back incident insertion when a transactional audit write fails', async () => {
    tx.auditLog.create.mockRejectedValue(new Error('audit write failed'));

    await expect(service.create(actor, input)).rejects.toThrow('audit write failed');

    expect(createdNumbers).toHaveLength(0);
    expect(prisma.notification.create).not.toHaveBeenCalled();
  });
});
