import React, { useMemo, useState } from 'react';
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
  isToday
} from 'date-fns';
import { cx } from '@/components/planora/tpl/format';
import { Icon } from '@/pages/workspace-tpl/parts';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { AttendanceRecord, AttendanceStatus } from './types';
import {
  buildAttendanceDailyTotals,
  formatMinutesAsDuration,
  formatWorkHours,
  getAttendanceDayKey,
  getAttendanceStatusConfig,
} from './utils';

interface AttendanceCalendarProps {
  records: AttendanceRecord[];
  employeeId?: string;
  onDateClick?: (date: Date, record?: AttendanceRecord) => void;
  month?: Date;
  onMonthChange?: (month: Date) => void;
}

export const AttendanceCalendar: React.FC<AttendanceCalendarProps> = ({
  records,
  employeeId,
  onDateClick,
  month,
  onMonthChange,
}) => {
  const [internalMonth, setInternalMonth] = useState(new Date());
  const currentMonth = month || internalMonth;

  const filteredRecords = employeeId 
    ? records.filter(r => r.employeeId === employeeId)
    : records;
  const dailyTotals = useMemo(() => buildAttendanceDailyTotals(filteredRecords), [filteredRecords]);

  const setCurrentMonth = (value: Date) => {
    if (!month) {
      setInternalMonth(value);
    }
    onMonthChange?.(value);
  };

  const getRecordsForDate = (date: Date): AttendanceRecord[] => {
    return filteredRecords.filter(r => isSameDay(new Date(r.date), date));
  };

  const getRecordForDate = (date: Date): AttendanceRecord | undefined => {
    const dayRecords = getRecordsForDate(date);
    if (dayRecords.length === 0) {
      return undefined;
    }

    if (employeeId || dayRecords.length === 1) {
      return dayRecords[0];
    }

    const priority: AttendanceStatus[] = ['late', 'half-day', 'on-leave', 'present', 'absent', 'holiday', 'weekend'];
    return [...dayRecords].sort(
      (a, b) => priority.indexOf(a.status) - priority.indexOf(b.status),
    )[0];
  };

  const monthStart = startOfMonth(currentMonth);
  const monthEnd = endOfMonth(currentMonth);
  const calendarStart = startOfWeek(monthStart);
  const calendarEnd = endOfWeek(monthEnd);

  const days = eachDayOfInterval({ start: calendarStart, end: calendarEnd });

  const weekDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const statusVar = (status: AttendanceStatus) => `var(--${({ present: 'green', absent: 'red', late: 'amber', 'half-day': 'amber', 'on-leave': 'blue', holiday: 'teal', weekend: 'muted' } as Record<string, string>)[status] || 'muted'})`;

  // Template Calendar month view (pages/Calendar.jsx › .cl-bar + .cl-month).
  return (
    <section className="card cl-main wtp-att-cal">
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
          const record = getRecordForDate(day);
          const dayRecords = getRecordsForDate(day);
          const isCurrentMonth = isSameMonth(day, currentMonth);
          const isCurrentDay = isToday(day);
          const daySummary = record
            ? dailyTotals.get(getAttendanceDayKey(record.employeeId, day))
            : undefined;

          return (
            <TooltipProvider key={index}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => onDateClick?.(day, record)}
                    className={cx('cl-mc', !isCurrentMonth && 'out', isCurrentDay && 'today', (day.getDay() === 0 || day.getDay() === 6) && 'wkend')}
                    style={{ '--j': index }}
                  >
                    <span className="cl-num">{format(day, 'd')}</span>
                    {record && isCurrentMonth && (
                      <span className="cl-chips">
                        <span className="cl-chip" style={{ '--tc': statusVar(record.status) }}>
                          <i />
                          <span>{employeeId || dayRecords.length === 1 ? getAttendanceStatusConfig(record.status).label : `${dayRecords.length} records`}</span>
                        </span>
                      </span>
                    )}
                  </button>
                </TooltipTrigger>
                {record && isCurrentMonth && (
                  <TooltipContent>
                    <div className="text-sm">
                      {employeeId || dayRecords.length === 1 ? (
                        <>
                          <p className="font-medium">{getAttendanceStatusConfig(record.status).label}</p>
                          {record.notes && (
                            <p className="text-muted-foreground max-w-[220px]">{record.notes}</p>
                          )}
                          {(daySummary?.firstCheckIn || record.checkIn) && (
                            <p className="text-muted-foreground">
                              In: {format(daySummary?.firstCheckIn || record.checkIn || day, 'h:mm a')}
                            </p>
                          )}
                          {(daySummary?.lastCheckOut || record.checkOut) && (
                            <p className="text-muted-foreground">
                              Out: {format(daySummary?.lastCheckOut || record.checkOut || day, 'h:mm a')}
                            </p>
                          )}
                          {!employeeId && daySummary && daySummary.sessionCount > 1 && (
                            <p className="text-muted-foreground">
                              Sessions: {daySummary.sessionCount}
                            </p>
                          )}
                          {!employeeId && daySummary && (
                            <>
                              <p className="text-muted-foreground">
                                Worked: {formatWorkHours(daySummary.workHours)}
                              </p>
                              <p className="text-muted-foreground">
                                Break: {formatMinutesAsDuration(daySummary.breakMinutes)}
                              </p>
                            </>
                          )}
                          {employeeId && daySummary && (
                            <>
                              <p className="text-muted-foreground">
                                Worked: {formatWorkHours(daySummary.workHours)}
                              </p>
                              <p className="text-muted-foreground">
                                Break: {formatMinutesAsDuration(daySummary.breakMinutes)}
                              </p>
                              {daySummary.sessionCount > 1 && (
                                <p className="text-muted-foreground">
                                  Sessions: {daySummary.sessionCount}
                                </p>
                              )}
                            </>
                          )}
                        </>
                      ) : (
                        <>
                          <p className="font-medium">{dayRecords.length} attendance records</p>
                          <p className="text-muted-foreground">
                            Present: {dayRecords.filter((item) => item.status === 'present').length}
                          </p>
                          <p className="text-muted-foreground">
                            Late: {dayRecords.filter((item) => item.status === 'late').length}
                          </p>
                          <p className="text-muted-foreground">
                            Half Day: {dayRecords.filter((item) => item.status === 'half-day').length}
                          </p>
                          <p className="text-muted-foreground">
                            On Leave: {dayRecords.filter((item) => item.status === 'on-leave').length}
                          </p>
                        </>
                      )}
                    </div>
                  </TooltipContent>
                )}
              </Tooltip>
            </TooltipProvider>
          );
        })}
        </div>
      </div>

      <div className="wtp-legend" style={{ marginTop: 14 }}>
        {(['present', 'absent', 'late', 'half-day', 'on-leave', 'holiday'] as AttendanceStatus[]).map((status) => (
          <span key={status}>
            <i style={{ background: statusVar(status) }} />
            {getAttendanceStatusConfig(status).label}
          </span>
        ))}
      </div>
    </section>
  );
};
