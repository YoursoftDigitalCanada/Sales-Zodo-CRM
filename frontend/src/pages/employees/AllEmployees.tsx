import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Papa from 'papaparse';
import { Card, Checkbox } from '@/components/planora/tpl/ui';
import { Icon, TplEmpty, TplHead, TplLoading, TplPage } from '@/pages/workspace-tpl/parts';
import { toast } from 'sonner';
import { useIsMobile } from '@/hooks/useIsMobile';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  EmployeeStats,
  EmployeeCard,
  EmployeeTable,
  EmployeeFilters,
  AddEmployeeDialog,
  EmployeeDetailPanel,
  Department,
  Employee,
  EmployeeStatus,
  EmploymentType,
} from '@/components/employees';
import {
  PullToRefreshIndicator,
  SwipeActionCard,
  usePullToRefresh,
} from '@/features/clients/components/responsive-helpers';
import { getDepartments, getEmployees } from '@/features/users';
import { useHasPermission, usePermissionSnapshot } from '@/hooks/usePermissionAccess';
import api from '@/lib/axios';
import { API_ORIGIN } from '@/services/api/config';
import {
  normalizeCanadianPostalCode,
  normalizeEmailAddress,
  normalizeWhitespace,
} from '@contracts/contact';
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { loadFailureMessage } from '@/lib/load-error';

interface FilterState {
  departments: string[];
  statuses: EmployeeStatus[];
  employmentTypes: EmploymentType[];
}

type ApiDepartment = {
  id: string;
  name?: string;
  code?: string;
  description?: string;
  headId?: string | null;
  headName?: string;
  headAvatar?: string | null;
  employeeCount?: number;
  budget?: number;
  color?: string;
  createdAt?: string;
  isActive?: boolean;
};

type ApiEmployee = {
  id: string;
  employeeNumber?: string;
  employeeId?: string;
  phone?: string;
  position?: string;
  jobTitle?: string;
  departmentId?: string;
  department?: string | { name?: string };
  isActive?: boolean;
  employmentStatus?: string;
  status?: string;
  employmentType?: string;
  hireDate?: string;
  createdAt?: string;
  salary?: number | null;
  skills?: string[];
  managerId?: string | null;
  managerName?: string | null;
  address?: {
    street?: string;
    city?: string;
    state?: string;
    zipCode?: string;
    country?: string;
  };
  emergencyContact?: {
    name?: string;
    relationship?: string;
    phone?: string;
  };
  documents?: {
    id: string;
    name?: string;
    type?: string;
    fileUrl?: string | null;
    uploadedAt?: string;
  }[];
  user?: {
    firstName?: string;
    lastName?: string;
    email?: string;
    avatar?: string | null;
  };
};

type EmployeeFormPayload = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  position: string;
  departmentId: string;
  employmentType: EmploymentType;
  status: EmployeeStatus;
  joinDate: string;
  salary: string;
  street?: string;
  city?: string;
  state?: string;
  zipCode?: string;
  country?: string;
  emergencyName?: string;
  emergencyRelationship?: string;
  emergencyPhone?: string;
  skills?: string;
  portalEmail?: string;
};

const normalizeDepartmentName = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();
const normalizeEmploymentType = (value?: string | null): EmploymentType => {
  const normalized = value?.trim().toLowerCase();
  if (
    normalized === 'full-time'
    || normalized === 'part-time'
    || normalized === 'contract'
    || normalized === 'intern'
  ) {
    return normalized;
  }

  return 'full-time';
};

const normalizeEmployeeStatus = (value?: string | null, isActive?: boolean): EmployeeStatus => {
  const normalized = value?.trim().toLowerCase();
  if (
    normalized === 'active'
    || normalized === 'inactive'
    || normalized === 'on-leave'
    || normalized === 'probation'
  ) {
    return normalized;
  }

  return isActive === false ? 'inactive' : 'active';
};

