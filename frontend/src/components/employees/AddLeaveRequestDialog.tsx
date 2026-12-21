import React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { format, addDays, parseISO, isValid } from 'date-fns';
import { Calendar, Info } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormDescription,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { useIsMobile } from '@/hooks/useIsMobile';
import { LeaveType, LeaveBalance } from './types';
import { calculateBusinessDays, getLeaveTypeConfig } from './utils';

const leaveRequestSchema = z.object({
  leaveType: z.enum(['annual', 'sick', 'personal', 'unpaid']),
  startDate: z.string().min(1, 'Start date is required'),
  endDate: z.string().min(1, 'End date is required'),
  reason: z.string().min(10, 'Please provide a detailed reason (at least 10 characters)'),
});

type LeaveRequestFormValues = z.infer<typeof leaveRequestSchema>;

interface AddLeaveRequestDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (data: LeaveRequestFormValues) => void | Promise<void>;
  leaveBalances: LeaveBalance[];
}

export const AddLeaveRequestDialog: React.FC<AddLeaveRequestDialogProps> = ({
  open,
  onOpenChange,
  onSubmit,
  leaveBalances,
}) => {
  const { isMobile } = useIsMobile();
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const form = useForm<LeaveRequestFormValues>({
    resolver: zodResolver(leaveRequestSchema),
    defaultValues: {
      leaveType: 'annual',
      startDate: format(addDays(new Date(), 1), 'yyyy-MM-dd'),
      endDate: format(addDays(new Date(), 1), 'yyyy-MM-dd'),
      reason: '',
    },
  });

  const watchStartDate = form.watch('startDate');
  const watchEndDate = form.watch('endDate');
  const watchLeaveType = form.watch('leaveType');
  const today = format(new Date(), 'yyyy-MM-dd');
  // Sick days are often recorded afterwards, so sick leave can start in the past.
  const canBackdate = watchLeaveType === 'sick';

  // Sick leave defaults to today instead of tomorrow, unless the dates were already changed.
  React.useEffect(() => {
    if (watchLeaveType !== 'sick' || form.getFieldState('startDate').isDirty) return;
    form.setValue('startDate', today);
    if (!form.getFieldState('endDate').isDirty) form.setValue('endDate', today);
  }, [form, today, watchLeaveType]);

  // Count weekdays in the inclusive range. Dates are parsed as local days (new Date('yyyy-MM-dd') is UTC midnight,
  // which is the previous day in Canada), and a weekend-only range is 0 days, not 1.
  const calculateDays = () => {
    if (!watchStartDate || !watchEndDate) return null;
    const start = parseISO(watchStartDate);
    const end = parseISO(watchEndDate);
    if (!isValid(start) || !isValid(end) || end < start) return null;
    return calculateBusinessDays(start, end);
  };

  const totalDays = calculateDays();
  const selectedBalance = leaveBalances.find(b => b.type === watchLeaveType);
  const hasAllowance = Boolean(selectedBalance && selectedBalance.total > 0);
  const exceedsAllowance = Boolean(
    hasAllowance && selectedBalance && selectedBalance.type !== 'unpaid' && totalDays !== null && totalDays > selectedBalance.available,
  );

  const handleSubmit = async (data: LeaveRequestFormValues) => {
    if (totalDays === 0) {
      form.setError('endDate', { message: 'This range has no business days. Pick at least one weekday.' });
      return;
    }
    setIsSubmitting(true);
    try {
      await onSubmit(data);
      form.reset();
      onOpenChange(false);
    } catch {
      // The page already shows the error; keep the dialog open with the input so it can be retried.
    } finally {
      setIsSubmitting(false);
    }
  };

  const leaveTypes: LeaveType[] = ['annual', 'sick', 'personal', 'unpaid'];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={
          isMobile
            ? "left-0 top-auto bottom-0 max-h-[88vh] max-w-none translate-x-0 translate-y-0 overflow-y-auto rounded-t-3xl px-4 pb-8 pt-6"
            : "max-w-lg"
        }
      >
        <DialogHeader>
          <DialogTitle className="text-xl font-semibold text-foreground">
            Request Time Off
          </DialogTitle>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-5">
            {/* Leave Type */}
            <FormField
              control={form.control}
              name="leaveType"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Leave Type</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Select leave type" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {leaveTypes.map((type) => {
                        const config = getLeaveTypeConfig(type);
                        const balance = leaveBalances.find(b => b.type === type);
                        return (
                          <SelectItem key={type} value={type}>
                            <div className="flex items-center justify-between w-full">
                              <span>{config.icon} {config.label}</span>
                              {balance && balance.total > 0 && (
                                <Badge variant="outline" className="ml-2">
                                  {balance.available} days left
                                </Badge>
                              )}
                            </div>
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                  {selectedBalance && (
                    <FormDescription>
                      {hasAllowance
                        ? `You have ${selectedBalance.available} days available for ${getLeaveTypeConfig(watchLeaveType).label.toLowerCase()}.`
                        : `This year: ${selectedBalance.used} day${selectedBalance.used !== 1 ? 's' : ''} approved${selectedBalance.pending ? `, ${selectedBalance.pending} pending` : ''}. No allowance is set for this leave type.`}
                    </FormDescription>
                  )}
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Date Range */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="startDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Start Date</FormLabel>
                    <FormControl>
                      <div className="relative">
                        <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                        <Input 
                          {...field} 
                          type="date" 
                          className="pl-10"
                          min={canBackdate ? undefined : today}
                        />
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="endDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>End Date</FormLabel>
                    <FormControl>
                      <div className="relative">
                        <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                        <Input 
                          {...field} 
                          type="date" 
                          className="pl-10"
                          min={watchStartDate || (canBackdate ? undefined : today)}
                        />
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            {/* Duration Summary */}
            {totalDays !== null && (
              <div className="bg-primary/10 rounded-md p-4" aria-live="polite">
                <div className="flex items-center justify-between">
                  <span className="text-pl-ink-2 dark:text-muted-foreground">Total Duration</span>
                  <span className="text-xl font-bold text-primary">
                    {totalDays} business day{totalDays !== 1 ? 's' : ''}
                  </span>
                </div>
                {totalDays === 0 && (
                  <p className="text-sm text-destructive mt-2">
                    This range falls on a weekend only. Pick at least one weekday.
                  </p>
                )}
                {exceedsAllowance && (
                  <p className="text-sm text-destructive mt-2">
                    ⚠️ You don't have enough leave balance for this duration
                  </p>
                )}
              </div>
            )}

            {/* Reason */}
            <FormField
              control={form.control}
              name="reason"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Reason</FormLabel>
                  <FormControl>
                    <Textarea 
                      {...field} 
                      placeholder="Please provide a reason for your leave request..."
                      className="resize-none"
                      rows={4}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Leave requests have no attachment field on the server yet, so this is a note, not a fake drop zone. */}
            <div className="flex items-start gap-2 rounded-md border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>Supporting documents can't be attached to leave requests yet. Mention them in the reason and share them with your manager.</p>
            </div>

            <div className="flex justify-end gap-3 pt-4 border-t">
              <Button 
                type="button" 
                variant="outline" 
                onClick={() => onOpenChange(false)}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button 
                type="submit"
                className="bg-primary hover:bg-brand-active text-primary-foreground"
                disabled={isSubmitting || totalDays === 0 || exceedsAllowance}
              >
                {isSubmitting ? 'Submitting...' : 'Submit Request'}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
};
