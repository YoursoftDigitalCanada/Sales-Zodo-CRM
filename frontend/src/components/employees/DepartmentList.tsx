import React from 'react';
import { Avatar, Card, Chip, Menu, Progress } from '@/components/planora/tpl/ui';
import { hueFrom } from '@/components/planora/utils';
import { Department } from './types';
import { formatCurrency } from './utils';

// Department list in the Planora template's table card (the Contacts page
// `.table` inside a flush card). Both the old "list" and "table" modes use it.

interface DepartmentListProps {
  departments: Department[];
  totalEmployees: number;
  onEdit?: (department: Department) => void;
  onDelete?: (department: Department) => void;
  onViewEmployees?: (department: Department) => void;
  viewMode?: 'table' | 'list';
}

export const DepartmentList: React.FC<DepartmentListProps> = ({
  departments,
  totalEmployees,
  onEdit,
  onDelete,
  onViewEmployees,
}) => {
  if (!departments.length) return null;
  return (
    <Card className="wtp-table-card" d={420}>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Department</th>
              <th className="hide-sm">Head</th>
              <th className="num">Employees</th>
              <th className="num hide-sm">Budget</th>
              <th className="hide-md">Distribution</th>
              <th>Status</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {departments.map((department, i) => {
              const share = totalEmployees > 0 ? Math.round((department.employeeCount / totalEmployees) * 100) : 0;
              const color = department.color || 'var(--accent)';
              const items: any[] = [{ label: 'View Employees', icon: 'eye', run: () => onViewEmployees?.(department) }];
              if (onEdit) items.push({ label: 'Edit Department', icon: 'pencil', run: () => onEdit(department) });
              if (onDelete) items.push('divider', { label: 'Delete', icon: 'trash', tone: 'danger', run: () => onDelete(department) });
              return (
                <tr key={department.id} className="click" style={{ '--i': i }} onClick={() => onViewEmployees?.(department)}>
                  <td className="td-person">
                    <div className="person">
                      <span className="logo" style={{ width: 38, height: 38, '--lc': color, fontSize: 13 }}>
                        {department.code}
                      </span>
                      <div>
                        <strong>{department.name}</strong>
                        <small>{department.description || '—'}</small>
                      </div>
                    </div>
                  </td>
                  <td className="hide-sm">
                    {department.headId ? (
                      <span className="co-owner">
                        <Avatar name={department.headName || 'Head'} hue={hueFrom(department.headName || department.name)} size={28} />
                        {department.headName}
                      </span>
                    ) : (
                      <span className="wtp-muted">Not assigned</span>
                    )}
                  </td>
                  <td className="num">{department.employeeCount}</td>
                  <td className="num hide-sm">{formatCurrency(department.budget)}</td>
                  <td className="hide-md">
                    <div className="wtp-row" style={{ flexWrap: 'nowrap' }}>
                      <Progress value={share} color={color} thin />
                      <span className="wtp-muted">{share}%</span>
                    </div>
                  </td>
                  <td>
                    <Chip tone={department.isActive ? 'green' : 'muted'} dot>
                      {department.isActive ? 'Active' : 'Inactive'}
                    </Chip>
                  </td>
                  <td className="td-menu" onClick={(event) => event.stopPropagation()}>
                    <Menu items={items} label={`${department.name} actions`} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
};
