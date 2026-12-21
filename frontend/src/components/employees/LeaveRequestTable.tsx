import React from 'react';
import { format } from 'date-fns';
import { Avatar, Checkbox, Chip, Menu } from '@/components/planora/tpl/ui';
import { hueFrom } from '@/components/planora/utils';
import { cx } from '@/components/planora/tpl/format';
import { Icon } from '@/pages/workspace-tpl/parts';
import { LeaveRequest } from './types';
import { getLeaveTypeConfig, getLeaveStatusConfig } from './utils';
import { LEAVE_STATUS_TONE, LEAVE_TYPE_TONE } from './tpl-tones';

// Leave requests in the Planora template table (`.table` with `.person`
// cells, chips and a "⋯" menu), rendered inside the page's table card.

interface LeaveRequestTableProps {
  requests: LeaveRequest[];
  selectedIds?: string[];
  onSelectAll?: (selected: boolean) => void;
  onSelectOne?: (id: string, selected: boolean) => void;
  onApprove?: (request: LeaveRequest) => void;
  onReject?: (request: LeaveRequest) => void;
  onViewDetails?: (request: LeaveRequest) => void;
  showSelection?: boolean;
  showActions?: boolean;
  /** Disables approve/reject while a review is saving, without removing the column (which made the table jump). */
  actionsDisabled?: boolean;
}

export const LeaveRequestTable: React.FC<LeaveRequestTableProps> = ({
  requests,
  selectedIds = [],
  onSelectAll,
  onSelectOne,
  onApprove,
  onReject,
  onViewDetails,
  showSelection = false,
  showActions = true,
  actionsDisabled = false,
}) => {
  const allSelected = requests.length > 0 && selectedIds.length === requests.length;
  const someSelected = selectedIds.length > 0 && !allSelected;

  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            {showSelection && (
              <th className="th-check">
                <Checkbox checked={allSelected} mixed={someSelected} onChange={(on: boolean) => onSelectAll?.(on)} label="Select all" />
              </th>
            )}
            <th>Employee</th>
            <th>Leave Type</th>
            <th className="hide-sm">Duration</th>
            <th className="num">Days</th>
            <th className="hide-md">Reason</th>
            <th className="hide-md">Applied On</th>
            <th>Status</th>
            {showActions && <th aria-label="Actions" />}
          </tr>
        </thead>
        <tbody>
          {requests.map((request, i) => {
            const leaveConfig = getLeaveTypeConfig(request.leaveType);
            const statusConfig = getLeaveStatusConfig(request.status);
            const isSelected = selectedIds.includes(request.id);
            const isPending = request.status === 'pending';
            const items: any[] = [{ label: 'View Details', icon: 'eye', run: () => onViewDetails?.(request) }];
            if (request.attachments && request.attachments.length > 0) {
              items.push({ label: 'View Attachments', icon: 'paperclip', run: () => onViewDetails?.(request) });
            }
            if (isPending) {
              if (!actionsDisabled) items.push('divider', { label: 'Approve', icon: 'check', run: () => onApprove?.(request) }, { label: 'Reject', icon: 'close', tone: 'danger', run: () => onReject?.(request) });
            }
            return (
              <tr key={request.id} className={cx('click', isSelected && 'sel')} style={{ '--i': i }} onClick={() => onViewDetails?.(request)}>
                {showSelection && (
                  <td onClick={(event) => event.stopPropagation()}>
                    <Checkbox checked={isSelected} onChange={(on: boolean) => onSelectOne?.(request.id, on)} label={`Select ${request.employeeName}`} />
                  </td>
                )}
                <td className="td-person">
                  <div className="person">
                    <Avatar name={request.employeeName} hue={hueFrom(request.employeeName)} size={38} />
                    <div>
                      <strong>{request.employeeName}</strong>
                      <small>{request.employeePosition}</small>
                    </div>
                  </div>
                </td>
                <td>
                  <Chip tone={LEAVE_TYPE_TONE[request.leaveType] ?? 'muted'}>
                    {leaveConfig?.icon} {leaveConfig?.label ?? request.leaveType}
                  </Chip>
                </td>
                <td className="hide-sm">
                  {format(new Date(request.startDate), 'MMM d')} – {format(new Date(request.endDate), 'MMM d, yyyy')}
                </td>
                <td className="num">
                  <strong>{request.totalDays}</strong> day{request.totalDays !== 1 ? 's' : ''}
                </td>
                <td className="hide-md">
                  <span className="wtp-ellipsis" title={request.reason}>{request.reason}</span>
                </td>
                <td className="hide-md">{format(new Date(request.appliedAt), 'MMM d, yyyy')}</td>
                <td>
                  <Chip tone={LEAVE_STATUS_TONE[request.status] ?? 'muted'} dot>
                    {statusConfig?.label ?? request.status}
                  </Chip>
                  {request.approvedBy && <small className="wtp-muted" style={{ display: 'block', marginTop: 4 }}>by {request.approvedBy}</small>}
                </td>
                {showActions && (
                  <td className="td-actions" onClick={(event) => event.stopPropagation()}>
                    {isPending && (
                      <>
                        <button type="button" className="icon-btn sm" data-tip="Approve" aria-label={`Approve ${request.employeeName}`} disabled={actionsDisabled} onClick={() => onApprove?.(request)}>
                          <Icon name="check" size={16} />
                        </button>
                        <button type="button" className="icon-btn sm" data-tip="Reject" aria-label={`Reject ${request.employeeName}`} disabled={actionsDisabled} onClick={() => onReject?.(request)}>
                          <Icon name="close" size={16} />
                        </button>
                      </>
                    )}
                    <Menu items={items} label={`${request.employeeName} leave actions`} />
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
