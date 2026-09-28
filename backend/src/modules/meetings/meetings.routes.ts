import { Router } from 'express';
import { authenticate, loadEmployee } from '../../common/middleware/auth.middleware';
import { PERMISSIONS } from '../../common/constants/permissions';
import { requirePermission } from '../../common/middleware/permission.middleware';
import { validate } from '../../common/middleware/validate.middleware';
import {
  calendarEventIdSchema,
  calendarEventQuerySchema,
  createCalendarEventSchema,
  updateCalendarEventSchema,
} from '../calendar/calendar.validators';
import { meetingsController } from './meetings.controller';

const router = Router();

router.use(authenticate);
router.use(loadEmployee);

router.get(
  '/',
  requirePermission(PERMISSIONS.MEETINGS_VIEW),
  validate(calendarEventQuerySchema),
  meetingsController.getMany.bind(meetingsController),
);
router.post(
  '/',
  requirePermission(PERMISSIONS.MEETINGS_CREATE),
  validate(createCalendarEventSchema),
  meetingsController.create.bind(meetingsController),
);
router.get(
  '/:id',
  requirePermission(PERMISSIONS.MEETINGS_VIEW),
  validate(calendarEventIdSchema),
  meetingsController.getById.bind(meetingsController),
);
router.put(
  '/:id',
  requirePermission(PERMISSIONS.MEETINGS_UPDATE),
  validate(calendarEventIdSchema),
  validate(updateCalendarEventSchema),
  meetingsController.update.bind(meetingsController),
);
router.delete(
  '/:id',
  requirePermission(PERMISSIONS.MEETINGS_DELETE),
  validate(calendarEventIdSchema),
  meetingsController.delete.bind(meetingsController),
);

export default router;
