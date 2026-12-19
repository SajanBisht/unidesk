import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { seedDemoData } from './seed.js';
import {
  redactOperationError,
  validateDemoSeedConfiguration,
} from './operation-safety.js';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });

let generatedPasswordHash: string | undefined;

async function main() {
  const { databaseUrl, demoPassword } = validateDemoSeedConfiguration(process.env);
  const prisma = new PrismaClient({ datasourceUrl: databaseUrl });
  try {
    generatedPasswordHash = await argon2.hash(demoPassword);
    const result = await seedDemoData(prisma, generatedPasswordHash);
    console.info(
      `UniDesk development seed complete (${result.demoUserCount} demo users, ${result.incidentCount} incidents).`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((error: unknown) => {
  const message = redactOperationError(error, [
    process.env.DATABASE_URL,
    process.env.DEMO_PASSWORD,
    process.env.JWT_SECRET,
    process.env.RESEND_API_KEY,
    generatedPasswordHash,
  ]);
  console.error(`UniDesk seed failed: ${message}`);
  process.exitCode = 1;
});
