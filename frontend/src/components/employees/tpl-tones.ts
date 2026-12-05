// Planora template chip tones for employee statuses (template `.chip.<tone>`).
export const LEAVE_STATUS_TONE: Record<string, string> = {
  pending: 'amber',
  approved: 'green',
  rejected: 'red',
  cancelled: 'muted',
};

export const LEAVE_TYPE_TONE: Record<string, string> = {
  annual: 'teal',
  sick: 'red',
  personal: 'accent',
  maternity: 'pink',
  paternity: 'blue',
  unpaid: 'muted',
  bereavement: 'muted',
};

export const ATTENDANCE_TONE: Record<string, string> = {
  present: 'green',
  absent: 'red',
  late: 'amber',
  'half-day': 'blue',
  half_day: 'blue',
  'on-leave': 'accent',
  on_leave: 'accent',
  leave: 'accent',
  holiday: 'teal',
  weekend: 'muted',
};

export const EMPLOYEE_STATUS_TONE: Record<string, string> = {
  active: 'green',
  inactive: 'muted',
  'on-leave': 'amber',
  on_leave: 'amber',
  terminated: 'red',
  probation: 'blue',
};
