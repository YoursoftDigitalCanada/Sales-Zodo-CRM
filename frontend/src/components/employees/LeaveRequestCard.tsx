import React from 'react';
import { format } from 'date-fns';
import { Avatar, Chip, Menu } from '@/components/planora/tpl/ui';
import { hueFrom } from '@/components/planora/utils';
import { Icon } from '@/pages/workspace-tpl/parts';
import { LeaveRequest } from './types';
import { getLeaveTypeConfig, getLeaveStatusConfig } from './utils';
import { LEAVE_STATUS_TONE, LEAVE_TYPE_TONE } from './tpl-tones';

// Leave request tile built from Planora template parts (avatar, chips,
// "⋯" menu, soft tile like the template's task cards).

interface LeaveRequestCardProps {
  request: LeaveRequest;
  onApprove?: (request: LeaveRequest) => void;
  onReject?: (request: LeaveRequest) => void;
  onViewDetails?: (request: LeaveRequest) => void;
  showActions?: boolean;
  /** Disables approve/reject while a review is saving. */
  actionsDisabled?: boolean;
  index?: number;
}

export const LeaveRequestCard: React.FC<LeaveRequestCardProps> = ({
  request,
  onApprove,
  onReject,
  onViewDetails,
  showActions = true,
  actionsDisabled = false,
  index = 0,
}) => {
  const leaveTypeConfig = getLeaveTypeConfig(request.leaveType);
  const statusConfig = getLeaveStatusConfig(request.status);
  const isPending = request.status === 'pending';
  const items: any[] = [{ label: 'View Details', icon: 'file', run: () => onViewDetails?.(request) }];
  if (isPending && showActions && !actionsDisabled) {
    items.push('divider', { label: 'Approve', icon: 'check', run: () => onApprove?.(request) }, { label: 'Reject', icon: 'close', tone: 'danger', run: () => onReject?.(request) });
  }

  return (
    <article className="wtp-sub rv" style={{ '--i': Math.min(index, 8) }}>
      <div className="wtp-sub-top">
        <Avatar name={request.employeeName} hue={hueFrom(request.employeeName)} size={44} />
        <div>
          <strong>{request.employeeName}</strong>
          <small>{[request.employeePosition, request.departmentName].filter(Boolean).join(' · ')}</small>
        </div>
        <Chip tone={LEAVE_STATUS_TONE[request.status] ?? 'muted'} dot>
          {statusConfig?.label ?? request.status}
        </Chip>
        <Menu items={items} icon="dotsV" label={`${request.employeeName} leave actions`} />
      </div>

      <div className="wtp-row">
        <Chip tone={LEAVE_TYPE_TONE[request.leaveType] ?? 'muted'}>
          {leaveTypeConfig?.icon} {leaveTypeConfig?.label ?? request.leaveType}
        </Chip>
      </div>

      <div className="wtp-range">
        <div>
          <small>From</small>
          <b>{format(request.startDate, 'MMM d')}</b>
          <small>{format(request.startDate, 'yyyy')}</small>
        </div>
        <em>
          {request.totalDays} day{request.totalDays !== 1 ? 's' : ''}
        </em>
        <div>
          <small>To</small>
          <b>{format(request.endDate, 'MMM d')}</b>
          <small>{format(request.endDate, 'yyyy')}</small>
        </div>
      </div>

      <p className="wtp-muted" style={{ margin: 0 }}>
        <b className="wtp-strong">Reason: </b>
        {request.reason}
      </p>

      {request.status === 'rejected' && request.rejectionReason && (
        <div className="wtp-alert">
          <span>
            <b>Rejection reason: </b>
            {request.rejectionReason}
          </span>
        </div>
      )}

      <div className="wtp-sub-foot">
        <span className="wtp-row" style={{ gap: 5 }}>
          <Icon name="clock" size={14} /> Applied {format(request.appliedAt, 'MMM d, yyyy')}
        </span>
        {request.approvedBy && (
          <span>
            {request.status === 'approved' ? 'Approved' : 'Reviewed'} by {request.approvedBy}
          </span>
        )}
      </div>

      {isPending && showActions && (
        <div className="wtp-sub-actions">
          <button type="button" className="btn sm outline" disabled={actionsDisabled} onClick={() => onReject?.(request)}>
            <Icon name="close" size={15} /> Reject
          </button>
          <button type="button" className="btn sm accent" disabled={actionsDisabled} onClick={() => onApprove?.(request)}>
            <Icon name="check" size={15} /> Approve
          </button>
        </div>
      )}
    </article>
  );
};
