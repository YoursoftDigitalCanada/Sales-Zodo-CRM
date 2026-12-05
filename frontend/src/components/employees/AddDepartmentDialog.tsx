import React, { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Building2, DollarSign, Palette, FileText, User } from 'lucide-react';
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
import { useIsMobile } from '@/hooks/useIsMobile';
import { Employee, Department } from './types';

const departmentFormSchema = z.object({
  name: z.string().min(2, 'Department name must be at least 2 characters'),
  code: z.string().min(2, 'Code must be at least 2 characters').max(5, 'Code must be at most 5 characters'),
  description: z.string().min(10, 'Description must be at least 10 characters'),
  headId: z.string().optional(),
  budget: z.string().min(1, 'Budget is required'),
  color: z.string().min(1, 'Color is required'),
});

type DepartmentFormValues = z.infer<typeof departmentFormSchema>;

interface AddDepartmentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employees: Employee[];
  /** Return `false` (or throw) when the save failed: the dialog then stays open with the input kept. */
  onSubmit: (data: DepartmentFormValues) => void | boolean | Promise<void | boolean>;
  editingDepartment?: Department;
}

const colorOptions = [
  { value: 'hsl(var(--primary))', label: 'Teal' },
  { value: 'hsl(var(--primary))', label: 'Purple' },
  { value: 'hsl(var(--warning))', label: 'Amber' },
  { value: '#EC4899', label: 'Pink' },
  { value: 'hsl(var(--success))', label: 'Emerald' },
  { value: 'hsl(var(--info))', label: 'Blue' },
  { value: 'hsl(var(--destructive))', label: 'Red' },
  { value: 'hsl(var(--primary))', label: 'Indigo' },
  { value: 'hsl(var(--warning))', label: 'Gold' },
];
const NO_HEAD_VALUE = '__none__';

export const AddDepartmentDialog: React.FC<AddDepartmentDialogProps> = ({
  open,
  onOpenChange,
  employees,
  onSubmit,
  editingDepartment,
}) => {
  const { isMobile } = useIsMobile();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const valuesFor = (department?: Department): DepartmentFormValues => ({
    name: department?.name || '',
    code: department?.code || '',
    description: department?.description || '',
    headId: department?.headId || '',
    budget: department?.budget?.toString() || '',
    color: department?.color || 'hsl(var(--primary))',
  });
  const form = useForm<DepartmentFormValues>({
    resolver: zodResolver(departmentFormSchema),
    defaultValues: valuesFor(editingDepartment),
  });

  // Reset only when the dialog opens or switches to another department. Callers may pass a
  // fresh `editingDepartment` object on every render; resetting on identity would wipe input.
  const editingRef = useRef(editingDepartment);
  editingRef.current = editingDepartment;
  const editingKey = editingDepartment?.id ?? '';
  useEffect(() => {
    if (!open) return;
    form.reset(valuesFor(editingRef.current));
    setSubmitError(null);
  }, [editingKey, form, open]);

  const handleSubmit = async (data: DepartmentFormValues) => {
    setSubmitError(null);
    try {
      const result = await onSubmit({
        ...data,
        headId: data.headId || undefined,
      });
      if (result === false) {
        setSubmitError('The department could not be saved. Check the details and try again.');
        return;
      }
    } catch (error) {
      const candidate = error as { response?: { data?: { message?: string } }; message?: string };
      setSubmitError(candidate?.response?.data?.message || candidate?.message || 'The department could not be saved. Please try again.');
      return;
    }
    form.reset();
    onOpenChange(false);
  };

  const managers = employees.filter(emp => 
    emp.position.toLowerCase().includes('manager') || 
    emp.position.toLowerCase().includes('lead') ||
    emp.position.toLowerCase().includes('head')
  );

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
            {editingDepartment ? 'Edit Department' : 'Create New Department'}
          </DialogTitle>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-5">
            <div className="grid grid-cols-3 gap-4">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem className="col-span-2">
                    <FormLabel>Department Name</FormLabel>
                    <FormControl>
                      <div className="relative">
                        <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                        <Input {...field} className="pl-10" placeholder="Sales Operations" />
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="code"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Code</FormLabel>
                    <FormControl>
                      <Input 
                        {...field} 
                        placeholder="SALES"
                        maxLength={5}
                        className="uppercase"
                        onChange={(e) => field.onChange(e.target.value.toUpperCase())}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Description</FormLabel>
                  <FormControl>
                    <Textarea 
                      {...field} 
                      placeholder="Manage sales workflows, lead routing, pipeline reviews, customer handoffs, and team performance."
                      className="resize-none"
                      rows={3}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="headId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Department Head</FormLabel>
                  <Select
                    value={field.value || NO_HEAD_VALUE}
                    onValueChange={(value) => field.onChange(value === NO_HEAD_VALUE ? '' : value)}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <User className="w-4 h-4 text-muted-foreground mr-2" />
                        <SelectValue placeholder="Select operations manager or crew lead" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value={NO_HEAD_VALUE}>No Head Assigned</SelectItem>
                      {managers.map((manager) => (
                        <SelectItem key={manager.id} value={manager.id}>
                          {manager.firstName} {manager.lastName} - {manager.position}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    Only managers, supervisors, crew leads, and department heads are shown
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="budget"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Annual Budget</FormLabel>
                  <FormControl>
                    <div className="relative">
                      <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                      <Input {...field} type="number" className="pl-10" placeholder="1200000" />
                    </div>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

                        <FormField
              control={form.control}
              name="color"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Department Color</FormLabel>
                  <FormControl>
                    <div className="flex gap-2 flex-wrap">
                      {colorOptions.map((color) => (
                        <button
                          key={color.value}
                          type="button"
                          onClick={() => field.onChange(color.value)}
                          className={`w-10 h-10 rounded-md border-2 transition-all ${
                            field.value === color.value 
                              ? 'border-foreground scale-110' 
                              : 'border-transparent hover:scale-105'
                          }`}
                          style={{ backgroundColor: color.value }}
                          title={color.label}
                        />
                      ))}
                    </div>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {submitError ? (
              <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {submitError}
              </p>
            ) : null}

            <div className="flex justify-end gap-3 pt-4 border-t">
              <Button 
                type="button" 
                variant="outline" 
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button 
                type="submit"
                disabled={form.formState.isSubmitting}
                className="bg-primary hover:bg-brand-active text-primary-foreground"
              >
                {form.formState.isSubmitting ? 'Saving…' : editingDepartment ? 'Update Department' : 'Create Department'}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
};
