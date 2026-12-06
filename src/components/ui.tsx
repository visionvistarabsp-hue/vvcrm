'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Inbox, MoreHorizontal, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export { cn };
export { AlertCircle, TrendingDown as TrendDown, TrendingUp as TrendUp } from 'lucide-react';

const DISABLED_FIELD =
  'disabled:cursor-not-allowed disabled:bg-surface-container disabled:text-ink-muted disabled:opacity-70';

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-block h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent',
        className,
      )}
    />
  );
}

export function Button({
  variant = 'primary',
  loading,
  className,
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'outline';
  loading?: boolean;
}) {
  const styles = {
    primary: 'btn-primary',
    secondary: 'btn-secondary',
    danger: 'btn-danger',
    ghost: 'btn-ghost',
    outline: 'btn-outline',
  }[variant];
  return (
    <button
      {...rest}
      className={cn(styles, 'max-sm:min-h-11', className)}
      disabled={loading || rest.disabled}
      aria-busy={loading || undefined}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
}

export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn('card p-5', className)}>{children}</div>;
}

export function CardHeader({
  title,
  subtitle,
  action,
}: {
  title: React.ReactNode;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h3 className="text-[15px] font-semibold tracking-tight text-ink">{title}</h3>
        {subtitle && <p className="mt-1 text-sm text-ink-muted">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function CardBody({ children }: { children: React.ReactNode }) {
  return <div className="min-w-0">{children}</div>;
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
        {label}
      </span>
      {children}
      {hint && <span className="mt-1.5 block text-xs text-ink-muted">{hint}</span>}
    </label>
  );
}

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn('input max-sm:min-h-11', DISABLED_FIELD, className)} />;
}

export function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={cn('input min-h-[120px] leading-relaxed', DISABLED_FIELD, className)}
    />
  );
}

export function Select({
  className,
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select
        {...props}
        className={cn(
          'input max-sm:min-h-11 cursor-pointer appearance-none bg-surface pr-10 text-ink',
          DISABLED_FIELD,
          className,
        )}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        size={16}
        className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-faint"
      />
    </div>
  );
}

const TONES: Record<string, string> = {
  blue: 'border border-primary-200 bg-primary-50 text-primary-700',
  green: 'border border-success-200 bg-success-50 text-success-700',
  amber: 'border border-warning-200 bg-warning-50 text-warning-700',
  red: 'border border-error-200 bg-error-50 text-error-700',
  gray: 'border border-outline-variant bg-surface-container text-ink-muted',
  purple: 'border border-primary-200 bg-primary-50 text-primary-800',
  yellow: 'border border-warning-200 bg-warning-50 text-warning-700',
  info: 'border border-info-200 bg-info-50 text-info-700',
};

/**
 * Domain status → tone. Covers lead, unit, project, booking, milestone/payment,
 * refund, meeting/visit, follow-up, document, commission, payout and receipt states.
 */
const STATUS_TONES: Record<string, keyof typeof TONES> = {
  // Lead pipeline
  NEW: 'blue',
  CONTACT_PENDING: 'amber',
  CONTACTED: 'amber',
  QUALIFIED: 'blue',
  FOLLOW_UP: 'yellow',
  MEETING: 'purple',
  SITE_VISIT_1: 'purple',
  SITE_VISIT_2: 'purple',
  SITE_VISIT_3: 'purple',
  NEGOTIATION: 'amber',
  BOOKING: 'blue',
  DOCUMENT_COLLECTION: 'amber',
  DEAL_COMPLETED: 'green',
  NOT_INTERESTED: 'gray',
  CALL_BACK_LATER: 'yellow',
  WRONG_NUMBER: 'gray',
  DUPLICATE: 'gray',
  LOST: 'red',
  CANCELLED: 'red',

  // Unit / project
  AVAILABLE: 'green',
  HOLD: 'amber',
  BOOKED: 'blue',
  SOLD: 'green',
  BLOCKED: 'red',
  ACTIVE: 'green',
  ON_HOLD: 'amber',

  // Booking
  CONFIRMED: 'green',

  // Payment / milestone / refund
  PENDING: 'yellow',
  PARTIAL: 'amber',
  PAID: 'green',
  WAIVED: 'gray',
  OVERDUE: 'red',
  APPROVED: 'blue',
  REJECTED: 'red',
  NOT_APPLICABLE: 'gray',
  DRAFT: 'gray',
  PROCESSED: 'blue',

  // Meeting / site visit
  SCHEDULED: 'purple',
  RESCHEDULED: 'amber',
  NO_SHOW: 'red',
  MISSED: 'red',
  CANCELLATION_REQUESTED: 'amber',

  // Follow-up / document
  COMPLETED: 'green',
  SKIPPED: 'gray',
  EXPIRED: 'red',
  DONE: 'green',
  VERIFIED: 'green',
  RE_UPLOAD: 'amber',

  // Commission / payout
  PAYABLE: 'amber',
  ADJUSTED: 'purple',
  REVERSED: 'red',

  // Incoming receipts / messaging
  RECEIVED: 'amber',
  CREATED: 'green',
  ERROR: 'red',
  IGNORED: 'gray',
  SENT: 'green',
  FAILED: 'red',

  // Legacy
  ARCHIVED: 'gray',
};