const parseSkills = (value?: string) =>
  (value || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

const normalizeEmployeeAvatar = (value?: string | null) => {
  if (!value) {
    return undefined;
  }

  if (/^https?:\/\//i.test(value)) {
    return value;
  }

  return `${API_ORIGIN}${value.startsWith('/') ? value : `/${value}`}`;
};

const buildEmployeePayload = (data: EmployeeFormPayload, departmentName?: string) => ({
  firstName: normalizeWhitespace(data.firstName),
  lastName: normalizeWhitespace(data.lastName),
  email: normalizeEmailAddress(data.email),
  phone: data.phone.trim() || null,
  department: departmentName || null,
  position: data.position.trim(),
  hireDate: data.joinDate ? new Date(`${data.joinDate}T00:00:00.000Z`).toISOString() : null,
  employmentType: data.employmentType,
  employmentStatus: data.status,
  isActive: data.status !== 'inactive',
  salary: data.salary ? Number(data.salary) : null,
  skills: parseSkills(data.skills),
  address: {
    street: data.street?.trim() || null,
    city: data.city?.trim() || null,
    state: data.state?.trim() || null,
    zipCode: data.zipCode?.trim() ? normalizeCanadianPostalCode(data.zipCode) : null,
    country: data.country?.trim() || null,
  },
  emergencyContact: {
    name: data.emergencyName?.trim() ? normalizeWhitespace(data.emergencyName) : null,
    relationship: data.emergencyRelationship?.trim() || null,
    phone: data.emergencyPhone?.trim() || null,
  },
});

const csvCell = (value: unknown) => {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

// Accepted CSV import headers (case/spacing-insensitive) → invite payload field.
const IMPORT_HEADER_ALIASES: Record<string, string> = {
  firstname: 'firstName',
  first: 'firstName',
  lastname: 'lastName',
  last: 'lastName',
  name: 'name',
  fullname: 'name',
  email: 'email',
  emailaddress: 'email',
  phone: 'phone',
  phonenumber: 'phone',
  position: 'position',
  jobtitle: 'position',
  title: 'position',
  department: 'department',
  hiredate: 'hireDate',
  joindate: 'hireDate',
  employmenttype: 'employmentType',
  type: 'employmentType',
  status: 'employmentStatus',
  employmentstatus: 'employmentStatus',
  salary: 'salary',
  skills: 'skills',
};

const normalizeImportHeader = (header: string) =>
  IMPORT_HEADER_ALIASES[header.toLowerCase().replace(/[^a-z]/g, '')] || '';

const getErrorMessage = (error: unknown, fallback: string) => {
  if (
    error
    && typeof error === 'object'
    && 'response' in error
  ) {
    const response = (error as { response?: { data?: { message?: string } } }).response;
    if (response?.data?.message) {
      return response.data.message;
    }
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallback;
};

const mapDepartmentData = (data: ApiDepartment[]): Department[] =>
  data.map((department) => ({
    id: department.id,
    name: department.name || '',
    code: department.code || '',
    description: department.description || '',
    headId: department.headId || undefined,
    headName: department.headName || undefined,
    headAvatar: department.headAvatar || undefined,
    employeeCount: Number(department.employeeCount || 0),
    budget: Number(department.budget || 0),
    color: department.color || 'hsl(var(--primary))',
    createdAt: new Date(department.createdAt || Date.now()),
    isActive: department.isActive !== false,
  }));

const mapEmployeeData = (data: ApiEmployee[], departments: Department[]): Employee[] => {
  const departmentMap = new Map(
    departments.map((department) => [normalizeDepartmentName(department.name), department]),
  );

  return data.map((employee) => {
    const departmentName = typeof employee.department === 'string'
      ? employee.department
      : employee.department?.name || '';
    const matchedDepartment = departmentMap.get(normalizeDepartmentName(departmentName));

    return {
      id: employee.id,
      employeeId: employee.employeeNumber || employee.employeeId || `EMP${String(employee.id || '').slice(0, 4)}`,
      firstName: employee.user?.firstName || '',
      lastName: employee.user?.lastName || '',
      email: employee.user?.email || '',
      phone: employee.phone || '',
      avatar: normalizeEmployeeAvatar(employee.user?.avatar),
      position: employee.jobTitle || employee.position || '',
      departmentId: matchedDepartment?.id || employee.departmentId || '',
      departmentName,
      managerId: employee.managerId || undefined,
      managerName: employee.managerName || undefined,
      status: normalizeEmployeeStatus(employee.employmentStatus || employee.status, employee.isActive),
      employmentType: normalizeEmploymentType(employee.employmentType),
      joinDate: new Date(employee.hireDate || employee.createdAt || Date.now()),
      salary: Number(employee.salary || 0),
      skills: employee.skills || [],
      address: {
        street: employee.address?.street || '',
        city: employee.address?.city || '',
        state: employee.address?.state || '',
        zipCode: employee.address?.zipCode || '',
        country: employee.address?.country || '',
      },
      emergencyContact: {
        name: employee.emergencyContact?.name || '',
        relationship: employee.emergencyContact?.relationship || '',
        phone: employee.emergencyContact?.phone || '',
      },
      documents: (employee.documents || []).map((document) => ({
        id: document.id,
        name: document.name || 'Document',
        type: document.type || 'file',
        fileUrl: document.fileUrl ? normalizeEmployeeAvatar(document.fileUrl) : undefined,
        uploadedAt: new Date(document.uploadedAt || Date.now()),
      })),
      performance: { rating: 0, lastReviewDate: new Date(), nextReviewDate: new Date() },
    } as Employee;
  });
};

const AllEmployeesPage: React.FC = () => {
  const { isMobile } = useIsMobile();
  const { isOwnerOrAdmin } = usePermissionSnapshot();
  const canViewEmployees = useHasPermission('employees.view');
  const canCreateEmployees = useHasPermission('employees.create');
  const canUpdateEmployees = useHasPermission('employees.update');
  const hasDeleteEmployeePermission = useHasPermission('employees.delete');
  const canCreateUsers = useHasPermission('users.create');
  const canAssignRoles = useHasPermission('roles.assign-permissions');
  const canManageUserStatus = useHasPermission('users.manage-status');
  const canSendEmails = useHasPermission('emails.send');
  const canCreateCalendarEvents = useHasPermission('calendar.create');
  const canInviteEmployees = canCreateEmployees && canCreateUsers && canAssignRoles;
  const canDeleteEmployees = hasDeleteEmployeePermission && isOwnerOrAdmin;
  const [searchParams, setSearchParams] = useSearchParams();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  // UX-058: say whether the connection or the server failed, not always "check your connection".
  const [loadErrorText, setLoadErrorText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [sortBy, setSortBy] = useState('name-asc');
  const [filters, setFilters] = useState<FilterState>({
    departments: [],
    statuses: [],
    employmentTypes: [],
  });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<Employee | undefined>();
  const [selectedEmployee, setSelectedEmployee] = useState<Employee | null>(null);
  const [isDetailPanelOpen, setIsDetailPanelOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [employeeToDelete, setEmployeeToDelete] = useState<Employee | null>(null);
  const [isBulkDeleteDialogOpen, setIsBulkDeleteDialogOpen] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const effectiveViewMode = isMobile ? 'grid' : viewMode;

  const refreshData = useCallback(async (showErrorToast = true) => {
    if (!canViewEmployees) {
      return null;
    }

    try {
      const [departmentData, employeeData] = await Promise.all([
        getDepartments(),
        getEmployees(),
      ]);
      const mappedDepartments = mapDepartmentData(departmentData as ApiDepartment[]);
      const mappedEmployees = mapEmployeeData(employeeData as ApiEmployee[], mappedDepartments);
      setDepartments(mappedDepartments);
      setEmployees(mappedEmployees);
      setLoadFailed(false);
      return { mappedDepartments, mappedEmployees };
    } catch (error) {
      console.error('Failed to fetch employees:', error);
      setLoadFailed(true);
      setLoadErrorText(loadFailureMessage(error, 'employees'));
      if (showErrorToast) {
        toast.error('Failed to load employees');
      }
      return null;
    }
  }, [canViewEmployees]);

  useEffect(() => {
    if (!canViewEmployees) {
      return;
    }

    const load = async () => {
      setIsLoading(true);
      await refreshData(false);
      setIsLoading(false);
    };
    load();
  }, [canViewEmployees, refreshData]);

  // Top bar "Add Employee" (shell dispatches zodo:employees-create). Sibling
  // employee pages forward it here with ?new=1.
  const openAddEmployee = useCallback(() => {
    if (!canInviteEmployees) {
      toast.error('Access denied: adding employees requires employee, user, and role assignment permissions.');
      return;
    }
    setEditingEmployee(undefined);
    setIsAddDialogOpen(true);
  }, [canInviteEmployees]);

  useEffect(() => {
    window.addEventListener('zodo:employees-create', openAddEmployee);
    return () => window.removeEventListener('zodo:employees-create', openAddEmployee);
  }, [openAddEmployee]);

  useEffect(() => {
    if (searchParams.get('new') !== '1') return;
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.delete('new');
      return next;
    }, { replace: true });
    openAddEmployee();
  }, [openAddEmployee, searchParams, setSearchParams]);

  useEffect(() => {
    const requestedDepartment = searchParams.get('department');
    if (!requestedDepartment || departments.length === 0) {
      return;
    }

    const matchedDepartment = departments.find(
      (department) => normalizeDepartmentName(department.name) === normalizeDepartmentName(requestedDepartment),
    );
    if (!matchedDepartment) {
      return;
    }

    setFilters((current) => {
      if (
        current.departments.length === 1
        && current.departments[0] === matchedDepartment.id
      ) {
        return current;
      }

      return {
        ...current,
        departments: [matchedDepartment.id],
      };
    });
  }, [departments, searchParams]);

  const stats = useMemo(() => {
    const now = new Date();
    // KPI is labelled "New Hires (This Month)", so count hires since the 1st.
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    return {
      totalEmployees: employees.length,
      activeEmployees: employees.filter((employee) => employee.status === 'active').length,
      onLeave: employees.filter((employee) => employee.status === 'on-leave').length,
      newHires: employees.filter((employee) => new Date(employee.joinDate) >= startOfMonth && new Date(employee.joinDate) <= now).length,
    };
  }, [employees]);

  const selectedDepartmentNames = useMemo(() => new Set(
    departments
      .filter((department) => filters.departments.includes(department.id))
      .map((department) => normalizeDepartmentName(department.name)),
  ), [departments, filters.departments]);

  const filteredEmployees = useMemo(() => {
    let result = [...employees];

    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      result = result.filter(
        (employee) =>
          `${employee.firstName} ${employee.lastName}`.toLowerCase().includes(query)
          || employee.email.toLowerCase().includes(query)
          || employee.employeeId.toLowerCase().includes(query)
          || employee.position.toLowerCase().includes(query)
          || employee.departmentName.toLowerCase().includes(query),
      );
    }

    if (filters.departments.length > 0) {
      result = result.filter((employee) => (
        filters.departments.includes(employee.departmentId)
        || selectedDepartmentNames.has(normalizeDepartmentName(employee.departmentName))
      ));
    }

    if (filters.statuses.length > 0) {
      result = result.filter((employee) => filters.statuses.includes(employee.status));
    }

    if (filters.employmentTypes.length > 0) {
      result = result.filter((employee) => filters.employmentTypes.includes(employee.employmentType));
    }

    switch (sortBy) {
      case 'name-asc':
        result.sort((a, b) =>
          `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`),
        );
        break;
      case 'name-desc':
        result.sort((a, b) =>
          `${b.firstName} ${b.lastName}`.localeCompare(`${a.firstName} ${a.lastName}`),
        );
        break;
      case 'joinDate-desc':
        result.sort((a, b) => new Date(b.joinDate).getTime() - new Date(a.joinDate).getTime());
        break;
      case 'joinDate-asc':
        result.sort((a, b) => new Date(a.joinDate).getTime() - new Date(b.joinDate).getTime());
        break;
      case 'department':
      case 'department-asc':
        result.sort((a, b) => a.departmentName.localeCompare(b.departmentName));
        break;
      case 'department-desc':
        result.sort((a, b) => b.departmentName.localeCompare(a.departmentName));
        break;
      case 'status-asc':
        result.sort((a, b) => a.status.localeCompare(b.status));
        break;
      case 'status-desc':
        result.sort((a, b) => b.status.localeCompare(a.status));
        break;
      case 'type-asc':
        result.sort((a, b) => a.employmentType.localeCompare(b.employmentType));
        break;
      case 'type-desc':
        result.sort((a, b) => b.employmentType.localeCompare(a.employmentType));
        break;
      default:
        break;
    }

    return result;
  }, [employees, searchQuery, filters, sortBy, selectedDepartmentNames]);

  const tableSortField = sortBy === 'department' ? 'department' : sortBy.replace(/-(asc|desc)$/, '');
  const tableSortDirection: 'asc' | 'desc' = sortBy.endsWith('-desc') ? 'desc' : 'asc';
  const handleTableSort = (field: string) => {
    const nextDirection = tableSortField === field && tableSortDirection === 'asc' ? 'desc' : 'asc';
    setSortBy(`${field}-${nextDirection}`);
  };

  const handleSelectAll = (selected: boolean) => {
    setSelectedIds(selected ? filteredEmployees.map((employee) => employee.id) : []);
  };

  const handleSelectOne = (id: string, selected: boolean) => {
    setSelectedIds((current) => (
      selected ? [...current, id] : current.filter((currentId) => currentId !== id)
    ));
  };

  const handleViewEmployee = (employee: Employee) => {
    setSelectedEmployee(employee);
    setIsDetailPanelOpen(true);
  };

  const handleEmployeeUpdated = (employee: Employee) => {
    if (!canUpdateEmployees) {
      return;
    }

    setEmployees((current) => current.map((entry) => (entry.id === employee.id ? employee : entry)));
    setEditingEmployee(employee);
    setSelectedEmployee((current) => (current?.id === employee.id ? employee : current));
  };

  const handleEditEmployee = (employee: Employee) => {
    if (!canUpdateEmployees) {
      toast.error('You do not have permission to update employees.');
      return;
    }

    setEditingEmployee(employee);
    setIsAddDialogOpen(true);
  };

  const handleDeleteEmployee = (employee: Employee) => {
    if (!canDeleteEmployees) {
      toast.error('Only an authorized administrator can delete employees.');
      return;
    }

    setEmployeeToDelete(employee);
    setIsDeleteDialogOpen(true);
  };

  const confirmDeleteEmployee = async () => {
    if (!employeeToDelete || !canDeleteEmployees) {
      return;
    }

    try {
      await api.delete(`/employees/${employeeToDelete.id}`);
      toast.success(`${employeeToDelete.firstName} ${employeeToDelete.lastName} has been deactivated`);
      setEmployeeToDelete(null);
      setIsDeleteDialogOpen(false);
      if (selectedEmployee?.id === employeeToDelete.id) {
        setIsDetailPanelOpen(false);
        setSelectedEmployee(null);
      }
      await refreshData();
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to deactivate employee'));
    }
  };

  const handleBulkDelete = () => {
    if (!canDeleteEmployees) {
      toast.error('Only an authorized administrator can delete employees.');
      return;
    }

    setIsBulkDeleteDialogOpen(true);
  };

  const confirmBulkDelete = async () => {
    const idsToDelete = [...selectedIds];
    if (idsToDelete.length === 0 || !canDeleteEmployees) {
      return;
    }

    // allSettled, not all: one failure must not hide the deletes that already went through.
    const results = await Promise.allSettled(idsToDelete.map((id) => api.delete(`/employees/${id}`)));
    const deletedIds = idsToDelete.filter((_, index) => results[index].status === 'fulfilled');
    const failedIds = idsToDelete.filter((_, index) => results[index].status === 'rejected');
    const firstFailure = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');

    if (deletedIds.length) {
      toast.success(`${deletedIds.length} employee${deletedIds.length !== 1 ? 's' : ''} deactivated`);
    }
    if (failedIds.length) {
      toast.error(`${failedIds.length} employee${failedIds.length !== 1 ? 's' : ''} could not be deactivated: ${getErrorMessage(firstFailure?.reason, 'Failed to deactivate employees')}`);
    }

    // Keep only the failed rows selected so they can be retried.
    setSelectedIds(failedIds);
    setIsBulkDeleteDialogOpen(false);
    if (selectedEmployee && deletedIds.includes(selectedEmployee.id)) {
      setIsDetailPanelOpen(false);
      setSelectedEmployee(null);
    }
    await refreshData();
  };

  const handleAddEmployee = async (data: EmployeeFormPayload) => {
    const department = departments.find((item) => item.id === data.departmentId);
    const payload = buildEmployeePayload(data, department?.name);

    if (!editingEmployee) {
      if (!canInviteEmployees) {
        toast.error('Creating an employee invitation requires employee, user, and role assignment permissions.');
        return false;
      }

      try {
        const response = await api.post('/employees/create-portal-access', {
          email: normalizeEmailAddress(data.portalEmail || data.email),
          phone: payload.phone,
          firstName: payload.firstName,
          lastName: payload.lastName,
          position: payload.position || 'Team Member',
          department: payload.department,
          hireDate: payload.hireDate,
          salary: payload.salary,
          employmentStatus: payload.employmentStatus,
          employmentType: payload.employmentType,
          skills: payload.skills,
          address: payload.address,
          emergencyContact: payload.emergencyContact,
        });
        const inviteEmailSent = response.data?.inviteEmailSent ?? response.data?.data?.inviteEmailSent;
        if (inviteEmailSent === false) {
          toast.warning(`${data.firstName} ${data.lastName} was added, but the invitation email could not be delivered. Resend it from Users.`);
        } else {
          toast.success(`${data.firstName} ${data.lastName} added and invited to the CRM`);
        }
        await refreshData();
        return true;
      } catch (error) {
        toast.error(`Employee invitation failed: ${getErrorMessage(error, 'Unknown error')}`);
        return false;
      }
    }

    if (editingEmployee) {
      if (!canUpdateEmployees) {
        toast.error('You do not have permission to update employees.');
        return false;
      }

      try {
        const updatePayload: Record<string, unknown> = { ...payload };
        if (!canManageUserStatus) {
          delete updatePayload.employmentStatus;
          delete updatePayload.isActive;
        }
        // An unchanged legacy phone (saved before validation existed) is left as it is instead of blocking the save.
        if ((payload.phone || '') === (editingEmployee.phone || '').trim()) {
          delete updatePayload.phone;
        }

        await api.put(`/employees/${editingEmployee.id}`, updatePayload);
        toast.success(`${data.firstName} ${data.lastName}'s profile has been updated`);
        const refreshed = await refreshData();
        if (selectedEmployee?.id === editingEmployee.id) {
          const updatedEmployee = refreshed?.mappedEmployees.find((employee) => employee.id === editingEmployee.id) || null;
          setSelectedEmployee(updatedEmployee);
        }
        setEditingEmployee(undefined);
        return true;
      } catch (error) {
        toast.error(`Update failed: ${getErrorMessage(error, 'Unknown error')}`);
        return false;
      }
    }

    toast.error('Unable to create the employee.');
    return false;
  };

  const handleDialogClose = (open: boolean) => {
    setIsAddDialogOpen(open);
    if (!open) {
      setEditingEmployee(undefined);
    }
  };

  const handleExport = () => {
    const dataToExport = selectedIds.length > 0
      ? employees.filter((employee) => selectedIds.includes(employee.id))
      : filteredEmployees;

    const headers = ['ID', 'Name', 'Email', 'Phone', 'Position', 'Department', 'Status', 'Join Date'];
    const rows = dataToExport.map((employee) => [
      employee.employeeId,
      `${employee.firstName} ${employee.lastName}`,
      employee.email,
      employee.phone,
      employee.position,
      employee.departmentName,
      employee.status,
      new Date(employee.joinDate).toLocaleDateString(),
    ]);

    const csvContent = [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `employees-${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
    window.URL.revokeObjectURL(url);

    toast.success(`Exported ${dataToExport.length} employee${dataToExport.length !== 1 ? 's' : ''}`);
  };

  const handleImportClick = () => {
    if (!canInviteEmployees) {
      toast.error('Importing employees requires employee, user, and role assignment permissions.');
      return;
    }
    importInputRef.current?.click();
  };

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !canInviteEmployees) {
      return;
    }

    let rows: Record<string, string>[] = [];
    try {
      const text = await file.text();
      const parsed = Papa.parse<Record<string, string>>(text, {
        header: true,
        skipEmptyLines: 'greedy',
        transformHeader: normalizeImportHeader,
      });
      rows = parsed.data;
    } catch (error) {
      toast.error(getErrorMessage(error, 'Could not read the CSV file'));
      return;
    }

    const invites = rows
      .map((row) => {
        let firstName = (row.firstName || '').trim();
        let lastName = (row.lastName || '').trim();
        if ((!firstName || !lastName) && row.name) {
          const parts = row.name.trim().split(/\s+/);
          firstName = firstName || parts[0] || '';
          lastName = lastName || parts.slice(1).join(' ');
        }
        const departmentInput = (row.department || '').trim();
        const matchedDepartment = departments.find(
          (department) => normalizeDepartmentName(department.name) === normalizeDepartmentName(departmentInput),
        );
        const hireDateInput = (row.hireDate || '').trim();
        const hireDate = hireDateInput && !Number.isNaN(new Date(hireDateInput).getTime())
          ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(hireDateInput) ? `${hireDateInput}T00:00:00.000Z` : hireDateInput).toISOString()
          : null;
        const employmentTypeInput = (row.employmentType || '').trim().toLowerCase().replace(/\s+/g, '-');
        const statusInput = (row.employmentStatus || '').trim().toLowerCase().replace(/\s+/g, '-');
        const salary = row.salary ? Number(String(row.salary).replace(/[^0-9.]/g, '')) : null;

        return {
          email: normalizeEmailAddress(row.email || ''),
          firstName: normalizeWhitespace(firstName),
          lastName: normalizeWhitespace(lastName),
          phone: (row.phone || '').trim() || null,
          position: (row.position || '').trim() || 'Team Member',
          department: matchedDepartment?.name || departmentInput || null,
          hireDate,
          salary: salary !== null && Number.isFinite(salary) ? salary : null,
          employmentType: employmentTypeInput ? normalizeEmploymentType(employmentTypeInput) : undefined,
          employmentStatus: statusInput ? normalizeEmployeeStatus(statusInput) : undefined,
          skills: parseSkills(row.skills),
        };
      })
      .filter((invite) => invite.email || invite.firstName || invite.lastName);

    const validInvites = invites.filter((invite) => invite.email && invite.firstName && invite.lastName);
    const skipped = invites.length - validInvites.length;

    if (validInvites.length === 0) {
      toast.error('No importable rows found. The CSV needs First Name, Last Name and Email columns (or Name and Email).');
      return;
    }

    if (!await confirmDialog(
      `Invite ${validInvites.length} employee${validInvites.length !== 1 ? 's' : ''} to the CRM? Each will receive a set-password invitation email.`
      + (skipped ? ` ${skipped} row${skipped !== 1 ? 's' : ''} without a name or email will be skipped.` : ''),
    )) {
      return;
    }

    setIsImporting(true);
    const failures: string[] = [];
    let imported = 0;
    for (const invite of validInvites) {
      try {
        await api.post('/employees/create-portal-access', invite);
        imported += 1;
      } catch (error) {
        failures.push(`${invite.email}: ${getErrorMessage(error, 'failed')}`);
      }
    }
    setIsImporting(false);

    if (imported > 0) {
      toast.success(`Imported and invited ${imported} employee${imported !== 1 ? 's' : ''}`);
      await refreshData();
    }
    if (failures.length > 0) {
      toast.error(`${failures.length} row${failures.length !== 1 ? 's' : ''} failed to import`, {
        description: failures.slice(0, 3).join('\n') + (failures.length > 3 ? `\n…and ${failures.length - 3} more` : ''),
      });
    }
    if (skipped > 0) {
      toast.warning(`${skipped} row${skipped !== 1 ? 's were' : ' was'} skipped (missing name or email)`);
    }
  };

  const handleBulkEmail = () => {
    if (!canSendEmails) {
      toast.error('You do not have permission to send email.');
      return;
    }

    const selectedEmployees = employees.filter((employee) => selectedIds.includes(employee.id));
    const emails = selectedEmployees.map((employee) => employee.email).join(',');
    window.location.href = `mailto:${emails}`;
    toast.info(`Opening email client for ${selectedIds.length} recipients`);
  };

  const { handlers: pullHandlers, pullDistance, isRefreshing } = usePullToRefresh({
    enabled: isMobile && !isLoading,
    onRefresh: async () => {
      await refreshData(false);
    },
  });


  const hasActiveFilters = Boolean(searchQuery)
    || filters.departments.length > 0
    || filters.statuses.length > 0
    || filters.employmentTypes.length > 0;
  const hasPanelFilters = filters.departments.length > 0
    || filters.statuses.length > 0
    || filters.employmentTypes.length > 0;

  return (
    <TplPage rootClass="wtp-employees">
      <div className="wtp" {...pullHandlers}>
      <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} />
      <TplHead page="/employees" title="Employees" eyebrow="Team">
        {canInviteEmployees ? (
          <>
            <input
              ref={importInputRef}
              type="file"
              accept=".csv,text/csv"
              style={{ display: 'none' }}
              onChange={handleImportFile}
              aria-hidden="true"
              tabIndex={-1}
            />
            <button
              type="button"
              className="btn outline"
              onClick={handleImportClick}
              disabled={isImporting}
              title="Import a CSV with First Name, Last Name, Email (optional: Phone, Position, Department, Hire Date, Employment Type, Status, Salary, Skills)"
            >
              <Icon name="upload" size={16} /> {isImporting ? 'Importing…' : 'Import'}
            </button>
          </>
        ) : null}
        <button type="button" className="btn outline" onClick={handleExport}>
          <Icon name="download" size={16} /> Export
        </button>
        {canInviteEmployees ? (
          <button type="button" className="btn accent" onClick={() => setIsAddDialogOpen(true)}>
            <Icon name="plus" size={16} stroke={2.2} /> Add Employee
          </button>
        ) : null}
      </TplHead>

      <EmployeeStats
        totalEmployees={stats.totalEmployees}
        activeEmployees={stats.activeEmployees}
        onLeave={stats.onLeave}
        newHires={stats.newHires}
      />

      <EmployeeFilters
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        viewMode={effectiveViewMode}
        onViewModeChange={setViewMode}
        departments={departments}
        filters={filters}
        onFiltersChange={setFilters}
        sortBy={sortBy}
        onSortChange={setSortBy}
      />

      {selectedIds.length > 0 && (
        <div className="bulkbar" role="region" aria-label="Bulk actions">
          <Checkbox checked mixed={selectedIds.length < filteredEmployees.length} onChange={() => setSelectedIds([])} label="Clear Selection" />
          <span className="grow">
            {selectedIds.length} employee{selectedIds.length !== 1 ? 's' : ''} selected
          </span>
          <button type="button" className="btn sm ghost" onClick={() => setSelectedIds([])}>
            Clear Selection
          </button>
          {canSendEmails ? (
            <button type="button" className="btn sm outline" onClick={handleBulkEmail}>
              <Icon name="mail" size={15} /> Send Email
            </button>
          ) : null}
          <button type="button" className="btn sm outline" onClick={handleExport}>
            <Icon name="download" size={15} /> Export
          </button>
          {canDeleteEmployees ? (
            <button type="button" className="btn sm danger" onClick={handleBulkDelete}>
              <Icon name="archive" size={15} /> Deactivate
            </button>
          ) : null}
        </div>
      )}

      {isLoading ? <Card className="wtp-card-sm" d={300}><TplLoading label="Loading employees…" /></Card> : null}

      {!isLoading && filteredEmployees.length > 0 ? (
        effectiveViewMode === 'grid' ? (
          <div className="co-grid">
            {filteredEmployees.map((employee, index) => (
              isMobile && canDeleteEmployees ? (
                <SwipeActionCard
                  key={employee.id}
                  onView={() => handleViewEmployee(employee)}
                  onDelete={() => handleDeleteEmployee(employee)}
                  onLongPress={() => handleSelectOne(employee.id, !selectedIds.includes(employee.id))}
                  className={selectedIds.includes(employee.id) ? 'rounded-2xl ring-2 ring-primary/30' : undefined}
                  primaryLabel="View"
                  secondaryLabel="Deactivate"
                >
                  <EmployeeCard
                    employee={employee}
                    onView={handleViewEmployee}
                    onEdit={canUpdateEmployees ? handleEditEmployee : undefined}
                    onDelete={canDeleteEmployees ? handleDeleteEmployee : undefined}
                    index={index}
                  />
                </SwipeActionCard>
              ) : (
                <EmployeeCard
                  key={employee.id}
                  employee={employee}
                  onView={handleViewEmployee}
                  onEdit={canUpdateEmployees ? handleEditEmployee : undefined}
                  onDelete={canDeleteEmployees ? handleDeleteEmployee : undefined}
                  index={index}
                />
              )
            ))}
          </div>
        ) : (
          <EmployeeTable
            employees={filteredEmployees}
            selectedIds={selectedIds}
            onSelectAll={handleSelectAll}
            onSelectOne={handleSelectOne}
            onView={handleViewEmployee}
            onEdit={canUpdateEmployees ? handleEditEmployee : undefined}
            onDelete={canDeleteEmployees ? handleDeleteEmployee : undefined}
            onSort={handleTableSort}
            sortField={tableSortField}
            sortDirection={tableSortDirection}
          />
        )
      ) : !isLoading && loadFailed && employees.length === 0 ? (
        <Card className="wtp-card-sm" d={300}>
          <TplEmpty
            icon="users"
            title="Employees could not be loaded"
            body={loadErrorText || "Please try again."}
            action={(
              <button
                type="button"
                className="btn outline"
                onClick={async () => {
                  setIsLoading(true);
                  await refreshData();
                  setIsLoading(false);
                }}
              >
                <Icon name="refresh" size={16} /> Try again
              </button>
            )}
          />
        </Card>
      ) : !isLoading ? (
        <Card className="wtp-card-sm" d={300}>
          <TplEmpty
            icon="users"
            title="No employees found"
            body={hasActiveFilters
              ? 'No employees match your current filters. Try adjusting your search criteria.'
              : 'Get started by adding your first team member to the organization.'}
            action={hasActiveFilters ? (
              <button
                type="button"
                className="btn outline"
                onClick={() => {
                  setSearchQuery('');
                  setFilters({ departments: [], statuses: [], employmentTypes: [] });
                }}
              >
                <Icon name="filter" size={16} /> Clear All Filters
              </button>
            ) : canInviteEmployees ? (
              <button type="button" className="btn accent" onClick={() => setIsAddDialogOpen(true)}>
                <Icon name="userPlus" size={16} /> Add Your First Employee
              </button>
            ) : undefined}
          />
        </Card>
      ) : null}

      {!isLoading && filteredEmployees.length > 0 && (
        <div className="wtp-row" style={{ justifyContent: 'space-between' }}>
          <span className="wtp-muted">
            Showing {filteredEmployees.length} of {employees.length} employees
          </span>
          {hasPanelFilters ? (
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => setFilters({ departments: [], statuses: [], employmentTypes: [] })}
            >
              Clear filters
            </button>
          ) : null}
        </div>
      )}

      {isMobile && canInviteEmployees && (
        <button
          type="button"
          onClick={() => setIsAddDialogOpen(true)}
          className="wtp-fab"
          aria-label="Add Employee"
        >
          <Icon name="plus" size={20} stroke={2.2} />
        </button>
      )}
      </div>

      <AddEmployeeDialog
        open={isAddDialogOpen}
        onOpenChange={handleDialogClose}
        departments={departments}
        onSubmit={handleAddEmployee}
        editingEmployee={editingEmployee}
        onEmployeeUpdated={handleEmployeeUpdated}
        canManageStatus={canManageUserStatus}
        canUpdateEmployee={canUpdateEmployees}
      />

      <EmployeeDetailPanel
        employee={selectedEmployee}
        isOpen={isDetailPanelOpen}
        onClose={() => {
          setIsDetailPanelOpen(false);
          setSelectedEmployee(null);
        }}
        onEdit={canUpdateEmployees ? handleEditEmployee : undefined}
        onDelete={canDeleteEmployees ? handleDeleteEmployee : undefined}
        canUploadDocuments={canUpdateEmployees}
        canSendEmail={canSendEmails}
        canScheduleMeeting={canCreateCalendarEvents}
        onRefresh={async () => {
          const refreshed = await refreshData();
          if (selectedEmployee) {
            const updatedEmployee = refreshed?.mappedEmployees.find((employee) => employee.id === selectedEmployee.id) || null;
            setSelectedEmployee(updatedEmployee);
          }
        }}
      />

      <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Deactivate this employee?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-semibold text-foreground">
                {employeeToDelete?.firstName} {employeeToDelete?.lastName}
              </span>{' '}
              will be deactivated and marked Inactive. Nothing is deleted: their profile and history stay in
              the employee list.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDeleteEmployee}
              className="bg-destructive hover:bg-destructive"
            >
              Deactivate Employee
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={isBulkDeleteDialogOpen} onOpenChange={setIsBulkDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Deactivate {selectedIds.length} employee{selectedIds.length !== 1 ? 's' : ''}?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-semibold text-foreground">
                {selectedIds.length} employee{selectedIds.length !== 1 ? 's' : ''}
              </span>{' '}
              will be deactivated and marked Inactive. Nothing is deleted: their profiles and history stay in
              the employee list.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmBulkDelete}
              className="bg-destructive hover:bg-destructive"
            >
              Deactivate {selectedIds.length} Employee{selectedIds.length !== 1 ? 's' : ''}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </TplPage>
  );
};

export default AllEmployeesPage;
