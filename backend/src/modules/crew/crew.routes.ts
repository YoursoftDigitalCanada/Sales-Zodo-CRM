import { Router, Request, Response, NextFunction } from 'express';
import { crewService } from './crew.service';
import { requirePermission } from '../../common/middleware/permission.middleware';
import { loadEmployee } from '../../common/middleware/auth.middleware';
import { PERMISSIONS } from '../../common/constants/permissions';
import { requireExplicitRoofingModule, requireTenantModules } from '../../common/middleware/module.middleware';

const router = Router();

const GENERIC_CREW_ROUTE_ROOTS = [
    '/time',
    '/stats',
    '/leave',
    '/availability',
    '/profile',
] as const;

function ok(res: Response, data: any, msg = 'OK') { res.json({ success: true, data, message: msg }); }
function empId(req: Request): string {
    const id = req.employee?.id || req.user?.employeeId;
    if (!id) throw new Error('Employee context not found');
    return id;
}
function tid(req: Request): string {
    const id = req.context?.tenantId || req.tenant?.id || req.user?.tenantId;
    if (!id) throw new Error('Tenant context not found');
    return id;
}

/**
 * Personal time tracking is self-service. Every authenticated employee may
 * manage their own entries; the service scopes every read/write by
 * employeeId + tenantId. Tenant module access is still enforced by
 * requireCrewRouteModule below. Permission codes are intentionally not
 * required here so a stale/misconfigured role grant can never lock an
 * employee out of their own timesheet.
 */
function requirePersonalTimeAccess(req: Request, res: Response, next: NextFunction): void {
    if (!req.user?.employeeId && !req.employee?.id) {
        res.status(401).json({ success: false, message: 'Employee context not found', code: 'EMPLOYEE_NOT_FOUND' });
        return;
    }
    next();
}

router.use(loadEmployee);

// The shared /crew mount also hosts the generic personal time-tracking API.
// All remaining job-site/crew resources are legacy roofing workflows and must
// be explicitly enabled for both the deployment and tenant.
export function isGenericCrewRoute(path: string): boolean {
    return GENERIC_CREW_ROUTE_ROOTS.some((root) => path === root || path.startsWith(`${root}/`));
}

export function requireCrewRouteModule(req: Request, res: Response, next: NextFunction): void {
    if (isGenericCrewRoute(req.path)) {
        return requireTenantModules(req.path === '/profile' || req.path.startsWith('/profile/') ? 'team' : 'time-tracking')(req, res, next);
    }
    return requireExplicitRoofingModule(req, res, next);
}

router.use(requireCrewRouteModule);

// ── Dashboard ─────────────────────────────────────────────────────
router.get('/dashboard', requirePermission(PERMISSIONS.PROJECTS_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.getDashboard(empId(req), tid(req)), 'Dashboard loaded'); } catch (e) { next(e); }
});

// ── Jobs ──────────────────────────────────────────────────────────
router.get('/jobs', requirePermission(PERMISSIONS.PROJECTS_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { const d = await crewService.getMyJobs(empId(req), tid(req), req.query.status as string | undefined); ok(res, d, `${d.length} jobs`); } catch (e) { next(e); }
});

router.get('/jobs/:id', requirePermission(PERMISSIONS.PROJECTS_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.getJobDetail(req.params.id, empId(req), tid(req))); } catch (e: any) { res.status(404).json({ success: false, message: e.message }); }
});

router.put('/jobs/:id/status', requirePermission(PERMISSIONS.PROJECTS_UPDATE), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.updateJobStatus(req.params.id, empId(req), tid(req), req.body), 'Status updated'); } catch (e: any) { res.status(400).json({ success: false, message: e.message }); }
});

router.post('/jobs/:id/notes', requirePermission(PERMISSIONS.TASKS_UPDATE), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.addJobNote(req.params.id, empId(req), tid(req), req.body), 'Note added'); } catch (e: any) { res.status(400).json({ success: false, message: e.message }); }
});

// ── Time Tracking ─────────────────────────────────────────────────
router.post('/time/clock-in', requirePersonalTimeAccess, async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.clockIn(empId(req), tid(req), req.body), 'Clocked in'); } catch (e: any) { res.status(400).json({ success: false, message: e.message }); }
});

router.post('/time/clock-out', requirePersonalTimeAccess, async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.clockOut(empId(req), tid(req), req.body), 'Clocked out'); } catch (e: any) { res.status(400).json({ success: false, message: e.message }); }
});

// Deals (projects) the employee is a member of: the only ones a time entry can be saved
// against. Under /time so it needs only the time-tracking module, not the roofing one.
router.get('/time/projects', requirePersonalTimeAccess, async (req: Request, res: Response, next: NextFunction) => {
    try { const d = await crewService.getLoggableProjects(empId(req), tid(req)); ok(res, d, `${d.length} projects`); } catch (e) { next(e); }
});

