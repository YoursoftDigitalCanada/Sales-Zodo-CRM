import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Plus,
  Download,
  Upload,
  Trash2,
  Users,
  Mail,
  UserPlus,
  Filter,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { CrmPageHeaderMeta } from '@/components/crm/CrmPageHeader';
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
import { usePageCreateEvent } from '@/hooks/usePageCreateEvent';
import api from '@/lib/axios';
import { API_ORIGIN } from '@/services/api/config';
import {
  normalizeCanadianPostalCode,
  normalizeEmailAddress,
  normalizeWhitespace,
} from '@contracts/contact';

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
  phone: data.phone.trim(),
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
  const [searchParams] = useSearchParams();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [isLoading, setIsLoading] = useState(true);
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
      return { mappedDepartments, mappedEmployees };
    } catch (error) {
      console.error('Failed to fetch employees:', error);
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
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    return {
      totalEmployees: employees.length,
      activeEmployees: employees.filter((employee) => employee.status === 'active').length,
      onLeave: employees.filter((employee) => employee.status === 'on-leave').length,
      newHires: employees.filter((employee) => new Date(employee.joinDate) >= thirtyDaysAgo).length,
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
        result.sort((a, b) => a.departmentName.localeCompare(b.departmentName));
        break;
      default:
        break;
    }

    return result;
  }, [employees, searchQuery, filters, sortBy, selectedDepartmentNames]);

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
      toast.success(`${employeeToDelete.firstName} ${employeeToDelete.lastName} has been removed`);
      setEmployeeToDelete(null);
      setIsDeleteDialogOpen(false);
      if (selectedEmployee?.id === employeeToDelete.id) {
        setIsDetailPanelOpen(false);
        setSelectedEmployee(null);
      }
      await refreshData();
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to delete employee'));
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

    try {
      await Promise.all(idsToDelete.map((id) => api.delete(`/employees/${id}`)));
      toast.success(`${idsToDelete.length} employee${idsToDelete.length !== 1 ? 's' : ''} have been removed`);
      setSelectedIds([]);
      setIsBulkDeleteDialogOpen(false);
      if (selectedEmployee && idsToDelete.includes(selectedEmployee.id)) {
        setIsDetailPanelOpen(false);
        setSelectedEmployee(null);
      }
      await refreshData();
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to delete employees'));
    }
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

  // Top header "Add Employee" dispatches this event; the in-page buttons stay
  // as the mobile-only fallback (command bar is hidden below md).
  usePageCreateEvent('zodo:employees-create', () => {
    if (canInviteEmployees) setIsAddDialogOpen(true);
  });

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

    const csvContent = [headers, ...rows].map((row) => row.join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `employees-${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
    window.URL.revokeObjectURL(url);

    toast.success(`Exported ${dataToExport.length} employee${dataToExport.length !== 1 ? 's' : ''}`);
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

  return (
    <div className="page-shell" {...pullHandlers}>
      <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} />
      <div className="crm-page-header sticky top-0 z-20">
        <div className="crm-toolbar-row">
        <CrmPageHeaderMeta page="/employees" />
        <div className="crm-toolbar-actions hidden sm:flex">
          {canInviteEmployees ? (
            <Button variant="outline" className="crm-toolbar-button crm-toolbar-button-secondary gap-2">
              <Upload className="w-4 h-4" />
              Import
            </Button>
          ) : null}
          <Button variant="outline" className="crm-toolbar-button crm-toolbar-button-secondary gap-2" onClick={handleExport}>
            <Download className="w-4 h-4" />
            Export
          </Button>
          {canInviteEmployees ? (
            <Button
              onClick={() => setIsAddDialogOpen(true)}
              className="crm-toolbar-button crm-toolbar-button-primary gap-2 md:hidden"
            >
              <Plus className="w-4 h-4" />
              Add Employee
            </Button>
          ) : null}
        </div>
        </div>
      </div>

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
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          className="rounded-md border border-primary/20 bg-primary/10 p-4"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-10 h-10 rounded-md bg-primary/20">
              <Users className="w-5 h-5 text-primary" />
            </div>
            <div>
              <p className="font-medium text-foreground">
                {selectedIds.length} employee{selectedIds.length !== 1 ? 's' : ''} selected
              </p>
              <p className="text-sm text-muted-foreground">
                Select actions to perform on selected employees
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setSelectedIds([])}>
              Clear Selection
            </Button>
            {canSendEmails ? (
              <Button variant="outline" size="sm" className="gap-1" onClick={handleBulkEmail}>
                <Mail className="w-4 h-4" />
                Send Email
              </Button>
            ) : null}
            <Button variant="outline" size="sm" className="gap-1" onClick={handleExport}>
              <Download className="w-4 h-4" />
              Export
            </Button>
            {canDeleteEmployees ? (
              <Button variant="destructive" size="sm" className="gap-1" onClick={handleBulkDelete}>
                <Trash2 className="w-4 h-4" />
                Delete
              </Button>
            ) : null}
          </div>
          </div>
        </motion.div>
      )}

      {!isLoading && filteredEmployees.length > 0 ? (
        effectiveViewMode === 'grid' ? (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 sm:gap-6">
            {filteredEmployees.map((employee, index) => (
              isMobile && canDeleteEmployees ? (
                <SwipeActionCard
                  key={employee.id}
                  onView={() => handleViewEmployee(employee)}
                  onDelete={() => handleDeleteEmployee(employee)}
                  onLongPress={() => handleSelectOne(employee.id, !selectedIds.includes(employee.id))}
                  className={selectedIds.includes(employee.id) ? 'rounded-2xl ring-2 ring-primary/30' : undefined}
                  primaryLabel="View"
                  secondaryLabel="Delete"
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
          />
        )
      ) : !isLoading ? (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center py-16 bg-card rounded-card border border-border"
        >
          <div className="w-20 h-20 bg-subtle rounded-md flex items-center justify-center mx-auto mb-4">
            <Users className="w-10 h-10 text-muted-foreground" />
          </div>
          <h3 className="text-xl font-semibold text-foreground mb-2">
            No employees found
          </h3>
          <p className="text-muted-foreground mb-6 max-w-md mx-auto">
            {searchQuery
            || filters.departments.length > 0
            || filters.statuses.length > 0
            || filters.employmentTypes.length > 0
              ? 'No employees match your current filters. Try adjusting your search criteria.'
              : 'Get started by adding your first team member to the organization.'}
          </p>
          {!searchQuery
          && filters.departments.length === 0
          && filters.statuses.length === 0
          && filters.employmentTypes.length === 0
          && canInviteEmployees && (
            <Button
              onClick={() => setIsAddDialogOpen(true)}
              className="gap-2 bg-primary hover:bg-brand-active text-primary-foreground md:hidden"
            >
              <UserPlus className="w-4 h-4" />
              Add Your First Employee
            </Button>
          )}
          {(searchQuery
            || filters.departments.length > 0
            || filters.statuses.length > 0
            || filters.employmentTypes.length > 0) && (
            <Button
              variant="outline"
              onClick={() => {
                setSearchQuery('');
                setFilters({ departments: [], statuses: [], employmentTypes: [] });
              }}
              className="gap-2"
            >
              <Filter className="w-4 h-4" />
              Clear All Filters
            </Button>
          )}
        </motion.div>
      ) : null}

      {!isLoading && filteredEmployees.length > 0 && (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <p>
            Showing {filteredEmployees.length} of {employees.length} employees
          </p>
          {filters.departments.length > 0
          || filters.statuses.length > 0
          || filters.employmentTypes.length > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setFilters({ departments: [], statuses: [], employmentTypes: [] })}
            >
              Clear filters
            </Button>
          ) : null}
        </div>
      )}

      {isMobile && canInviteEmployees && (
        <Button
          onClick={() => setIsAddDialogOpen(true)}
          size="icon"
          className="mobile-create-fab fixed bottom-24 right-4 z-30 h-14 w-14 rounded-full bg-primary text-primary-foreground shadow-lg hover:bg-brand-active sm:hidden"
          aria-label="Add Employee"
        >
          <Plus className="h-5 w-5" />
        </Button>
      )}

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
            <AlertDialogTitle>Are you sure?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete{' '}
              <span className="font-semibold text-foreground">
                {employeeToDelete?.firstName} {employeeToDelete?.lastName}
              </span>
              's profile and all associated data. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDeleteEmployee}
              className="bg-destructive hover:bg-destructive"
            >
              Delete Employee
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={isBulkDeleteDialogOpen} onOpenChange={setIsBulkDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {selectedIds.length} employees?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete{' '}
              <span className="font-semibold text-foreground">
                {selectedIds.length} employee{selectedIds.length !== 1 ? 's' : ''}
              </span>{' '}
              and all their associated data. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmBulkDelete}
              className="bg-destructive hover:bg-destructive"
            >
              Delete {selectedIds.length} Employee{selectedIds.length !== 1 ? 's' : ''}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default AllEmployeesPage;
