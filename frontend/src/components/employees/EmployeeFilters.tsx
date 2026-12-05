import React, { useRef, useState } from 'react';
import { Checkbox, Popover, SearchInput, Segmented, Select as TplSelect } from '@/components/planora/tpl/ui';
import { cx } from '@/components/planora/tpl/format';
import { Icon } from '@/pages/workspace-tpl/parts';
import { Department, EmployeeStatus, EmploymentType } from './types';

interface FilterState {
  departments: string[];
  statuses: EmployeeStatus[];
  employmentTypes: EmploymentType[];
}

interface EmployeeFiltersProps {
  searchQuery: string;
  onSearchChange: (query: string) => void;
  viewMode: 'grid' | 'table';
  onViewModeChange: (mode: 'grid' | 'table') => void;
  departments: Department[];
  filters: FilterState;
  onFiltersChange: (filters: FilterState) => void;
  sortBy: string;
  onSortChange: (sort: string) => void;
}

export const EmployeeFilters: React.FC<EmployeeFiltersProps> = ({
  searchQuery,
  onSearchChange,
  viewMode,
  onViewModeChange,
  departments,
  filters,
  onFiltersChange,
  sortBy,
  onSortChange,
}) => {
  const filtersAnchor = useRef<HTMLButtonElement>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const statusOptions: { value: EmployeeStatus; label: string }[] = [
    { value: 'active', label: 'Active' },
    { value: 'inactive', label: 'Inactive' },
    { value: 'on-leave', label: 'On Leave' },
    { value: 'probation', label: 'Probation' },
  ];

  const employmentTypeOptions: { value: EmploymentType; label: string }[] = [
    { value: 'full-time', label: 'Full Time' },
    { value: 'part-time', label: 'Part Time' },
    { value: 'contract', label: 'Contract' },
    { value: 'intern', label: 'Intern' },
  ];

  const activeFiltersCount = 
    filters.departments.length + 
    filters.statuses.length + 
    filters.employmentTypes.length;

  const handleDepartmentToggle = (deptId: string) => {
    const newDepartments = filters.departments.includes(deptId)
      ? filters.departments.filter(d => d !== deptId)
      : [...filters.departments, deptId];
    onFiltersChange({ ...filters, departments: newDepartments });
  };

  const handleStatusToggle = (status: EmployeeStatus) => {
    const newStatuses = filters.statuses.includes(status)
      ? filters.statuses.filter(s => s !== status)
      : [...filters.statuses, status];
    onFiltersChange({ ...filters, statuses: newStatuses });
  };

  const handleEmploymentTypeToggle = (type: EmploymentType) => {
    const newTypes = filters.employmentTypes.includes(type)
      ? filters.employmentTypes.filter(t => t !== type)
      : [...filters.employmentTypes, type];
    onFiltersChange({ ...filters, employmentTypes: newTypes });
  };

  const clearFilters = () => {
    onFiltersChange({
      departments: [],
      statuses: [],
      employmentTypes: [],
    });
  };

  const checkGroup = (
    title: string,
    options: { value: string; label: string }[],
    selected: string[],
    toggle: (value: string) => void,
  ) => (
    <div className="field">
      <span className="field-label">{title}</span>
      <div className="wtp-checks">
        {options.map((option) => (
          <label key={option.value} className="wtp-check">
            <Checkbox
              checked={selected.includes(option.value)}
              onChange={() => toggle(option.value)}
              label={option.label}
            />
            <span
              onClick={(event) => {
                // Cancel the <label>'s own activation of the checkbox button so
                // one click on the text toggles the filter exactly once.
                event.preventDefault();
                toggle(option.value);
              }}
            >
              {option.label}
            </span>
          </label>
        ))}
      </div>
    </div>
  );

  const chips = [
    ...filters.departments.map((deptId) => {
      const dept = departments.find((d) => d.id === deptId);
      return dept ? { key: `d-${deptId}`, label: dept.name, clear: () => handleDepartmentToggle(deptId) } : null;
    }),
    ...filters.statuses.map((status) => {
      const option = statusOptions.find((o) => o.value === status);
      return option ? { key: `s-${status}`, label: option.label, clear: () => handleStatusToggle(status) } : null;
    }),
    ...filters.employmentTypes.map((type) => {
      const option = employmentTypeOptions.find((o) => o.value === type);
      return option ? { key: `t-${type}`, label: option.label, clear: () => handleEmploymentTypeToggle(type) } : null;
    }),
  ].filter(Boolean) as { key: string; label: string; clear: () => void }[];

  // Template toolbar (Deals page): search, sort select, filter popover and
  // the grid/table segmented switch, then removable filter chips.
  return (
    <>
      <div className="toolbar rv" style={{ '--i': 2 } as React.CSSProperties}>
        <SearchInput value={searchQuery} onChange={onSearchChange} placeholder="Search employees by name, email, or ID..." />
        <TplSelect
          value={sortBy}
          onChange={onSortChange}
          icon="sort"
          label="Sort employees"
          options={[
            { value: 'name-asc', label: 'Name (A-Z)' },
            { value: 'name-desc', label: 'Name (Z-A)' },
            { value: 'joinDate-desc', label: 'Newest First' },
            { value: 'joinDate-asc', label: 'Oldest First' },
            { value: 'department', label: 'Department' },
          ]}
        />
        <button
          ref={filtersAnchor}
          type="button"
          className={cx('select', filtersOpen && 'on')}
          onClick={() => setFiltersOpen((open) => !open)}
          aria-haspopup="dialog"
          aria-expanded={filtersOpen}
        >
          <Icon name="sliders" size={16} />
          <span>{activeFiltersCount ? `Filters · ${activeFiltersCount}` : 'Filters'}</span>
          <Icon name="chevDown" size={15} stroke={2.2} className="select-chev" />
        </button>
        <Popover open={filtersOpen} onClose={() => setFiltersOpen(false)} anchor={filtersAnchor} align="start" width={320}>
          <div className="form wtp-filter-pop" aria-label="Employee Filters">
            {checkGroup('Department', departments.map((d) => ({ value: d.id, label: d.name })), filters.departments, handleDepartmentToggle)}
            {checkGroup('Status', statusOptions, filters.statuses, (v) => handleStatusToggle(v as EmployeeStatus))}
            {checkGroup('Employment Type', employmentTypeOptions, filters.employmentTypes, (v) => handleEmploymentTypeToggle(v as EmploymentType))}
            <div className="wtp-row" style={{ justifyContent: 'space-between' }}>
              <button type="button" className="btn ghost sm" onClick={clearFilters} disabled={!activeFiltersCount}>
                Clear all
              </button>
              <button type="button" className="btn accent sm" onClick={() => setFiltersOpen(false)}>
                Done
              </button>
            </div>
          </div>
        </Popover>
        <span className="grow" />
        <Segmented
          iconOnly
          items={[
            { value: 'grid', label: 'Grid view', icon: 'grid' },
            { value: 'table', label: 'Table view', icon: 'list' },
          ]}
          value={viewMode}
          onChange={(mode: 'grid' | 'table') => onViewModeChange(mode)}
          label="Employee view"
        />
      </div>

      {chips.length ? (
        <div className="wtp-row rv" style={{ '--i': 3 } as React.CSSProperties}>
          {chips.map((chip) => (
            <button key={chip.key} type="button" className="filter-chip" onClick={chip.clear} aria-label={`Remove filter ${chip.label}`}>
              {chip.label}
              <Icon name="close" size={13} stroke={2.4} />
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
};
