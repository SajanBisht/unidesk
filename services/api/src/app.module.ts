import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { AuthModule } from './auth/auth.module.js';
import { IncidentsModule } from './incidents/incidents.module.js';
import { AssetsModule } from './assets/assets.module.js';
import { ServiceRequestsModule } from './service-requests/service-requests.module.js';
import { AnalyticsModule } from './analytics/analytics.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { UsersModule } from './users/users.module.js';
import { DepartmentsModule } from './departments/departments.module.js';
import { SupportTeamsModule } from './support-teams/support-teams.module.js';
import { AdminModule } from './admin/admin.module.js';

@Module({
  imports: [PrismaModule, AuthModule, UsersModule, DepartmentsModule, SupportTeamsModule, AdminModule, IncidentsModule, AssetsModule, ServiceRequestsModule, AnalyticsModule, NotificationsModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
