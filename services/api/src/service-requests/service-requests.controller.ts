import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
  Body,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ApprovalStatus, Prisma, RequestStatus, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { JwtAuthGuard } from '../common/jwt.guard.js';
import { CurrentUser, Roles } from '../common/auth.decorator.js';
import type { AuthenticatedUser } from '../common/auth.decorator.js';
import { CreateServiceRequestDto } from './dto/create-service-request.dto.js';
import { DecideApprovalDto } from './dto/decide-approval.dto.js';

@Controller('service-requests')
@UseGuards(JwtAuthGuard)
export class ServiceRequestsController {
  constructor(private prisma: PrismaService) {}
  @Get('catalog') catalog() { return this.prisma.serviceCatalogItem.findMany({ where: { active: true }, orderBy: { name: 'asc' } }); }
  @Get() findAll(@CurrentUser() user: AuthenticatedUser) {
    if (
      user.role !== Role.STUDENT &&
      user.role !== Role.FACULTY &&
      user.role !== Role.ADMINISTRATOR &&
      user.role !== Role.SUPER_ADMIN
    ) {
      throw new ForbiddenException('You cannot view service requests');
    }
    const where = user.role === Role.STUDENT || user.role === Role.FACULTY
      ? { requesterId: user.sub }
      : {};
    return this.prisma.serviceRequest.findMany({
      where,
      include: {
        item: true,
        requester: { select: { firstName: true, lastName: true, email: true } },
        approval: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }
  @Post() create(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateServiceRequestDto) {
    return this.prisma.$transaction(async (tx) => {
      const item = await tx.serviceCatalogItem.findUnique({ where: { id: body.itemId } });
      if (!item || !item.active) throw new NotFoundException('Active service catalog item not found');
      const request = await tx.serviceRequest.create({
        data: {
          number: `REQ-${new Date().getUTCFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`,
          itemId: item.id,
          requesterId: user.sub,
          status: RequestStatus.SUBMITTED,
          details: (body.details ?? {}) as Prisma.InputJsonObject,
        },
      });
      if (item.requiresApproval) await tx.approval.create({ data: { requestId: request.id } });
      const admins = await tx.user.findMany({
        where: { role: { in: [Role.ADMINISTRATOR, Role.SUPER_ADMIN] }, isActive: true },
        select: { id: true },
      });
      const requestLink = `/?view=Service%20Requests&requestId=${encodeURIComponent(request.id)}`;
      if (admins.length) {
        await tx.notification.createMany({
          data: admins.map(({ id }) => ({
            userId: id,
            title: `New service request ${request.number}`,
            body: item.name,
            link: requestLink,
          })),
        });
      }
      await tx.notification.create({
        data: {
          userId: user.sub,
          title: `Request ${request.number} submitted`,
          body: item.name,
          link: requestLink,
        },
      });
      await tx.auditLog.create({ data: { actorId: user.sub, action: 'SERVICE_REQUEST_CREATED', entityType: 'ServiceRequest', entityId: request.id } });
      return request;
    });
  }
  @Patch(':id/approve') @Roles('ADMINISTRATOR','SUPER_ADMIN') approve(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser, @Body() body: DecideApprovalDto) {
    return this.prisma.$transaction(async (tx) => {
      const approval = await tx.approval.findUnique({ where: { requestId: id } });
      if (!approval) throw new NotFoundException('Approval not found for this request');
      if (approval.status !== ApprovalStatus.PENDING) throw new BadRequestException('This approval has already been decided');
      const status = body.approved ? RequestStatus.APPROVED : RequestStatus.REJECTED;
      const approvalDecision = await tx.approval.updateMany({
        where: { requestId: id, status: ApprovalStatus.PENDING },
        data: {
          status: body.approved ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED,
          approverId: user.sub,
          comments: body.comments?.trim(),
        },
      });
      if (approvalDecision.count !== 1) {
        throw new BadRequestException('This approval was already decided');
      }
      const requestUpdate = await tx.serviceRequest.updateMany({
        where: { id, status: RequestStatus.SUBMITTED },
        data: { status },
      });
      if (requestUpdate.count !== 1) {
        throw new BadRequestException('Service request status changed before this decision could be saved');
      }
      const request = await tx.serviceRequest.findUniqueOrThrow({ where: { id } });
      await tx.notification.create({
        data: {
          userId: request.requesterId,
          title: `Request ${request.number} ${body.approved ? 'approved' : 'rejected'}`,
          body: body.comments?.trim() || 'The service request decision is available.',
          link: `/?view=Service%20Requests&requestId=${encodeURIComponent(request.id)}`,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: user.sub,
          action: `SERVICE_REQUEST_${status}`,
          entityType: 'ServiceRequest',
          entityId: id,
        },
      });
      return request;
    });
  }
}
