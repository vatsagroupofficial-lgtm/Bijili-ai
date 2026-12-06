import { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, Info, X, Zap } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';

export function BulbLogoIcon({ lit = false, className = 'w-5 h-5' }: { lit?: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`${className} transition-all duration-200 group-hover:drop-shadow-[0_0_8px_rgba(245,158,11,0.75)] ${
        lit ? 'drop-shadow-[0_0_10px_rgba(245,158,11,0.9)]' : ''
      }`}
    >
      <path
        d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.8 10.64c.66.55 1.13 1.32 1.28 2.16l.02.2h5l.02-.2c.15-.84.62-1.61 1.28-2.16A6 6 0 0 0 12 3Z"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`transition-colors duration-200 ${
          lit
            ? 'fill-amber-400/35 stroke-amber-500'
            : 'group-hover:fill-amber-400/25 group-hover:stroke-amber-500'
        }`}
      />
      <path
        d="M12 7.5v3m0 0-1.4-1.2M12 10.5l1.4-1.2"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        className={`transition-opacity duration-200 ${
          lit ? 'stroke-amber-500 opacity-100' : 'opacity-40 group-hover:opacity-100 group-hover:stroke-amber-500'
        }`}
      />
    </svg>
  );
}

export function HeroCircuitBackdrop() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      <svg className="w-full h-full opacity-[0.07]" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern id="bijli-circuit-grid" width="96" height="96" patternUnits="userSpaceOnUse">
            <path d="M 96 0 L 0 0 0 96" fill="none" stroke="#60a5fa" strokeWidth="0.8" />
            <path d="M 24 0 V 36 L 48 60 H 96" fill="none" stroke="#3b82f6" strokeWidth="1" />
            <circle cx="24" cy="36" r="2.2" fill="#93c5fd" />
            <circle cx="48" cy="60" r="2.2" fill="#fbbf24" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#bijli-circuit-grid)" />
      </svg>

      {/* Subtle sparks respecting prefers-reduced-motion via index.css */}
      <span className="spark-particle motion-reduce:hidden absolute top-14 left-[12%] w-1.5 h-1.5 rounded-full bg-amber-300/70" />
      <span
        className="spark-particle motion-reduce:hidden absolute top-32 left-[42%] w-1 h-1 rounded-full bg-blue-300/80"
        style={{ animationDelay: '1.2s' }}
      />
      <span
        className="spark-particle motion-reduce:hidden absolute bottom-20 left-[28%] w-1.5 h-1.5 rounded-full bg-blue-400/70"
        style={{ animationDelay: '2.1s' }}
      />
    </div>
  );
}

export function PowerMeterGauge({
  percentage,
  label,
  sourceNote,
  variant = 'hero',
}: {
  percentage: number;
  label: string;
  sourceNote: string;
  variant?: 'hero' | 'surface';
}) {
  const clamped = Math.max(0, Math.min(100, percentage));
  // -90 deg (0%) to +90 deg (100%)
  const angle = -90 + (clamped / 100) * 180;
  const isSurface = variant === 'surface';

  return (
    <div
      className={
        isSurface
          ? 'p-4 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 flex items-center gap-3.5'
          : 'p-3.5 rounded-xl bg-white/5 border border-white/10 flex items-center gap-3.5'
      }
    >
      <div className="relative w-20 h-12 shrink-0">
        <svg viewBox="0 0 100 58" className="w-full h-full overflow-visible" aria-hidden="true">
          <path
            d="M 10 50 A 40 40 0 0 1 90 50"
            fill="none"
            stroke="rgba(148,163,184,0.28)"
            strokeWidth="8"
            strokeLinecap="round"
          />
          <path
            d="M 10 50 A 40 40 0 0 1 90 50"
            fill="none"
            stroke="#3b82f6"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray="125.6"
            strokeDashoffset={125.6 - (125.6 * clamped) / 100}
            className="transition-all duration-700 ease-out"
          />
          <g transform={`translate(50, 50) rotate(${angle})`} className="transition-transform duration-700 ease-out">
            <line x1="0" y1="0" x2="0" y2="-33" stroke="#fbbf24" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="0" cy="0" r="4" fill="#fbbf24" />
          </g>
        </svg>
      </div>
      <div className="min-w-0">
        <p
          className={`text-[11px] font-medium truncate ${
            isSurface ? 'text-slate-600 dark:text-slate-300' : 'text-slate-300'
          }`}
        >
          {label}
        </p>
        <p
          className={`text-lg font-bold font-mono-num leading-tight ${
            isSurface ? 'text-slate-950 dark:text-white' : 'text-white'
          }`}
        >
          {clamped}%
        </p>
        <p
          className={`text-[10px] truncate ${
            isSurface ? 'text-slate-500 dark:text-slate-400' : 'text-slate-400'
          }`}
        >
          {sourceNote}
        </p>
      </div>
    </div>
  );
}

export function CircuitLoader({ label }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-8 gap-2.5 text-slate-500 dark:text-slate-400">
      <div className="inline-flex items-center gap-2">
        <Zap className="w-4 h-4 text-blue-600 dark:text-blue-400 animate-pulse" aria-hidden="true" />
        <div className="w-24 h-1 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
          <div className="h-full w-1/3 bg-blue-600 dark:bg-blue-400 energy-flow-bar" />
        </div>
      </div>
      {label && <p className="text-xs font-medium">{label}</p>}
    </div>
  );
}

export function EmptyPlugState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="p-8 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 text-center space-y-3">
      <svg
        viewBox="0 0 64 48"
        className="w-14 h-11 mx-auto text-slate-400 dark:text-slate-500"
        fill="none"
        aria-hidden="true"
      >
        <rect x="20" y="14" width="24" height="18" rx="4" stroke="currentColor" strokeWidth="1.8" />
        <path d="M27 8v6M37 8v6M32 32v9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="32" cy="23" r="3" fill="#f59e0b" fillOpacity="0.6" />
      </svg>
      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{title}</h3>
      <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function SlaTimerBadge({
  slaDueAt,
  status,
  slaBreached,
}: {
  slaDueAt: string | null;
  status: string;
  slaBreached: boolean;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const isClosed = status === 'resolved' || status === 'closed';

  useEffect(() => {
    if (!slaDueAt || isClosed) return;
    const id = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(id);
  }, [slaDueAt, isClosed]);

  if (!slaDueAt || isClosed) return null;
  const dueMs = Date.parse(slaDueAt);
  if (Number.isNaN(dueMs)) return null;

  const diffMin = Math.round((dueMs - nowMs) / 60000);
  const breached = slaBreached || diffMin <= 0;
  const nearBreach = !breached && diffMin <= 120;

  let text = '';
  if (breached) {
    const overdueHrs = Math.max(1, Math.round(Math.abs(diffMin) / 60));
    text = `SLA Overdue (${overdueHrs}h)`;
  } else {
    const hrs = Math.floor(diffMin / 60);
    const mins = diffMin % 60;
    text = hrs > 0 ? `SLA ${hrs}h ${mins}m left` : `SLA ${mins}m left`;
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[11px] font-mono-num font-semibold ${
        breached
          ? 'text-red-600 dark:text-red-400 animate-pulse'
          : nearBreach
            ? 'text-amber-600 dark:text-amber-400 animate-pulse'
            : 'text-slate-600 dark:text-slate-300'
      }`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          breached ? 'bg-red-600' : nearBreach ? 'bg-amber-500' : 'bg-blue-500'
        }`}
        aria-hidden="true"
      />
      <span>{text}</span>
    </span>
  );
}

export function ToastContainer() {
  const { toasts, dismissToast } = usePreferences();
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed top-16 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none"
    >
      {toasts.map((item) => (
        <div
          key={item.id}
          className={`pointer-events-auto p-3.5 rounded-xl border shadow-lg flex items-start gap-2.5 text-xs bg-white dark:bg-[#111A2E] ${
            item.type === 'error'
              ? 'border-red-300 dark:border-red-800 text-red-800 dark:text-red-200'
              : item.type === 'success'
                ? 'border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                : 'border-blue-300 dark:border-blue-800 text-slate-900 dark:text-slate-100'
          }`}
        >
          {item.type === 'error' ? (
            <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
          ) : item.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
          ) : (
            <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
          )}
          <span className="flex-1 leading-snug font-medium">{item.message}</span>
          <button
            type="button"
            onClick={() => dismissToast(item.id)}
            aria-label="Dismiss notification"
            className="p-0.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
