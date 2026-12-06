import { CLOSED_STATUSES, LEAD_STATUSES, type LeadStatus, type Permission } from './constants';
import { canReopen, validateStatusChange } from './services/statusMachine';

export type Me = {
  user?: {
    id?: string;
    role?: string;
    permissions?: string[];
    isSuperAdmin?: boolean;
  } | null;
} | null;

export type LeadSort = 'newest' | 'oldest' | 'name' | 'updated';
export type LeadQuickView = 'all' | 'open' | 'closed' | 'mine' | 'unassigned' | 'duplicates';

export type LeadQuery = {
  page: number;
  pageSize: number;
  status: string;
  owner: string;
  ownerId: string;
  duplicate: boolean;
  q: string;
  source: string;
  priority: string;
  projectId: string;
  from: string;
  to: string;
  sort: string;
};

export const LEAD_SORT_OPTIONS: Array<{ value: LeadSort; label: string }> = [
  { value: 'newest', label: 'Newest' },
  { value: 'oldest', label: 'Oldest' },
  { value: 'name', label: 'Name A-Z' },
  { value: 'updated', label: 'Recently updated' },
];

const LEAD_SORTS: LeadSort[] = ['newest', 'oldest', 'name', 'updated'];

export function canLeadAction(me: Me | null | undefined, permission: Permission): boolean {
  return Boolean(me?.user?.isSuperAdmin || me?.user?.permissions?.includes(permission));
}

export function isOverdueFollowup(
  next: string | Date | null | undefined,
  status?: string | null,
  now: Date = new Date(),
): boolean {
  if (!next) return false;
  if (status && CLOSED_STATUSES.includes(status as LeadStatus)) return false;
  const date = typeof next === 'string' ? new Date(next) : next;
  return !Number.isNaN(date.getTime()) && date.getTime() < now.getTime();
}

export function normalizeLeadSort(sort?: string | null): LeadSort {
  return LEAD_SORTS.includes(sort as LeadSort) ? (sort as LeadSort) : 'newest';
}

export function quickViewFilters(view: LeadQuickView): Partial<LeadQuery> {
  switch (view) {
    case 'open':
      return { status: 'OPEN', owner: '', ownerId: '', duplicate: false };
    case 'closed':
      return { status: 'CLOSED', owner: '', ownerId: '', duplicate: false };
    case 'mine':
      return { status: '', owner: 'mine', ownerId: '', duplicate: false };
    case 'unassigned':
      return { status: '', owner: 'unassigned', ownerId: '', duplicate: false };
    case 'duplicates':
      return { status: '', owner: '', ownerId: '', duplicate: true };
    case 'all':
    default:
      return { status: '', owner: '', ownerId: '', duplicate: false };
  }
}

export function buildLeadSearchParams(f: LeadQuery): URLSearchParams {
  const sp = new URLSearchParams({
    page: String(f.page),
    pageSize: String(f.pageSize),
    sort: normalizeLeadSort(f.sort),
  });
  const keys = ['status', 'owner', 'ownerId', 'q', 'source', 'priority', 'projectId', 'from', 'to'] as const;
  for (const key of keys) {
    const value = f[key];
    if (value) sp.set(key, value);
  }
  if (f.duplicate) sp.set('duplicate', 'true');
  return sp;
}

export function whatsappHref(whatsapp?: string | null, phone?: string | null): string | null {
  const raw = whatsapp?.trim() || phone?.trim();
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  return `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}`;
}

export function leadStatusOptions(currentStatus: string | null | undefined, role?: string | null): string[] {
  return LEAD_STATUSES.filter((status) => {
    if (status === currentStatus) return false;
    if (!currentStatus) return true;
    return validateStatusChange(currentStatus, status).ok || (canReopen(role ?? '') && status === 'NEW');
  });
}
