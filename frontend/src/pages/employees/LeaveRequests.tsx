import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { endOfDay, endOfMonth, startOfDay, startOfMonth } from 'date-fns';
import { Card, CardHead, Chip, Field, Modal, SearchInput, Segmented, Select as TplSelect } from '@/components/planora/tpl/ui';
import { Icon, TplEmpty, TplHead, TplLoading, TplPage } from '@/pages/workspace-tpl/parts';
import { toast } from 'sonner';
import { useForwardEmployeeCreate } from './useForwardEmployeeCreate';
import { useIsMobile } from '@/hooks/useIsMobile';
import {
  LeaveStats,
  LeaveRequestCard,
  LeaveRequestTable,
  LeaveBalanceCard,
  LeaveCalendar,
  AddLeaveRequestDialog,
  AttendanceRecord,
  LeaveBalance,
  LeaveRequest,
  LeaveType,
  getLeaveStatusConfig,
  getLeaveTypeConfig,
} from '@/components/employees';
import { LEAVE_STATUS_TONE } from '@/components/employees/tpl-tones';
import { getStoredEmployee, isStoredEmployeeAdmin } from '@/features/auth/lib/auth-storage';
import {
  AttendanceEntity,
  LeaveRequestEntity,
  createLeaveRequest,
  getMyAttendanceRecords,
  getLeaveRequests,
  getMyLeaveRequests,
  reviewLeaveRequest,
} from '@/features/users';
import { loadFailureMessage } from '@/lib/load-error';

const SUPPORTED_LEAVE_TYPES: LeaveType[] = ['annual', 'sick', 'personal', 'unpaid'];


type LeaveRequestFormValues = {
  leaveType: 'annual' | 'sick' | 'personal' | 'unpaid';
  startDate: string;
  endDate: string;
  reason: string;
};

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

const toLeaveRequest = (request: LeaveRequestEntity): LeaveRequest => ({
  id: request.id,
  employeeId: request.employeeId,
  employeeName: request.employeeName,
  employeeAvatar: request.employeeAvatar || undefined,
  employeePosition: request.employeePosition,
  departmentName: request.departmentName,
  leaveType: request.leaveType,
  startDate: new Date(request.startDate),
  endDate: new Date(request.endDate),
  totalDays: Number(request.totalDays || 0),
  reason: request.reason,
  status: request.status,
  appliedAt: new Date(request.appliedAt),
  approvedBy: request.approvedBy,
  approvedAt: request.approvedAt ? new Date(request.approvedAt) : undefined,
  rejectionReason: request.rejectionReason,
});

const toAttendanceRecord = (record: AttendanceEntity): AttendanceRecord => ({
  id: record.id,
  employeeId: record.employeeId,
  employeeName: record.employeeName,
  employeeAvatar: record.employeeAvatar || undefined,
  date: new Date(record.date),
  checkIn: record.checkIn ? new Date(record.checkIn) : undefined,
  checkOut: record.checkOut ? new Date(record.checkOut) : undefined,
  status: record.status,
  workHours: Number(record.workHours || 0),
  workMinutes: Number(record.workMinutes || 0),
  overtime: Number(record.overtime || 0),
  overtimeMinutes: Number(record.overtimeMinutes || 0),
  notes: record.notes || undefined,
  location: record.location,
  isRemote: record.isRemote,
  clockInLat: typeof record.clockInLat === 'number' ? record.clockInLat : null,
  clockInLng: typeof record.clockInLng === 'number' ? record.clockInLng : null,
  clockOutLat: typeof record.clockOutLat === 'number' ? record.clockOutLat : null,
  clockOutLng: typeof record.clockOutLng === 'number' ? record.clockOutLng : null,
});

// The backend has no leave-allowance policy, so balances only report the
// real approved/pending days for this year. `total`/`available` stay 0 and
// the UI must not present them as an entitlement.
const deriveLeaveBalances = (requests: LeaveRequest[]): LeaveBalance[] => {
  const thisYear = new Date().getFullYear();
  const thisYearRequests = requests.filter((request) => request.startDate.getFullYear() === thisYear);
  return SUPPORTED_LEAVE_TYPES.map((type) => {
    const used = thisYearRequests
      .filter((request) => request.leaveType === type && request.status === 'approved')
      .reduce((sum, request) => sum + request.totalDays, 0);
    const pending = thisYearRequests
      .filter((request) => request.leaveType === type && request.status === 'pending')
      .reduce((sum, request) => sum + request.totalDays, 0);

    return {
      type,
      total: 0,
      used,
      pending,
      available: 0,
    };
  });
};

