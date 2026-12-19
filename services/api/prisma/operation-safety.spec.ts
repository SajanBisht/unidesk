import { Role } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import {
  requireExistingSuperAdmin,
  redactOperationError,
  isStrongInitialPassword,
  validateBootstrapConfiguration,
  validateDemoSeedConfiguration,
} from './operation-safety.js';
import {
  assertExistingDemoUserMatches,
  categoryData,
  demoUsers,
  departmentData,
  saveDemoUser,
  seedDemoData,
  teamNames,
  technicianTeamAssignments,
  validateSeedFixtures,
} from './seed.js';

const databaseUrl = 'postgresql://seed-user:unused@localhost:5432/unidesk_dev';
const validSeedEnvironment: NodeJS.ProcessEnv = {
  NODE_ENV: 'development',
  DATABASE_URL: databaseUrl,
  UNIDESK_ALLOW_DEMO_SEEDING: 'YES',
  UNIDESK_DEMO_DATABASE_TARGET: 'localhost:5432/unidesk_dev',
  DEMO_PASSWORD: 'LocalDemo_Only_2026!',
};

describe('development operation safety', () => {
  it('requires explicit development seed permission, a matching database target, and a strong demo password', () => {
    expect(validateDemoSeedConfiguration(validSeedEnvironment)).toEqual({
      databaseUrl,
      demoPassword: 'LocalDemo_Only_2026!',
    });

    expect(() =>
      validateDemoSeedConfiguration({ ...validSeedEnvironment, UNIDESK_ALLOW_DEMO_SEEDING: undefined }),
    ).toThrow('UNIDESK_ALLOW_DEMO_SEEDING=YES');
    expect(() =>
      validateDemoSeedConfiguration({ ...validSeedEnvironment, NODE_ENV: 'production' }),
    ).toThrow('Refusing to seed demo data in production');
    expect(() =>
      validateDemoSeedConfiguration({
        ...validSeedEnvironment,
        UNIDESK_DEMO_DATABASE_TARGET: 'prod.example:5432/unidesk',
      }),
    ).toThrow('does not match');
    expect(() =>
      validateDemoSeedConfiguration({ ...validSeedEnvironment, DEMO_PASSWORD: 'weak' }),
    ).toThrow('DEMO_PASSWORD must be');
    expect(() =>
      validateDemoSeedConfiguration({ ...validSeedEnvironment, DEMO_PASSWORD: undefined }),
    ).toThrow('DEMO_PASSWORD must be');
    expect(() =>
      validateDemoSeedConfiguration({ ...validSeedEnvironment, DATABASE_URL: undefined }),
    ).toThrow('DATABASE_URL is required');
  });

  it('requires an explicitly confirmed target before Super Admin bootstrap', () => {
    expect(
      validateBootstrapConfiguration({
        DATABASE_URL: databaseUrl,
        UNIDESK_ALLOW_ADMIN_BOOTSTRAP: 'YES',
        UNIDESK_ADMIN_BOOTSTRAP_DATABASE_TARGET: 'localhost:5432/unidesk_dev',
      }),
    ).toBe(databaseUrl);
    expect(() =>
      validateBootstrapConfiguration({
        DATABASE_URL: databaseUrl,
        NODE_ENV: 'production',
        UNIDESK_ALLOW_ADMIN_BOOTSTRAP: 'YES',
        UNIDESK_ADMIN_BOOTSTRAP_DATABASE_TARGET: 'localhost:5432/unidesk_dev',
      }),
    ).toThrow('Refusing initial Super Admin bootstrap in production');
    expect(() =>
      validateBootstrapConfiguration({
        DATABASE_URL: databaseUrl,
        UNIDESK_ALLOW_ADMIN_BOOTSTRAP: 'YES',
      }),
    ).toThrow('Set the explicit database target');
  });

  it('accepts only strong initial Super Admin passwords', () => {
    expect(isStrongInitialPassword('Secure_Local_Admin_2026!')).toBe(true);
    expect(isStrongInitialPassword('short')).toBe(false);
    expect(isStrongInitialPassword('A'.repeat(129) + 'b1!')).toBe(false);
    expect(isStrongInitialPassword('NoNumbers_or_Symbols')).toBe(false);
  });

  it('redacts database URLs and supplied secrets from command-line errors', () => {
    const message = redactOperationError(
      new Error(`Failed to connect to ${databaseUrl}; passwordHash: argon-hash`),
      [databaseUrl, 'argon-hash'],
    );
    expect(message).not.toContain(databaseUrl);
    expect(message).not.toContain('argon-hash');
    expect(message).toContain('[redacted]');
  });

  it('requires the bootstrapped Super Admin and never attempts to create one', async () => {
    const findFirst = vi.fn().mockResolvedValue(null);
    await expect(requireExistingSuperAdmin(findFirst)).rejects.toThrow(
      'Run npm run admin:bootstrap first',
    );
    expect(findFirst).toHaveBeenCalledWith({
      where: { role: Role.SUPER_ADMIN },
      select: { id: true },
    });

    findFirst.mockResolvedValue({ id: 'existing-super-admin' });
    await expect(requireExistingSuperAdmin(findFirst)).resolves.toEqual({
      id: 'existing-super-admin',
    });
  });

  it('stops the seed before its first write when the bootstrapped account is missing', async () => {
    const user = { findFirst: vi.fn().mockResolvedValue(null) };
    const department = { upsert: vi.fn() };
    await expect(
      seedDemoData({ user, department } as never, 'password-hash'),
    ).rejects.toThrow('Run npm run admin:bootstrap first');
    expect(user.findFirst).toHaveBeenCalledOnce();
    expect(department.upsert).not.toHaveBeenCalled();
  });

  it('keeps demo fixtures limited to schema-valid roles and existing relation keys', () => {
    expect(() => validateSeedFixtures()).not.toThrow();
    expect(demoUsers.map(({ role }) => role)).not.toContain(Role.SUPER_ADMIN);
    expect(demoUsers.some(({ email }) => email === 'superadmin@unidesk.edu')).toBe(false);
    expect(new Set(demoUsers.map(({ email }) => email)).size).toBe(demoUsers.length);
    expect(new Set(demoUsers.map(({ institutionalId }) => institutionalId)).size).toBe(demoUsers.length);
    expect(categoryData.every(({ team }) => (teamNames as readonly string[]).includes(team))).toBe(true);
    expect(technicianTeamAssignments.every(({ email }) =>
      demoUsers.some((user) => user.email === email && user.role === Role.TECHNICIAN),
    )).toBe(true);
    expect(departmentData.length).toBeGreaterThan(0);
  });

  it('refuses to mutate an existing account that is not an exact demo fixture', () => {
    const fixture = demoUsers[0];
    expect(fixture).toBeDefined();
    if (!fixture) return;
    expect(() =>
      assertExistingDemoUserMatches(
        {
          institutionalId: fixture.institutionalId,
          role: Role.SUPER_ADMIN,
          firstName: fixture.firstName,
          lastName: fixture.lastName,
          departmentId: 'department-id',
        },
        fixture,
        'department-id',
      ),
    ).toThrow('conflicts with an existing non-demo account');
  });

  it('does not create or update an existing Super Admin during demo-user seeding', async () => {
    const fixture = demoUsers[0];
    expect(fixture).toBeDefined();
    if (!fixture) return;
    const user = {
      findUnique: vi.fn().mockResolvedValue({
        id: 'existing-super-admin',
        institutionalId: fixture.institutionalId,
        role: Role.SUPER_ADMIN,
        firstName: fixture.firstName,
        lastName: fixture.lastName,
        departmentId: 'department-id',
      }),
      update: vi.fn(),
      create: vi.fn(),
    };

    await expect(
      saveDemoUser({ user } as never, fixture, { id: 'department-id' }, 'password-hash'),
    ).rejects.toThrow('conflicts with an existing non-demo account');

    expect(user.update).not.toHaveBeenCalled();
    expect(user.create).not.toHaveBeenCalled();
  });

  it('leaves an exact existing demo account untouched on rerun', async () => {
    const fixture = demoUsers[0];
    expect(fixture).toBeDefined();
    if (!fixture) return;
    const user = {
      findUnique: vi.fn().mockResolvedValue({
        id: 'existing-demo-user',
        institutionalId: fixture.institutionalId,
        role: fixture.role,
        firstName: fixture.firstName,
        lastName: fixture.lastName,
        departmentId: 'department-id',
      }),
      update: vi.fn(),
      create: vi.fn(),
    };

    await expect(
      saveDemoUser({ user } as never, fixture, { id: 'department-id' }, 'password-hash'),
    ).resolves.toEqual({
      id: 'existing-demo-user',
      institutionalId: fixture.institutionalId,
      role: fixture.role,
      departmentId: 'department-id',
    });

    expect(user.update).not.toHaveBeenCalled();
    expect(user.create).not.toHaveBeenCalled();
  });
});
