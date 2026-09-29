import { Router, Request, Response, NextFunction } from 'express';
import { employeesController } from './employees.controller';
import { employeesService } from './employees.service';
import { authenticate, loadEmployee } from '../../common/middleware/auth.middleware';
import {
    requireOwnershipOrPermission,
    requireAdmin,
    requireAllPermissions,
    requirePermission,
    requirePermissionForBodyFields,
} from '../../common/middleware/permission.middleware';
import { validate } from '../../common/middleware/validate.middleware';
import { PERMISSIONS } from '../../common/constants/permissions';
import {
    createEmployeeSchema,
    updateEmployeeSchema,
    updateMyEmployeeSchema,
    employeeQuerySchema,
    employeeIdSchema,
    createDepartmentSchema,
    updateDepartmentSchema,
    departmentIdSchema,
    createPortalAccessSchema,
    attendanceQuerySchema,
    attendanceIdSchema,
    checkInAttendanceSchema,
    checkOutAttendanceSchema,
    attendanceLocationSyncSchema,
    updateAttendanceSchema,
    createLeaveRequestSchema,
    leaveRequestIdSchema,
    reviewLeaveRequestSchema,
} from './employees.validators';
import { uploadEmployeeAvatar, uploadEmployeeDocument } from './employees-upload.middleware';

const router = Router();
router.use(authenticate);
router.use(loadEmployee);

router.get('/attendance/my', validate(attendanceQuerySchema), employeesController.getMyAttendance.bind(employeesController));
router.get('/attendance/summary/my', validate(attendanceQuerySchema), employeesController.getMyAttendanceSummary.bind(employeesController));
router.get('/leave-requests/my', employeesController.getMyLeaveRequests.bind(employeesController));
router.post('/leave-requests', validate(createLeaveRequestSchema), employeesController.createLeaveRequest.bind(employeesController));
router.get('/me', employeesController.getMe.bind(employeesController));
router.put('/me', validate(updateMyEmployeeSchema), employeesController.updateMe.bind(employeesController));
router.get('/departments/my', employeesController.getMyDepartments.bind(employeesController));
router.get('/leave-requests', requirePermission(PERMISSIONS.EMPLOYEES_VIEW), employeesController.getLeaveRequests.bind(employeesController));
router.put('/leave-requests/:leaveRequestId/review', requirePermission(PERMISSIONS.EMPLOYEES_UPDATE), validate(leaveRequestIdSchema), validate(reviewLeaveRequestSchema), employeesController.reviewLeaveRequest.bind(employeesController));
router.get('/', requirePermission(PERMISSIONS.EMPLOYEES_VIEW), validate(employeeQuerySchema), employeesController.getMany.bind(employeesController));
router.post(
    '/',
    requirePermission(PERMISSIONS.EMPLOYEES_CREATE),
    requirePermissionForBodyFields(PERMISSIONS.ROLES_ASSIGN_PERMISSIONS, ['roleId']),
    validate(createEmployeeSchema),
    employeesController.create.bind(employeesController),
);
router.get('/attendance', requirePermission(PERMISSIONS.EMPLOYEES_VIEW), validate(attendanceQuerySchema), employeesController.getAttendance.bind(employeesController));
router.get('/attendance/summary', requirePermission(PERMISSIONS.EMPLOYEES_VIEW), validate(attendanceQuerySchema), employeesController.getAttendanceSummary.bind(employeesController));
router.get('/attendance/current', employeesController.getCurrentAttendance.bind(employeesController));
router.post('/attendance/check-in', validate(checkInAttendanceSchema), employeesController.checkInAttendance.bind(employeesController));
router.post('/attendance/check-out', validate(checkOutAttendanceSchema), employeesController.checkOutAttendance.bind(employeesController));
router.post('/attendance/location', validate(attendanceLocationSyncSchema), employeesController.syncAttendanceLocation.bind(employeesController));
router.post('/attendance/break/start', employeesController.startAttendanceBreak.bind(employeesController));
router.post('/attendance/break/end', employeesController.endAttendanceBreak.bind(employeesController));
router.put(
    '/attendance/:attendanceId',
    validate(attendanceIdSchema),
    validate(updateAttendanceSchema),
    requireOwnershipOrPermission(PERMISSIONS.EMPLOYEES_UPDATE, async (req: Request) =>
        employeesService.getAttendanceOwnerId(req.params.attendanceId, req.context.tenantId)),
    employeesController.updateAttendance.bind(employeesController),
);
router.get('/departments', requirePermission(PERMISSIONS.EMPLOYEES_VIEW), employeesController.getDepartments.bind(employeesController));
router.post('/departments', requirePermission(PERMISSIONS.EMPLOYEES_CREATE), validate(createDepartmentSchema), employeesController.createDepartment.bind(employeesController));
router.put('/departments/:departmentId', requirePermission(PERMISSIONS.EMPLOYEES_UPDATE), validate(departmentIdSchema), validate(updateDepartmentSchema), employeesController.updateDepartment.bind(employeesController));
router.delete('/departments/:departmentId', requirePermission(PERMISSIONS.EMPLOYEES_DELETE), validate(departmentIdSchema), employeesController.deleteDepartment.bind(employeesController));

