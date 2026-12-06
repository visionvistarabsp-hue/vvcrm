import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/lib/useApi', () => ({
  useApi: () => ({
    data: {
      items: [
        {
          id: 'r1',
          name: 'Sales executive — 8%',
          type: 'PERCENTAGE',
          payableTo: 'SALES_EXECUTIVE',
          rate: '8',
          fixedAmount: null,
          isActive: true,
          version: 1,
        },
      ],
      payable: 1234,
      pending: 5678,
      outstandingBalance: 9012,
      snapshotCount: 3,
    },
    error: null,
    loading: false,
    reload: () => {},
  }),
}));

const { default: CommissionsPage } = await import('@/app/(app)/commissions/page');

describe('CommissionsPage', () => {
  it('renders the commission rules table without a dashboard summary', () => {
    const html = renderToStaticMarkup(createElement(CommissionsPage));

    expect(html).toContain('Commission rules');
    expect(html).toContain('Sales executive — 8%');
    expect(html).not.toContain('>Payable</p>');
    expect(html).not.toContain('>Pending</p>');
    expect(html).not.toContain('>Outstanding balance</p>');
    expect(html).not.toContain('Earned, awaiting payout');
    expect(html).not.toContain('Collected, to be approved');
    expect(html).not.toContain('snapshots on record');
  });
});
