import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { AppModule } from './app.module.js';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  app.enableCors({ origin: process.env.CORS_ORIGIN?.split(',') ?? ['http://localhost:3000'], credentials: true });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  const config = new DocumentBuilder().setTitle('UniDesk API').setDescription('Campus IT service management API').setVersion('1.0').addBearerAuth().build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));
  await app.listen(process.env.API_PORT ?? 4000);
}
void bootstrap().catch((error: unknown) => {
  console.error('Failed to start the UniDesk API.', error);
  process.exitCode = 1;
});
