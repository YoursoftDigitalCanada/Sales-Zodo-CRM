import React from 'react';
import { Card, CardHead } from '@/components/planora/tpl/ui';
import { LeaveBalance } from './types';
import { getLeaveTypeConfig } from './utils';

// Leave balance card: Planora template Card with stacked used/pending bars.

interface LeaveBalanceCardProps {
  balances: LeaveBalance[];
}

// When no allowance is known (total === 0) the card reports only the real
// approved/pending days taken this year, never an invented entitlement.
export const LeaveBalanceCard: React.FC<LeaveBalanceCardProps> = ({ balances }) => {
  const hasAllowances = balances.some((balance) => balance.total > 0);
  const maxTaken = Math.max(1, ...balances.map((balance) => balance.used + balance.pending));
  return (
  <Card d={300}>
    <CardHead
      title={hasAllowances ? 'Leave Balance' : 'Leave Taken'}
      sub={hasAllowances ? 'Days available this year' : 'Your approved and pending days this year'}
    />
    <ul className="wtp-list" style={{ gap: 16 }}>
      {balances.map((balance, i) => {
        const config = getLeaveTypeConfig(balance.type);
        const scale = balance.total > 0 ? balance.total : (hasAllowances ? 0 : maxTaken);
        const used = scale > 0 ? (balance.used / scale) * 100 : 0;
        const pending = scale > 0 ? (balance.pending / scale) * 100 : 0;
        if (balance.total <= 0) {
          return (
            <li key={balance.type} className="rv" style={{ '--i': i } as React.CSSProperties}>
              <div className="wtp-row" style={{ justifyContent: 'space-between' }}>
                <span className="wtp-strong">
                  {config?.icon} {config?.label ?? balance.type}
                </span>
                <span>
                  <b className="wtp-strong" style={{ fontSize: 17 }}>{balance.used}</b>
                  <span className="wtp-muted"> day{balance.used !== 1 ? 's' : ''} taken</span>
                </span>
              </div>
              <div className="wtp-stackbar" role="img" aria-label={`${balance.used} used, ${balance.pending} pending`}>
                <i style={{ width: `${Math.min(100, used)}%`, background: 'var(--accent)' }} />
                <i style={{ width: `${Math.min(100 - Math.min(100, used), pending)}%`, background: 'var(--amber)' }} />
              </div>
              <div className="wtp-legend">
                <span><i style={{ background: 'var(--accent)' }} />Used: {balance.used}</span>
                {balance.pending > 0 && <span><i style={{ background: 'var(--amber)' }} />Pending: {balance.pending}</span>}
              </div>
            </li>
          );
        }
        return (
          <li key={balance.type} className="rv" style={{ '--i': i }}>
            <div className="wtp-row" style={{ justifyContent: 'space-between' }}>
              <span className="wtp-strong">
                {config?.icon} {config?.label ?? balance.type}
              </span>
              <span>
                <b className="wtp-strong" style={{ fontSize: 17 }}>{balance.available}</b>
                <span className="wtp-muted"> / {balance.total} days</span>
              </span>
            </div>
            <div className="wtp-stackbar" role="img" aria-label={`${balance.used} used, ${balance.pending} pending of ${balance.total}`}>
              <i style={{ width: `${Math.min(100, used)}%`, background: 'var(--accent)' }} />
              <i style={{ width: `${Math.min(100 - Math.min(100, used), pending)}%`, background: 'var(--amber)' }} />
            </div>
            <div className="wtp-legend">
              <span><i style={{ background: 'var(--accent)' }} />Used: {balance.used}</span>
              {balance.pending > 0 && <span><i style={{ background: 'var(--amber)' }} />Pending: {balance.pending}</span>}
              <span><i style={{ background: 'var(--soft-3)' }} />Available: {balance.available}</span>
            </div>
          </li>
        );
      })}
    </ul>
  </Card>
  );
};
