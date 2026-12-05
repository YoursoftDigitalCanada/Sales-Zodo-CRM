import React, { useState } from 'react';
import {
  format,
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  isSameMonth,
  isSameDay,
  addMonths,
  subMonths,
  startOfWeek,
  endOfWeek,
  isWithinInterval,
  isWeekend,
  startOfDay,
} from 'date-fns';
import { Avatar, Chip } from '@/components/planora/tpl/ui';
import { cx } from '@/components/planora/tpl/format';
import { hueFrom } from '@/components/planora/utils';
import { Icon } from '@/pages/workspace-tpl/parts';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { AttendanceRecord, LeaveRequest } from './types';
import { getLeaveTypeConfig, getLeaveStatusConfig } from './utils';
import { LEAVE_STATUS_TONE, LEAVE_TYPE_TONE } from './tpl-tones';

interface LeaveCalendarProps {
  leaveRequests: LeaveRequest[];
  attendanceRecords?: AttendanceRecord[];
  showAbsences?: boolean;
  month?: Date;
  onMonthChange?: (month: Date) => void;
  onDateClick?: (date: Date, requests: LeaveRequest[]) => void;
  onRequestClick?: (request: LeaveRequest) => void;
}

export const LeaveCalendar: React.FC<LeaveCalendarProps> = ({
  leaveRequests,
  attendanceRecords = [],
  showAbsences = false,
  month,
  onMonthChange,
  onDateClick,
  onRequestClick,
}) => {
  const [internalMonth, setInternalMonth] = useState(new Date());
  const currentMonth = month || internalMonth;

  const setCurrentMonth = (value: Date) => {
    if (!month) {
      setInternalMonth(value);
    }
    onMonthChange?.(value);
  };

  const monthStart = startOfMonth(currentMonth);
  const monthEnd = endOfMonth(currentMonth);
  const calendarStart = startOfWeek(monthStart);
  const calendarEnd = endOfWeek(monthEnd);

  const days = eachDayOfInterval({ start: calendarStart, end: calendarEnd });
  const weekDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const today = startOfDay(new Date());

  const getRequestsForDate = (date: Date): LeaveRequest[] => {
    return leaveRequests.filter((request) => {
      if (request.status !== 'approved') {
        return false;
      }
      return isWithinInterval(date, {
        start: new Date(request.startDate),
        end: new Date(request.endDate),
      });
    });
  };

  const getAttendanceForDate = (date: Date): AttendanceRecord[] => (
    attendanceRecords.filter((record) => isSameDay(new Date(record.date), date))
  );

  const getDayState = (date: Date) => {
    const requests = getRequestsForDate(date);
    const dailyAttendance = getAttendanceForDate(date);
    const hasLeave = requests.length > 0 || dailyAttendance.some((record) => record.status === 'on-leave');
    const hasExplicitAbsent = dailyAttendance.some((record) => record.status === 'absent');
    const hasWorked = dailyAttendance.some((record) => ['present', 'late', 'half-day'].includes(record.status));
    const isPastWorkday = !isWeekend(date) && date.getTime() < today.getTime();
    const isAbsent = showAbsences && !hasLeave && (hasExplicitAbsent || (isPastWorkday && !hasWorked));

    if (hasLeave) {
      return {
        status: 'leave' as const,
        requests,
        label: 'Leave',
      };
    }

    if (isAbsent) {
      return {
        status: 'absent' as const,
        requests,
        label: 'Absent',
      };
    }

    return {
      status: null,
      requests,
      label: null,
    };
  };

  // Template Calendar month view (pages/Calendar.jsx › .cl-bar + .cl-month).
  return (
    <div className="wtp-leave-cal">
      <div className="cl-bar">
        <div className="cl-nav">
          <button type="button" className="cl-arrow" onClick={() => setCurrentMonth(subMonths(currentMonth, 1))} aria-label="Previous month">
            <Icon name="chevLeft" size={17} stroke={2.2} />
          </button>
          <button type="button" className="cl-arrow" onClick={() => setCurrentMonth(addMonths(currentMonth, 1))} aria-label="Next month">
            <Icon name="chevRight" size={17} stroke={2.2} />
          </button>
          <h2 className="cl-label">{format(currentMonth, 'MMMM yyyy')}</h2>
        </div>
        <button type="button" className="btn sm outline" onClick={() => setCurrentMonth(new Date())}>
          Today
        </button>
      </div>

      <div className="cl-month">
        <div className="cl-mhead">
          {weekDays.map((day) => (
            <span key={day}>{day}</span>
          ))}
        </div>
        <div className="cl-mgrid">
          {days.map((day, index) => {
            const dayState = getDayState(day);
            const requests = dayState.requests;
            const isCurrentMonth = isSameMonth(day, currentMonth);
            const isCurrentDay = isSameDay(day, today);
            const hasLeave = dayState.status === 'leave';
            const isAbsent = dayState.status === 'absent';
            const isMarkedDay = hasLeave || isAbsent;
            const cell = (
              <button
                type="button"
                onClick={() => onDateClick?.(day, requests)}
                className={cx('cl-mc', !isCurrentMonth && 'out', isCurrentDay && 'today', (day.getDay() === 0 || day.getDay() === 6) && 'wkend')}
                style={{ '--j': index }}
                aria-label={`${format(day, 'EEEE, MMMM d')}${hasLeave ? `, ${requests.length || 1} on leave` : isAbsent ? ', absent' : ''}`}
              >
                <span className="cl-num">{format(day, 'd')}</span>
                {isMarkedDay && isCurrentMonth ? (
                  <span className="cl-chips">
                    <span className="cl-chip" style={{ '--tc': hasLeave ? 'var(--red)' : 'var(--muted)' }}>
                      <i />
                      <span>{hasLeave && requests[0] ? requests[0].employeeName : dayState.label}</span>
                    </span>
                    {hasLeave && requests.length > 1 ? <em className="cl-more">+{requests.length - 1} more</em> : null}
                  </span>
                ) : null}
              </button>
            );
            if (!(isMarkedDay && isCurrentMonth)) return <React.Fragment key={index}>{cell}</React.Fragment>;
            return (
              <Popover key={index}>
                <PopoverTrigger asChild>{cell}</PopoverTrigger>
                <PopoverContent className="w-80 p-0" align="start">
                  <div className="pl-tpl wtp-pop">
                    <div className="wtp-pop-head">
                      <strong>{format(day, 'EEEE, MMMM d, yyyy')}</strong>
                      <small>
                        {hasLeave
                          ? requests.length > 0
                            ? `${requests.length} employee${requests.length !== 1 ? 's' : ''} on leave`
                            : 'Approved leave'
                          : 'No approved leave or attendance was found for this working day, so it is marked absent.'}
                      </small>
                    </div>
                    {hasLeave ? (
                      <ul className="wtp-list wtp-pop-list">
                        {requests.map((request) => {
                          const leaveConfig = getLeaveTypeConfig(request.leaveType);
                          const statusConfig = getLeaveStatusConfig(request.status);
                          return (
                            <li key={request.id}>
                              <button type="button" className="wtp-item wtp-pop-item" onClick={() => onRequestClick?.(request)}>
                                <Avatar name={request.employeeName} hue={hueFrom(request.employeeName)} size={36} />
                                <div>
                                  <strong>{request.employeeName}</strong>
                                  <small>
                                    {format(new Date(request.startDate), 'MMM d')} – {format(new Date(request.endDate), 'MMM d')} ({request.totalDays} days)
                                  </small>
                                  <span className="wtp-row" style={{ gap: 6, marginTop: 6 }}>
                                    <Chip tone={LEAVE_TYPE_TONE[request.leaveType] ?? 'muted'} className="sm">
                                      {leaveConfig?.icon} {leaveConfig?.label}
                                    </Chip>
                                    <Chip tone={LEAVE_STATUS_TONE[request.status] ?? 'muted'} className="sm" dot>
                                      {statusConfig?.label}
                                    </Chip>
                                  </span>
                                </div>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <div style={{ padding: 14 }}>
                        <Chip tone="muted" dot>Absent</Chip>
                      </div>
                    )}
                  </div>
                </PopoverContent>
              </Popover>
            );
          })}
        </div>
      </div>

      <div className="wtp-legend" style={{ marginTop: 14 }}>
        <span><i style={{ background: 'var(--red)' }} />Leave</span>
        {showAbsences && <span><i style={{ background: 'var(--muted)' }} />Absent</span>}
      </div>
    </div>
  );
};
