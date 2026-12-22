import React, { useEffect, useRef, useState } from 'react';
import { useForm, type FieldErrors } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  User,
  Mail,
  Phone,
  Building2,
  Briefcase,
  Calendar,
  MapPin,
  DollarSign,
  Upload,
  Globe,
  Loader2
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import AddressAutocompleteInput from '@/components/address/AddressAutocompleteInput';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useIsMobile } from '@/hooks/useIsMobile';
import api from '@/lib/axios';
import { API_ORIGIN } from '@/services/api/config';
import { Department, Employee, EmploymentType, EmployeeStatus } from './types';
import { toJoinDateInput } from './utils';
import { toast } from 'sonner';
import { getStoredEmployee, updateStoredAccessContext } from '@/features/auth/lib/auth-storage';
import {
  CANADIAN_POSTAL_CODE_VALIDATION_MESSAGE,
  EMAIL_VALIDATION_MESSAGE,
  PERSON_NAME_VALIDATION_MESSAGE,
  PHONE_HINT,
  PHONE_PLACEHOLDER,
  PHONE_VALIDATION_MESSAGE,
  isValidPhoneNumber,
  isValidCanadianPostalCode,
  isValidEmailAddress,
  isValidPersonName,
} from '@contracts/contact';

const employeeFormSchema = z.object({
  firstName: z.string().trim().min(2, 'First name must be at least 2 characters').refine(isValidPersonName, `First name ${PERSON_NAME_VALIDATION_MESSAGE}`),
  lastName: z.string().trim().min(2, 'Last name must be at least 2 characters').refine(isValidPersonName, `Last name ${PERSON_NAME_VALIDATION_MESSAGE}`),
  email: z.string().trim().refine(isValidEmailAddress, EMAIL_VALIDATION_MESSAGE),
  // Phone and salary are optional so older records without them can still be edited.
  phone: z.string().trim().refine((value) => !value || isValidPhoneNumber(value), PHONE_VALIDATION_MESSAGE),
  position: z.string().min(2, 'Position is required'),
  departmentId: z.string().min(1, 'Department is required'),
  employmentType: z.enum(['full-time', 'part-time', 'contract', 'intern']),
  status: z.enum(['active', 'inactive', 'on-leave', 'probation']),
  joinDate: z.string().min(1, 'Join date is required'),
  salary: z.string().trim().refine((value) => !value || (Number.isFinite(Number(value)) && Number(value) >= 0), 'Enter a salary of 0 or more, or leave it blank'),
  street: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  zipCode: z.string().optional().refine((value) => !value || isValidCanadianPostalCode(value), CANADIAN_POSTAL_CODE_VALIDATION_MESSAGE),
  country: z.string().optional(),
  emergencyName: z.string().optional().refine((value) => !value || isValidPersonName(value), `Emergency contact name ${PERSON_NAME_VALIDATION_MESSAGE}`),
  emergencyRelationship: z.string().optional(),
  emergencyPhone: z.string().optional().refine((value) => !value || isValidPhoneNumber(value), PHONE_VALIDATION_MESSAGE),
  skills: z.string().optional(),
  portalEmail: z.string().optional().refine(
    (val) => !val || isValidEmailAddress(val),
    { message: EMAIL_VALIDATION_MESSAGE }
  ),
});

type EmployeeFormValues = z.infer<typeof employeeFormSchema>;

/** Editing keeps an unchanged phone that predates the phone-format check instead of forcing a new one. */
const buildEmployeeFormSchema = (originalPhone?: string) => {
  const legacyPhone = (originalPhone || '').trim();
  if (!legacyPhone || isValidPhoneNumber(legacyPhone)) return employeeFormSchema;
  return employeeFormSchema.extend({
    phone: z.string().trim().refine(
      (value) => !value || value === legacyPhone || isValidPhoneNumber(value),
      PHONE_VALIDATION_MESSAGE,
    ),
  });
};

