import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

describe('DashboardClient UI contract', () => {
  it('exports the stat and card primitives required by the dashboard', async () => {
    const ui = await import('@/components/ui');
    const requiredExports = [
      'Card',
      'CardHeader',
      'CardBody',
      'EmptyState',
      'Stat',
      'StatIndicator',
      'PageHeader',
      'Spinner',
      'TrendUp',
      'TrendDown',
      'AlertCircle',
    ] as const;

    for (const name of requiredExports) {
      expect(ui, `@/components/ui must export ${name}`).toHaveProperty(name);
      expect(ui[name as keyof typeof ui], `${name} must be a defined export`).toBeDefined();
    }
  });

  it('renders a Stat indicator supplied by the dashboard', async () => {
    const { Stat, StatIndicator, TrendUp } = await import('@/components/ui');

    const html = renderToStaticMarkup(
      createElement(Stat, {
        label: 'Active leads',
        value: '12',
        hint: '3 new',
        indicator: createElement(StatIndicator, null, createElement(TrendUp, { className: 'trend-icon' })),
      }),
    );

    expect(html).toContain('Active leads');
    expect(html).toContain('trend-icon');
  });
});