function fallbackTone(status: string): keyof typeof TONES {
  const s = status.toUpperCase();
  if (/(CANCEL|FAIL|ERROR|REJECT|OVERDUE|MISSED|LOST|BLOCK|REVERSE|NO_SHOW)/.test(s)) return 'red';
  if (/(PAID|COMPLETE|VERIF|SOLD|ACTIVE|APPROV|SUCCESS|DONE|CREATED)/.test(s)) return 'green';
  if (/(PENDING|HOLD|PAYABLE|PARTIAL|REQUEST|RESCHEDULE|RE_UPLOAD)/.test(s)) return 'amber';
  if (/(SCHEDULE|BOOKED|PROCESS)/.test(s)) return 'blue';
  return 'gray';
}

export function Badge({
  tone = 'gray',
  children,
  className,
}: {
  tone?: keyof typeof TONES;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide',
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status?: string | null }) {
  if (!status) return <Badge tone="gray">—</Badge>;
  const pretty = status
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
  const tone = STATUS_TONES[status] ?? fallbackTone(status);
  return <Badge tone={tone}>{pretty}</Badge>;
}

export function Money({
  value,
  decimals = 0,
}: {
  value?: string | number | null;
  decimals?: number;
}) {
  const n = Number(value ?? 0);
  const formatted = isNaN(n)
    ? '—'
    : n.toLocaleString('en-IN', {
        maximumFractionDigits: decimals,
        minimumFractionDigits: decimals,
      });
  return <span className="whitespace-nowrap tabular-nums">{formatted}</span>;
}

export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-ink-muted">{subtitle}</p>}
      </div>
      {action && <div className="flex flex-wrap items-center gap-3">{action}</div>}
    </div>
  );
}

