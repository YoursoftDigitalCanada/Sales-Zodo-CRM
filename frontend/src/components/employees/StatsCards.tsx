import React from 'react';
import { TplKpis } from '@/pages/workspace-tpl/parts';
import { formatCurrencyCompact } from './utils';

// KPI strips for the employee pages, drawn with the Planora template's
// Contacts KPI tiles. Every value is passed in from real data.

interface EmployeeStatsProps {
  totalEmployees: number;
  activeEmployees: number;
  onLeave: number;
  newHires: number;
}

const pct = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);

export const EmployeeStats: React.FC<EmployeeStatsProps> = ({ totalEmployees, activeEmployees, onLeave, newHires }) => (
  <TplKpis
    tiles={[
      { id: 'total', label: 'Total Employees', value: totalEmployees, icon: 'users', tone: 'accent', note: 'across every department' },
      { id: 'active', label: 'Active Employees', value: activeEmployees, icon: 'checkCircle', tone: 'green', note: `${pct(activeEmployees, totalEmployees)}% of total` },
      { id: 'leave', label: 'On Leave', value: onLeave, icon: 'calendar', tone: 'amber', note: 'away right now' },
      { id: 'new', label: 'New Hires (This Month)', value: newHires, icon: 'userPlus', tone: 'blue', note: 'joined this month' },
    ]}
  />
);

interface DepartmentStatsProps {
  totalDepartments: number;
  totalEmployees: number;
  totalBudget: number;
  activeManagers: number;
}

export const DepartmentStats: React.FC<DepartmentStatsProps> = ({ totalDepartments, totalEmployees, totalBudget, activeManagers }) => (
  <TplKpis
    tiles={[
      { id: 'deps', label: 'Total Departments', value: totalDepartments, icon: 'building', tone: 'accent', note: 'in your organization' },
      { id: 'emps', label: 'Total Employees', value: totalEmployees, icon: 'users', tone: 'blue', note: 'assigned to departments' },
      { id: 'budget', label: 'Total Budget', value: formatCurrencyCompact(totalBudget), icon: 'dollar', tone: 'green', note: 'combined department budgets' },
      { id: 'heads', label: 'Department Heads', value: activeManagers, icon: 'crown', tone: 'amber', note: 'departments with a manager' },
    ]}
  />
);

interface AttendanceStatsProps {
  presentToday: number;
  absentToday: number;
  lateToday: number;
  onLeaveToday: number;
  averageCheckIn: string;
  attendanceRate: number;
}

export const AttendanceStats: React.FC<AttendanceStatsProps> = ({ presentToday, absentToday, lateToday, onLeaveToday, attendanceRate }) => (
  <TplKpis
    tiles={[
      { id: 'present', label: 'Present Today', value: presentToday, icon: 'checkCircle', tone: 'green', note: `${attendanceRate}% attendance rate` },
      { id: 'absent', label: 'Absent Today', value: absentToday, icon: 'close', tone: 'red', note: 'not checked in' },
      { id: 'late', label: 'Late Arrivals', value: lateToday, icon: 'clock', tone: 'amber', note: 'checked in late' },
      { id: 'leave', label: 'On Leave', value: onLeaveToday, icon: 'calendar', tone: 'blue', note: 'approved leave today' },
    ]}
  />
);

interface LeaveStatsProps {
  pendingRequests: number;
  approvedThisMonth: number;
  rejectedThisMonth: number;
  employeesOnLeave: number;
}

export const LeaveStats: React.FC<LeaveStatsProps> = ({ pendingRequests, approvedThisMonth, rejectedThisMonth, employeesOnLeave }) => (
  <TplKpis
    tiles={[
      { id: 'pending', label: 'Pending Requests', value: pendingRequests, icon: 'info', tone: 'amber', note: 'waiting for a decision' },
      { id: 'approved', label: 'Approved This Month', value: approvedThisMonth, icon: 'checkCircle', tone: 'green', note: 'requests approved' },
      { id: 'rejected', label: 'Rejected This Month', value: rejectedThisMonth, icon: 'close', tone: 'red', note: 'requests declined' },
      { id: 'away', label: 'Currently On Leave', value: employeesOnLeave, icon: 'calendar', tone: 'accent', note: 'away right now' },
    ]}
  />
);
