import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { createInitialSuperAdmin } from './bootstrap-super-admin-transaction.js';
import {
  isStrongInitialPassword,
  redactOperationError,
  validateBootstrapConfiguration,
} from './operation-safety.js';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });

function readSecret(prompt: string): Promise<string> {
  if (!process.stdin.isTTY || !process.stdin.setRawMode) {
    return Promise.reject(new Error('Run this command in an interactive terminal.'));
  }

  return new Promise((resolve, reject) => {
    const input = process.stdin;
    let value = '';
    const restore = () => {
      input.setRawMode(false);
      input.pause();
      input.removeListener('data', onData);
    };
    const onData = (chunk: Buffer | string) => {
      for (const character of chunk.toString()) {
        if (character === '\u0003') {
          restore();
          process.stdout.write('\n');
          reject(new Error('Bootstrap cancelled.'));
          return;
        }
        if (character === '\r' || character === '\n') {
          restore();
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (character === '\u007f' || character === '\b') {
          value = value.slice(0, -1);
        } else if (character >= ' ') {
          value += character;
        }
      }
    };

    process.stdout.write(prompt);
    input.setEncoding('utf8');
    input.setRawMode(true);
    input.resume();
    input.on('data', onData);
  });
}

let bootstrapSecrets: Array<string | undefined> = [];

async function promptForPassword() {
  for (;;) {
    const password = await readSecret('Enter a strong initial password: ');
    if (!isStrongInitialPassword(password)) {
      console.error(
        'Use 12–128 characters with an uppercase letter, lowercase letter, number, and symbol.',
      );
      continue;
    }

    const confirmation = await readSecret('Confirm initial password: ');
    if (password !== confirmation) {
      console.error('Passwords do not match. Try again.');
      continue;
    }
    return password;
  }
}

async function main() {
  const databaseUrl = validateBootstrapConfiguration(process.env);
  bootstrapSecrets = [
    databaseUrl,
    process.env.JWT_SECRET,
    process.env.RESEND_API_KEY,
  ];
  const password = await promptForPassword();
  bootstrapSecrets.push(password);
  const passwordHash = await argon2.hash(password);
  bootstrapSecrets.push(passwordHash);
  const prisma = new PrismaClient({ datasourceUrl: databaseUrl });

  try {
    await createInitialSuperAdmin(prisma, passwordHash);

    console.info('Initial Super Admin created. A password change is required at first login.');
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((error: unknown) => {
  const message = redactOperationError(error, bootstrapSecrets);
  console.error(`Super Admin bootstrap failed: ${message}`);
  process.exitCode = 1;
});
