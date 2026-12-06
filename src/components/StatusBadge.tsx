import { AlertTriangle, CheckCircle2, Clock, ShieldAlert, Wrench } from 'lucide-react';
import type { NoticeType } from '../types';

export const STATUS_LABELS: Record<string, string> = {
  submitted: 'Submitted',
  acknowledged: 'Acknowledged',
  assigned: 'Assigned',
  in_progress: 'In Progress',
  inspection_scheduled: 'Inspection Scheduled',
  resolved: 'Resolved',
  closed: 'Closed',
};

export const CATEGORY_LABELS: Record<string, string> = {
  power_outage: 'Power Outage',
  transformer_failure: 'Transformer Failure',
  billing_issues: 'Electricity Billing',
  faulty_meter: 'Faulty Meter',
  voltage_fluctuation: 'Voltage Fluctuation',
  damaged_infrastructure: 'Damaged Infrastructure',
  other: 'Other',
};

export const NOTICE_TYPE_LABELS: Record<NoticeType, string> = {
  emergency: 'Emergency',
  planned: 'Planned',
  general: 'General',
  safety: 'Safety Alert',
};

export function PriorityIndicator({ priority }: { priority: string }) {
  const styles: Record<string, string> = {
    critical: 'text-red-700 dark:text-red-400 font-semibold',
    high: 'text-amber-700 dark:text-amber-400 font-semibold',
    medium: 'text-blue-700 dark:text-blue-400 font-medium',
    low: 'text-slate-600 dark:text-slate-400 font-medium',
  };

  const isUrgent = priority === 'critical' || priority === 'high';

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs ${styles[priority] || 'text-slate-600 dark:text-slate-400'}`}>
      {priority === 'critical' && (
        <ShieldAlert className="w-3.5 h-3.5 shrink-0 motion-safe:animate-pulse" aria-hidden="true" />
      )}
      {priority === 'high' && (
        <AlertTriangle className="w-3.5 h-3.5 shrink-0 motion-safe:animate-pulse" aria-hidden="true" />
      )}
      <span className="capitalize">
        {priority} Priority{isUrgent ? '' : ''}
      </span>
    </span>
  );
}

export function StatusIndicator({ status }: { status: string }) {
  const isResolved = status === 'resolved' || status === 'closed';
  const isWorking = status === 'in_progress' || status === 'inspection_scheduled';

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium transition-colors duration-200 ${
        isResolved
          ? 'text-emerald-700 dark:text-emerald-400'
          : isWorking
            ? 'text-blue-700 dark:text-blue-400'
            : 'text-slate-700 dark:text-slate-300'
      }`}
    >
      {isResolved ? (
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      ) : isWorking ? (
        <Wrench className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      )}
      <span>{STATUS_LABELS[status] || status}</span>
    </span>
  );
}

export function NoticeTypeIndicator({ type }: { type: NoticeType }) {
  const dotClass =
    type === 'emergency' || type === 'safety'
      ? 'bg-red-600 dark:bg-red-400'
      : type === 'planned'
        ? 'bg-amber-500 dark:bg-amber-400'
        : 'bg-blue-600 dark:bg-blue-400';

  const textClass =
    type === 'emergency' || type === 'safety'
      ? 'text-red-700 dark:text-red-400 font-semibold'
      : type === 'planned'
        ? 'text-amber-800 dark:text-amber-400 font-semibold'
        : 'text-blue-700 dark:text-blue-400 font-semibold';

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs ${textClass}`}>
      <span className={`w-2 h-2 rounded-full shrink-0 ${dotClass}`} aria-hidden="true" />
      <span>{NOTICE_TYPE_LABELS[type] || type}</span>
    </span>
  );
}