const LeaveRequestsPage: React.FC = () => {
  useForwardEmployeeCreate();
  const { isMobile } = useIsMobile();
  const storedEmployee = getStoredEmployee();
  const currentEmployeeId = typeof storedEmployee?.id === 'string' ? storedEmployee.id : undefined;
  const isAdminUser = isStoredEmployeeAdmin(storedEmployee);

  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<LeaveType | 'all'>('all');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [activeTab, setActiveTab] = useState('all');
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  // UX-058: say whether the connection or the server failed, not always "check your connection".
  const [loadErrorText, setLoadErrorText] = useState('');
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(new Date());
  const [calendarAttendance, setCalendarAttendance] = useState<AttendanceRecord[]>([]);
  const [detailsRequest, setDetailsRequest] = useState<LeaveRequest | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const effectiveViewMode = isMobile ? 'cards' : viewMode;

  const refreshData = useCallback(async (showErrorToast = true) => {
    try {
      const data = isAdminUser
        ? await getLeaveRequests()
        : await getMyLeaveRequests();
      setLeaveRequests(data.map(toLeaveRequest));
      setLoadFailed(false);
    } catch (error) {
      console.error('Failed to load leave requests:', error);
      setLoadFailed(true);
      setLoadErrorText(loadFailureMessage(error, 'leave requests'));
      if (showErrorToast) {
        toast.error(getErrorMessage(error, 'Failed to load leave requests'));
      }
    }
  }, [isAdminUser]);

  const refreshCalendarAttendance = useCallback(async (month: Date, showErrorToast = true) => {
    if (isAdminUser || !currentEmployeeId) {
      setCalendarAttendance([]);
      return;
    }

    try {
      const data = await getMyAttendanceRecords({
        dateFrom: startOfDay(startOfMonth(month)).toISOString(),
        dateTo: endOfDay(endOfMonth(month)).toISOString(),
      });
      setCalendarAttendance(data.map(toAttendanceRecord));
    } catch (error) {
      console.error('Failed to load leave calendar attendance:', error);
      if (showErrorToast) {
        toast.error(getErrorMessage(error, 'Failed to load leave calendar attendance'));
      }
    }
  }, [currentEmployeeId, isAdminUser]);

  useEffect(() => {
    const load = async () => {
      setIsLoading(true);
      await refreshData(false);
      setIsLoading(false);
    };

    load();
  }, [refreshData]);

  useEffect(() => {
    refreshCalendarAttendance(calendarMonth, false);
  }, [calendarMonth, refreshCalendarAttendance]);

  const myLeaveRequests = useMemo(() => {
    if (!currentEmployeeId) {
      return [];
    }

    return leaveRequests.filter((request) => request.employeeId === currentEmployeeId);
  }, [currentEmployeeId, leaveRequests]);

  const leaveBalances = useMemo(
    () => deriveLeaveBalances(myLeaveRequests),
    [myLeaveRequests],
  );

  const stats = useMemo(() => {
    const now = new Date();
    const thisMonth = now.getMonth();
    const thisYear = now.getFullYear();

    const thisMonthRequests = leaveRequests.filter((request) => (
      request.appliedAt.getMonth() === thisMonth
      && request.appliedAt.getFullYear() === thisYear
    ));

    return {
      pendingRequests: leaveRequests.filter((request) => request.status === 'pending').length,
      approvedThisMonth: thisMonthRequests.filter((request) => request.status === 'approved').length,
      rejectedThisMonth: thisMonthRequests.filter((request) => request.status === 'rejected').length,
      employeesOnLeave: leaveRequests.filter((request) => {
        if (request.status !== 'approved') {
          return false;
        }

        return now >= request.startDate && now <= request.endDate;
      }).length,
    };
  }, [leaveRequests]);

  const filteredRequests = useMemo(() => {
    let result = [...leaveRequests];

    switch (activeTab) {
      case 'pending':
        result = result.filter((request) => request.status === 'pending');
        break;
      case 'approved':
        result = result.filter((request) => request.status === 'approved');
        break;
      case 'rejected':
        result = result.filter((request) => request.status === 'rejected');
        break;
      default:
        break;
    }

    if (typeFilter !== 'all') {
      result = result.filter((request) => request.leaveType === typeFilter);
    }

    if (searchQuery.trim()) {
      const query = searchQuery.trim().toLowerCase();
      result = result.filter((request) => (
        request.employeeName.toLowerCase().includes(query)
        || request.reason.toLowerCase().includes(query)
        || request.departmentName.toLowerCase().includes(query)
      ));
    }

    result.sort((a, b) => b.appliedAt.getTime() - a.appliedAt.getTime());
    return result;
  }, [activeTab, leaveRequests, searchQuery, typeFilter]);

  const getTabCount = (tab: string) => {
    switch (tab) {
      case 'pending':
        return leaveRequests.filter((request) => request.status === 'pending').length;
      case 'approved':
        return leaveRequests.filter((request) => request.status === 'approved').length;
      case 'rejected':
        return leaveRequests.filter((request) => request.status === 'rejected').length;
      default:
        return leaveRequests.length;
    }
  };

  const exportRequests = () => {
    const headers = ['Employee', 'Department', 'Leave Type', 'Start Date', 'End Date', 'Total Days', 'Status', 'Reason'];
    const rows = filteredRequests.map((request) => [
      request.employeeName,
      request.departmentName,
      request.leaveType,
      request.startDate.toISOString().slice(0, 10),
      request.endDate.toISOString().slice(0, 10),
      String(request.totalDays),
      request.status,
      request.reason,
    ]);

    const csvContent = [headers, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `leave-requests-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    window.URL.revokeObjectURL(url);
    toast.success(`Exported ${filteredRequests.length} leave request${filteredRequests.length === 1 ? '' : 's'}`);
  };

  const submitReview = async (request: LeaveRequest, status: 'approved' | 'rejected', note?: string) => {
    setIsActionLoading(true);
    try {
      await reviewLeaveRequest(request.id, {
        status,
        reviewNote: note?.trim() ? note.trim() : null,
      });
      await refreshData(false);
      toast.success(`Leave request for ${request.employeeName} ${status}`);
      setDetailsRequest((current) => (current?.id === request.id ? null : current));
      setReviewNote('');
    } catch (error) {
      toast.error(getErrorMessage(error, `Failed to ${status === 'approved' ? 'approve' : 'reject'} leave request`));
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleApprove = (request: LeaveRequest) => submitReview(request, 'approved');

  // Rejecting opens the details dialog so the reviewer can give a reason
  // (sent as the backend `reviewNote`) before confirming.
  const handleReject = (request: LeaveRequest) => {
    setReviewNote('');
    setDetailsRequest(request);
  };

  const handleViewDetails = (request: LeaveRequest) => {
    setReviewNote('');
    setDetailsRequest(request);
  };

  const handleAddLeaveRequest = async (data: LeaveRequestFormValues) => {
    try {
      await createLeaveRequest(data);
      await refreshData(false);
      toast.success('Leave request submitted successfully');
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to submit leave request'));
      throw error;
    }
  };

  const upcomingLeaves = useMemo(() => (
    leaveRequests
      .filter((request) => request.status === 'approved' && request.startDate > new Date())
      .slice(0, 3)
  ), [leaveRequests]);

  return (
    <TplPage rootClass="wtp-leave">
      <TplHead
        title="Leave Requests"
        eyebrow="Team"
        sub={isAdminUser ? 'Manage and approve employee leave requests' : 'Apply for leave and track your approval status'}
      >
        <button type="button" className="btn outline" onClick={exportRequests} disabled={isLoading || filteredRequests.length === 0}>
          <Icon name="download" size={17} /> Export
        </button>
        <button type="button" className="btn accent" onClick={() => setIsAddDialogOpen(true)}>
          <Icon name="plus" size={17} /> Request Leave
        </button>
      </TplHead>

      <LeaveStats
        pendingRequests={stats.pendingRequests}
        approvedThisMonth={stats.approvedThisMonth}
        rejectedThisMonth={stats.rejectedThisMonth}
        employeesOnLeave={stats.employeesOnLeave}
      />

      <div className="wtp-split">
        <div className="wtp-stack">
          <Card className="wtp-table-card" d={300}>
            <div className="toolbar rv" style={{ '--i': 0 }}>
              <Segmented
                size="sm"
                label="Status"
                value={activeTab}
                onChange={setActiveTab}
                items={[
                  { value: 'all', label: 'All', count: getTabCount('all') },
                  { value: 'pending', label: 'Pending', count: getTabCount('pending') },
                  { value: 'approved', label: 'Approved', count: getTabCount('approved') },
                  { value: 'rejected', label: 'Rejected', count: getTabCount('rejected') },
                ]}
              />
              <span className="grow" />
              {!isMobile ? (
                <Segmented
                  className="wtp-view-seg"
                  iconOnly
                  size="sm"
                  label="View"
                  value={viewMode}
                  onChange={(value: string) => setViewMode(value as 'cards' | 'table')}
                  items={[
                    { value: 'cards', label: 'Cards', icon: 'grid' },
                    { value: 'table', label: 'Table', icon: 'list' },
                  ]}
                />
              ) : null}
            </div>
            <div className="toolbar rv" style={{ '--i': 1 }}>
              <SearchInput
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder={isAdminUser ? 'Search by employee, department, or reason...' : 'Search your leave requests...'}
              />
              <span className="grow" />
              <TplSelect
                value={typeFilter}
                onChange={(value: string) => setTypeFilter(value as LeaveType | 'all')}
                icon="tag"
                label="Leave Type"
                options={[
                  { value: 'all', label: 'All Types' },
                  { value: 'annual', label: 'Annual Leave' },
                  { value: 'sick', label: 'Sick Leave' },
                  { value: 'personal', label: 'Personal Leave' },
                  { value: 'unpaid', label: 'Unpaid Leave' },
                ]}
              />
              {/* Same state as the status tabs, so the two can never contradict each other. */}
              <TplSelect
                value={activeTab}
                onChange={(value: string) => setActiveTab(value)}
                icon="filter"
                label="Status"
                align="end"
                options={[
                  { value: 'all', label: 'All Statuses' },
                  { value: 'pending', label: 'Pending' },
                  { value: 'approved', label: 'Approved' },
                  { value: 'rejected', label: 'Rejected' },
                ]}
              />
            </div>

            {filteredRequests.length ? (
              effectiveViewMode === 'cards' ? (
                <div className="wtp-pad wtp-grid wtp-leave-cards">
                  {filteredRequests.map((request, index) => (
                    <LeaveRequestCard
                      key={request.id}
                      request={request}
                      onApprove={isAdminUser ? handleApprove : undefined}
                      onReject={isAdminUser ? handleReject : undefined}
                      onViewDetails={handleViewDetails}
                      showActions={isAdminUser && request.status === 'pending'}
                      actionsDisabled={isActionLoading}
                      index={index}
                    />
                  ))}
                </div>
              ) : (
                <LeaveRequestTable
                  requests={filteredRequests}
                  onApprove={isAdminUser ? handleApprove : undefined}
                  onReject={isAdminUser ? handleReject : undefined}
                  onViewDetails={handleViewDetails}
                  showActions={isAdminUser}
                  actionsDisabled={isActionLoading}
                />
              )
            ) : null}

            {isLoading && <TplLoading label="Loading leave requests…" />}

            {!isLoading && loadFailed && leaveRequests.length === 0 && (
              <TplEmpty
                icon="calendar"
                title="Leave requests could not be loaded"
                body={loadErrorText || "Please try again."}
                action={(
                  <button
                    type="button"
                    className="btn outline sm"
                    onClick={async () => {
                      setIsLoading(true);
                      await refreshData();
                      setIsLoading(false);
                    }}
                  >
                    <Icon name="refresh" size={15} /> Try again
                  </button>
                )}
              />
            )}

            {!isLoading && !(loadFailed && leaveRequests.length === 0) && filteredRequests.length === 0 && (
              <TplEmpty
                icon="calendar"
                title="No leave requests found"
                body={searchQuery || typeFilter !== 'all' || activeTab !== 'all'
                  ? 'Try adjusting your filters'
                  : isAdminUser
                    ? 'Employee leave requests will appear here'
                    : 'Your leave requests will appear here'}
              />
            )}
          </Card>

          <Card d={380} className="cl-main" aria-label="Leave Calendar">
            <LeaveCalendar
              leaveRequests={leaveRequests}
              attendanceRecords={calendarAttendance}
              showAbsences={!isAdminUser}
              month={calendarMonth}
              onMonthChange={setCalendarMonth}
              onRequestClick={handleViewDetails}
            />
          </Card>
        </div>

        <div className="wtp-stack">
          <LeaveBalanceCard balances={leaveBalances} />

          <Card d={360}>
            <CardHead title="Quick Actions" />
            <ul className="wtp-list">
              <li>
                <button type="button" className="btn outline block wtp-left" onClick={() => setIsAddDialogOpen(true)}>
                  <Icon name="plus" size={16} /> Request Time Off
                </button>
              </li>
              <li>
                <button type="button" className="btn outline block wtp-left" onClick={() => setActiveTab('pending')}>
                  <Icon name="clock" size={16} /> View Pending ({stats.pendingRequests})
                </button>
              </li>
              <li>
                <button type="button" className="btn outline block wtp-left" onClick={() => setActiveTab('approved')}>
                  <Icon name="calendar" size={16} /> View Approved
                </button>
              </li>
            </ul>
          </Card>

          <Card d={420}>
            <CardHead title="Upcoming Leaves" />
            <ul className="wtp-list">
              {upcomingLeaves.map((request) => (
                <li key={request.id} className="wtp-item">
                  <div>
                    <strong>{request.employeeName}</strong>
                    <small>
                      {request.startDate.toLocaleDateString()} - {request.endDate.toLocaleDateString()}
                    </small>
                  </div>
                  <Chip tone="accent">{request.totalDays}d</Chip>
                </li>
              ))}
            </ul>
            {upcomingLeaves.length === 0 && <p className="wtp-muted" style={{ textAlign: 'center', padding: '12px 0' }}>No upcoming leaves</p>}
          </Card>
        </div>
      </div>

      <AddLeaveRequestDialog
        open={isAddDialogOpen}
        onOpenChange={setIsAddDialogOpen}
        onSubmit={handleAddLeaveRequest}
        leaveBalances={leaveBalances}
      />

      {detailsRequest ? (
        <Modal
          open
          onClose={() => {
            if (!isActionLoading) setDetailsRequest(null);
          }}
          icon="calendar"
          title="Leave request details"
          sub={`${detailsRequest.employeeName}${detailsRequest.departmentName ? ` · ${detailsRequest.departmentName}` : ''}`}
          footer={(
            <>
              <button type="button" className="btn ghost" onClick={() => setDetailsRequest(null)} disabled={isActionLoading}>
                Close
              </button>
              {isAdminUser && detailsRequest.status === 'pending' ? (
                <>
                  <button
                    type="button"
                    className="btn soft danger-txt"
                    disabled={isActionLoading}
                    onClick={() => submitReview(detailsRequest, 'rejected', reviewNote)}
                  >
                    <Icon name="close" size={16} /> Reject
                  </button>
                  <button
                    type="button"
                    className="btn accent"
                    disabled={isActionLoading}
                    onClick={() => submitReview(detailsRequest, 'approved', reviewNote)}
                  >
                    <Icon name="check" size={16} /> Approve
                  </button>
                </>
              ) : null}
            </>
          )}
        >
          <div className="form">
            <div className="wtp-row" style={{ gap: 8 }}>
              <Chip tone="muted">
                {getLeaveTypeConfig(detailsRequest.leaveType)?.icon} {getLeaveTypeConfig(detailsRequest.leaveType)?.label ?? detailsRequest.leaveType}
              </Chip>
              <Chip tone={LEAVE_STATUS_TONE[detailsRequest.status] ?? 'muted'} dot>
                {getLeaveStatusConfig(detailsRequest.status)?.label ?? detailsRequest.status}
              </Chip>
            </div>
            <Field label="Dates">
              <span>
                {detailsRequest.startDate.toLocaleDateString()} – {detailsRequest.endDate.toLocaleDateString()}
                {' '}({detailsRequest.totalDays} day{detailsRequest.totalDays !== 1 ? 's' : ''})
              </span>
            </Field>
            <Field label="Reason">
              <span style={{ whiteSpace: 'pre-wrap' }}>{detailsRequest.reason || '—'}</span>
            </Field>
            <Field label="Applied on">
              <span>{detailsRequest.appliedAt.toLocaleDateString()}</span>
            </Field>
            {detailsRequest.approvedBy ? (
              <Field label={detailsRequest.status === 'rejected' ? 'Reviewed by' : 'Approved by'}>
                <span>
                  {detailsRequest.approvedBy}
                  {detailsRequest.approvedAt ? ` · ${detailsRequest.approvedAt.toLocaleDateString()}` : ''}
                </span>
              </Field>
            ) : null}
            {detailsRequest.rejectionReason ? (
              <Field label="Review note">
                <span style={{ whiteSpace: 'pre-wrap' }}>{detailsRequest.rejectionReason}</span>
              </Field>
            ) : null}
            {isAdminUser && detailsRequest.status === 'pending' ? (
              <Field label="Review note (optional)">
                <textarea
                  className="input"
                  rows={3}
                  maxLength={2000}
                  value={reviewNote}
                  onChange={(event) => setReviewNote(event.target.value)}
                  placeholder="Add a note for the employee, e.g. the reason for rejecting"
                />
              </Field>
            ) : null}
          </div>
        </Modal>
      ) : null}

      {isMobile && (
        <button type="button" onClick={() => setIsAddDialogOpen(true)} className="btn accent mobile-create-fab wtp-fab" aria-label="Request Leave">
          <Icon name="plus" size={20} />
        </button>
      )}
    </TplPage>
  );
};

export default LeaveRequestsPage;
