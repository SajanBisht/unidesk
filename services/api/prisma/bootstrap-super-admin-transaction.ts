import { Role } from '@prisma/client';

const EMAIL = process.env.SUPER_ADMIN_EMAIL;
const INSTITUTIONAL_ID = process.env.SUPER_ADMIN_INSTITUTIONAL_ID;
const FIRST_NAME = process.env.SUPER_ADMIN_FIRST_NAME;
const LAST_NAME = process.env.SUPER_ADMIN_LAST_NAME;
const BOOTSTRAP_LOCK = 2096134201;

type UserLookup = { id: string } | { email: string | null; institutionalId: string | null } | null;

export interface BootstrapTransaction {
  $executeRaw(query: TemplateStringsArray, ...values: number[]): Promise<number>;
  user: {
    findFirst(args: {
      where:
        | { role: Role }
        | { OR: Array<{ email: string } | { institutionalId: string }> };
      select: { id?: true; email?: true; institutionalId?: true };
    }): Promise<UserLookup>;
    create(args: {
      data: {
        email: string;
        institutionalId: string;
        firstName: string;
        lastName: string;
        role: Role;
        passwordHash: string;
        mustChangePassword: true;
      };
      select: { id: true };
    }): Promise<{ id: string }>;
  };
  auditLog: {
    create(args: {
      data: {
        actorId: null;
        action: string;
        entityType: string;
        entityId: string;
        metadata: { role: Role; source: string };
      };
    }): Promise<unknown>;
  };
}

export interface BootstrapDatabase {
  $transaction<T>(callback: (tx: BootstrapTransaction) => Promise<T>): Promise<T>;
}

export function createInitialSuperAdmin(database: BootstrapDatabase, passwordHash: string) {
  if (!EMAIL || !INSTITUTIONAL_ID || !FIRST_NAME || !LAST_NAME) {
    throw new Error(
      'Missing Super Admin identity configuration. Check SUPER_ADMIN_EMAIL, SUPER_ADMIN_INSTITUTIONAL_ID, SUPER_ADMIN_FIRST_NAME, and SUPER_ADMIN_LAST_NAME.',
    );
  }
  return database.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${BOOTSTRAP_LOCK}::integer, 1::integer)`;

    const existingSuperAdmin = await tx.user.findFirst({
      where: { role: Role.SUPER_ADMIN },
      select: { id: true },
    });
    if (existingSuperAdmin && 'id' in existingSuperAdmin) {
      throw new Error('A Super Admin already exists. Bootstrap is one-time and cannot be rerun.');
    }

    const conflictingUser = await tx.user.findFirst({
      where: {
        OR: [
          { email: EMAIL.toLowerCase() },
          { institutionalId: INSTITUTIONAL_ID },
        ],
      },
      select: { email: true, institutionalId: true },
    });
    if (conflictingUser && 'email' in conflictingUser) {
      const conflict =
        conflictingUser.email === EMAIL.toLowerCase()
          ? 'email'
          : 'institutional ID';
      throw new Error(
        `An account already uses the specified ${conflict}. No account was changed.`,
      );
    }

    const user = await tx.user.create({
      data: {
        email: EMAIL.toLowerCase(),
        institutionalId: INSTITUTIONAL_ID,
        firstName: FIRST_NAME,
        lastName: LAST_NAME,
        role: Role.SUPER_ADMIN,
        passwordHash,
        mustChangePassword: true,
      },
      select: { id: true },
    });
    await tx.auditLog.create({
      data: {
        actorId: null,
        action: 'SUPER_ADMIN_BOOTSTRAPPED',
        entityType: 'User',
        entityId: user.id,
        metadata: { role: Role.SUPER_ADMIN, source: 'one-time-cli-bootstrap' },
      },
    });
  });
}
