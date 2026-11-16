import React from 'react';
import { motion } from 'framer-motion';
import {
  Users,
  UserCheck,
  UserX,
  Clock,
  Calendar,
  TrendingUp,
  Timer,
  AlertTriangle,
} from 'lucide-react';
import { Progress } from '@/components/ui/progress';

interface StatCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon: React.ReactNode;
  trend?: {
    value: number;
    isPositive: boolean;
  };
  color: string;
  delay?: number;
}

const StatCard: React.FC<StatCardProps> = ({
  title,
  value,
  subtitle,
  icon,
  trend,
  color,
  delay = 0,
}) => {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay }}
      whileHover={{ y: -2 }}
      className="rounded-card border border-border bg-card p-6 shadow-sm transition-colors hover:border-primary/30 hover:shadow-lg"
    >
      <div className="flex items-start justify-between">
        <div className="space-y-2">
          <p className="text-sm font-medium text-muted-foreground">{title}</p>
          <p className="text-3xl font-bold text-foreground">{value}</p>
          {subtitle && (
            <p className="text-sm text-muted-foreground">{subtitle}</p>
          )}
          {trend && (
            <div className={`flex items-center gap-1 text-sm ${
              trend.isPositive ? 'text-success' : 'text-destructive'
            }`}>
              <TrendingUp className={`w-4 h-4 ${!trend.isPositive && 'rotate-180'}`} />
              <span>{trend.value}% from last week</span>
            </div>
          )}
        </div>
        <div className={`rounded-md p-3 ${color}`}>
          {icon}
        </div>
      </div>
    </motion.div>
  );
};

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
  averageCheckIn = '9:05 AM',
  averageWorkHours = 8.2,
  overtimeHours = 12.5,
}) => {
  const attendanceRate = totalEmployees > 0 
    ? Math.round((presentToday / totalEmployees) * 100) 
    : 0;

  const stats = [
    {
      title: 'Present Today',
      value: presentToday,
      subtitle: `${attendanceRate}% attendance rate`,
      icon: <UserCheck className="w-6 h-6 text-success" />,
      color: 'bg-success',
      trend: { value: 5, isPositive: true },
    },
    {
      title: 'Absent Today',
      value: absentToday,
      icon: <UserX className="w-6 h-6 text-destructive" />,
      color: 'bg-destructive',
    },
    {
      title: 'Late Arrivals',
      value: lateToday,
      subtitle: averageCheckIn ? `Avg check-in: ${averageCheckIn}` : undefined,
      icon: <AlertTriangle className="w-6 h-6 text-warning" />,
      color: 'bg-warning',
    },
    {
      title: 'On Leave',
      value: onLeaveToday,
      icon: <Calendar className="w-6 h-6 text-info" />,
      color: 'bg-info',
    },
  ];

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
      {stats.map((stat, index) => (
        <StatCard key={stat.title} {...stat} delay={index * 0.1} />
      ))}
    </div>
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
  const attendanceRate = totalWorkingDays > 0 
    ? Math.round((presentDays / totalWorkingDays) * 100) 
    : 0;

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-card border border-border bg-card p-6 shadow-sm transition-colors hover:border-primary/30"
    >
      <h3 className="text-lg font-semibold text-foreground mb-6">Monthly Summary</h3>

      {/* Attendance Rate */}
      <div className="mb-6">
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm text-muted-foreground">Attendance Rate</span>
          <span className="text-2xl font-bold text-primary">{attendanceRate}%</span>
        </div>
        <Progress value={attendanceRate} className="h-3" />
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 gap-4">
        <div className="rounded-md border border-success bg-success p-4">
          <div className="flex items-center gap-2 mb-1">
            <UserCheck className="w-4 h-4 text-success" />
            <span className="text-xs text-muted-foreground">Present</span>
          </div>
          <p className="text-xl font-bold text-foreground">{presentDays} days</p>
        </div>

        <div className="rounded-md border border-destructive bg-destructive p-4">
          <div className="flex items-center gap-2 mb-1">
            <UserX className="w-4 h-4 text-destructive" />
            <span className="text-xs text-muted-foreground">Absent</span>
          </div>
          <p className="text-xl font-bold text-foreground">{absentDays} days</p>
        </div>

        <div className="rounded-md border border-warning bg-warning p-4">
          <div className="flex items-center gap-2 mb-1">
            <Clock className="w-4 h-4 text-warning" />
            <span className="text-xs text-muted-foreground">Late</span>
          </div>
          <p className="text-xl font-bold text-foreground">{lateDays} days</p>
        </div>

        <div className="rounded-md border border-warning bg-warning p-4">
          <div className="flex items-center gap-2 mb-1">
            <Timer className="w-4 h-4 text-warning" />
            <span className="text-xs text-muted-foreground">Half Days</span>
          </div>
          <p className="text-xl font-bold text-foreground">{halfDays} days</p>
        </div>
      </div>

      {/* Additional Stats */}
      <div className="mt-6 pt-6 border-t border-border space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-muted-foreground">
            <Clock className="w-4 h-4" />
            <span className="text-sm">Average Work Hours</span>
          </div>
          <span className="font-semibold text-foreground">{averageWorkHours.toFixed(1)}h / day</span>
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-muted-foreground">
            <TrendingUp className="w-4 h-4" />
            <span className="text-sm">Total Overtime</span>
          </div>
          <span className="font-semibold text-primary">+{totalOvertime.toFixed(1)}h</span>
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-muted-foreground">
            <Calendar className="w-4 h-4" />
            <span className="text-sm">Working Days</span>
          </div>
          <span className="font-semibold text-foreground">{totalWorkingDays} days</span>
        </div>
      </div>
    </motion.div>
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
}> = ({
  presentToday,
  absentToday,
  lateToday,
  onLeaveToday,
  averageCheckIn,
  attendanceRate,
}) => {
  return (
    <AttendanceStatsCards
      presentToday={presentToday}
      absentToday={absentToday}
      lateToday={lateToday}
      onLeaveToday={onLeaveToday}
      totalEmployees={presentToday + absentToday + lateToday + onLeaveToday}
      averageCheckIn={averageCheckIn}
    />
  );
};
