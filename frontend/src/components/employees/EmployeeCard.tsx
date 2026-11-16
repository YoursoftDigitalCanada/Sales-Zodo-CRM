import React from 'react';
import { motion } from 'framer-motion';
import { 
  Mail, 
  Phone, 
  MapPin, 
  Calendar, 
  MoreVertical,
  Star,
  Briefcase
} from 'lucide-react';
import { format } from 'date-fns';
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
import { Employee } from './types';
import { 
  getEmployeeStatusConfig, 
  getEmploymentTypeConfig, 
  getInitials,
  formatCurrency 
} from './utils';

interface EmployeeCardProps {
  employee: Employee;
  onView?: (employee: Employee) => void;
  onEdit?: (employee: Employee) => void;
  onDelete?: (employee: Employee) => void;
  index?: number;
}

export const EmployeeCard: React.FC<EmployeeCardProps> = ({
  employee,
  onView,
  onEdit,
  onDelete,
  index = 0,
}) => {
  const { isMobile } = useIsMobile();
  const [isActionsOpen, setIsActionsOpen] = React.useState(false);
  const statusConfig = getEmployeeStatusConfig(employee.status);
  const employmentConfig = getEmploymentTypeConfig(employee.employmentType);
  const actionMenu = (
    <>
      <Button
        variant="ghost"
        className="w-full justify-start rounded-md"
        onClick={() => {
          onView?.(employee);
          setIsActionsOpen(false);
        }}
      >
        View Profile
      </Button>
      {onEdit ? (
        <Button
          variant="ghost"
          className="w-full justify-start rounded-md"
          onClick={() => {
            onEdit(employee);
            setIsActionsOpen(false);
          }}
        >
          Edit Employee
        </Button>
      ) : null}
      {onDelete ? (
        <Button
          variant="ghost"
          className="w-full justify-start rounded-md text-destructive hover:bg-destructive hover:text-destructive"
          onClick={() => {
            onDelete(employee);
            setIsActionsOpen(false);
          }}
        >
          Delete Employee
        </Button>
      ) : null}
    </>
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: index * 0.05 }}
      whileHover={isMobile ? undefined : { y: -4 }}
      className="group flex h-full flex-col overflow-hidden rounded-card border border-border bg-card shadow-sm"
    >
      {/* Header with gradient */}
      <div 
        className="h-20 relative"
        style={{ 
          background: `linear-gradient(135deg, hsl(var(--primary)) 0%, hsl(var(--primary))/70 100%)` 
        }}
      >
        <div className="absolute top-3 right-3">
          {isMobile ? (
            <>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 bg-white/30 hover:bg-card/40 text-foreground"
                onClick={() => setIsActionsOpen(true)}
              >
                <MoreVertical className="w-4 h-4" />
              </Button>
              <Sheet open={isActionsOpen} onOpenChange={setIsActionsOpen}>
                <SheetContent
                  side="bottom"
                  className="rounded-t-3xl border-border px-5 pb-8 pt-10"
                >
                  <SheetHeader className="mb-4 text-left">
                    <SheetTitle>
                      {employee.firstName} {employee.lastName}
                    </SheetTitle>
                    <SheetDescription>Employee actions</SheetDescription>
                  </SheetHeader>
                  <div className="space-y-2">
                    {actionMenu}
                  </div>
                </SheetContent>
              </Sheet>
            </>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button 
                  variant="ghost" 
                  size="icon" 
                  className="h-8 w-8 bg-white/20 hover:bg-white/30 text-foreground"
                >
                  <MoreVertical className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => onView?.(employee)}>
                  View Profile
                </DropdownMenuItem>
                {onEdit ? (
                  <DropdownMenuItem onClick={() => onEdit(employee)}>
                    Edit Employee
                  </DropdownMenuItem>
                ) : null}
                {onDelete ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => onDelete(employee)}
                      className="text-destructive"
                    >
                      Delete
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {/* Profile Info */}
      <div className="relative -mt-10 flex flex-1 flex-col px-6 pb-6">
        <div className="flex flex-col items-center">
          <Avatar className="w-20 h-20 border-4 border-card shadow-card">
            <AvatarImage src={employee.avatar} alt={`${employee.firstName} ${employee.lastName}`} />
            <AvatarFallback className="text-lg bg-primary text-primary-foreground">
              {getInitials(employee.firstName, employee.lastName)}
            </AvatarFallback>
          </Avatar>
          
          <div className="mt-3 text-center">
            <h3 className="font-semibold text-foreground">
              {employee.firstName} {employee.lastName}
            </h3>
            <p className="text-sm text-muted-foreground">{employee.position}</p>
            <p className="text-xs text-muted-foreground mt-1">{employee.employeeId}</p>
          </div>

          {/* Status & Type Badges */}
          <div className="flex gap-2 mt-3">
            <Badge className={`${statusConfig.color} border-0`}>
              <span className={`w-1.5 h-1.5 rounded-full ${statusConfig.dot} mr-1.5`} />
              {statusConfig.label}
            </Badge>
            <Badge className={`${employmentConfig.color} border-0`}>
              {employmentConfig.label}
            </Badge>
          </div>
        </div>

        {/* Info Grid */}
        <div className="mt-4 space-y-2">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Briefcase className="w-4 h-4 text-muted-foreground" />
            <span>{employee.departmentName}</span>
          </div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Mail className="w-4 h-4 text-muted-foreground" />
            <span className="truncate">{employee.email}</span>
          </div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Phone className="w-4 h-4 text-muted-foreground" />
            <span>{employee.phone}</span>
          </div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Calendar className="w-4 h-4 text-muted-foreground" />
            <span>Joined {format(employee.joinDate, 'MMM d, yyyy')}</span>
          </div>
        </div>

        {/* Performance Rating */}
        {employee.performance.rating > 0 && (
          <div className="mt-4 pt-4 border-t border-border">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Performance</span>
              <div className="flex items-center gap-1">
                <Star className="w-4 h-4 text-warning fill-warning" />
                <span className="font-medium text-foreground">
                  {employee.performance.rating.toFixed(1)}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Skills */}
        <div className="mt-4 flex flex-wrap gap-1">
          {employee.skills.slice(0, 3).map((skill) => (
            <span 
              key={skill}
              className="px-2 py-0.5 text-xs bg-subtle text-muted-foreground rounded-full"
            >
              {skill}
            </span>
          ))}
          {employee.skills.length > 3 && (
            <span className="px-2 py-0.5 text-xs bg-subtle text-muted-foreground rounded-full">
              +{employee.skills.length - 3}
            </span>
          )}
        </div>

        {/* Action Button */}
        <div className="mt-auto pt-4">
        <Button 
          variant="outline" 
          className="w-full transition-colors group-hover:border-primary group-hover:bg-primary group-hover:text-foreground"
          onClick={() => onView?.(employee)}
        >
          View Profile
        </Button>
        </div>
      </div>
    </motion.div>
  );
};
