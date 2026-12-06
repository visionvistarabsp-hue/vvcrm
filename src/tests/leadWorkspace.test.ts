import { describe, expect, it } from 'vitest';
import {
  canLeadAction,
  isOverdueFollowup,
  leadStatusOptions,
  normalizeLeadSort,
  quickViewFilters,
  whatsappHref,
} from '@/lib/leadUi';

describe('canLeadAction', () => {
  it('allows super admins', () => {
    expect(canLeadAction({ user: { isSuperAdmin: true, permissions: [] } }, 'leads.delete')).toBe(true);
  });

  it('uses explicit permissions', () => {
    expect(canLeadAction({ user: { isSuperAdmin: false, permissions: ['leads.update'] } }, 'leads.update')).toBe(true);
    expect(canLeadAction({ user: { isSuperAdmin: false, permissions: ['leads.update'] } }, 'leads.delete')).toBe(false);
  });

  it('hides actions without usable auth data', () => {
    expect(canLeadAction(null, 'leads.update')).toBe(false);
    expect(canLeadAction({ user: null }, 'leads.update')).toBe(false);
    expect(canLeadAction({ user: { isSuperAdmin: false } }, 'leads.update')).toBe(false);
  });
});

describe('isOverdueFollowup', () => {
  const now = new Date('2026-12-02T12:00:00.000Z');

  it('flags past pending follow-ups', () => {
    expect(isOverdueFollowup('2026-12-01T12:00:00.000Z', 'NEW', now)).toBe(true);
  });

  it('does not flag future or missing follow-ups', () => {
    expect(isOverdueFollowup('2026-12-03T12:00:00.000Z', 'NEW', now)).toBe(false);
    expect(isOverdueFollowup(null, 'NEW', now)).toBe(false);
  });

  it('does not flag closed leads', () => {
    expect(isOverdueFollowup('2026-12-01T12:00:00.000Z', 'DEAL_COMPLETED', now)).toBe(false);
    expect(isOverdueFollowup('2026-12-01T12:00:00.000Z', 'CANCELLED', now)).toBe(false);
  });
});

describe('normalizeLeadSort', () => {
  it('accepts the whitelist', () => {
    expect(normalizeLeadSort('oldest')).toBe('oldest');
    expect(normalizeLeadSort('name')).toBe('name');
    expect(normalizeLeadSort('updated')).toBe('updated');
    expect(normalizeLeadSort('newest')).toBe('newest');
  });

  it('falls back to newest for unknown or missing values', () => {
    expect(normalizeLeadSort('created')).toBe('newest');
    expect(normalizeLeadSort('')).toBe('newest');
    expect(normalizeLeadSort(null)).toBe('newest');
    expect(normalizeLeadSort(undefined)).toBe('newest');
  });
});

describe('quickViewFilters', () => {
  it('maps duplicates to isDuplicate, not status', () => {
    expect(quickViewFilters('duplicates')).toEqual({ status: '', owner: '', ownerId: '', duplicate: true });
  });

  it('maps the remaining chips', () => {
    expect(quickViewFilters('all')).toEqual({ status: '', owner: '', ownerId: '', duplicate: false });
    expect(quickViewFilters('open')).toEqual({ status: 'OPEN', owner: '', ownerId: '', duplicate: false });
    expect(quickViewFilters('closed')).toEqual({ status: 'CLOSED', owner: '', ownerId: '', duplicate: false });
    expect(quickViewFilters('mine')).toEqual({ status: '', owner: 'mine', ownerId: '', duplicate: false });
    expect(quickViewFilters('unassigned')).toEqual({ status: '', owner: 'unassigned', ownerId: '', duplicate: false });
  });
});

describe('whatsappHref', () => {
  it('prefers stored WhatsApp and prefixes 10-digit numbers', () => {
    expect(whatsappHref('9876500001', null)).toBe('https://wa.me/919876500001');
  });

  it('falls back to phone', () => {
    expect(whatsappHref(null, '9876500002')).toBe('https://wa.me/919876500002');
    expect(whatsappHref('', '9876500002')).toBe('https://wa.me/919876500002');
  });

  it('keeps already-prefixed numbers untouched', () => {
    expect(whatsappHref('919876500003', null)).toBe('https://wa.me/919876500003');
  });

  it('returns null without a usable number', () => {
    expect(whatsappHref(null, null)).toBe(null);
    expect(whatsappHref('', '')).toBe(null);
  });
});

describe('leadStatusOptions', () => {
  it('excludes the current status and filters invalid transitions', () => {
    const options = leadStatusOptions('NEW', 'TEAM_LEADER');
    expect(options).toContain('CONTACTED');
    expect(options).not.toContain('NEW');
  });

  it('lets Admin reopen a terminal lead to NEW', () => {
    expect(leadStatusOptions('DEAL_COMPLETED', 'ADMIN')).toContain('NEW');
    expect(leadStatusOptions('DEAL_COMPLETED', 'TEAM_LEADER')).not.toContain('NEW');
  });

  it('returns every known status when there is no current status', () => {
    expect(leadStatusOptions(undefined, 'TEAM_LEADER')).toHaveLength(19);
  });
});
