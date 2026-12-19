import { Role } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createInitialSuperAdmin,
  type BootstrapDatabase,
  type BootstrapTransaction,
} from './bootstrap-super-admin-transaction.js';

describe('createInitialSuperAdmin', () => {
  const transaction = {
    $executeRaw: vi.fn<BootstrapTransaction['$executeRaw']>(),
    user: {
      findFirst: vi.fn<BootstrapTransaction['user']['findFirst']>(),
      create: vi.fn<BootstrapTransaction['user']['create']>(),
    },
    auditLog: {
      create: vi.fn<BootstrapTransaction['auditLog']['create']>(),
    },
  } satisfies BootstrapTransaction;
  let transactionCount = 0;
  const database: BootstrapDatabase = {
    async $transaction<T>(callback: (tx: BootstrapTransaction) => Promise<T>) {
      transactionCount += 1;
      return callback(transaction);
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    transactionCount = 0;
    transaction.$executeRaw.mockResolvedValue(0);
    transaction.user.findFirst.mockResolvedValue(null);
    transaction.user.create.mockResolvedValue({ id: 'created-user' });
    transaction.auditLog.create.mockResolvedValue({});
  });

  it('acquires the transaction-scoped lock before checking and creating the account', async () => {
    const calls: string[] = [];
    transaction.$executeRaw.mockImplementation(async (strings, ...values) => {
      calls.push(`lock:${strings.join('?')}:${values.join(',')}`);
      return 0;
    });
    transaction.user.findFirst.mockImplementation(async (args) => {
      calls.push('role' in args.where ? 'super-admin-check' : 'identity-check');
      return null;
    });
    transaction.user.create.mockImplementation(async (args) => {
      calls.push('create');
      expect(args.data.role).toBe(Role.SUPER_ADMIN);
      expect(args.data.mustChangePassword).toBe(true);
      expect(args.data.passwordHash).toBe('argon2-hash');
      return { id: 'created-user' };
    });
    transaction.auditLog.create.mockImplementation(async () => {
      calls.push('audit');
      return {};
    });

    await createInitialSuperAdmin(database, 'argon2-hash');

    expect(calls).toEqual([
      'lock:SELECT pg_advisory_xact_lock(?::integer, 1::integer):2096134201',
      'super-admin-check',
      'identity-check',
      'create',
      'audit',
    ]);
    expect(transactionCount).toBe(1);
  });

  it('refuses a second bootstrap after taking the lock and does not create an account', async () => {
    transaction.user.findFirst.mockResolvedValue({ id: 'existing-super-admin' });

    await expect(createInitialSuperAdmin(database, 'argon2-hash')).rejects.toThrow(
      'A Super Admin already exists. Bootstrap is one-time and cannot be rerun.',
    );

    expect(transaction.$executeRaw).toHaveBeenCalledOnce();
    expect(transaction.user.findFirst).toHaveBeenCalledOnce();
    expect(transaction.user.create).not.toHaveBeenCalled();
    expect(transaction.auditLog.create).not.toHaveBeenCalled();
    expect(transactionCount).toBe(1);
  });

  it('refuses bootstrap when the configured identity conflicts with an existing user', async () => {
    transaction.user.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        email: 'sajanb225@gmail.com',
        institutionalId: null,
      });

    await expect(createInitialSuperAdmin(database, 'argon2-hash')).rejects.toThrow(
      'An account already uses the specified email. No account was changed.',
    );

    expect(transaction.user.create).not.toHaveBeenCalled();
    expect(transaction.auditLog.create).not.toHaveBeenCalled();
    expect(transactionCount).toBe(1);
  });

  it('serializes concurrent bootstrap attempts so only one account is created', async () => {
    let superAdminCreated = false;
    let transactionTail = Promise.resolve();
    const concurrentTransaction: BootstrapDatabase = {
      async $transaction<T>(callback: (tx: BootstrapTransaction) => Promise<T>) {
        const previous = transactionTail;
        let release!: () => void;
        transactionTail = new Promise<void>((resolve) => {
          release = resolve;
        });
        await previous;
        try {
          return await callback(transaction);
        } finally {
          release();
        }
      },
    };
    transaction.user.findFirst.mockImplementation(async (args) => {
      if ('role' in args.where) {
        return superAdminCreated ? { id: 'existing-super-admin' } : null;
      }
      return null;
    });
    transaction.user.create.mockImplementation(async () => {
      superAdminCreated = true;
      return { id: 'created-user' };
    });

    const attempts = await Promise.allSettled([
      createInitialSuperAdmin(concurrentTransaction, 'argon2-hash'),
      createInitialSuperAdmin(concurrentTransaction, 'argon2-hash'),
    ]);

    expect(attempts.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(attempts.filter(({ status }) => status === 'rejected')).toHaveLength(1);
    expect(transaction.user.create).toHaveBeenCalledOnce();
    expect(transaction.$executeRaw).toHaveBeenCalledTimes(2);
  });
});
