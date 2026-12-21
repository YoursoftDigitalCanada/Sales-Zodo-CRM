import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { endOfDay, format, startOfYear } from 'date-fns';
import { toast } from 'sonner';
import { Card, CardHead, Chip, Field, Modal } from '@/components/planora/tpl/ui';
import { Icon, TplEmpty, TplHead, TplKpis, TplLoading, TplPage } from '@/pages/workspace-tpl/parts';
import { TplPhotoAvatar } from '@/components/employees/TplPhotoAvatar';
import { EMPLOYEE_STATUS_TONE, LEAVE_STATUS_TONE } from '@/components/employees/tpl-tones';
import {
  Department,
  Employee,
  EmployeeStatus,
  EmploymentType,
  formatCurrency,
  getEmployeeStatusConfig,
  getEmploymentTypeConfig,
  getInitials,
} from '@/components/employees';
import { getStoredEmployee, getStoredEmployeeRoleName, updateStoredAccessContext } from '@/features/auth/lib/auth-storage';
import api from '@/lib/axios';
import { API_ORIGIN } from '@/services/api/config';
import {
  AttendanceSummaryEntity,
  DepartmentEntity,
  EmployeeProfileEntity,
  LeaveRequestEntity,
  getMyAttendanceSummary,
  getMyDepartments,
  getMyEmployeeProfile,
  getMyLeaveRequests,
  updateMyEmployeeProfile,
} from '@/features/users';

/* Only the fields PUT /employees/me accepts. Email, position, department,
   employment type, join date and salary are managed by an administrator and
   are shown read-only in the edit dialog. */
type EmployeeFormPayload = {
  firstName: string;
  lastName: string;
  phone: string;
  street?: string;
  city?: string;
  state?: string;
  zipCode?: string;
  country?: string;
  emergencyName?: string;
  emergencyRelationship?: string;
  emergencyPhone?: string;
  skills?: string;
};

const EMPTY_SUMMARY: AttendanceSummaryEntity = {
  totalEmployees: 0,
  presentCount: 0,
  absentCount: 0,
  lateCount: 0,
  halfDayCount: 0,
  onLeaveCount: 0,
  totalWorkingDays: 0,
  averageCheckIn: null,
  averageWorkHours: 0,
  overtimeHours: 0,
};

const normalizeDepartmentName = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();

const normalizeEmploymentType = (value?: string | null): EmploymentType => {
  const normalized = value?.trim().toLowerCase();
  if (
    normalized === 'full-time'
    || normalized === 'part-time'
    || normalized === 'contract'
    || normalized === 'intern'
  ) {
    return normalized;
  }

  return 'full-time';
};

const normalizeEmployeeStatus = (value?: string | null, isActive?: boolean): EmployeeStatus => {
  const normalized = value?.trim().toLowerCase();
  if (
    normalized === 'active'
    || normalized === 'inactive'
    || normalized === 'on-leave'
    || normalized === 'probation'
  ) {
    return normalized;
  }

  return isActive === false ? 'inactive' : 'active';
};