router.get('/time/entries', requirePersonalTimeAccess, async (req: Request, res: Response, next: NextFunction) => {
    try { const d = await crewService.getMyTimeEntries(empId(req), tid(req), (req.query.range as any) || 'week'); ok(res, d, `${d.length} entries`); } catch (e) { next(e); }
});

router.post('/time/entries', requirePersonalTimeAccess, async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.createManualTimeEntry(empId(req), tid(req), req.body), 'Time entry created'); } catch (e: any) { res.status(400).json({ success: false, message: e.message }); }
});

router.put('/time/entries/:id', requirePersonalTimeAccess, async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.updateManualTimeEntry(req.params.id, empId(req), tid(req), req.body), 'Time entry updated'); } catch (e: any) { res.status(400).json({ success: false, message: e.message }); }
});

router.delete('/time/entries/:id', requirePersonalTimeAccess, async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.deleteManualTimeEntry(req.params.id, empId(req), tid(req)), 'Time entry deleted'); } catch (e: any) { res.status(400).json({ success: false, message: e.message }); }
});

router.post('/time/location-ping', requirePersonalTimeAccess, async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.sendLocationPing(empId(req), tid(req), req.body), 'Ping recorded'); } catch (e) { next(e); }
});

// ── Notifications ─────────────────────────────────────────────────
router.get('/notifications', requirePermission(PERMISSIONS.NOTIFICATIONS_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.getNotifications(empId(req), tid(req))); } catch (e) { next(e); }
});

router.put('/notifications/:id/read', requirePermission(PERMISSIONS.NOTIFICATIONS_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.markNotificationRead(req.params.id, empId(req), tid(req)), 'Marked read'); } catch (e) { next(e); }
});

router.put('/notifications/read-all', requirePermission(PERMISSIONS.NOTIFICATIONS_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.markAllNotificationsRead(empId(req), tid(req)), 'All read'); } catch (e) { next(e); }
});

// ── Photos ────────────────────────────────────────────────────────
router.get('/jobs/:id/photos', requirePermission(PERMISSIONS.PROJECTS_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.getJobPhotos(req.params.id, empId(req), tid(req))); } catch (e) { next(e); }
});

router.post('/jobs/:id/photos', requirePermission(PERMISSIONS.FILES_CREATE), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.addJobPhoto(req.params.id, empId(req), tid(req), req.body), 'Photo added'); } catch (e: any) { res.status(400).json({ success: false, message: e.message }); }
});

router.get('/jobs/:id/photos/before-after', requirePermission(PERMISSIONS.PROJECTS_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.getBeforeAfterPhotos(req.params.id, empId(req), tid(req))); } catch (e) { next(e); }
});

router.delete('/photos/:id', requirePermission(PERMISSIONS.FILES_UPDATE), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.deleteJobPhoto(req.params.id, empId(req), tid(req)), 'Photo deleted'); } catch (e: any) { res.status(400).json({ success: false, message: e.message }); }
});

// ── Checklists ────────────────────────────────────────────────────
router.get('/checklists', requirePermission(PERMISSIONS.PROJECTS_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.getChecklistTemplates(tid(req))); } catch (e) { next(e); }
});

router.get('/checklists/:id', requirePermission(PERMISSIONS.PROJECTS_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.getChecklistTemplate(req.params.id, tid(req))); } catch (e) { next(e); }
});

router.post('/checklists/:id/submit', requirePermission(PERMISSIONS.TASKS_UPDATE), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.submitChecklist(req.params.id, empId(req), tid(req), req.body), 'Checklist submitted'); } catch (e: any) { res.status(400).json({ success: false, message: e.message }); }
});

router.get('/jobs/:id/checklists', requirePermission(PERMISSIONS.PROJECTS_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.getJobChecklists(req.params.id, empId(req), tid(req))); } catch (e) { next(e); }
});

// ── Chat / Messages ───────────────────────────────────────────────
router.get('/jobs/:id/messages', requirePermission(PERMISSIONS.PROJECTS_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.getJobMessages(req.params.id, empId(req), tid(req))); } catch (e) { next(e); }
});

router.post('/jobs/:id/messages', requirePermission(PERMISSIONS.TASKS_UPDATE), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.sendJobMessage(req.params.id, empId(req), tid(req), req.body), 'Message sent'); } catch (e: any) { res.status(400).json({ success: false, message: e.message }); }
});

router.put('/jobs/:id/messages/read', requirePermission(PERMISSIONS.PROJECTS_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.markMessagesRead(req.params.id, empId(req), tid(req)), 'Messages read'); } catch (e) { next(e); }
});

// ── Equipment ─────────────────────────────────────────────────────
router.get('/equipment', requirePermission(PERMISSIONS.PROJECTS_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.getMyEquipment(empId(req), tid(req))); } catch (e) { next(e); }
});

router.post('/equipment/:id/report-issue', requirePermission(PERMISSIONS.TASKS_UPDATE), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.reportEquipmentIssue(req.params.id, empId(req), tid(req), req.body), 'Issue reported'); } catch (e: any) { res.status(400).json({ success: false, message: e.message }); }
});