// Create a CRM team membership and send the employee a set-password invite.
router.post('/create-portal-access', requireAllPermissions([
    PERMISSIONS.EMPLOYEES_CREATE,
    PERMISSIONS.USERS_CREATE,
    PERMISSIONS.ROLES_ASSIGN_PERMISSIONS,
]), validate(createPortalAccessSchema), async (req: Request, res: Response, next: NextFunction) => {
    try {
        const tenantId = (req as any).context?.tenantId;
        const {
            email,
            firstName,
            lastName,
            phone,
            position,
            department,
            hireDate,
            salary,
            employmentStatus,
            employmentType,
            skills,
            address,
            emergencyContact,
        } = req.body;

        if (!email || !firstName || !lastName) {
            return res.status(400).json({ success: false, message: 'email, firstName, and lastName are required' });
        }

        const result = await employeesService.createPortalAccess(tenantId, {
            email,
            firstName,
            lastName,
            phone,
            position,
            department,
            hireDate,
            salary,
            employmentStatus,
            employmentType,
            skills,
            address,
            emergencyContact,
        }, {
            employeeId: req.employee?.id,
            role: req.employee?.role
                ? {
                    name: req.employee.role.name,
                    isSystemRole: req.employee.role.isSystemRole,
                }
                : null,
        });

        return res.status(201).json(result);
    } catch (error) {
        next(error);
    }
});

router.get('/:id', requirePermission(PERMISSIONS.EMPLOYEES_VIEW), validate(employeeIdSchema), employeesController.getById.bind(employeesController));
router.post('/:id/avatar', requirePermission(PERMISSIONS.EMPLOYEES_UPDATE), validate(employeeIdSchema), uploadEmployeeAvatar, employeesController.uploadAvatar.bind(employeesController));
router.post('/:id/documents', requirePermission(PERMISSIONS.EMPLOYEES_UPDATE), validate(employeeIdSchema), uploadEmployeeDocument, employeesController.uploadDocument.bind(employeesController));
router.put(
    '/:id',
    requirePermission(PERMISSIONS.EMPLOYEES_UPDATE),
    requirePermissionForBodyFields(PERMISSIONS.ROLES_ASSIGN_PERMISSIONS, ['roleId']),
    requirePermissionForBodyFields(PERMISSIONS.USERS_MANAGE_STATUS, ['isActive', 'employmentStatus']),
    validate(employeeIdSchema),
    validate(updateEmployeeSchema),
    employeesController.update.bind(employeesController),
);
router.delete(
    '/:id',
    requirePermission(PERMISSIONS.EMPLOYEES_DELETE),
    requireAdmin(),
    validate(employeeIdSchema),
    employeesController.delete.bind(employeesController),
);

// Data-level access management
router.get('/:id/access', requirePermission(PERMISSIONS.EMPLOYEES_VIEW), validate(employeeIdSchema), employeesController.getAccess.bind(employeesController));
// setAccess replaces both grant lists, including when either list is omitted.
router.put('/:id/access', requireAllPermissions([
    PERMISSIONS.EMPLOYEES_UPDATE,
    PERMISSIONS.CLIENTS_ASSIGN,
    PERMISSIONS.PROJECTS_MANAGE_MEMBERS,
]), validate(employeeIdSchema), employeesController.setAccess.bind(employeesController));

export default router;
