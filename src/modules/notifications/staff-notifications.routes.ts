import { Router, type Request } from 'express';

import { asyncHandler } from '@/lib/async-handler';
import { AppError } from '@/lib/errors';
import { AppResponse } from '@/lib/responses';
import { requirePlatformAuth } from '@/middleware/platform';
import { notificationLimiter } from '@/middleware/rate-limit';
import { validate } from '@/middleware/validate';

import { listNotificationsQueryDto, notificationIdParamDto } from './notifications.dto';
import {
  listStaffNotifications,
  markAllStaffNotificationsRead,
  updateStaffNotification,
} from './staff-notifications.repository';

const router = Router();
function owner(req: Request): string {
  if (!req.staff) throw AppError.unauthorized();
  return req.staff.id;
}
router.use(requirePlatformAuth, notificationLimiter);
router.get(
  '/',
  validate({ query: listNotificationsQueryDto }),
  asyncHandler(async (req, res) => {
    res.json(
      AppResponse.ok(
        await listStaffNotifications(owner(req), listNotificationsQueryDto.parse(req.query)),
      ),
    );
  }),
);
router.post(
  '/read-all',
  asyncHandler(async (req, res) => {
    res.json(AppResponse.ok(await markAllStaffNotificationsRead(owner(req))));
  }),
);
for (const operation of ['read', 'archive'] as const)
  router.post(
    `/:id/${operation}`,
    validate({ params: notificationIdParamDto }),
    asyncHandler(async (req, res) => {
      res.json(
        AppResponse.ok(
          await updateStaffNotification(
            owner(req),
            notificationIdParamDto.parse(req.params).id,
            operation,
          ),
        ),
      );
    }),
  );
export default router;
