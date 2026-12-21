import React from 'react';
import { Avatar, Card, Menu, Ring } from '@/components/planora/tpl/ui';
import { hueFrom } from '@/components/planora/utils';
import { Icon } from '@/pages/workspace-tpl/parts';
import { Department } from './types';
import { formatCurrency, formatCurrencyCompact } from './utils';

// Department tile, copied from the Planora template's company card
// (pages/contacts/Companies.jsx › `.co-card`): colour band, logo-style code
// tile, share-of-headcount ring, stat strip and footer with the head.

interface DepartmentCardProps {
  department: Department;
  onEdit?: (department: Department) => void;
  onDelete?: (department: Department) => void;
  onViewEmployees?: (department: Department) => void;
  index?: number;
  totalEmployees: number;
}

export const DepartmentCard: React.FC<DepartmentCardProps> = ({
  department,
  onEdit,
  onDelete,
  onViewEmployees,
  index = 0,
  totalEmployees,
}) => {
  const share = totalEmployees > 0 ? Math.round((department.employeeCount / totalEmployees) * 100) : 0;
  const color = department.color || 'var(--accent)';
  const items: any[] = [{ label: 'View Employees', icon: 'users', run: () => onViewEmployees?.(department) }];
  if (onEdit) items.push({ label: 'Edit Department', icon: 'pencil', run: () => onEdit(department) });
  if (onDelete) items.push('divider', { label: 'Delete Department', icon: 'trash', tone: 'danger', run: () => onDelete(department) });

  return (
    <Card
      className="co-card wtp-dep-card"
      d={240 + index * 60}
      style={{ '--i': index, '--lc': color }}
      role="button"
      tabIndex={0}
      aria-label={`${department.name}: view employees`}
      onClick={() => onViewEmployees?.(department)}
      onKeyDown={(event: React.KeyboardEvent) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onViewEmployees?.(department);
        }
      }}
    >
      <span className="co-band" aria-hidden="true" />
      <div className="co-top rv" style={{ '--i': 0 }}>
        <span className="logo wtp-dep-code" style={{ width: 50, height: 50, '--lc': color }}>
          {department.code}
        </span>
        <div className="co-name">
          <h4>{department.name}</h4>
          <small>{department.description || 'No description yet'}</small>
        </div>
        <Ring value={share / 100} size={54} stroke={5} color={color} delay={index * 50}>
          <b className="co-health">{share}%</b>
        </Ring>
        <span onClick={(event) => event.stopPropagation()}>
          <Menu items={items} icon="dotsV" label={`${department.name} actions`} />
        </span>
      </div>
      <span className="co-tag rv" style={{ '--i': 1, '--hc': department.isActive ? 'var(--green)' : 'var(--muted)' }}>
        <i /> {department.isActive ? 'Active' : 'Inactive'}
      </span>
      <dl className="co-stats rv wtp-dep-stats" style={{ '--i': 2 }}>
        <div>
          <dt>Employees</dt>
          <dd>{department.employeeCount}</dd>
        </div>
        <div>
          <dt>Budget</dt>
          <dd title={formatCurrency(department.budget || 0)}>{formatCurrencyCompact(department.budget || 0)}</dd>
        </div>
        <div>
          <dt>Headcount share</dt>
          <dd>{share}%</dd>
        </div>
      </dl>
      <div className="co-foot rv" style={{ '--i': 3 }}>
        {department.headId ? (
          <span className="co-owner">
            <Avatar name={department.headName || 'Department Head'} hue={hueFrom(department.headName || department.name)} size={26} />
            {department.headName}
            <small className="wtp-muted">· Head</small>
          </span>
        ) : (
          <span className="co-owner wtp-muted">No department head</span>
        )}
        <span className="co-go">
          View team <Icon name="arrowRight" size={14} stroke={2.2} />
        </span>
      </div>
    </Card>
  );
};
