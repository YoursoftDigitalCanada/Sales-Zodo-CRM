import React from 'react';
import { Card, CardHead, Progress } from '@/components/planora/tpl/ui';
import { Icon, TplKpis } from '@/pages/workspace-tpl/parts';

// Attendance KPI strip and monthly summary, drawn with Planora template
// parts (Contacts KPI tiles, Card/CardHead, Progress). Values are real;
// optional figures are left out instead of falling back to sample numbers.

interface AttendanceStatsCardsProps {
  presentToday: number;
  absentToday: number;
  lateToday: number;
  onLeaveToday: number;
  totalEmployees: number;
  averageCheckIn?: string;
  averageWorkHours?: number;
  overtimeHours?: number;
}

export const AttendanceStatsCards: React.FC<AttendanceStatsCardsProps> = ({
  presentToday,
  absentToday,
  lateToday,
  onLeaveToday,
  totalEmployees,
  averageCheckIn,
}) => {
  const attendanceRate = totalEmployees > 0 ? Math.round((presentToday / totalEmployees) * 100) : 0;
  return (
    <TplKpis
      tiles={[
        { id: 'present', label: 'Present Today', value: presentToday, icon: 'checkCircle', tone: 'green', note: `${attendanceRate}% attendance rate` },
        { id: 'absent', label: 'Absent Today', value: absentToday, icon: 'close', tone: 'red', note: `of ${totalEmployees} employees` },
        { id: 'late', label: 'Late Arrivals', value: lateToday, icon: 'clock', tone: 'amber', note: averageCheckIn ? `Avg check-in: ${averageCheckIn}` : 'checked in late' },
        { id: 'leave', label: 'On Leave', value: onLeaveToday, icon: 'calendar', tone: 'blue', note: 'approved leave today' },
      ]}
    />
  );
};

interface AttendanceSummaryCardProps {
  totalWorkingDays: number;
  presentDays: number;
  absentDays: number;
  lateDays: number;
  halfDays: number;
  averageWorkHours: number;
  totalOvertime: number;
}

export const AttendanceSummaryCard: React.FC<AttendanceSummaryCardProps> = ({
  totalWorkingDays,
  presentDays,
  absentDays,
  lateDays,
  halfDays,
  averageWorkHours,
  totalOvertime,
}) => {
  const attendanceRate = totalWorkingDays > 0 ? Math.round((presentDays / totalWorkingDays) * 100) : 0;
  const tiles = [
    { label: 'Present', value: presentDays, icon: 'checkCircle', tone: 'var(--green)' },
    { label: 'Absent', value: absentDays, icon: 'close', tone: 'var(--red)' },
    { label: 'Late', value: lateDays, icon: 'clock', tone: 'var(--amber)' },
    { label: 'Half Days', value: halfDays, icon: 'pause', tone: 'var(--blue)' },
  ];
  return (
    <Card d={200} className="wtp-att-summary">
      <CardHead title="Monthly Summary" sub={`${totalWorkingDays} working days`} />
      <div className="wtp-row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
        <span className="wtp-muted">Attendance Rate</span>
        <strong className="wtp-strong" style={{ fontSize: 22, color: 'var(--accent)' }}>{attendanceRate}%</strong>
      </div>
      <Progress value={attendanceRate} />
      <div className="wtp-grid" style={{ marginTop: 18, gap: 12 }}>
        {tiles.map((tile) => (
          <div key={tile.label} className="wtp-item" style={{ '--kc': tile.tone }}>
            <span className="ct-kpi-ic" style={{ width: 36, height: 36, borderRadius: 11 }}>
              <Icon name={tile.icon} size={16} stroke={2} />
            </span>
            <div>
              <small>{tile.label}</small>
              <strong>{tile.value} days</strong>
            </div>
          </div>
        ))}
      </div>
      <ul className="wtp-list" style={{ marginTop: 18 }}>
        <li className="wtp-row" style={{ justifyContent: 'space-between' }}>
          <span className="wtp-muted">Average Work Hours</span>
          <span className="wtp-strong">{averageWorkHours.toFixed(1)}h / day</span>
        </li>
        <li className="wtp-row" style={{ justifyContent: 'space-between' }}>
          <span className="wtp-muted">Total Overtime</span>
          <span className="wtp-strong" style={{ color: 'var(--accent)' }}>+{totalOvertime.toFixed(1)}h</span>
        </li>
        <li className="wtp-row" style={{ justifyContent: 'space-between' }}>
          <span className="wtp-muted">Working Days</span>
          <span className="wtp-strong">{totalWorkingDays} days</span>
        </li>
      </ul>
    </Card>
  );
};

// Re-export for backwards compatibility with the combined stats component
export const AttendanceStats: React.FC<{
  presentToday: number;
  absentToday: number;
  lateToday: number;
  onLeaveToday: number;
  averageCheckIn: string;
  attendanceRate: number;
}> = ({ presentToday, absentToday, lateToday, onLeaveToday, averageCheckIn }) => (
  <AttendanceStatsCards
    presentToday={presentToday}
    absentToday={absentToday}
    lateToday={lateToday}
    onLeaveToday={onLeaveToday}
    totalEmployees={presentToday + absentToday + lateToday + onLeaveToday}
    averageCheckIn={averageCheckIn}
  />
);
