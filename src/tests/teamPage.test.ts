import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/lib/useApi', () => ({
  useApi: () => ({
    data: {
      items: [
        {
          id: 'u1',
          name: 'Rohan Kapoor',
          email: 'teamlead1@salespoint.in',
          role: 'TEAM_LEADER',
          title: null,
          phone: null,
          isActive: true,
          managerName: null,
        },
      ],
    },
    error: null,
    loading: false,
    reload: () => {},
  }),
}));

const { default: TeamPage } = await import('@/app/(app)/team/page');

describe('TeamPage', () => {
  it('shows Active for team members whose isActive flag is true', () => {
    const html = renderToStaticMarkup(createElement(TeamPage));

    expect(html).toContain('Active');
    expect(html).not.toContain('Disabled');
  });
});
