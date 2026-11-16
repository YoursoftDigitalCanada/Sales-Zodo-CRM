import React from 'react';
import { motion } from 'framer-motion';
import { format, differenceInDays } from 'date-fns';
import { 
  Calendar, 
  Clock, 
  MoreVertical, 
  Check, 
  X, 
  FileText,
  MessageSquare
} from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useIsMobile } from '@/hooks/useIsMobile';
import { LeaveRequest } from './types';
import { getLeaveTypeConfig, getLeaveStatusConfig, getInitials } from './utils';

interface LeaveRequestCardProps {
  request: LeaveRequest;
  onApprove?: (request: LeaveRequest) => void;
  onReject?: (request: LeaveRequest) => void;
  onViewDetails?: (request: LeaveRequest) => void;
  showActions?: boolean;
  index?: number;
}

export const LeaveRequestCard: React.FC<LeaveRequestCardProps> = ({
  request,
  onApprove,
  onReject,
  onViewDetails,
  showActions = true,
  index = 0,
}) => {
  const { isMobile } = useIsMobile();
  const [isActionsOpen, setIsActionsOpen] = React.useState(false);
  const leaveTypeConfig = getLeaveTypeConfig(request.leaveType);
  const statusConfig = getLeaveStatusConfig(request.status);
  const nameParts = request.employeeName.split(' ');

  const isPending = request.status === 'pending';
  const actionItems = (
    <>
      <Button
        variant="ghost"
        className="w-full justify-start rounded-md"
        onClick={() => {
          onViewDetails?.(request);
          setIsActionsOpen(false);
        }}
      >
        <FileText className="mr-2 h-4 w-4" />
        View Details
      </Button>
      {isPending && showActions && (
        <>
          <Button
            variant="ghost"
            className="w-full justify-start rounded-md text-success hover:bg-success hover:text-success"
            onClick={() => {
              onApprove?.(request);
              setIsActionsOpen(false);
            }}
          >
            <Check className="mr-2 h-4 w-4" />
            Approve
          </Button>
          <Button
            variant="ghost"
            className="w-full justify-start rounded-md text-destructive hover:bg-destructive hover:text-destructive"
            onClick={() => {
              onReject?.(request);
              setIsActionsOpen(false);
            }}
          >
            <X className="mr-2 h-4 w-4" />
            Reject
          </Button>
        </>
      )}
    </>
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: index * 0.05 }}
      className="bg-card rounded-card border border-border shadow-sm overflow-hidden hover:shadow-md transition-shadow"
    >
      <div className="p-5">
        {/* Header */}
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-3">
            <Avatar className="h-12 w-12">
              <AvatarImage src={request.employeeAvatar} />
              <AvatarFallback className="bg-primary/10 text-primary">
                {getInitials(nameParts[0], nameParts[1] || '')}
              </AvatarFallback>
            </Avatar>
            <div>
              <h4 className="font-semibold text-foreground">{request.employeeName}</h4>
              <p className="text-sm text-muted-foreground">{request.employeePosition}</p>
              <p className="text-xs text-muted-foreground">{request.departmentName}</p>
            </div>
          </div>
          
          <div className="flex items-center gap-2">
            <Badge className={`${statusConfig.color} border-0`}>
              {statusConfig.label}
            </Badge>
            {isMobile ? (
              <>
                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setIsActionsOpen(true)}>
                  <MoreVertical className="w-4 h-4" />
                </Button>
                <Sheet open={isActionsOpen} onOpenChange={setIsActionsOpen}>
                  <SheetContent side="bottom" className="rounded-t-3xl border-border px-5 pb-8 pt-10">
                    <SheetHeader className="mb-4 text-left">
                      <SheetTitle>{request.employeeName}</SheetTitle>
                      <SheetDescription>Leave request actions</SheetDescription>
                    </SheetHeader>
                    <div className="space-y-2">
                      {actionItems}
                    </div>
                  </SheetContent>
                </Sheet>
              </>
            ) : (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-8 w-8">
                    <MoreVertical className="w-4 h-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => onViewDetails?.(request)}>
                    <FileText className="mr-2 h-4 w-4" />
                    View Details
                  </DropdownMenuItem>
                  {isPending && showActions && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem 
                        onClick={() => onApprove?.(request)}
                        className="text-success"
                      >
                        <Check className="mr-2 h-4 w-4" />
                        Approve
                      </DropdownMenuItem>
                      <DropdownMenuItem 
                        onClick={() => onReject?.(request)}
                        className="text-destructive"
                      >
                        <X className="mr-2 h-4 w-4" />
                        Reject
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>

        {/* Leave Type */}
        <div className="mb-4">
          <Badge className={`${leaveTypeConfig.color} border-0 text-sm`}>
            {leaveTypeConfig.icon} {leaveTypeConfig.label}
          </Badge>
        </div>

        {/* Date Range */}
        <div className="bg-subtle rounded-md p-4 mb-4">
          <div className="flex items-center justify-between">
            <div className="text-center">
              <p className="text-xs text-muted-foreground mb-1">From</p>
              <p className="font-semibold text-foreground">
                {format(request.startDate, 'MMM d')}
              </p>
              <p className="text-xs text-muted-foreground">
                {format(request.startDate, 'yyyy')}
              </p>
            </div>
            <div className="flex-1 px-4">
              <div className="border-t-2 border-dashed border-border relative">
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-subtle px-2">
                  <span className="text-sm font-medium text-primary">
                    {request.totalDays} day{request.totalDays !== 1 ? 's' : ''}
                  </span>
                </div>
              </div>
            </div>
            <div className="text-center">
              <p className="text-xs text-muted-foreground mb-1">To</p>
              <p className="font-semibold text-foreground">
                {format(request.endDate, 'MMM d')}
              </p>
              <p className="text-xs text-muted-foreground">
                {format(request.endDate, 'yyyy')}
              </p>
            </div>
          </div>
        </div>

        {/* Reason */}
        <div className="mb-4">
          <p className="text-sm text-muted-foreground line-clamp-2">
            <span className="font-medium text-border">Reason: </span>
            {request.reason}
          </p>
        </div>

        {/* Rejection Reason */}
        {request.status === 'rejected' && request.rejectionReason && (
          <div className="mb-4 p-3 bg-destructive rounded-md border border-destructive">
            <p className="text-sm text-destructive">
              <span className="font-medium">Rejection reason: </span>
              {request.rejectionReason}
            </p>
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between pt-4 border-t border-border">
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <Clock className="w-3.5 h-3.5" />
            <span>Applied {format(request.appliedAt, 'MMM d, yyyy')}</span>
          </div>
          
          {request.approvedBy && (
            <div className="text-xs text-muted-foreground">
              {request.status === 'approved' ? 'Approved' : 'Reviewed'} by {request.approvedBy}
            </div>
          )}
        </div>

        {/* Quick Actions for Pending */}
        {isPending && showActions && (
          <div className="flex gap-2 mt-4">
            <Button
              variant="outline"
              className="flex-1 border-destructive text-destructive hover:bg-destructive"
              onClick={() => onReject?.(request)}
            >
              <X className="w-4 h-4 mr-1" />
              Reject
            </Button>
            <Button
              className="flex-1 bg-success hover:bg-success text-foreground"
              onClick={() => onApprove?.(request)}
            >
              <Check className="w-4 h-4 mr-1" />
              Approve
            </Button>
          </div>
        )}
      </div>
    </motion.div>
  );
};
