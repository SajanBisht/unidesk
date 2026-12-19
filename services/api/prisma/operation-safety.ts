import { Role } from '@prisma/client';

const TARGET_FORMAT = /^(?:\[[^\]]+\]|[^:/\s]+):\d+\/[^/\s]+$/;

export function databaseTarget(databaseUrl: string) {
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL.');
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new Error('DATABASE_URL must use the PostgreSQL protocol.');
  }
  const databaseName = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
  if (!url.hostname || !databaseName || databaseName.includes('/')) {
    throw new Error('DATABASE_URL must include a PostgreSQL host and database name.');
  }
  return `${url.hostname.toLowerCase()}:${url.port || '5432'}/${databaseName}`;
}

export function redactOperationError(error: unknown, secretValues: Array<string | undefined>) {
  let message =
    error instanceof Error ? error.message : 'Unexpected operation failure.';
  for (const secret of secretValues) {
    if (secret) message = message.replaceAll(secret, '[redacted]');
  }
  return message
    .replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, '[redacted PostgreSQL URL]')
    .replace(
      /\b(passwordHash|password|tokenHash)\b(\s*[:=]\s*)["']?[^,\s}"']+/gi,
      '$1$2[redacted]',
    );
}

export function assertDatabaseTarget(
  databaseUrl: string,
  expectedTarget: string | undefined,
  operation: 'demo seeding' | 'Super Admin bootstrap',
) {
  const expectedParts = expectedTarget?.match(
    /^(?<host>\[[^\]]+\]|[^:/\s]+):(?<port>\d+)\/(?<database>[^/\s]+)$/,
  );
  const expectedPort = Number(expectedParts?.groups?.port);
  if (
    !expectedTarget ||
    !TARGET_FORMAT.test(expectedTarget) ||
    !Number.isInteger(expectedPort) ||
    expectedPort < 1 ||
    expectedPort > 65_535 ||
    !expectedParts?.groups
  ) {
    throw new Error(
      `Set the explicit database target for ${operation} as host:port/database. See services/api/.env.example.`,
    );
  }
  const actualTarget = databaseTarget(databaseUrl);
  const normalizedExpected =
    `${expectedParts.groups.host.toLowerCase()}:${expectedPort}/${expectedParts.groups.database}`;
  if (actualTarget !== normalizedExpected) {
    throw new Error(
      `Refusing ${operation}: DATABASE_URL does not match the explicitly confirmed target ${expectedTarget}.`,
    );
  }
}

export function validateDemoSeedConfiguration(env: NodeJS.ProcessEnv) {
  if (env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed demo data in production.');
  }
  if (env.UNIDESK_ALLOW_DEMO_SEEDING !== 'YES') {
    throw new Error('Set UNIDESK_ALLOW_DEMO_SEEDING=YES to explicitly enable development demo seeding.');
  }
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required for demo seeding.');
  assertDatabaseTarget(
    databaseUrl,
    env.UNIDESK_DEMO_DATABASE_TARGET,
    'demo seeding',
  );
  const demoPassword = env.DEMO_PASSWORD;
  if (
    !demoPassword ||
    demoPassword.length < 12 ||
    demoPassword.length > 128 ||
    !/[a-z]/.test(demoPassword) ||
    !/[A-Z]/.test(demoPassword) ||
    !/\d/.test(demoPassword) ||
    !/[^A-Za-z0-9]/.test(demoPassword)
  ) {
    throw new Error(
      'DEMO_PASSWORD must be 12–128 characters and include lowercase, uppercase, numeric, and symbol characters.',
    );
  }
  return { databaseUrl, demoPassword };
}

export function validateBootstrapConfiguration(env: NodeJS.ProcessEnv) {
  if (env.NODE_ENV === 'production') {
    throw new Error('Refusing initial Super Admin bootstrap in production.');
  }
  if (env.UNIDESK_ALLOW_ADMIN_BOOTSTRAP !== 'YES') {
    throw new Error('Set UNIDESK_ALLOW_ADMIN_BOOTSTRAP=YES to explicitly enable initial Super Admin bootstrap.');
  }
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required for Super Admin bootstrap.');
  assertDatabaseTarget(
    databaseUrl,
    env.UNIDESK_ADMIN_BOOTSTRAP_DATABASE_TARGET,
    'Super Admin bootstrap',
  );
  return databaseUrl;
}

export function isStrongInitialPassword(password: string) {
  return (
    password.length >= 12 &&
    password.length <= 128 &&
    /[a-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /\d/.test(password) &&
    /[^A-Za-z0-9]/.test(password)
  );
}

export async function requireExistingSuperAdmin(
  findFirst: (args: {
    where: { role: Role };
    select: { id: true };
  }) => Promise<{ id: string } | null>,
) {
  const superAdmin = await findFirst({
    where: { role: Role.SUPER_ADMIN },
    select: { id: true },
  });
  if (!superAdmin) {
    throw new Error(
      'No Super Admin exists. Run npm run admin:bootstrap first, then rerun the demo seed.',
    );
  }
  return superAdmin;
}
