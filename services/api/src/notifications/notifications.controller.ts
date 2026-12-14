import { Controller, Get, Param, Patch, UseGuards } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { JwtAuthGuard } from '../common/jwt.guard.js';
import { CurrentUser } from '../common/auth.decorator.js';

@Controller('notifications')
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(private prisma: PrismaService) {}
  @Get() findAll(@CurrentUser() user: any) { return this.prisma.notification.findMany({ where: { userId: user.sub }, orderBy: { createdAt: 'desc' }, take: 50 }); }
  @Patch(':id/read') markRead(@Param('id') id: string, @CurrentUser() user: any) { return this.prisma.notification.updateMany({ where: { id, userId: user.sub }, data: { readAt: new Date() } }); }
}
