import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ServiceRequestsController } from './service-requests.controller.js';

@Module({ imports: [AuthModule], controllers: [ServiceRequestsController] })
export class ServiceRequestsModule {}
