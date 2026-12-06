import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CRM_THEME_IDS, DEFAULT_CRM_THEME, getPrimaryRamp } from '@/lib/crm-themes';

const ROOT = process.cwd();

function source(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8');
}

describe('Aether Light theme tokens', () => {
  it('maps Tailwind primary colors to runtime theme variables', () => {
    const config = source('tailwind.config.ts');
    expect(config).toContain('rgb(var(--primary-${shade}-rgb) / <alpha-value>)');
    expect(config).toContain('rgb(var(--primary-500-rgb) / <alpha-value>)');
  });

  it('keeps the default purple palette and provides distinct preset ramps', () => {
    expect(DEFAULT_CRM_THEME).toBe('purple');
    expect(CRM_THEME_IDS).toEqual(['purple', 'blue', 'green', 'orange', 'red']);
    expect(getPrimaryRamp('purple')[500]).toBe('109 74 255');
    expect(getPrimaryRamp('blue')[500]).toBe('29 99 216');
    expect(getPrimaryRamp('green')[500]).toBe('24 131 82');
    expect(getPrimaryRamp('orange')[500]).toBe('180 83 9');
    expect(getPrimaryRamp('red')[500]).toBe('199 55 72');
  });

  it('keeps the approved base palette and accessibility colors', () => {
    const config = source('tailwind.config.ts');
    const css = source('src/app/globals.css');
    const themes = source('src/lib/crm-themes.ts');
    const palette = `${config}\n${css}\n${themes}`;
    for (const token of [
      '#F6F7FB',
      '#FFFFFF',
      '#F1F4F9',
      '#E6EAF2',
      '#182132',
      '#5D6B82',
      '#5C6E86',
      '#6D4AFF',
      '#5837D8',
      '#EEE9FF',
      '#2E1A72',
      '#1F9D61',
      '#D97706',
      '#E24B5A',
      '#2F7DF6',
    ]) {
      expect(palette, `missing token ${token}`).toContain(token);
    }
  });

  it('keeps global styles light with accessible focus ring and error contrast', () => {
    const css = source('src/app/globals.css');
    expect(css).toContain('color-scheme: light');
    expect(css).toContain('Manrope');
    expect(css).toContain('Inter');
    expect(css).not.toContain('rgba(163,177,198');
    expect(css).toContain('.bg-error-container');
    expect(css).toContain('--error-600');
    expect(css).toContain('prefers-reduced-motion');
  });

  it('keeps shell and primitive files free of ad-hoc arbitrary box-shadow literals', () => {
    for (const path of ['src/components/AppShell.tsx', 'src/components/EasyShell.tsx', 'src/components/ui.tsx']) {
      expect(source(path), `${path} should use token shadows, not arbitrary literals`).not.toMatch(/shadow-\[(?!inset_3px)/);
    }
  });
});
