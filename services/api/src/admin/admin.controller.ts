import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { Roles } from '../common/auth.decorator.js';
import { JwtAuthGuard } from '../common/jwt.guard.js';
import { AdminService } from './admin.service.js';
import { AdminAnalyticsQueryDto } from './dto/admin-analytics-query.dto.js';
import { ListAuditLogsDto } from './dto/list-audit-logs.dto.js';

@Controller('admin')
@UseGuards(JwtAuthGuard)
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('dashboard')
  @Roles('ADMINISTRATOR', 'SUPER_ADMIN')
  dashboard() {
    return this.admin.dashboard();
  }

  @Get('analytics')
  @Roles('ADMINISTRATOR', 'SUPER_ADMIN')
  analytics(@Query() query: AdminAnalyticsQueryDto) {
    return this.admin.analytics(query);
  }

  @Get('audit-logs')
  @Roles('SUPER_ADMIN')
  auditLogs(@Query() query: ListAuditLogsDto) {
    return this.admin.auditLogs(query);
  }
}
