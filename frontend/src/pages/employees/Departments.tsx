import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, SearchInput, Segmented, Select as TplSelect } from '@/components/planora/tpl/ui';
import { Icon, TplEmpty, TplHead, TplLoading, TplPage } from '@/pages/workspace-tpl/parts';
import { toast } from 'sonner';
import { useForwardEmployeeCreate } from './useForwardEmployeeCreate';
import { useIsMobile } from '@/hooks/useIsMobile';
import {
  DepartmentStats,
  DepartmentCard,
  DepartmentList,
  AddDepartmentDialog,
  Department,
  Employee,
} from '@/components/employees';
import {
  PullToRefreshIndicator,
  SwipeActionCard,
  usePullToRefresh,
} from '@/features/clients/components/responsive-helpers';
import { useHasPermission } from '@/hooks/usePermissionAccess';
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
  getDepartments as fetchDepartments,
  getEmployees,
  createDepartment as createDepartmentRequest,
  updateDepartment as updateDepartmentRequest,
  deleteDepartment as deleteDepartmentRequest,
} from '@/features/users';
import { loadFailureMessage } from '@/lib/load-error';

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
  department?: string;
  isActive?: boolean;
  hireDate?: string;
  createdAt?: string;
  salary?: number;
  user?: {
    firstName?: string;
    lastName?: string;
    email?: string;
    avatar?: string | null;
  };
};

type DepartmentFormPayload = {
  name: string;
  code: string;
  description: string;
  headId?: string;
  budget: string;
  color: string;
};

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

const mapEmployeeData = (data: ApiEmployee[]): Employee[] =>
  data.map((employee) => ({
    id: employee.id,
    employeeId: employee.employeeNumber || employee.employeeId || `EMP${String(employee.id || '').slice(0, 4)}`,
    firstName: employee.user?.firstName || '',
    lastName: employee.user?.lastName || '',
    email: employee.user?.email || '',
    phone: employee.phone || '',
    avatar: employee.user?.avatar || undefined,
    position: employee.position || employee.jobTitle || '',
    departmentId: employee.departmentId || '',
    departmentName: employee.department || '',
    status: employee.isActive === false ? 'inactive' : 'active',
    employmentType: 'full-time',
    joinDate: new Date(employee.hireDate || employee.createdAt || Date.now()),
    salary: Number(employee.salary || 0),
    skills: [],
    address: { street: '', city: '', state: '', zipCode: '', country: '' },
    emergencyContact: { name: '', relationship: '', phone: '' },
    documents: [],
    performance: { rating: 0, lastReviewDate: new Date(), nextReviewDate: new Date() },
  }));