const parseSkills = (value?: string) =>
  (value || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

const getErrorMessage = (error: unknown, fallback: string) => {
  if (
    error
    && typeof error === 'object'
    && 'response' in error
  ) {
    const response = (error as { response?: { data?: { message?: string } } }).response;
    if (response?.data?.message) {
      return response.data.message;
    }
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallback;
};

const buildFallbackDepartment = (name: string): Department => {
  const label = name.trim() || 'Unassigned';
  const compact = label.replace(/[^a-z0-9]/gi, '').toUpperCase();

  return {
    id: `profile-${normalizeDepartmentName(label).replace(/[^a-z0-9]+/g, '-') || 'unassigned'}`,
    name: label,
    code: (compact || 'UNASS').slice(0, 5),
    description: `${label} department`,
    employeeCount: 0,
    budget: 0,
    color: 'hsl(var(--primary))',
    createdAt: new Date(),
    isActive: true,
  };
};

const mapDepartmentData = (data: DepartmentEntity[]): Department[] =>
  data.map((department) => ({
    id: department.id,
    name: department.name || '',
    code: department.code || '',
    description: department.description || '',
    headId: department.headId || undefined,
    headName: department.headName || undefined,
    headAvatar: department.headAvatar || undefined,
    employeeCount: Number(department.employeeCount || 0),
    budget: Number(department.budget || 0),
    color: department.color || 'hsl(var(--primary))',
    createdAt: new Date(department.createdAt || Date.now()),
    isActive: department.isActive !== false,
  }));

const ensureDepartmentOption = (departments: Department[], profile: EmployeeProfileEntity | null): Department[] => {
  const nextDepartments = [...departments];
  const profileDepartmentName = profile?.department?.trim() || '';

  if (!nextDepartments.length) {
    nextDepartments.push(buildFallbackDepartment(profileDepartmentName));
    return nextDepartments;
  }

  if (
    profileDepartmentName
    && !nextDepartments.some(
      (department) => normalizeDepartmentName(department.name) === normalizeDepartmentName(profileDepartmentName),
    )
  ) {
    nextDepartments.unshift(buildFallbackDepartment(profileDepartmentName));
  }

  return nextDepartments;
};

const mapProfileToEmployee = (profile: EmployeeProfileEntity, departments: Department[]): Employee => {
  const departmentName = profile.department || '';
  const matchedDepartment = departments.find(
    (department) => normalizeDepartmentName(department.name) === normalizeDepartmentName(departmentName),
  );

  return {
    id: profile.id,
    employeeId: profile.employeeNumber || `EMP${String(profile.id || '').slice(0, 4)}`,
    firstName: profile.user?.firstName || '',
    lastName: profile.user?.lastName || '',
    email: profile.user?.email || '',
    phone: profile.phone || '',
    avatar: profile.user?.avatar || undefined,
    position: profile.position || '',
    departmentId: matchedDepartment?.id || departments[0]?.id || buildFallbackDepartment(departmentName).id,
    departmentName,
    managerId: profile.managerId || undefined,
    managerName: profile.managerName || undefined,
    status: normalizeEmployeeStatus(profile.employmentStatus, profile.isActive),
    employmentType: normalizeEmploymentType(profile.employmentType),
    joinDate: toSafeDate(profile.hireDate || profile.createdAt || null),
    salary: Number(profile.salary || 0),
    skills: profile.skills || [],
    address: {
      street: profile.address?.street || '',
      city: profile.address?.city || '',
      state: profile.address?.state || '',
      zipCode: profile.address?.zipCode || '',
      country: profile.address?.country || '',
    },
    emergencyContact: {
      name: profile.emergencyContact?.name || '',
      relationship: profile.emergencyContact?.relationship || '',
      phone: profile.emergencyContact?.phone || '',
    },
    documents: (profile.documents || []).map((document) => ({
      id: document.id,
      name: document.name || 'Document',
      type: document.type || 'file',
      uploadedAt: new Date(document.uploadedAt || Date.now()),
    })),
    performance: {
      rating: 0,
      lastReviewDate: new Date(),
      nextReviewDate: new Date(),
    },
  };
};

const emptyToNull = (value?: string | null) => {
  const trimmed = value?.trim() || '';
  return trimmed ? trimmed : null;
};

/**
 * PUT /employees/me (updateMyEmployeeSchema) only accepts these self-service fields;
 * anything else is stripped by the backend validator, and empty strings fail its
 * phone / postal-code / name refinements, so blanks are sent as null.
 */
const buildMyProfilePayload = (data: EmployeeFormPayload) => ({
  firstName: data.firstName.trim(),
  lastName: data.lastName.trim(),
  phone: emptyToNull(data.phone),
  skills: parseSkills(data.skills),
  address: {
    street: emptyToNull(data.street),
    city: emptyToNull(data.city),
    state: emptyToNull(data.state),
    zipCode: emptyToNull(data.zipCode),
    country: emptyToNull(data.country),
  },
  emergencyContact: {
    name: emptyToNull(data.emergencyName),
    relationship: emptyToNull(data.emergencyRelationship),
    phone: emptyToNull(data.emergencyPhone),
  },
});

const toFormValues = (employee: Employee): EmployeeFormPayload => ({
  firstName: employee.firstName,
  lastName: employee.lastName,
  phone: employee.phone || '',
  street: employee.address.street || '',
  city: employee.address.city || '',
  state: employee.address.state || '',
  zipCode: employee.address.zipCode || '',
  country: employee.address.country || '',
  emergencyName: employee.emergencyContact.name || '',
  emergencyRelationship: employee.emergencyContact.relationship || '',
  emergencyPhone: employee.emergencyContact.phone || '',
  skills: employee.skills.join(', '),
});

const persistProfileSession = (profile: EmployeeProfileEntity) => {
  try {
    const storedUser = JSON.parse(window.localStorage.getItem('user') || '{}');
    window.localStorage.setItem('user', JSON.stringify({
      ...storedUser,
      id: profile.user?.id || storedUser.id,
      firstName: profile.user?.firstName || storedUser.firstName,
      lastName: profile.user?.lastName || storedUser.lastName,
      email: profile.user?.email || storedUser.email,
      avatar: profile.user?.avatar || storedUser.avatar,
      phone: profile.phone || storedUser.phone,
    }));

    const storedEmployee = JSON.parse(window.localStorage.getItem('employee') || '{}');
    window.localStorage.setItem('employee', JSON.stringify({
      ...storedEmployee,
      id: profile.id,
      employeeNumber: profile.employeeNumber,
      department: profile.department,
      position: profile.position,
      role: profile.role ? { ...(storedEmployee.role || {}), ...profile.role } : storedEmployee.role,
      roleName: profile.role?.name || storedEmployee.roleName,
    }));
  } catch {
    // Ignore session persistence errors so the saved profile still succeeds.
  }
};

const formatRange = (leave: LeaveRequestEntity): string => {
  const start = new Date(leave.startDate);
  const end = new Date(leave.endDate);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return `${leave.startDate} - ${leave.endDate}`;
  }

  return `${format(start, 'MMM d, yyyy')} - ${format(end, 'MMM d, yyyy')}`;
};

const toSafeDate = (value?: string | null, fallback?: Date): Date => {
  const candidate = value ? new Date(value) : null;
  if (candidate && !Number.isNaN(candidate.getTime())) {
    return candidate;
  }

  return fallback || new Date();
};

const formatMaybeDate = (value?: string | null): string => {
  const candidate = value ? new Date(value) : null;
  if (!candidate || Number.isNaN(candidate.getTime())) {
    return 'Not added yet';
  }

  return format(candidate, 'MMM d, yyyy');
};

const ProfilePage: React.FC = () => {
  const [profile, setProfile] = useState<EmployeeProfileEntity | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [attendanceSummary, setAttendanceSummary] = useState<AttendanceSummaryEntity>(EMPTY_SUMMARY);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequestEntity[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [attendanceError, setAttendanceError] = useState<string | null>(null);

  const loadProfile = useCallback(async (showLoader: boolean) => {
    if (showLoader) {
      setIsLoading(true);
    } else {
      setIsRefreshing(true);
    }

    try {
      const now = new Date();
      // Leave and attendance are optional extras (a user may lack attendance
      // access); only a failed profile request blanks the page.
      const [profileResult, leaveResult, summaryResult, departmentResult] = await Promise.allSettled([
        getMyEmployeeProfile(),
        getMyLeaveRequests(),
        getMyAttendanceSummary({
          dateFrom: startOfYear(now).toISOString(),
          dateTo: endOfDay(now).toISOString(),
        }),
        getMyDepartments(),
      ]);

      if (profileResult.status === 'rejected') throw profileResult.reason;
      const profileData = profileResult.value;
      setProfile(profileData);
      setLeaveRequests(leaveResult.status === 'fulfilled' ? leaveResult.value : []);
      setLeaveError(leaveResult.status === 'rejected' ? getErrorMessage(leaveResult.reason, 'Leave requests could not be loaded.') : null);
      setAttendanceSummary(summaryResult.status === 'fulfilled' ? summaryResult.value : EMPTY_SUMMARY);
      setAttendanceError(summaryResult.status === 'rejected' ? getErrorMessage(summaryResult.reason, 'Attendance could not be loaded.') : null);
      setDepartments(ensureDepartmentOption(mapDepartmentData(departmentResult.status === 'fulfilled' ? departmentResult.value : []), profileData));
      persistProfileSession(profileData);
    } catch (error) {
      console.error('Failed to load profile:', error);
      toast.error(getErrorMessage(error, 'Failed to load your profile'));
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadProfile(true);
  }, [loadProfile]);

  const editableEmployee = useMemo(() => (
    profile ? mapProfileToEmployee(profile, ensureDepartmentOption(departments, profile)) : undefined
  ), [departments, profile]);

  const roleLabel = profile?.role?.name || getStoredEmployeeRoleName(getStoredEmployee()) || 'Team Member';
  const statusConfig = getEmployeeStatusConfig(editableEmployee?.status || 'active');
  const employmentConfig = getEmploymentTypeConfig(editableEmployee?.employmentType || 'full-time');

  const approvedLeaveRequests = useMemo(
    () => leaveRequests.filter((request) => request.status === 'approved'),
    [leaveRequests],
  );
  const pendingLeaveRequests = useMemo(
    () => leaveRequests.filter((request) => request.status === 'pending'),
    [leaveRequests],
  );
  const recentLeaveRequests = useMemo(
    () => [...leaveRequests].sort((a, b) => (
      new Date(b.appliedAt).getTime() - new Date(a.appliedAt).getTime()
    )).slice(0, 5),
    [leaveRequests],
  );

  const daysWorked = attendanceSummary.presentCount + attendanceSummary.lateCount + attendanceSummary.halfDayCount;
  const leaveDaysTaken = approvedLeaveRequests.reduce((total, request) => total + Number(request.totalDays || 0), 0);
  const attendanceRate = attendanceSummary.totalWorkingDays > 0
    ? Math.round((daysWorked / attendanceSummary.totalWorkingDays) * 100)
    : 0;

  const handleEditProfile = async (data: EmployeeFormPayload) => {
    try {
      const updatedProfile = await updateMyEmployeeProfile(buildMyProfilePayload(data));
      setProfile(updatedProfile);
      setDepartments((current) => ensureDepartmentOption(current, updatedProfile));
      persistProfileSession(updatedProfile);
      toast.success('Profile updated successfully');
      return true;
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to update your profile'));
      return false;
    }
  };

  if (isLoading) {
    return (
      <TplPage rootClass="wtp-profile">
        <Card className="wtp-card-sm"><TplLoading label="Loading profile..." /></Card>
      </TplPage>
    );
  }

  if (!profile || !editableEmployee) {
    return (
      <TplPage rootClass="wtp-profile">
        <Card className="wtp-card-sm">
          <TplEmpty
            icon="info"
            title="Profile unavailable"
            body="We couldn't load the employee profile linked to this account. Please contact your administrator if this user is missing an employee record."
            action={(
              <button type="button" className="btn outline" onClick={() => { void loadProfile(true); }}>
                Try again
              </button>
            )}
          />
        </Card>
      </TplPage>
    );
  }

  const fullName = `${editableEmployee.firstName} ${editableEmployee.lastName}`.trim();
  const editButton = (
    <button type="button" className="btn outline sm" onClick={() => setIsEditDialogOpen(true)}>
      <Icon name="pencil" size={14} /> Edit
    </button>
  );
  const infoTile = (icon: string, label: string, value: React.ReactNode) => (
    <div className="wtp-item">
      <span className="ct-kpi-ic" style={{ width: 36, height: 36, borderRadius: 11 }}>
        <Icon name={icon} size={16} stroke={2} />
      </span>
      <div>
        <small>{label}</small>
        <strong>{value}</strong>
      </div>
    </div>
  );

  return (
    <TplPage rootClass="wtp-profile">
      <TplHead page="/profile" title="My Profile" eyebrow="Account">
        <button type="button" className="btn outline" onClick={() => { void loadProfile(false); }}>
          <Icon name="refresh" size={16} className={isRefreshing ? 'wtp-spin' : undefined} /> Refresh
        </button>
        <button type="button" className="btn accent" onClick={() => setIsEditDialogOpen(true)}>
          <Icon name="pencil" size={16} /> Edit Profile
        </button>
      </TplHead>

      {/* Identity card (template company card header + stat strip) */}
      <Card className="co-card wtp-profile-card" d={120} style={{ '--lc': 'var(--accent)' }}>
        <span className="co-band" aria-hidden="true" />
        <div className="co-top rv" style={{ '--i': 0 }}>
          <TplPhotoAvatar name={fullName || '?'} src={editableEmployee.avatar} size={72} />
          <div className="co-name">
            <h4 style={{ fontSize: 22 }}>{fullName}</h4>
            <small>
              {editableEmployee.position || 'Team Member'}{editableEmployee.departmentName ? ` • ${editableEmployee.departmentName}` : ''}
            </small>
          </div>
        </div>
        <div className="wtp-row rv" style={{ '--i': 1 }}>
          <Chip tone={EMPLOYEE_STATUS_TONE[editableEmployee.status] ?? 'muted'} dot>{statusConfig.label}</Chip>
          <Chip tone="muted">{employmentConfig.label}</Chip>
          <Chip tone="accent">{roleLabel}</Chip>
          <Chip tone="muted">{editableEmployee.employeeId}</Chip>
        </div>
        <dl className="co-stats rv" style={{ '--i': 2 }}>
          <div><dt>Email</dt><dd className="wtp-ellipsis">{editableEmployee.email || 'Not added yet'}</dd></div>
          <div><dt>Phone</dt><dd>{editableEmployee.phone || 'Not added yet'}</dd></div>
          <div><dt>Hire Date</dt><dd>{formatMaybeDate(profile.hireDate)}</dd></div>
          <div>
            <dt>Address</dt>
            <dd>{[editableEmployee.address.city, editableEmployee.address.state].filter(Boolean).join(', ') || 'Not added yet'}</dd>
          </div>
        </dl>
      </Card>

      {attendanceError || leaveError ? (
        <p className="wtp-muted" role="status" style={{ margin: '0 0 12px' }}>
          {[attendanceError ? 'Attendance figures are unavailable right now.' : '', leaveError ? 'Leave requests are unavailable right now.' : ''].filter(Boolean).join(' ')}{' '}
          <button type="button" className="link-btn" onClick={() => { void loadProfile(false); }}>Try again</button>
        </p>
      ) : null}

      <TplKpis
        tiles={[
          { id: 'worked', label: 'Days Worked This Year', value: daysWorked, icon: 'checkCircle', tone: 'accent', note: `${attendanceSummary.totalWorkingDays} scheduled work days tracked this year` },
          { id: 'approved', label: 'Approved Leave Requests', value: approvedLeaveRequests.length, icon: 'calendar', tone: 'amber', note: `Pending requests: ${pendingLeaveRequests.length}` },
          { id: 'taken', label: 'Leave Days Taken', value: leaveDaysTaken, icon: 'clock', tone: 'red', note: 'Based on approved leave requests' },
          { id: 'rate', label: 'Attendance Rate', value: attendanceRate, unit: '%', icon: 'check', tone: 'green', note: `Avg. work hours: ${attendanceSummary.averageWorkHours.toFixed(1)} per day` },
        ]}
      />

      <div className="wtp-split">
        <div className="wtp-stack">
          <Card d={240}>
            <CardHead title="Work Profile" sub="Your role, compensation, reporting line, and employment setup.">{editButton}</CardHead>
            <div className="wtp-grid" style={{ gap: 12 }}>
              {infoTile('crown', 'Role', roleLabel)}
              {infoTile('layers', 'Position', editableEmployee.position || 'Not added yet')}
              {infoTile('building', 'Department', editableEmployee.departmentName || 'Not added yet')}
              {infoTile('dollar', 'Annual Salary', editableEmployee.salary > 0 ? formatCurrency(editableEmployee.salary) : 'Not added yet')}
              {infoTile('users', 'Manager', editableEmployee.managerName || 'Not assigned')}
              {infoTile('clock', 'Average Check-In', attendanceSummary.averageCheckIn || 'No attendance yet')}
            </div>
          </Card>

          <Card d={300}>
            <CardHead title="Contact And Address" sub="Primary contact details and the address stored for this employee record.">{editButton}</CardHead>
            <div className="wtp-grid" style={{ gap: 12 }}>
              {infoTile('mail', 'Email Address', editableEmployee.email || 'Not added yet')}
              {infoTile('phone', 'Phone Number', editableEmployee.phone || 'Not added yet')}
            </div>
            <div className="wtp-box" style={{ marginTop: 12 }}>
              <small className="wtp-muted">Street Address</small>
              <p className="wtp-prose" style={{ margin: '6px 0 0' }}>
                {editableEmployee.address.street || 'Not added yet'}
                <br />
                {[editableEmployee.address.city, editableEmployee.address.state, editableEmployee.address.zipCode].filter(Boolean).join(', ') || 'City, state, and postal code not added yet'}
                <br />
                {editableEmployee.address.country || 'Country not added yet'}
              </p>
            </div>
          </Card>

          <Card d={360}>
            <CardHead title="Emergency Contact" sub="Safety information used if someone needs to be reached urgently.">{editButton}</CardHead>
            <div className="wtp-grid wtp-grid-3" style={{ gap: 12 }}>
              {infoTile('users', 'Contact Name', editableEmployee.emergencyContact.name || 'Not added yet')}
              {infoTile('link', 'Relationship', editableEmployee.emergencyContact.relationship || 'Not added yet')}
              {infoTile('phone', 'Emergency Phone', editableEmployee.emergencyContact.phone || 'Not added yet')}
            </div>
          </Card>
        </div>

        <div className="wtp-stack">
          <Card d={280}>
            <CardHead title="Skills" />
            {editableEmployee.skills.length > 0 ? (
              <div className="wtp-row">
                {editableEmployee.skills.map((skill) => <Chip key={skill} tone="accent">{skill}</Chip>)}
              </div>
            ) : (
              <p className="wtp-muted">No skills have been added to this profile yet.</p>
            )}
          </Card>

          <Card d={340}>
            <CardHead title="Leave Snapshot" />
            {recentLeaveRequests.length > 0 ? (
              <ul className="wtp-list">
                {recentLeaveRequests.map((request) => (
                  <li key={request.id} className="wtp-item">
                    <div>
                      <strong style={{ textTransform: 'capitalize' }}>{request.leaveType} leave</strong>
                      <small>{formatRange(request)} · {request.totalDays} day(s)</small>
                    </div>
                    <Chip tone={LEAVE_STATUS_TONE[request.status] ?? 'muted'} dot>{request.status}</Chip>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="wtp-muted">No leave requests have been recorded for this employee yet.</p>
            )}
          </Card>

          <Card d={400}>
            <CardHead title="Documents" />
            {profile.documents && profile.documents.length > 0 ? (
              <ul className="wtp-list">
                {profile.documents.map((document) => (
                  <li key={document.id} className="wtp-item">
                    <span className="ct-kpi-ic" style={{ width: 36, height: 36, borderRadius: 11 }}><Icon name="file" size={16} /></span>
                    <div>
                      <strong>{document.name || 'Document'}</strong>
                      <small>{document.uploadedAt ? `Uploaded ${formatMaybeDate(document.uploadedAt)}` : 'Upload date unavailable'}</small>
                    </div>
                    {document.fileUrl ? (
                      <button
                        type="button"
                        className="btn outline sm"
                        onClick={() => window.open(document.fileUrl, '_blank', 'noopener,noreferrer')}
                      >
                        <Icon name="download" size={14} /> Open
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="wtp-muted">No employee documents have been uploaded yet.</p>
            )}
          </Card>
        </div>
      </div>

      <MyProfileDialog
        open={isEditDialogOpen}
        onClose={() => setIsEditDialogOpen(false)}
        employee={editableEmployee}
        employmentLabel={employmentConfig.label}
        onSubmit={handleEditProfile}
        onAvatarChanged={(avatarUrl) => setProfile((current) => (
          current ? { ...current, user: { ...(current.user || {}), avatar: avatarUrl } as EmployeeProfileEntity['user'] } : current
        ))}
      />
    </TplPage>
  );
};

const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
const PHOTO_MAX_BYTES = 2 * 1024 * 1024;

/* Self-service edit: only the fields the user can change are inputs; the
   administrator-managed ones are listed read-only so nothing looks editable
   that would be silently dropped. */
function MyProfileDialog({
  open,
  onClose,
  employee,
  employmentLabel,
  onSubmit,
  onAvatarChanged,
}: {
  open: boolean;
  onClose: () => void;
  employee: Employee;
  employmentLabel: string;
  onSubmit: (data: EmployeeFormPayload) => Promise<boolean>;
  onAvatarChanged: (avatarUrl: string) => void;
}) {
  const [values, setValues] = useState<EmployeeFormPayload>(() => toFormValues(employee));
  const [initial, setInitial] = useState<EmployeeFormPayload>(() => toFormValues(employee));
  const [submitted, setSubmitted] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  useEffect(() => {
    if (!open) return;
    const next = toFormValues(employee);
    setValues(next);
    setInitial(next);
    setSubmitted(false);
    // Reset only when the dialog opens, not on every profile refresh while editing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const dirty = (Object.keys(values) as Array<keyof EmployeeFormPayload>).some((key) => (values[key] || '') !== (initial[key] || ''));
  const set = (key: keyof EmployeeFormPayload) => (event: React.ChangeEvent<HTMLInputElement>) => {
    const { value } = event.target;
    setValues((current) => ({ ...current, [key]: value }));
  };
  const firstNameError = submitted && !values.firstName.trim() ? 'First name is required.' : undefined;
  const lastNameError = submitted && !values.lastName.trim() ? 'Last name is required.' : undefined;

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
    if (!values.firstName.trim() || !values.lastName.trim()) return;
    setIsSaving(true);
    const ok = await onSubmit(values);
    setIsSaving(false);
    if (ok) onClose();
  };

  const handlePhoto = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!PHOTO_TYPES.includes(file.type)) {
      toast.error('Please upload a PNG, JPG, or WEBP photo.');
      return;
    }
    if (file.size > PHOTO_MAX_BYTES) {
      toast.error('Please upload a photo smaller than 2MB.');
      return;
    }
    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append('avatar', file);
      const response = await api.post(`/employees/${employee.id}/avatar`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const avatarUrl = response.data?.data?.avatarUrl || response.data?.avatarUrl;
      const normalized = typeof avatarUrl === 'string' && avatarUrl ? `${API_ORIGIN}${avatarUrl}` : '';
      if (normalized) {
        onAvatarChanged(normalized);
        const storedEmployee = getStoredEmployee();
        let storedUser: Record<string, unknown> | null = null;
        try {
          storedUser = JSON.parse(window.localStorage.getItem('user') || 'null');
        } catch {
          storedUser = null;
        }
        updateStoredAccessContext({
          user: storedUser ? { ...storedUser, avatar: normalized } : undefined,
          employee: storedEmployee ? { ...storedEmployee, avatar: normalized } : undefined,
        });
      }
      toast.success('Photo updated');
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to upload your photo'));
    } finally {
      setIsUploading(false);
    }
  };

  const adminManaged: Array<[string, string]> = [
    ['Email', employee.email || 'Not added yet'],
    ['Position', employee.position || 'Not added yet'],
    ['Department', employee.departmentName || 'Not added yet'],
    ['Employment type', employmentLabel],
    ['Join date', Number.isNaN(employee.joinDate.getTime()) ? 'Not added yet' : format(employee.joinDate, 'MMM d, yyyy')],
    ['Salary', employee.salary > 0 ? formatCurrency(employee.salary) : 'Not added yet'],
  ];

  return (
    <Modal
      open={open}
      onClose={() => !isSaving && onClose()}
      title="Edit my profile"
      sub="Update your contact details, address, emergency contact and skills."
      icon="pencil"
      width={640}
      dirty={dirty && !isSaving}
      footer={(
        <>
          <button type="button" className="btn outline" onClick={onClose} disabled={isSaving}>Cancel</button>
          <button type="submit" form="my-profile-form" className="btn accent" disabled={isSaving || isUploading}>
            {isSaving ? 'Saving...' : 'Save changes'}
          </button>
        </>
      )}
    >
      <form id="my-profile-form" noValidate onSubmit={(event) => { void handleSubmit(event); }} className="wtp-stack">
        <div className="wtp-row" style={{ alignItems: 'center', gap: 14 }}>
          <TplPhotoAvatar name={`${employee.firstName} ${employee.lastName}`.trim() || '?'} src={employee.avatar} size={56} />
          <label className="btn outline sm" style={{ cursor: isUploading ? 'wait' : 'pointer' }}>
            <Icon name="upload" size={14} /> {isUploading ? 'Uploading...' : 'Change photo'}
            <input type="file" accept={PHOTO_TYPES.join(',')} onChange={(event) => { void handlePhoto(event); }} disabled={isUploading} hidden />
          </label>
          <small className="wtp-muted">PNG, JPG or WEBP, up to 2MB.</small>
        </div>

        <div className="wtp-form">
          <Field label="First name *" hint={firstNameError} className={firstNameError ? 'invalid' : undefined}>
            <input className="input" value={values.firstName} onChange={set('firstName')} autoComplete="given-name" aria-invalid={firstNameError ? true : undefined} maxLength={50} />
          </Field>
          <Field label="Last name *" hint={lastNameError} className={lastNameError ? 'invalid' : undefined}>
            <input className="input" value={values.lastName} onChange={set('lastName')} autoComplete="family-name" aria-invalid={lastNameError ? true : undefined} maxLength={50} />
          </Field>
          <Field label="Phone">
            <input className="input" type="tel" inputMode="tel" value={values.phone} onChange={set('phone')} autoComplete="tel" />
          </Field>
          <Field label="Skills" hint="Separate skills with commas.">
            <input className="input" value={values.skills || ''} onChange={set('skills')} placeholder="Negotiation, CRM, Cold calling" />
          </Field>
          <div className="full">
            <Field label="Street address">
              <input className="input" value={values.street || ''} onChange={set('street')} autoComplete="street-address" />
            </Field>
          </div>
          <Field label="City"><input className="input" value={values.city || ''} onChange={set('city')} autoComplete="address-level2" /></Field>
          <Field label="State / Province"><input className="input" value={values.state || ''} onChange={set('state')} autoComplete="address-level1" /></Field>
          <Field label="Postal code"><input className="input" value={values.zipCode || ''} onChange={set('zipCode')} autoComplete="postal-code" /></Field>
          <Field label="Country"><input className="input" value={values.country || ''} onChange={set('country')} autoComplete="country-name" /></Field>
          <Field label="Emergency contact name"><input className="input" value={values.emergencyName || ''} onChange={set('emergencyName')} /></Field>
          <Field label="Relationship"><input className="input" value={values.emergencyRelationship || ''} onChange={set('emergencyRelationship')} /></Field>
          <Field label="Emergency phone"><input className="input" type="tel" inputMode="tel" value={values.emergencyPhone || ''} onChange={set('emergencyPhone')} /></Field>
        </div>

        <div className="wtp-box">
          <small className="wtp-muted">Managed by your administrator. Ask them to change these.</small>
          <dl className="wtp-grid" style={{ gap: 8, marginTop: 8 }}>
            {adminManaged.map(([label, value]) => (
              <div key={label}>
                <dt className="wtp-muted" style={{ fontSize: 12 }}>{label}</dt>
                <dd style={{ margin: 0, fontWeight: 600 }}>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </form>
    </Modal>
  );
}

export default ProfilePage;
