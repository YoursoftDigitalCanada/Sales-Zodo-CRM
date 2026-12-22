import React from 'react';
import { format } from 'date-fns';
import { Card, Checkbox, Chip, Menu } from '@/components/planora/tpl/ui';
import { cx } from '@/components/planora/tpl/format';
import { Icon } from '@/pages/workspace-tpl/parts';
import { Employee } from './types';
import { getEmployeeStatusConfig, getEmploymentTypeConfig } from './utils';
import { EMPLOYEE_STATUS_TONE } from './tpl-tones';
import { TplPhotoAvatar } from './TplPhotoAvatar';

// Employee list in the Planora template's Contacts table (`.table` inside a
// flush card, `th-check` selection, `th-sort` headers, person cell, menu).

interface EmployeeTableProps {
  employees: Employee[];
  selectedIds: string[];
  onSelectAll: (selected: boolean) => void;
  onSelectOne: (id: string, selected: boolean) => void;
  onView?: (employee: Employee) => void;
  onEdit?: (employee: Employee) => void;
  onDelete?: (employee: Employee) => void;
  onSort?: (field: string) => void;
  sortField?: string;
  sortDirection?: 'asc' | 'desc';
}

export const EmployeeTable: React.FC<EmployeeTableProps> = ({
  employees,
  selectedIds,
  onSelectAll,
  onSelectOne,
  onView,
  onEdit,
  onDelete,
  onSort,
  sortField,
  sortDirection,
}) => {
  const allSelected = employees.length > 0 && selectedIds.length === employees.length;
  const someSelected = selectedIds.length > 0 && selectedIds.length < employees.length;

  const SortTh = ({ field, children, className }: { field: string; children: React.ReactNode; className?: string }) => {
    const on = sortField === field;
    return (
      <th className={className} aria-sort={on ? (sortDirection === 'asc' ? 'ascending' : 'descending') : undefined}>
        <button type="button" className={cx('th-sort', on && 'on')} onClick={() => onSort?.(field)}>
          {children}
          <Icon name={on && sortDirection === 'asc' ? 'chevUp' : 'chevDown'} size={13} stroke={2.2} />
        </button>
      </th>
    );
  };

  return (
    <Card className="wtp-table-card" d={300}>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th className="th-check">
                <Checkbox checked={allSelected} mixed={someSelected} onChange={onSelectAll} label="Select all employees" />
              </th>
              <SortTh field="name">Employee</SortTh>
              <SortTh field="department" className="hide-sm">Department</SortTh>
              <SortTh field="status">Status</SortTh>
              <SortTh field="type" className="hide-md">Type</SortTh>
              <SortTh field="joinDate" className="hide-md">Join Date</SortTh>
              <th className="hide-sm">Contact</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {employees.map((employee, i) => {
              const statusConfig = getEmployeeStatusConfig(employee.status);
              const employmentConfig = getEmploymentTypeConfig(employee.employmentType);
              const isSelected = selectedIds.includes(employee.id);
              const name = `${employee.firstName} ${employee.lastName}`.trim();
              const items: any[] = [{ label: 'View Profile', icon: 'eye', run: () => onView?.(employee) }];
              if (onEdit) items.push({ label: 'Edit', icon: 'pencil', run: () => onEdit(employee) });
              if (onDelete) items.push('divider', { label: 'Deactivate', icon: 'archive', tone: 'danger', run: () => onDelete(employee) });
              return (
                <tr key={employee.id} className={cx('click', isSelected && 'sel')} style={{ '--i': i } as React.CSSProperties} onClick={() => onView?.(employee)}>
                  <td className="th-check" onClick={(event) => event.stopPropagation()}>
                    <Checkbox checked={isSelected} onChange={(on: boolean) => onSelectOne(employee.id, on)} label={`Select ${name}`} />
                  </td>
                  <td className="td-person">
                    <div className="person">
                      <TplPhotoAvatar name={name || '?'} src={employee.avatar} size={38} />
                      <div>
                        <strong>{name}</strong>
                        <small>{employee.position}</small>
                      </div>
                    </div>
                  </td>
                  <td className="hide-sm">{employee.departmentName}</td>
                  <td>
                    <Chip tone={EMPLOYEE_STATUS_TONE[employee.status] ?? 'muted'} dot>{statusConfig.label}</Chip>
                  </td>
                  <td className="hide-md">
                    <Chip tone="muted">{employmentConfig.label}</Chip>
                  </td>
                  <td className="hide-md wtp-muted">{format(employee.joinDate, 'MMM d, yyyy')}</td>
                  <td className="hide-sm" onClick={(event) => event.stopPropagation()}>
                    <div className="wtp-row" style={{ flexWrap: 'nowrap', gap: 4 }}>
                      {employee.email ? (
                        <a className="icon-btn sm" href={`mailto:${employee.email}`} aria-label={`Email ${name}`} data-tip={employee.email}>
                          <Icon name="mail" size={16} />
                        </a>
                      ) : null}
                      {employee.phone ? (
                        <a className="icon-btn sm" href={`tel:${employee.phone}`} aria-label={`Call ${name}`} data-tip={employee.phone}>
                          <Icon name="phone" size={16} />
                        </a>
                      ) : null}
                    </div>
                  </td>
                  <td className="td-menu" onClick={(event) => event.stopPropagation()}>
                    <Menu items={items} label={`${name} actions`} />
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
