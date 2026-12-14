import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

function getPooledDatabaseUrl(): string {
  const url = process.env.DATABASE_URL_POOLED;
  if (!url) {
    throw new Error('DATABASE_URL_POOLED must be configured for NestJS runtime queries');
  }
  return url;
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super({ datasourceUrl: getPooledDatabaseUrl() });
  }

  async onModuleInit() {
    await this.$connect();
  }
  async onModuleDestroy() {
    await this.$disconnect();
  }
}