// ── Materials ─────────────────────────────────────────────────────
router.get('/jobs/:id/materials', requirePermission(PERMISSIONS.PROJECTS_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.getJobMaterials(req.params.id, empId(req), tid(req))); } catch (e) { next(e); }
});

router.post('/jobs/:id/materials/request', requirePermission(PERMISSIONS.TASKS_UPDATE), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.requestMaterials(req.params.id, empId(req), tid(req), req.body), 'Requested'); } catch (e: any) { res.status(400).json({ success: false, message: e.message }); }
});

router.get('/materials/requests', requirePermission(PERMISSIONS.PROJECTS_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.getMyMaterialRequests(empId(req), tid(req))); } catch (e) { next(e); }
});

// ── Safety / Incidents ────────────────────────────────────────────
router.post('/safety/incident', requirePermission(PERMISSIONS.TASKS_UPDATE), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.reportIncident(empId(req), tid(req), req.body), 'Incident reported'); } catch (e: any) { res.status(400).json({ success: false, message: e.message }); }
});

router.get('/safety/incidents', requirePermission(PERMISSIONS.PROJECTS_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.getMyIncidents(empId(req), tid(req))); } catch (e) { next(e); }
});

router.post('/safety/emergency', requirePermission(PERMISSIONS.TASKS_UPDATE), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.sendEmergency(empId(req), tid(req), req.body), 'Emergency alert sent'); } catch (e: any) { res.status(400).json({ success: false, message: e.message }); }
});

// ── Performance Stats ─────────────────────────────────────────────
router.get('/stats/personal', requirePermission(PERMISSIONS.TIME_TRACKING_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.getPersonalStats(empId(req), tid(req))); } catch (e) { next(e); }
});

router.get('/stats/weekly-summary', requirePermission(PERMISSIONS.TIME_TRACKING_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.getWeeklySummary(empId(req), tid(req))); } catch (e) { next(e); }
});

// ── Leave & Availability ──────────────────────────────────────────
router.get('/leave/requests', requirePermission(PERMISSIONS.TIME_TRACKING_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.getLeaveRequests(empId(req), tid(req))); } catch (e) { next(e); }
});

router.post('/leave/request', requirePermission(PERMISSIONS.TIME_TRACKING_CREATE), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.submitLeaveRequest(empId(req), tid(req), req.body), 'Leave requested'); } catch (e: any) { res.status(400).json({ success: false, message: e.message }); }
});

router.put('/leave/:id/cancel', requirePermission(PERMISSIONS.TIME_TRACKING_UPDATE), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.cancelLeaveRequest(req.params.id, empId(req), tid(req)), 'Cancelled'); } catch (e: any) { res.status(400).json({ success: false, message: e.message }); }
});

router.get('/availability', requirePermission(PERMISSIONS.TIME_TRACKING_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.getAvailability(empId(req), tid(req))); } catch (e) { next(e); }
});

router.put('/availability', requirePermission(PERMISSIONS.TIME_TRACKING_UPDATE), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.updateAvailability(empId(req), tid(req), req.body), 'Updated'); } catch (e: any) { res.status(400).json({ success: false, message: e.message }); }
});

// ── Documents ─────────────────────────────────────────────────────
router.get('/documents', requirePermission(PERMISSIONS.FILES_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.getMyDocuments(empId(req), tid(req))); } catch (e) { next(e); }
});

router.get('/documents/expiring', requirePermission(PERMISSIONS.FILES_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.getExpiringDocuments(empId(req), tid(req))); } catch (e) { next(e); }
});

router.post('/documents/upload', requirePermission(PERMISSIONS.FILES_CREATE), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.uploadDocument(empId(req), tid(req), req.body), 'Uploaded'); } catch (e: any) { res.status(400).json({ success: false, message: e.message }); }
});

// ── Job Completion ────────────────────────────────────────────────
router.post('/jobs/:id/complete', requirePermission(PERMISSIONS.PROJECTS_UPDATE), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.completeJob(req.params.id, empId(req), tid(req), req.body), 'Job completed'); } catch (e: any) { res.status(400).json({ success: false, message: e.message }); }
});

router.get('/jobs/:id/completion', requirePermission(PERMISSIONS.PROJECTS_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.getJobCompletion(req.params.id, empId(req), tid(req))); } catch (e) { next(e); }
});

// ── Profile & Schedule ────────────────────────────────────────────
router.get('/profile', requirePermission(PERMISSIONS.TIME_TRACKING_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.getMyProfile(empId(req), tid(req))); } catch (e) { next(e); }
});

router.get('/schedule', requirePermission(PERMISSIONS.PROJECTS_VIEW), async (req: Request, res: Response, next: NextFunction) => {
    try { ok(res, await crewService.getMySchedule(empId(req), tid(req))); } catch (e) { next(e); }
});

export default router;