export function Table({ head, children }: { head: React.ReactNode[]; children: React.ReactNode }) {
  return (
    <div className="w-full overflow-x-auto rounded-xl border border-outline-variant bg-surface">
      <table className="w-full min-w-full border-collapse">
        <thead className="bg-surface-low">
          <tr>
            {head.map((h, i) => (
              <th key={i} className="th">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&>tr:hover]:bg-surface-low [&>tr:last-child>td]:border-b-0">{children}</tbody>
      </table>
    </div>
  );
}

export function EmptyState({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-outline-variant bg-surface-container text-ink-muted">
        <Inbox size={26} aria-hidden />
      </div>
      <p className="text-base font-semibold text-ink">{title}</p>
      {subtitle && <p className="max-w-sm text-sm text-ink-muted">{subtitle}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function Pagination({
  page,
  total,
  pageSize,
  onChange,
}: {
  page: number;
  total: number;
  pageSize: number;
  onChange: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="flex flex-col items-center justify-between gap-3 px-1 py-4 text-sm sm:flex-row">
      <span className="text-ink-muted">
        {total.toLocaleString('en-IN')} results · page {page}/{pages}
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          className="px-4 py-1.5"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
          aria-label="Previous page"
        >
          Prev
        </Button>
        <Button
          variant="secondary"
          className="px-4 py-1.5"
          disabled={page >= pages}
          onClick={() => onChange(page + 1)}
          aria-label="Next page"
        >
          Next
        </Button>
      </div>
    </div>
  );
}

export function Dialog({
  open,
  title,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const [show, setShow] = useState(open);
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) {
      setShow(false);
      return;
    }
    const timer = setTimeout(() => setShow(true), 10);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', onKeyDown);
    const timer = setTimeout(() => panelRef.current?.focus(), 20);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-ink/40 backdrop-blur-sm" onClick={onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn(
          'relative z-10 flex max-h-[calc(100dvh-1rem)] w-full max-w-2xl flex-col rounded-t-2xl border border-outline-variant bg-surface shadow-pop outline-none transition-all sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl',
          show ? 'animate-pop-in' : 'opacity-0',
        )}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-outline-variant px-5 py-4">
          <h3 id={titleId} className="text-base font-semibold text-ink">
            {title}
          </h3>
          <button
            type="button"
            className="btn-ghost !p-2 max-sm:min-h-11 max-sm:min-w-11"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="flex shrink-0 flex-wrap justify-end gap-3 border-t border-outline-variant px-5 py-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function StatIndicator({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-ink-muted">
      {children}
    </span>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone,
  indicator,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: string;
  indicator?: React.ReactNode;
}) {
  return (
    <div className={cn('card min-w-0 p-5', tone)}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">{label}</p>
        {indicator}
      </div>
      <p className="mt-2 break-words text-2xl font-semibold leading-tight tracking-tight tabular-nums text-ink">
        {value}
      </p>
      {hint && <p className="mt-1.5 text-xs text-ink-muted">{hint}</p>}
    </div>
  );
}

export function Menu({
  items,
  placement = 'bottom',
}: {
  items: Array<{ key: string; label: string; danger?: boolean; onClick: () => void }>;
  placement?: 'top' | 'bottom';
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const button = ref.current?.querySelector<HTMLButtonElement>('button');
      const menu = menuRef.current;
      if (!button || !menu) return;

      const anchor = button.getBoundingClientRect();
      const menuHeight = menu.offsetHeight;
      const spaceAbove = Math.max(0, anchor.top - 8);
      const spaceBelow = Math.max(0, window.innerHeight - anchor.bottom - 8);
      let opensAbove = placement === 'top';

      if (opensAbove ? spaceAbove < menuHeight : spaceBelow < menuHeight) {
        if (opensAbove && spaceBelow >= menuHeight) opensAbove = false;
        else if (!opensAbove && spaceAbove >= menuHeight) opensAbove = true;
        else opensAbove = spaceAbove > spaceBelow;
      }

      const availableHeight = opensAbove ? spaceAbove : spaceBelow;
      const top = opensAbove
        ? Math.max(8, anchor.top - 8 - Math.min(menuHeight, availableHeight))
        : anchor.bottom + 8;
      const left = Math.max(8, Math.min(
        anchor.right - menu.offsetWidth,
        window.innerWidth - menu.offsetWidth - 8,
      ));

      setPosition({ top, left, maxHeight: availableHeight });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    const onMouseDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!ref.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        ref.current?.querySelector<HTMLButtonElement>('button')?.focus();
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, placement]);

  return (
    <div ref={ref}>
      <Button
        variant="secondary"
        className="!px-3 !py-2"
        onClick={() => {
          setPosition(null);
          setOpen((o) => !o);
        }}
        aria-label="More actions"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <MoreHorizontal size={18} />
      </Button>
      {open && createPortal(
        <div
          ref={menuRef}
          role="menu"
          className="fixed z-[60] min-w-[180px] max-w-[calc(100vw-16px)] animate-pop-in overflow-y-auto rounded-xl border border-outline-variant bg-surface p-1.5 shadow-pop"
          style={{
            top: position?.top ?? 0,
            left: position?.left ?? 0,
            maxHeight: position?.maxHeight,
            visibility: position ? 'visible' : 'hidden',
          }}
        >
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              className={cn(
                'flex w-full items-center rounded-lg px-3 py-2.5 text-left text-sm font-medium text-ink transition-colors hover:bg-surface-container max-sm:min-h-11',
                item.danger && 'text-error hover:bg-error-50',
              )}
              onClick={() => {
                setOpen(false);
                item.onClick();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}
