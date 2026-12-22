import React from 'react';
import { format } from 'date-fns';
import { Card, Chip, Menu } from '@/components/planora/tpl/ui';
import { Icon } from '@/pages/workspace-tpl/parts';
import { Employee } from './types';
import { getEmployeeStatusConfig, getEmploymentTypeConfig } from './utils';
import { EMPLOYEE_STATUS_TONE } from './tpl-tones';
import { TplPhotoAvatar } from './TplPhotoAvatar';

// Employee tile, copied from the Planora template's company card
// (Companies.jsx › `.co-card`): band, avatar + name, menu, status tag,
// stat strip (department, contact, join date, rating) and footer.

interface EmployeeCardProps {
  employee: Employee;
  onView?: (employee: Employee) => void;
  onEdit?: (employee: Employee) => void;
  onDelete?: (employee: Employee) => void;
  index?: number;
}

export const EmployeeCard: React.FC<EmployeeCardProps> = ({ employee, onView, onEdit, onDelete, index = 0 }) => {
  const statusConfig = getEmployeeStatusConfig(employee.status);
  const employmentConfig = getEmploymentTypeConfig(employee.employmentType);
  const name = `${employee.firstName} ${employee.lastName}`.trim();
  const items: any[] = [{ label: 'View Profile', icon: 'eye', run: () => onView?.(employee) }];
  if (onEdit) items.push({ label: 'Edit Employee', icon: 'pencil', run: () => onEdit(employee) });
  if (onDelete) items.push('divider', { label: 'Deactivate Employee', icon: 'archive', tone: 'danger', run: () => onDelete(employee) });
  const tone = EMPLOYEE_STATUS_TONE[employee.status] ?? 'muted';

  return (
    <Card
      as="article"
      className="co-card"
      d={240 + index * 50}
      style={{ '--i': index, cursor: 'pointer' }}
      onClick={() => onView?.(employee)}
      aria-label={`${name}: open profile`}
    >
      <span className="co-band" aria-hidden="true" />
      <div className="co-top rv" style={{ '--i': 0 }}>
        <TplPhotoAvatar name={name || '?'} src={employee.avatar} size={50} />
        <div className="co-name">
          <h4>{name}</h4>
          <small>{[employee.position, employee.employeeId].filter(Boolean).join(' · ')}</small>
        </div>
        <span onClick={(event) => event.stopPropagation()}>
          <Menu items={items} icon="dotsV" label={`${name} actions`} />
        </span>
      </div>
      <div className="wtp-row rv" style={{ '--i': 1 } as React.CSSProperties}>
        <Chip tone={tone} dot>{statusConfig.label}</Chip>
        <Chip tone="muted">{employmentConfig.label}</Chip>
      </div>
      <dl className="co-stats co-stats-2 rv" style={{ '--i': 2 }}>
        <div>
          <dt>Department</dt>
          <dd>{employee.departmentName || '—'}</dd>
        </div>
        <div>
          <dt>Joined</dt>
          <dd>{format(employee.joinDate, 'MMM d, yyyy')}</dd>
        </div>
        <div>
          <dt>Email</dt>
          <dd style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }} title={employee.email || undefined}>{employee.email || '—'}</dd>
        </div>
        <div>
          <dt>Phone</dt>
          <dd>{employee.phone || '—'}</dd>
        </div>
      </dl>
      {employee.skills.length ? (
        <div className="wtp-row rv" style={{ '--i': 3 } as React.CSSProperties}>
          {employee.skills.slice(0, 3).map((skill) => (
            <Chip key={skill} tone="muted">{skill}</Chip>
          ))}
          {employee.skills.length > 3 ? <Chip tone="muted">+{employee.skills.length - 3}</Chip> : null}
        </div>
      ) : null}
      <div className="co-foot rv" style={{ '--i': 4 }}>
        <span className="co-owner">
          {employee.performance.rating > 0 ? (
            <>
              <Icon name="star" size={14} stroke={2} style={{ color: 'var(--amber)', fill: 'currentColor' }} />
              {employee.performance.rating.toFixed(1)} performance
            </>
          ) : (
            <span className="wtp-muted">No rating yet</span>
          )}
        </span>
        <span className="co-go">
          View Profile <Icon name="arrowRight" size={14} stroke={2.2} />
        </span>
      </div>
    </Card>
  );
};
