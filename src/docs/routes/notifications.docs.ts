import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

import { bearerAuth, errorResponse, successResponse } from '@/docs/helpers';
import {
  broadcastNotificationDto,
  listNotificationsQueryDto,
  notificationIdParamDto,
  pushDeviceIdParamDto,
  pushSubscribeDto,
  pushUnsubscribeDto,
  readAllNotificationsDto,
  updatePreferencesDto,
} from '@/modules/notifications/notifications.dto';

/**
 * Registers notifications docs.
 */
export function registerNotificationsDocs(registry: OpenAPIRegistry): void {
  const StaffNotification = z.object({
    id: z.string().uuid(),
    recipientStaffId: z.string().uuid(),
    type: z.string(),
    title: z.string(),
    body: z.string(),
    link: z.string().nullable(),
    readAt: z.string().nullable(),
    archivedAt: z.string().nullable(),
    createdAt: z.string(),
  });
  registry.registerPath({
    method: 'get',
    path: '/api/v1/platform/notifications',
    tags: ['Platform notifications'],
    security: [{ [bearerAuth.name]: [] }],
    summary: 'List the authenticated staff member’s notifications',
    description:
      'Staff-only records; tenant user tokens are rejected. Cursors are stable by creation timestamp and ID. Status and type filters are supported.',
    request: { query: listNotificationsQueryDto },
    responses: {
      200: successResponse(
        z.object({
          items: z.array(StaffNotification),
          nextCursor: z.string().optional(),
          totalUnread: z.number(),
        }),
      ),
      400: errorResponse('Invalid cursor'),
      401: errorResponse('Staff authentication required'),
    },
  });
  for (const operation of ['read', 'archive'] as const)
    registry.registerPath({
      method: 'post',
      path: '/api/v1/platform/notifications/{id}/' + operation,
      tags: ['Platform notifications'],
      security: [{ [bearerAuth.name]: [] }],
      summary: operation + ' an owned staff notification',
      request: { params: notificationIdParamDto },
      responses: {
        200: successResponse(StaffNotification),
        404: errorResponse('Notification not found for this staff member'),
      },
    });
  registry.registerPath({
    method: 'post',
    path: '/api/v1/platform/notifications/read-all',
    tags: ['Platform notifications'],
    security: [{ [bearerAuth.name]: [] }],
    summary: 'Mark this staff member’s unarchived notifications read',
    responses: { 200: successResponse(z.object({ success: z.boolean() })) },
  });
  const NotificationSchema = registry.register(
    'Notification',
    z.object({
      id: z.string().uuid().openapi({ example: 'd3b07384-d113-40f4-9ed3-2051d95e6cf1' }),
      tenantId: z
        .string()
        .uuid()
        .nullable()
        .openapi({ example: 'c1b07384-d113-40f4-9ed3-2051d95e6cf2' }),
      recipientUserId: z
        .string()
        .uuid()
        .openapi({ example: 'a2b07384-d113-40f4-9ed3-2051d95e6cf3' }),
      type: z.string().openapi({ example: 'team.member_invited' }),
      category: z
        .enum(['SECURITY', 'ACCOUNT', 'BILLING', 'TEAM', 'FILES', 'SYSTEM', 'PRODUCT'])
        .openapi({ example: 'TEAM' }),
      severity: z.enum(['INFO', 'SUCCESS', 'WARNING', 'CRITICAL']).openapi({ example: 'INFO' }),
      title: z.string().openapi({ example: 'You have been invited to Acme Corp' }),
      body: z.string().openapi({ example: 'John has invited you to join Acme Corp as a member.' }),
      link: z.string().nullable().openapi({ example: '/w/acme-corp/settings/members' }),
      data: z.record(z.string(), z.unknown()).openapi({ example: {} }),
      readAt: z.string().datetime().nullable().openapi({ example: null }),
      archivedAt: z.string().datetime().nullable().openapi({ example: null }),
      createdAt: z.string().datetime().openapi({ example: '2026-11-18T10:00:00.000Z' }),
    }),
  );

  const PaginatedNotificationsSchema = registry.register(
    'PaginatedNotifications',
    z.object({
      items: z.array(NotificationSchema),
      nextCursor: z.string().optional().openapi({ example: 'MjAyNi0xMS0xOF...==' }),
      totalUnread: z.number().openapi({ example: 3 }),
    }),
  );

  const UnreadCountSchema = registry.register(
    'UnreadCount',
    z.object({
      unreadCount: z.number().openapi({ example: 3 }),
    }),
  );

  const NotificationPreferenceSchema = registry.register(
    'NotificationPreference',
    z.object({
      category: z.string().openapi({ example: 'SECURITY' }),
      channelInApp: z.boolean().openapi({ example: true }),
      channelEmail: z.boolean().openapi({ example: true }),
      channelPush: z.boolean().openapi({ example: false }),
      digest: z.enum(['NONE', 'DAILY', 'WEEKLY']).openapi({ example: 'NONE' }),
      quietHoursStart: z.string().nullable().openapi({ example: '22:00' }),
      quietHoursEnd: z.string().nullable().openapi({ example: '08:00' }),
      timezone: z.string().openapi({ example: 'UTC' }),
    }),
  );

  const NotificationPreferencesListSchema = registry.register(
    'NotificationPreferencesList',
    z.object({
      preferences: z.array(NotificationPreferenceSchema),
    }),
  );

  // --- Routes ---
  registry.registerPath({
    method: 'get',
    path: '/api/v1/notifications',
    summary: 'List user notifications',
    description:
      'Fetch paginated in-app notifications for the authenticated user, optionally scoped to tenant.',
    tags: ['Notifications'],
    security: [{ [bearerAuth.name]: [] }],
    request: {
      query: listNotificationsQueryDto,
    },
    responses: {
      200: successResponse(PaginatedNotificationsSchema, 'Paginated notifications list'),
      401: errorResponse('Unauthorized'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/notifications/unread-count',
    summary: 'Get total unread notifications count',
    description: 'Returns real-time unread notification count for the user and workspace.',
    tags: ['Notifications'],
    security: [{ [bearerAuth.name]: [] }],
    responses: {
      200: successResponse(UnreadCountSchema, 'Unread count'),
      401: errorResponse('Unauthorized'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/notifications/{id}/read',
    summary: 'Mark single notification as read',
    tags: ['Notifications'],
    security: [{ [bearerAuth.name]: [] }],
    request: {
      params: notificationIdParamDto,
    },
    responses: {
      200: successResponse(NotificationSchema, 'Marked notification as read'),
      401: errorResponse('Unauthorized'),
      404: errorResponse('Notification not found'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/notifications/read-all',
    summary: 'Mark all notifications as read',
    tags: ['Notifications'],
    security: [{ [bearerAuth.name]: [] }],
    request: {
      body: { content: { 'application/json': { schema: readAllNotificationsDto } } },
    },
    responses: {
      200: successResponse(z.object({ updatedCount: z.number() }), 'Marked all as read'),
      401: errorResponse('Unauthorized'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/notifications/{id}/archive',
    summary: 'Archive notification',
    tags: ['Notifications'],
    security: [{ [bearerAuth.name]: [] }],
    request: {
      params: notificationIdParamDto,
    },
    responses: {
      200: successResponse(NotificationSchema, 'Notification archived'),
      401: errorResponse('Unauthorized'),
      404: errorResponse('Notification not found'),
    },
  });

  registry.registerPath({
    method: 'delete',
    path: '/api/v1/notifications/{id}',
    summary: 'Delete notification',
    tags: ['Notifications'],
    security: [{ [bearerAuth.name]: [] }],
    request: {
      params: notificationIdParamDto,
    },
    responses: {
      200: successResponse(z.object({ deleted: z.boolean() }), 'Notification deleted'),
      401: errorResponse('Unauthorized'),
      404: errorResponse('Notification not found'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/notifications/preferences',
    summary: 'Get notification channel and quiet hour preferences',
    tags: ['Notifications'],
    security: [{ [bearerAuth.name]: [] }],
    responses: {
      200: successResponse(NotificationPreferencesListSchema, 'User notification preferences'),
      401: errorResponse('Unauthorized'),
    },
  });

  registry.registerPath({
    method: 'put',
    path: '/api/v1/notifications/preferences',
    summary: 'Update notification preferences',
    tags: ['Notifications'],
    security: [{ [bearerAuth.name]: [] }],
    request: {
      body: { content: { 'application/json': { schema: updatePreferencesDto } } },
    },
    responses: {
      200: successResponse(NotificationPreferencesListSchema, 'Updated preferences'),
      400: errorResponse('Invalid parameters or security override violated'),
      401: errorResponse('Unauthorized'),
    },
  });

  const PushDeviceSchema = registry.register(
    'PushDevice',
    z.object({
      id: z.string().uuid(),
      channel: z.enum(['webpush', 'fcm', 'apns']),
      platform: z.string(),
      appVersion: z.string().nullable(),
      userAgent: z.string().nullable(),
      failureCount: z.number(),
      disabledAt: z.string().datetime().nullable(),
      createdAt: z.string().datetime(),
      lastUsedAt: z.string().datetime().nullable(),
    }),
  );

  for (const [scopeTag, pushPrefix] of [
    ['Notifications', '/api/v1/notifications/push'],
    ['Platform', '/api/v1/platform/notifications/push'],
  ] as const) {
    registry.registerPath({
      method: 'get',
      path: `${pushPrefix}/public-key`,
      summary: 'Get Web Push VAPID public key',
      tags: [scopeTag],
      security: [{ [bearerAuth.name]: [] }],
      responses: {
        200: successResponse(
          z.object({ enabled: z.boolean(), publicKey: z.string().nullable() }),
          'VAPID public key configuration',
        ),
        401: errorResponse('Unauthorized'),
      },
    });

    registry.registerPath({
      method: 'get',
      path: `${pushPrefix}/subscriptions`,
      summary: 'List registered push devices',
      tags: [scopeTag],
      security: [{ [bearerAuth.name]: [] }],
      responses: {
        200: successResponse(
          z.object({ devices: z.array(PushDeviceSchema) }),
          'Registered push devices',
        ),
        401: errorResponse('Unauthorized'),
      },
    });

    registry.registerPath({
      method: 'post',
      path: `${pushPrefix}/subscribe`,
      summary: 'Register Web Push subscription',
      tags: [scopeTag],
      security: [{ [bearerAuth.name]: [] }],
      request: {
        body: { content: { 'application/json': { schema: pushSubscribeDto } } },
      },
      responses: {
        201: successResponse(
          z.object({ subscribed: z.boolean(), id: z.string().uuid() }),
          'Web push subscribed',
        ),
        400: errorResponse('Invalid or unsupported push endpoint'),
        401: errorResponse('Unauthorized'),
      },
    });

    registry.registerPath({
      method: 'delete',
      path: `${pushPrefix}/subscribe`,
      summary: 'Unsubscribe Web Push subscription by endpoint',
      tags: [scopeTag],
      security: [{ [bearerAuth.name]: [] }],
      request: {
        body: { content: { 'application/json': { schema: pushUnsubscribeDto } } },
      },
      responses: {
        200: successResponse(z.object({ unsubscribed: z.boolean() }), 'Web push unsubscribed'),
        401: errorResponse('Unauthorized'),
      },
    });

    registry.registerPath({
      method: 'delete',
      path: `${pushPrefix}/subscriptions/{id}`,
      summary: 'Remove registered push device by ID',
      tags: [scopeTag],
      security: [{ [bearerAuth.name]: [] }],
      request: {
        params: pushDeviceIdParamDto,
      },
      responses: {
        200: successResponse(z.object({ removed: z.boolean() }), 'Push device removed'),
        401: errorResponse('Unauthorized'),
        404: errorResponse('Push device subscription not found'),
      },
    });

    registry.registerPath({
      method: 'post',
      path: `${pushPrefix}/test`,
      summary: 'Send test push notification',
      tags: [scopeTag],
      security: [{ [bearerAuth.name]: [] }],
      responses: {
        200: successResponse(
          z.object({ queued: z.boolean(), deviceCount: z.number() }),
          'Test push queued',
        ),
        400: errorResponse('Push unavailable or no active devices'),
        401: errorResponse('Unauthorized'),
      },
    });
  }

  registry.registerPath({
    method: 'post',
    path: '/api/v1/notifications/broadcast',
    summary: 'Platform broadcast notification dispatch',
    description:
      'Allows platform operators to dispatch broadcast notifications across workspaces, plans, or users.',
    tags: ['Platform', 'Notifications'],
    security: [{ [bearerAuth.name]: [] }],
    request: {
      body: { content: { 'application/json': { schema: broadcastNotificationDto } } },
    },
    responses: {
      200: successResponse(z.object({ sentCount: z.number() }), 'Broadcast dispatched'),
      401: errorResponse('Unauthorized'),
      403: errorResponse('Forbidden: requires notifications:broadcast permission'),
    },
  });
}
