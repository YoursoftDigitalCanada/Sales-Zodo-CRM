import React, { useMemo } from 'react';
import { format, formatDistanceToNow } from 'date-fns';
import { 
  Clock, 
  MapPin, 
  Home, 
  Building2, 
  MoreHorizontal,
  Edit,
  FileText
} from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/planora/tpl/ui';
import { TplEmpty } from '@/pages/workspace-tpl/parts';
import { ATTENDANCE_TONE } from './tpl-tones';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { AttendanceRecord } from './types';
import {
  buildAttendanceDailyTotals,
  formatMinutesAsDuration,
  formatWorkHours,
  getAttendanceDayKey,
  getAttendanceStatusConfig,
  getInitials,
} from './utils';

interface AttendanceTableProps {
  records: AttendanceRecord[];
  onEdit?: (record: AttendanceRecord) => void;
  onViewDetails?: (record: AttendanceRecord) => void;
}

export const AttendanceTable: React.FC<AttendanceTableProps> = ({
  records,
  onEdit,
  onViewDetails,
}) => {
  const dailyTotals = useMemo(() => buildAttendanceDailyTotals(records), [records]);

  if (records.length === 0) {
    return (
      <section className="card wtp-card-sm">
        <TplEmpty
          icon="clock"
          title="No attendance records found"
          body="Try a different employee or date filter to see attendance data from the database."
        />
      </section>
    );
  }

  return (
    <section className="card wtp-table-card wtp-legacy-table">
      <Table>
        <TableHeader>
          <TableRow className="bg-background hover:bg-background">
            <TableHead>Employee</TableHead>
            <TableHead>Date</TableHead>
            <TableHead>Check In</TableHead>
            <TableHead>Check Out</TableHead>
            <TableHead>Work Hours</TableHead>
            <TableHead>Overtime</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Location</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {records.map((record) => {
            const statusConfig = getAttendanceStatusConfig(record.status);
            const nameParts = record.employeeName.split(' ');
            const isLeaveRecord = record.status === 'on-leave';
            const sessionMinutes = Math.max(0, record.workMinutes ?? Math.round(record.workHours * 60));
            const overtimeMinutes = Math.max(0, record.overtimeMinutes ?? Math.round(record.overtime * 60));
            const locationLabel = isLeaveRecord
              ? record.location || 'On Leave'
              : record.location || (record.isRemote ? 'Remote' : 'Office');
            const gpsAccuracy = record.lastSeenAccuracy ?? record.clockInAccuracy ?? null;
            const gpsUpdatedAt = record.lastSeenAt || record.clockInCapturedAt || null;
            const hasLocationPin = typeof record.clockInLat === 'number' && typeof record.clockInLng === 'number';
            const dayTotals = dailyTotals.get(getAttendanceDayKey(record.employeeId, record.date));

            return (
              <TableRow key={record.id} className="hover:bg-background/80">
                <TableCell>
                  <div className="flex items-center gap-3">
                    <Avatar className="h-9 w-9">
                      <AvatarImage src={record.employeeAvatar} />
                      <AvatarFallback className="bg-primary/10 text-primary text-sm">
                        {getInitials(nameParts[0], nameParts[1] || '')}
                      </AvatarFallback>
                    </Avatar>
                    <span className="font-medium text-foreground">
                      {record.employeeName}
                    </span>
                  </div>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {format(record.date, 'MMM d, yyyy')}
                </TableCell>
                <TableCell>
                  {record.checkIn ? (
                    <div className="flex items-center gap-1.5 text-foreground">
                      <Clock className="w-4 h-4 text-success" />
                      {format(record.checkIn, 'h:mm a')}
                    </div>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell>
                  {record.checkOut ? (
                    <div className="flex items-center gap-1.5 text-foreground">
                      <Clock className="w-4 h-4 text-destructive" />
                      {format(record.checkOut, 'h:mm a')}
                    </div>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell>
                  {sessionMinutes > 0 || (!isLeaveRecord && Boolean(record.checkIn)) ? (
                    <div className="space-y-1">
                      <p className="font-medium text-foreground">
                        Session: {formatMinutesAsDuration(sessionMinutes)}
                      </p>
                      {dayTotals && (
                        <p className="text-xs text-muted-foreground">
                          Day total: {formatMinutesAsDuration(dayTotals.workMinutes)}
                        </p>
                      )}
                      <p className="text-xs text-muted-foreground">
                        Break: {formatMinutesAsDuration(record.breakMinutes || 0)}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <span className="text-muted-foreground">—</span>
                      {!isLeaveRecord && (
                        <p className="text-xs text-muted-foreground">
                          Break: {formatMinutesAsDuration(record.breakMinutes || 0)}
                        </p>
                      )}
                    </div>
                  )}
                </TableCell>
                <TableCell>
                  {overtimeMinutes > 0 ? (
                    <Chip tone="accent">
                      +{formatMinutesAsDuration(overtimeMinutes)}
                    </Chip>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell>
                  <Chip tone={ATTENDANCE_TONE[record.status] ?? 'muted'} dot>
                    {statusConfig.label}
                  </Chip>
                </TableCell>
                <TableCell>
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger>
                        {isLeaveRecord ? (
                          <div className="flex items-center gap-1.5 text-info">
                            <FileText className="w-4 h-4" />
                            <span className="text-sm">{locationLabel}</span>
                          </div>
                        ) : record.isRemote ? (
                          <div className="flex items-center gap-1.5 text-info">
                            <Home className="w-4 h-4" />
                            <span className="text-sm">Remote</span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5 text-muted-foreground">
                            <Building2 className="w-4 h-4" />
                            <span className="text-sm">Office</span>
                          </div>
                        )}
                      </TooltipTrigger>
                      <TooltipContent>
                        <div className="space-y-1">
                          <p>
                            {isLeaveRecord
                              ? 'Approved leave day'
                              : record.isRemote
                                ? 'Working from home'
                                : 'Working from office'}
                          </p>
                          {!isLeaveRecord && hasLocationPin && (
                            <div className="flex items-center gap-1 text-xs">
                              <MapPin className="h-3 w-3" />
                              <span>{record.clockInLat.toFixed(6)}, {record.clockInLng.toFixed(6)}</span>
                            </div>
                          )}
                          {!isLeaveRecord && typeof gpsAccuracy === 'number' && (
                            <p className="text-xs">Accuracy: {Math.round(gpsAccuracy)}m</p>
                          )}
                        </div>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                  {!isLeaveRecord && (
                    <div className="mt-1 space-y-1">
                      <p className="text-xs text-muted-foreground">
                        {typeof gpsAccuracy === 'number' ? `GPS ${Math.round(gpsAccuracy)}m` : 'GPS not available'}
                      </p>
                      {gpsUpdatedAt && (
                        <p className="text-xs text-muted-foreground">
                          Updated {formatDistanceToNow(gpsUpdatedAt, { addSuffix: true })}
                        </p>
                      )}
                    </div>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Actions for ${record.employeeName} on ${format(record.date, 'MMM d, yyyy')}`}>
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => onViewDetails?.(record)}>
                        <FileText className="mr-2 h-4 w-4" />
                        View Details
                      </DropdownMenuItem>
                      {!isLeaveRecord && (
                        <DropdownMenuItem onClick={() => onEdit?.(record)}>
                          <Edit className="mr-2 h-4 w-4" />
                          Edit Record
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </section>
  );
};
