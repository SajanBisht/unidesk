import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../common/auth.decorator.js';
import { Role } from '@prisma/client';
import { NotificationsController } from './notifications.controller.js';

const user: AuthenticatedUser = {
  sub: 'recipient-id',
  email: 'recipient@example.edu',
  role: Role.STUDENT,
};

describe('NotificationsController recipient scoping', () => {
  it('returns an empty list for a user with no notifications', async () => {
    const prisma = { notification: { findMany: vi.fn().mockResolvedValue([]) } };
    const controller = new NotificationsController(prisma as never);

    await expect(controller.findAll(user)).resolves.toEqual([]);
    expect(prisma.notification.findMany).toHaveBeenCalledWith({
      where: { userId: user.sub },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  });

  it('only marks the current user’s unread notifications as read', async () => {
    const prisma = { notification: { updateMany: vi.fn().mockResolvedValue({ count: 2 }) } };
    const controller = new NotificationsController(prisma as never);

    await controller.markAllRead(user);

    expect(prisma.notification.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: user.sub, readAt: null },
      data: { readAt: expect.any(Date) },
    }));
  });

  it('does not mark another user’s notification as read', async () => {
    const prisma = { notification: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) } };
    const controller = new NotificationsController(prisma as never);

    await controller.markRead('notification-id', user);

    expect(prisma.notification.updateMany).toHaveBeenCalledWith({
      where: { id: 'notification-id', userId: user.sub },
      data: { readAt: expect.any(Date) },
    });
  });
});