/** Local calendar date (yyyy-MM-dd). toISOString() gives the UTC date, which is tomorrow on Canadian evenings. */
const toLocalDateInput = (value: Date) => {
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${value.getFullYear()}-${month}-${day}`;
};
type EditableEmployee = Employee & { portalEmail?: string };
type EmployeeFormStep = 'basic' | 'employment' | 'address' | 'emergency' | 'portal';

const EMPLOYEE_FORM_STEPS: EmployeeFormStep[] = ['basic', 'employment', 'address', 'emergency', 'portal'];
const EDIT_EMPLOYEE_FORM_STEPS: EmployeeFormStep[] = ['basic', 'employment', 'address', 'emergency'];

const STEP_FIELDS: Record<EmployeeFormStep, Array<keyof EmployeeFormValues>> = {
  basic: ['firstName', 'lastName', 'email', 'phone'],
  employment: ['position', 'departmentId', 'employmentType', 'status', 'joinDate', 'salary'],
  address: ['street', 'city', 'state', 'zipCode', 'country'],
  emergency: ['emergencyName', 'emergencyRelationship', 'emergencyPhone'],
  portal: ['portalEmail'],
};

interface AddEmployeeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  departments: Department[];
  onSubmit: (data: EmployeeFormValues) => boolean | Promise<boolean>;
  editingEmployee?: EditableEmployee;
  onEmployeeUpdated?: (employee: EditableEmployee) => void;
  canManageStatus?: boolean;
  canUpdateEmployee?: boolean;
}

export const AddEmployeeDialog: React.FC<AddEmployeeDialogProps> = ({
  open,
  onOpenChange,
  departments,
  onSubmit,
  editingEmployee,
  onEmployeeUpdated,
  canManageStatus = true,
  canUpdateEmployee = true,
}) => {
  const { isMobile } = useIsMobile();
  const [activeStep, setActiveStep] = useState<EmployeeFormStep>('basic');
  const [avatarPreview, setAvatarPreview] = useState(editingEmployee?.avatar || '');
  const [isAvatarUploading, setIsAvatarUploading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const submitIntentRef = useRef(false);
  const formSteps = editingEmployee ? EDIT_EMPLOYEE_FORM_STEPS : EMPLOYEE_FORM_STEPS;
  const form = useForm<EmployeeFormValues>({
    resolver: zodResolver(buildEmployeeFormSchema(editingEmployee?.phone)),
    defaultValues: {
      firstName: editingEmployee?.firstName || '',
      lastName: editingEmployee?.lastName || '',
      email: editingEmployee?.email || '',
      phone: editingEmployee?.phone || '',
      position: editingEmployee?.position || '',
      departmentId: editingEmployee?.departmentId || '',
      employmentType: editingEmployee?.employmentType || 'full-time',
      status: editingEmployee?.status || 'active',
      joinDate: editingEmployee?.joinDate
        ? toJoinDateInput(editingEmployee.joinDate)
        : toLocalDateInput(new Date()),
      salary: editingEmployee?.salary?.toString() || '',
      street: editingEmployee?.address?.street || '',
      city: editingEmployee?.address?.city || '',
      state: editingEmployee?.address?.state || '',
      zipCode: editingEmployee?.address?.zipCode || '',
      country: editingEmployee?.address?.country || 'Canada',
      emergencyName: editingEmployee?.emergencyContact?.name || '',
      emergencyRelationship: editingEmployee?.emergencyContact?.relationship || '',
      emergencyPhone: editingEmployee?.emergencyContact?.phone || '',
      skills: editingEmployee?.skills?.join(', ') || '',
      portalEmail: editingEmployee?.portalEmail || '',
    },
  });

  useEffect(() => {
    form.reset({
      firstName: editingEmployee?.firstName || '',
      lastName: editingEmployee?.lastName || '',
      email: editingEmployee?.email || '',
      phone: editingEmployee?.phone || '',
      position: editingEmployee?.position || '',
      departmentId: editingEmployee?.departmentId || '',
      employmentType: editingEmployee?.employmentType || 'full-time',
      status: editingEmployee?.status || 'active',
      joinDate: editingEmployee?.joinDate
        ? toJoinDateInput(editingEmployee.joinDate)
        : toLocalDateInput(new Date()),
      salary: editingEmployee?.salary?.toString() || '',
      street: editingEmployee?.address?.street || '',
      city: editingEmployee?.address?.city || '',
      state: editingEmployee?.address?.state || '',
      zipCode: editingEmployee?.address?.zipCode || '',
      country: editingEmployee?.address?.country || 'Canada',
      emergencyName: editingEmployee?.emergencyContact?.name || '',
      emergencyRelationship: editingEmployee?.emergencyContact?.relationship || '',
      emergencyPhone: editingEmployee?.emergencyContact?.phone || '',
      skills: editingEmployee?.skills?.join(', ') || '',
      portalEmail: editingEmployee?.portalEmail || '',
    });
    setActiveStep('basic');
    setAvatarPreview(editingEmployee?.avatar || '');
  }, [editingEmployee, form, open]);

  const handleAvatarUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    if (!editingEmployee) {
      toast.error('Save the employee first before uploading a photo.');
      event.target.value = '';
      return;
    }

    if (!canUpdateEmployee) {
      toast.error('You do not have permission to update employees.');
      event.target.value = '';
      return;
    }

    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type)) {
      toast.error('Please upload a PNG, JPG, or WEBP photo.');
      event.target.value = '';
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      toast.error('Please upload an employee photo smaller than 2MB.');
      event.target.value = '';
      return;
    }

    setIsAvatarUploading(true);

    try {
      const formData = new FormData();
      formData.append('avatar', file);

      const response = await api.post(`/employees/${editingEmployee.id}/avatar`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      const avatarUrl = response.data?.data?.avatarUrl || response.data?.avatarUrl;
      const normalizedAvatarUrl = typeof avatarUrl === 'string' && avatarUrl
        ? `${API_ORIGIN}${avatarUrl}`
        : '';
      const updatedEmployee = response.data?.data?.employee || response.data?.employee;

      if (normalizedAvatarUrl) {
        setAvatarPreview(normalizedAvatarUrl);
      }

      if (updatedEmployee && editingEmployee) {
        const nextEmployee = {
          ...editingEmployee,
          avatar: normalizedAvatarUrl || editingEmployee.avatar,
        };
        onEmployeeUpdated?.(nextEmployee);
      }

      const currentUserRaw = localStorage.getItem('user');
      let currentUser = null;
      try {
        currentUser = currentUserRaw ? JSON.parse(currentUserRaw) : null;
      } catch {
        currentUser = null;
      }

      const currentEmployee = getStoredEmployee();
      if (currentEmployee?.id && editingEmployee?.id && currentEmployee.id === editingEmployee.id) {
        updateStoredAccessContext({
          user: currentUser ? { ...currentUser, avatar: normalizedAvatarUrl || currentUser.avatar || null } : currentUser,
          employee: { ...currentEmployee, avatar: normalizedAvatarUrl || null },
        });
      }

      toast.success('Employee photo uploaded successfully');
    } catch (error: any) {
      const message = error?.response?.data?.message || 'Failed to upload employee photo';
      toast.error(message);
    } finally {
      setIsAvatarUploading(false);
      event.target.value = '';
    }
  };

  const handleSubmit = async (data: EmployeeFormValues) => {
    submitIntentRef.current = false;
    if (editingEmployee && !canUpdateEmployee) {
      toast.error('You do not have permission to update employees.');
      return;
    }

    if (isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    let didSave = false;
    try {
      didSave = await onSubmit(data);
    } finally {
      setIsSubmitting(false);
    }
    if (!didSave) {
      return;
    }

    form.reset();
    setActiveStep('basic');
    onOpenChange(false);
  };

  const handleInvalidSubmit = (formErrors: FieldErrors<EmployeeFormValues>) => {
    const firstInvalidStep = formSteps.find((step) =>
      STEP_FIELDS[step].some((field) => Boolean(formErrors[field])),
    );

    if (firstInvalidStep) {
      setActiveStep(firstInvalidStep);
    }
  };

  const currentStepIndex = formSteps.indexOf(activeStep);
  const isLastStep = currentStepIndex === formSteps.length - 1;

  const validateStep = async (step: EmployeeFormStep) => form.trigger(STEP_FIELDS[step]);

  const goToStep = async (nextStep: EmployeeFormStep) => {
    if (nextStep === activeStep) {
      return;
    }

    const nextIndex = EMPLOYEE_FORM_STEPS.indexOf(nextStep);
    const currentIndex = EMPLOYEE_FORM_STEPS.indexOf(activeStep);

    if (nextIndex <= currentIndex) {
      setActiveStep(nextStep);
      return;
    }

    const isCurrentStepValid = await validateStep(activeStep);
    if (!isCurrentStepValid) {
      return;
    }

    setActiveStep(nextStep);
  };

  const handleNextStep = async () => {
    const isCurrentStepValid = await validateStep(activeStep);
    if (!isCurrentStepValid || isLastStep) {
      return;
    }

    setActiveStep(formSteps[currentStepIndex + 1]);
  };

  const handlePreviousStep = () => {
    if (currentStepIndex <= 0) {
      return;
    }

    setActiveStep(formSteps[currentStepIndex - 1]);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={
          isMobile
            ? "left-0 top-auto bottom-0 w-full max-h-[92vh] max-w-none translate-x-0 translate-y-0 overflow-y-auto rounded-t-3xl px-4 pb-8 pt-6"
            : "max-h-[90vh] max-w-2xl overflow-y-auto"
        }
      >
        <DialogHeader>
          <DialogTitle className="text-xl font-semibold text-foreground">
            {editingEmployee ? 'Edit Employee' : 'Add New Employee'}
          </DialogTitle>
        </DialogHeader>

        <Form {...form}>
          <form
            onSubmit={(event) => {
              if (!submitIntentRef.current) {
                event.preventDefault();
                return;
              }

              if (!isLastStep) {
                event.preventDefault();
                void handleNextStep();
                return;
              }

              void form.handleSubmit(handleSubmit, handleInvalidSubmit)(event);
            }}
            className="min-w-0 space-y-6"
          >
            <Tabs value={activeStep} onValueChange={(value) => { void goToStep(value as EmployeeFormStep); }} className="w-full">
              {/* Scrolls sideways on phones instead of squeezing five labels into a fixed grid. */}
              <TabsList className={`flex w-full justify-start overflow-x-auto sm:grid ${editingEmployee ? 'sm:grid-cols-4' : 'sm:grid-cols-5'}`}>
                <TabsTrigger value="basic">Basic Info</TabsTrigger>
                <TabsTrigger value="employment">Employment</TabsTrigger>
                <TabsTrigger value="address">Address</TabsTrigger>
                <TabsTrigger value="emergency">Emergency</TabsTrigger>
                {!editingEmployee ? <TabsTrigger value="portal">CRM Access</TabsTrigger> : null}
              </TabsList>

              <TabsContent value="basic" className="space-y-4 mt-4">
                {/* Avatar Upload */}
                <div className="flex justify-center">
                  <div className="relative">
                    <Avatar className="w-24 h-24 border-4 border-border">
                      <AvatarImage src={avatarPreview || editingEmployee?.avatar || ''} />
                      <AvatarFallback className="bg-primary/10 text-primary text-2xl">
                        {form.getValues('firstName') || form.getValues('lastName')
                          ? `${(form.getValues('firstName') || '').charAt(0)}${(form.getValues('lastName') || '').charAt(0)}`.toUpperCase()
                          : <User className="w-10 h-10" />}
                      </AvatarFallback>
                    </Avatar>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/jpg,image/webp"
                      className="hidden"
                      onChange={handleAvatarUpload}
                    />
                    {canUpdateEmployee ? (
                      <Button
                        type="button"
                        size="icon"
                        variant="outline"
                        disabled={!editingEmployee || isAvatarUploading}
                        aria-label={isAvatarUploading ? 'Uploading employee photo' : 'Upload employee photo'}
                        title="Upload employee photo"
                        onClick={() => fileInputRef.current?.click()}
                        className="absolute -bottom-2 -right-2 h-8 w-8 rounded-full"
                      >
                        {isAvatarUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                      </Button>
                    ) : null}
                  </div>
                </div>
                <p className="text-center text-xs text-muted-foreground">
                  {editingEmployee ? 'PNG, JPG, or WEBP. Maximum 2MB.' : 'Employee photo can be uploaded after the employee record is created.'}
                </p>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="firstName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>First Name <span className="text-destructive" aria-hidden="true">*</span></FormLabel>
                        <FormControl>
                          <div className="relative">
                            <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                            <Input {...field} className="pl-10" placeholder="Mike" />
                          </div>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="lastName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Last Name <span className="text-destructive" aria-hidden="true">*</span></FormLabel>
                        <FormControl>
                          <Input {...field} placeholder="Thompson" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Email <span className="text-destructive" aria-hidden="true">*</span></FormLabel>
                      <FormControl>
                        <div className="relative">
                          <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                          <Input {...field} type="email" inputMode="email" autoComplete="email" className="pl-10" placeholder="alex.manager@company.com" />
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="phone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Phone</FormLabel>
                      <FormControl>
                        <div className="relative">
                          <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                          <Input {...field} type="tel" autoComplete="tel" className="pl-10" placeholder={PHONE_PLACEHOLDER} />
                        </div>
                      </FormControl>
                      <FormDescription>{PHONE_HINT}</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="skills"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Skills (comma separated)</FormLabel>
                      <FormControl>
                        <Textarea
                          {...field}
                          placeholder="Lead qualification, demo follow-up, proposal writing, customer onboarding..."
                          className="resize-none"
                          rows={2}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </TabsContent>

              <TabsContent value="employment" className="space-y-4 mt-4">
                <FormField
                  control={form.control}
                  name="position"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Position <span className="text-destructive" aria-hidden="true">*</span></FormLabel>
                      <FormControl>
                        <div className="relative">
                          <Briefcase className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                          <Input {...field} className="pl-10" placeholder="Sales Team Lead" />
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="departmentId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Department <span className="text-destructive" aria-hidden="true">*</span></FormLabel>
                      <Select value={field.value} onValueChange={field.onChange}>
                        <FormControl>
                          <SelectTrigger>
                            <Building2 className="w-4 h-4 text-muted-foreground mr-2" />
                            <SelectValue placeholder="Select department" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {departments.map((dept) => (
                            <SelectItem key={dept.id} value={dept.id}>
                              {dept.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="employmentType"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Employment Type <span className="text-destructive" aria-hidden="true">*</span></FormLabel>
                        <Select value={field.value} onValueChange={field.onChange}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Select type" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="full-time">Full Time</SelectItem>
                            <SelectItem value="part-time">Part Time</SelectItem>
                            <SelectItem value="contract">Contract</SelectItem>
                            <SelectItem value="intern">Intern</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="status"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Status <span className="text-destructive" aria-hidden="true">*</span></FormLabel>
                        <Select
                          value={field.value}
                          onValueChange={field.onChange}
                          disabled={Boolean(editingEmployee) && !canManageStatus}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Select status" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="active">Active</SelectItem>
                            <SelectItem value="probation">Probation</SelectItem>
                            <SelectItem value="on-leave">On Leave</SelectItem>
                            <SelectItem value="inactive">Inactive</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="joinDate"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Join Date <span className="text-destructive" aria-hidden="true">*</span></FormLabel>
                        <FormControl>
                          <div className="relative">
                            <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                            <Input {...field} type="date" className="pl-10" />
                          </div>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="salary"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Annual Salary</FormLabel>
                        <FormControl>
                          <div className="relative">
                            <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                            <Input {...field} type="number" className="pl-10" placeholder="75000" />
                          </div>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </TabsContent>

              <TabsContent value="address" className="space-y-4 mt-4">
                <FormField
                  control={form.control}
                  name="street"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Street Address</FormLabel>
                      <FormControl>
                        <AddressAutocompleteInput
                          name={field.name}
                          value={field.value || ''}
                          onValueChange={field.onChange}
                          onBlur={field.onBlur}
                          placeholder="123 Main Street"
                          className="h-10"
                          onSelectAddress={(details) => {
                            form.setValue('street', details.addressLine1 || details.formattedAddress || field.value || '', { shouldDirty: true });
                            form.setValue('city', details.city || '', { shouldDirty: true });
                            form.setValue('state', details.state || '', { shouldDirty: true });
                            form.setValue('zipCode', details.postalCode || '', { shouldDirty: true });
                            form.setValue('country', details.country || form.getValues('country') || 'USA', { shouldDirty: true });
                          }}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="city"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>City</FormLabel>
                        <FormControl>
                          <Input {...field} placeholder="San Francisco" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="state"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>State</FormLabel>
                        <FormControl>
                          <Input {...field} placeholder="CA" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="zipCode"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>ZIP Code</FormLabel>
                        <FormControl>
                          <Input {...field} placeholder="94105" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="country"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Country</FormLabel>
                        <FormControl>
                          <Input {...field} placeholder="USA" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </TabsContent>

              <TabsContent value="emergency" className="space-y-4 mt-4">
                <div className="bg-warning/10 border border-warning rounded-md p-4 mb-4">
                  <p className="text-sm text-warning">
                    Emergency contact information is important for workplace safety.
                    Please provide accurate details.
                  </p>
                </div>

                <FormField
                  control={form.control}
                  name="emergencyName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Contact Name</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="Jane Doe" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="emergencyRelationship"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Relationship</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="Spouse, Parent, Sibling..." />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="emergencyPhone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Phone Number</FormLabel>
                      <FormControl>
                        <div className="relative">
                          <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                          <Input {...field} type="tel" className="pl-10" placeholder={PHONE_PLACEHOLDER} />
                        </div>
                      </FormControl>
                      <FormDescription>{PHONE_HINT}</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </TabsContent>

              {!editingEmployee ? (
                <TabsContent value="portal" className="space-y-4 mt-4">
                  <div className="bg-info/10 border border-info rounded-md p-4 mb-4">
                    <div className="flex items-center gap-2 mb-1">
                      <Globe className="w-4 h-4 text-info" />
                      <p className="text-sm font-semibold text-info">CRM Access</p>
                    </div>
                    <p className="text-sm text-info">
                      The employee will receive a secure email invitation to set their own password and access this CRM workspace.
                    </p>
                  </div>

                  <FormField
                    control={form.control}
                    name="portalEmail"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Invitation Email (optional)</FormLabel>
                        <FormControl>
                          <div className="relative">
                            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                            <Input
                              {...field}
                              className="pl-10"
                              placeholder={form.watch('email') || 'employee@company.com'}
                              onChange={(e) => {
                                const val = e.target.value;
                                form.clearErrors('portalEmail');
                                field.onChange(val);
                              }}
                            />
                          </div>
                        </FormControl>
                        <p className="text-xs text-muted-foreground">Leave blank to use the work email from Basic Info.</p>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <div className="bg-info/10 border border-info rounded-md p-4">
                    <p className="text-xs text-info">
                      The invitation link lets the employee choose a private password. Access remains limited by the role and permissions configured for this tenant.
                    </p>
                  </div>
                </TabsContent>
              ) : null}
            </Tabs>

            <div className="flex justify-end gap-3 pt-4 border-t">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              {currentStepIndex > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handlePreviousStep}
                >
                  Previous
                </Button>
              )}
              {isLastStep ? (
                <Button
                  type="submit"
                  disabled={isSubmitting}
                  className="bg-primary hover:bg-brand-active text-primary-foreground"
                  onClick={() => {
                    submitIntentRef.current = true;
                  }}
                >
                  {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  {isSubmitting
                    ? (editingEmployee ? 'Updating…' : 'Adding…')
                    : (editingEmployee ? 'Update Employee' : 'Add Employee')}
                </Button>
              ) : (
                <Button
                  type="button"
                  className="bg-primary hover:bg-brand-active text-primary-foreground"
                  onClick={() => { void handleNextStep(); }}
                >
                  Next
                </Button>
              )}
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
};
