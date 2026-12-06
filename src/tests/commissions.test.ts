import { describe, it, expect } from 'vitest';
import { calcCommission, commissionRecipients, canModifyCommissionRule, type CommissionRuleParams } from '@/lib/services/commissions';
import type { Actor } from '@/lib/api';

const base = { saleValue: 10_000_000, collected: 2_000_000 };

const actor = (role: 'ADMIN' | 'TEAM_LEADER', id: string): Actor =>
  ({
    user: { id, name: id, email: `${id}@example.test`, role, permissions: [], isSuperAdmin: role === 'ADMIN' },
    ip: null,
    userAgent: null,
    path: '/',
    method: 'GET',
  }) as Actor;

describe('calcCommission', () => {
  it('computes FIXED commission', () => {
    const r = calcCommission({ type: 'FIXED', fixedAmount: '25000' }, base);
    expect(r.amount).toBe(25_000);
    expect(r.basis).toBe('SALE_VALUE');
    expect(r.baseAmount).toBe(10_000_000);
  });

  it('computes PERCENTAGE commission on sale value', () => {
    const r = calcCommission({ type: 'PERCENTAGE', rate: '2' }, base);
    expect(r.amount).toBe(200_000);
    expect(r.basis).toBe('SALE_VALUE');
    expect(r.baseAmount).toBe(10_000_000);
  });

  it('treats missing rates as 0 and string numerics correctly', () => {
    expect(calcCommission({ type: 'PERCENTAGE' }, base).amount).toBe(0);
    expect(calcCommission({ type: 'PERCENTAGE', rate: '2.5' }, base).amount).toBe(250_000);
  });

  it('FIXED commission ignores rate entirely', () => {
    const r = calcCommission({ type: 'FIXED', fixedAmount: '25000', rate: 50 }, base);
    expect(r.amount).toBe(25_000);
  });

  it('PERCENTAGE commission with 0 rate yields 0', () => {
    const r = calcCommission({ type: 'PERCENTAGE', rate: 0 }, base);
    expect(r.amount).toBe(0);
  });
});

describe('commissionRecipients', () => {
  it('maps the booking salesperson to a SALES_EXECUTIVE rule, not to the CRM role', () => {
    const recipients = commissionRecipients({ salespersonId: 'sp-1', teamLeaderId: 'tl-1' });

    expect(recipients).toEqual([
      { personId: 'sp-1', role: 'SALES_EXECUTIVE' },
      { personId: 'tl-1', role: 'TEAM_MEMBER' },
    ]);
  });

  it('maps a booked broker to a BROKER rule and keeps a broker without a user', () => {
    expect(commissionRecipients({ brokerId: 'br-1' })).toEqual([{ personId: 'br-1', role: 'BROKER' }]);
    expect(commissionRecipients({ brokerName: 'ABC Properties' })).toEqual([
      { personId: null, role: 'BROKER', brokerName: 'ABC Properties' },
    ]);
  });

  it('returns no recipients when the booking has nobody to pay', () => {
    expect(commissionRecipients({})).toEqual([]);
  });
});

describe('canModifyCommissionRule', () => {
  const rule = { createdById: 'admin-1', personId: null };

  it('lets an admin change any rule', () => {
    expect(canModifyCommissionRule(actor('ADMIN', 'admin-1'), rule)).toBe(true);
  });

  it('lets a team leader change a rule they created or that is assigned to them', () => {
    const tl = actor('TEAM_LEADER', 'tl-1');
    expect(canModifyCommissionRule(tl, { createdById: 'tl-1', personId: null })).toBe(true);
    expect(canModifyCommissionRule(tl, { createdById: 'admin-1', personId: 'tl-1' })).toBe(true);
  });

  it('blocks a team leader from changing somebody else global rule', () => {
    expect(canModifyCommissionRule(actor('TEAM_LEADER', 'tl-1'), rule)).toBe(false);
  });
});
