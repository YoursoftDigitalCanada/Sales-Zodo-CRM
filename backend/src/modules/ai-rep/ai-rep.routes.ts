// src/modules/ai-rep/ai-rep.routes.ts
// /ai-rep — AI Sales Rep. Same guards as /ai-agent; admin-only routes are checked
// in the controller.
import { Router } from 'express';
import { loadEmployee } from '../../common/middleware/auth.middleware';
import { loadDataAccess } from '../../common/middleware/data-access.middleware';
import { requirePermission } from '../../common/middleware/permission.middleware';
import { PERMISSIONS } from '../../common/constants/permissions';
import { aiRepController } from './ai-rep.controller';
import { bookingController } from './booking/booking.controller';
import { reportsController } from './reports/reports.controller';

const router = Router();
router.use(loadEmployee);
router.use(loadDataAccess);
router.use(requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW));

router.get('/settings', aiRepController.getSettings);
router.put('/settings', aiRepController.updateSettings);
router.get('/overview', aiRepController.overview);
router.get('/enrollments', aiRepController.list);
router.post('/enrollments', aiRepController.enroll);
router.get('/leads/:leadId', aiRepController.forLead);
router.post('/enrollments/:id/approve', aiRepController.approve);
router.post('/enrollments/:id/pause', aiRepController.pause);
router.post('/enrollments/:id/resume', aiRepController.resume);
router.post('/enrollments/:id/stop', aiRepController.stop);
router.post('/enrollments/:id/takeover', aiRepController.takeover);
// Phone calls (Phase 2). The fixed path /calls/connection comes before /calls/:id.
router.get('/calls', aiRepController.listCalls);
// One-click AI calling (platform provisioning). These fixed paths also come before /calls/:id.
router.get('/calls/provisioning', aiRepController.provisioningStatus);
router.post('/calls/provisioning/enable', aiRepController.turnOnCalling);
router.post('/calls/provisioning/reconnect', aiRepController.reconnectCalling);
router.delete('/calls/provisioning', aiRepController.turnOffCalling);
router.put('/calls/provisioning/twilio', aiRepController.connectCallNumber);
router.delete('/calls/provisioning/twilio', aiRepController.disconnectCallNumber);
router.put('/calls/provisioning/voice', aiRepController.setCallVoice);
router.post('/calls/provisioning/test-call', aiRepController.testCall);
router.get('/calls/connection', aiRepController.getConnection);
router.put('/calls/connection', aiRepController.saveConnection);
router.delete('/calls/connection', aiRepController.deleteConnection);
router.post('/calls/connection/test', aiRepController.testConnection);
router.get('/calls/:id', aiRepController.getCall);
router.get('/calls/:id/recording', aiRepController.recording);
router.post('/leads/:leadId/do-not-call', aiRepController.doNotCall);
// WhatsApp and SMS (Phase 3). Fixed paths come before the :id ones.
router.get('/messaging/summary', aiRepController.messagingSummary);
router.get('/messaging/connection', aiRepController.getMessagingConnection);
router.put('/messaging/connection', aiRepController.saveMessagingConnection);
router.delete('/messaging/connection', aiRepController.deleteMessagingConnection);
router.post('/messaging/connection/test', aiRepController.testMessagingConnection);
router.get('/messaging/meta', aiRepController.getMetaConnection);
router.put('/messaging/meta', aiRepController.saveMetaConnection);
router.delete('/messaging/meta', aiRepController.deleteMetaConnection);
router.post('/messaging/meta/test', aiRepController.testMetaConnection);
router.post('/messaging/meta/verify-token/rotate', aiRepController.rotateMetaVerifyToken);
router.post('/messaging/meta/templates/sync', aiRepController.syncMetaTemplates);
router.put('/messaging/whatsapp-provider', aiRepController.setWhatsAppProvider);
router.get('/messaging/templates', aiRepController.listTemplates);
router.post('/messaging/templates', aiRepController.createTemplate);
router.put('/messaging/templates/:id', aiRepController.updateTemplate);
router.delete('/messaging/templates/:id', aiRepController.deleteTemplate);
router.post('/messaging/test', aiRepController.sendTestMessage);
router.get('/messaging/overview', aiRepController.messagingOverview);
router.get('/leads/:leadId/messaging', aiRepController.leadMessaging);
router.put('/leads/:leadId/messaging-consent', aiRepController.setConsent);
router.post('/leads/:leadId/do-not-message', aiRepController.doNotMessage);
router.get('/leads/:leadId/conversation', aiRepController.conversation);
router.post('/leads/:leadId/messages', aiRepController.sendMessage);
// Meeting booking (Phase 4): availability and meetings of the signed-in user. The public booking page is under /public/booking.
router.get('/booking/availability', bookingController.getAvailability);
router.put('/booking/availability', bookingController.updateAvailability);
router.post('/booking/availability/regenerate-link', bookingController.regenerateLink);
router.get('/booking/meetings', bookingController.listMeetings);
router.post('/booking/meetings/:id/cancel', bookingController.cancel);
router.get('/booking/meetings/:id/slots', bookingController.slots);
router.post('/booking/meetings/:id/reschedule', bookingController.reschedule);

// Results (Phase 4 part C): business-wide numbers for owners and admins; checked in the controller.
router.get('/reports/results', reportsController.results);
router.get('/reports/settings', reportsController.getSettings);
router.put('/reports/settings', reportsController.saveSettings);
router.post('/pause-all', aiRepController.pauseAll);
router.post('/resume-all', aiRepController.resumeAll);

export default router;