const DepartmentsPage: React.FC = () => {
  useForwardEmployeeCreate();
  const navigate = useNavigate();
  const { isMobile } = useIsMobile();
  const canViewEmployees = useHasPermission('employees.view');
  const canCreateDepartments = useHasPermission('employees.create');
  const canUpdateDepartments = useHasPermission('employees.update');
  const canDeleteDepartments = useHasPermission('employees.delete');
  const [departments, setDepartments] = useState<Department[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list' | 'table'>('grid');
  const [sortBy, setSortBy] = useState('name');
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [editingDepartment, setEditingDepartment] = useState<Department | undefined>();
  const [departmentToDelete, setDepartmentToDelete] = useState<Department | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  // UX-058: say whether the connection or the server failed, not always "check your connection".
  const [loadErrorText, setLoadErrorText] = useState('');
  const effectiveViewMode = isMobile ? 'grid' : viewMode;

  const refreshData = useCallback(async (showErrorToast = true) => {
    if (!canViewEmployees) {
      return;
    }

    try {
      const [departmentData, employeeData] = await Promise.all([
        fetchDepartments(),
        getEmployees(),
      ]);
      setDepartments(mapDepartmentData(departmentData as ApiDepartment[]));
      setEmployees(mapEmployeeData(employeeData as ApiEmployee[]));
      setLoadFailed(false);
    } catch (error) {
      console.error('Failed to fetch departments data:', error);
      setLoadFailed(true);
      setLoadErrorText(loadFailureMessage(error, 'departments'));
      if (showErrorToast) {
        toast.error('Failed to load departments');
      }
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

  const stats = useMemo(() => ({
    totalDepartments: departments.length,
    totalEmployees: departments.reduce((sum, department) => sum + department.employeeCount, 0),
    totalBudget: departments.reduce((sum, department) => sum + department.budget, 0),
    activeManagers: departments.filter((department) => department.headId).length,
  }), [departments]);

  const filteredDepartments = useMemo(() => {
    let result = [...departments];

    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      result = result.filter(
        (department) =>
          department.name.toLowerCase().includes(query)
          || department.code.toLowerCase().includes(query)
          || department.description.toLowerCase().includes(query),
      );
    }

    switch (sortBy) {
      case 'name':
        result.sort((a, b) => a.name.localeCompare(b.name));
        break;
      case 'employees':
        result.sort((a, b) => b.employeeCount - a.employeeCount);
        break;
      case 'budget':
        result.sort((a, b) => b.budget - a.budget);
        break;
      case 'created':
        result.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        break;
      default:
        break;
    }

    return result;
  }, [departments, searchQuery, sortBy]);

  const handleEditDepartment = (department: Department) => {
    if (!canUpdateDepartments) {
      toast.error('You do not have permission to update departments.');
      return;
    }

    setEditingDepartment(department);
    setIsAddDialogOpen(true);
  };

  const handleDeleteDepartment = (department: Department) => {
    if (!canDeleteDepartments) {
      toast.error('You do not have permission to delete departments.');
      return;
    }

    if (department.employeeCount > 0) {
      toast.error(`Cannot delete ${department.name}. It has ${department.employeeCount} employees.`);
      return;
    }

    setDepartmentToDelete(department);
  };

  const confirmDeleteDepartment = async () => {
    const department = departmentToDelete;
    if (!department || !canDeleteDepartments || isDeleting) {
      return;
    }

    setIsDeleting(true);
    try {
      await deleteDepartmentRequest(department.id);
      setDepartments((current) => current.filter((item) => item.id !== department.id));
      toast.success(`${department.name} department has been deleted`);
      setDepartmentToDelete(null);
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to delete department'));
    } finally {
      setIsDeleting(false);
    }
  };

  const handleViewEmployees = (department: Department) => {
    navigate(`/employees?department=${encodeURIComponent(department.name)}`);
  };

  const { handlers: pullHandlers, pullDistance, isRefreshing } = usePullToRefresh({
    enabled: isMobile && !isLoading,
    onRefresh: async () => {
      await refreshData(false);
    },
  });

  const handleAddDepartment = async (data: DepartmentFormPayload) => {
    if (editingDepartment ? !canUpdateDepartments : !canCreateDepartments) {
      toast.error(`You do not have permission to ${editingDepartment ? 'update' : 'create'} departments.`);
      throw new Error('Department mutation is not permitted.');
    }

    const payload = {
      ...data,
      budget: Number(data.budget),
      headId: data.headId || null,
    };

    try {
      if (editingDepartment) {
        await updateDepartmentRequest(editingDepartment.id, payload);
        toast.success(`${payload.name} department has been updated`);
      } else {
        await createDepartmentRequest(payload);
        toast.success(`${payload.name} department has been created`);
      }

      setEditingDepartment(undefined);
      await refreshData();
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to save department'));
      throw error;
    }
  };

  const handleDialogClose = (open: boolean) => {
    setIsAddDialogOpen(open);
    if (!open) {
      setEditingDepartment(undefined);
    }
  };

  const handleExport = () => {
    const headers = ['Code', 'Department', 'Description', 'Employees', 'Budget', 'Head', 'Status'];
    const rows = filteredDepartments.map((department) => [
      department.code,
      department.name,
      department.description,
      String(department.employeeCount),
      String(department.budget),
      department.headName || '',
      department.isActive ? 'Active' : 'Inactive',
    ]);

    const csvContent = [headers, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `departments-${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
    window.URL.revokeObjectURL(url);

    toast.success(`Exported ${filteredDepartments.length} department${filteredDepartments.length === 1 ? '' : 's'}`);
  };

  return (
    <TplPage rootClass="wtp-departments">
      <div {...pullHandlers} className="wtp">
        <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} />
        <TplHead title="Departments" sub="Manage organizational structure and departments" eyebrow="Team">
          <button type="button" className="btn outline" onClick={handleExport}>
            <Icon name="download" size={17} /> Export
          </button>
          {canCreateDepartments ? (
            <button type="button" className="btn accent" onClick={() => setIsAddDialogOpen(true)}>
              <Icon name="plus" size={17} /> Add Department
            </button>
          ) : null}
        </TplHead>

        <DepartmentStats
          totalDepartments={stats.totalDepartments}
          totalEmployees={stats.totalEmployees}
          totalBudget={stats.totalBudget}
          activeManagers={stats.activeManagers}
        />

        <div className="toolbar rv" style={{ '--i': 0 }}>
          <SearchInput value={searchQuery} onChange={setSearchQuery} placeholder="Search departments..." />
          <span className="grow" />
          <TplSelect
            value={sortBy}
            onChange={setSortBy}
            icon="sort"
            label="Sort by"
            align="end"
            options={[
              { value: 'name', label: 'Name' },
              { value: 'employees', label: 'Most Employees' },
              { value: 'budget', label: 'Highest Budget' },
              { value: 'created', label: 'Recently Created' },
            ]}
          />
          <Segmented
            className="wtp-view-seg"
            iconOnly
            size="sm"
            label="View"
            value={viewMode}
            onChange={(value: string) => setViewMode(value as typeof viewMode)}
            items={[
              { value: 'grid', label: 'Grid', icon: 'grid' },
              { value: 'list', label: 'List', icon: 'list' },
            ]}
          />
        </div>

        {isLoading ? (
          <Card d={300}>
            <TplLoading label="Loading departments…" />
          </Card>
        ) : null}

        {!isLoading && effectiveViewMode === 'grid' ? (
          <div className="co-grid">
            {filteredDepartments.map((department, index) => (
              isMobile && canDeleteDepartments ? (
                <SwipeActionCard
                  key={department.id}
                  onView={() => handleViewEmployees(department)}
                  onDelete={() => handleDeleteDepartment(department)}
                  primaryLabel="View Team"
                  secondaryLabel="Delete"
                >
                  <DepartmentCard
                    department={department}
                    totalEmployees={stats.totalEmployees}
                    onEdit={canUpdateDepartments ? handleEditDepartment : undefined}
                    onDelete={canDeleteDepartments ? handleDeleteDepartment : undefined}
                    onViewEmployees={handleViewEmployees}
                    index={index}
                  />
                </SwipeActionCard>
              ) : (
                <DepartmentCard
                  key={department.id}
                  department={department}
                  totalEmployees={stats.totalEmployees}
                  onEdit={canUpdateDepartments ? handleEditDepartment : undefined}
                  onDelete={canDeleteDepartments ? handleDeleteDepartment : undefined}
                  onViewEmployees={handleViewEmployees}
                  index={index}
                />
              )
            ))}
          </div>
        ) : !isLoading && filteredDepartments.length > 0 ? (
          <DepartmentList
            departments={filteredDepartments}
            totalEmployees={stats.totalEmployees}
            onEdit={canUpdateDepartments ? handleEditDepartment : undefined}
            onDelete={canDeleteDepartments ? handleDeleteDepartment : undefined}
            onViewEmployees={handleViewEmployees}
            viewMode={effectiveViewMode === 'list' ? 'list' : 'table'}
          />
        ) : null}

        {!isLoading && filteredDepartments.length === 0 && loadFailed && departments.length === 0 && (
          <Card d={300}>
            <TplEmpty
              icon="building"
              title="Departments could not be loaded"
              body={loadErrorText || "Please try again."}
              action={(
                <button
                  type="button"
                  className="btn outline sm"
                  onClick={async () => {
                    setIsLoading(true);
                    await refreshData();
                    setIsLoading(false);
                  }}
                >
                  <Icon name="refresh" size={15} /> Try again
                </button>
              )}
            />
          </Card>
        )}

        {!isLoading && filteredDepartments.length === 0 && !(loadFailed && departments.length === 0) && (
          <Card d={300}>
            <TplEmpty
              icon="building"
              title="No departments found"
              body={searchQuery ? 'Try adjusting your search' : 'Create your first department to get started'}
              action={!searchQuery && canCreateDepartments ? (
                <button type="button" className="btn accent sm" onClick={() => setIsAddDialogOpen(true)}>
                  <Icon name="plus" size={15} /> Add Department
                </button>
              ) : null}
            />
          </Card>
        )}
      </div>

      <AddDepartmentDialog
        open={isAddDialogOpen}
        onOpenChange={handleDialogClose}
        employees={employees}
        onSubmit={handleAddDepartment}
        editingDepartment={editingDepartment}
      />

      <AlertDialog
        open={Boolean(departmentToDelete)}
        onOpenChange={(open) => {
          if (!open && !isDeleting) setDepartmentToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete department?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete the{' '}
              <span className="font-semibold text-foreground">{departmentToDelete?.name}</span>{' '}
              department. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                void confirmDeleteDepartment();
              }}
              disabled={isDeleting}
              className="bg-destructive hover:bg-destructive"
            >
              {isDeleting ? 'Deleting…' : 'Delete Department'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {isMobile && canCreateDepartments && (
        <button
          type="button"
          onClick={() => setIsAddDialogOpen(true)}
          className="btn accent mobile-create-fab wtp-fab"
          aria-label="Add Department"
        >
          <Icon name="plus" size={20} />
        </button>
      )}
    </TplPage>
  );
};

export default DepartmentsPage;
