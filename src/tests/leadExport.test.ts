import { describe, expect, it } from 'vitest';
import { csvCell, parseDateBound, toCsv } from '@/lib/utils';
import { buildLeadSearchParams, type LeadQuery } from '@/lib/leadUi';

const BASE: LeadQuery = {
  page: 1,
  pageSize: 25,
  status: '',
  owner: '',
  ownerId: '',
  duplicate: false,
  q: '',
  source: '',
  priority: '',
  projectId: '',
  from: '',
  to: '',
  sort: 'newest',
};

describe('csvCell', () => {
  it('quotes commas, quotes, and newlines', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('a"b')).toBe('"a""b"');
    expect(csvCell('a\nb')).toBe('"a\nb"');
  });

  it('prefixes formula-like cells', () => {
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('+91')).toBe("'+91");
    expect(csvCell('@cmd')).toBe("'@cmd");
    expect(csvCell('-2')).toBe("'-2");
  });

  it('renders null and undefined as empty', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
  });
});

describe('toCsv', () => {
  it('joins a header and escaped rows', () => {
    expect(toCsv(['a', 'b'], [['1', '2'], ['x,y', 'z"w']])).toBe('a,b\n1,2\n"x,y","z""w"');
  });
});

describe('parseDateBound', () => {
  it('expands date-only bounds to start and end of day', () => {
    expect(parseDateBound('2026-12-02', false)?.toISOString()).toBe(new Date('2026-12-02T00:00:00.000').toISOString());
    expect(parseDateBound('2026-12-02', true)?.toISOString()).toBe(new Date('2026-12-02T23:59:59.999').toISOString());
  });

  it('passes ISO datetimes through unchanged', () => {
    const iso = '2026-12-02T10:30:00.000Z';
    expect(parseDateBound(iso, true)?.toISOString()).toBe(iso);
  });

  it('returns undefined for empty or invalid text', () => {
    expect(parseDateBound('', true)).toBeUndefined();
    expect(parseDateBound(null, true)).toBeUndefined();
    expect(parseDateBound('not-a-date', false)).toBeUndefined();
  });
});

describe('buildLeadSearchParams', () => {
  it('builds the same parameters for list and export', () => {
    const sp = buildLeadSearchParams({
      ...BASE,
      page: 2,
      pageSize: 50,
      status: 'OPEN',
      owner: 'mine',
      ownerId: 'user-1',
      duplicate: true,
      q: 'riya',
      source: 'MANUAL',
      priority: 'HIGH',
      projectId: 'project-1',
      from: '2026-01-01',
      to: '2026-01-31',
      sort: 'name',
    });

    expect(sp.get('page')).toBe('2');
    expect(sp.get('pageSize')).toBe('50');
    expect(sp.get('status')).toBe('OPEN');
    expect(sp.get('owner')).toBe('mine');
    expect(sp.get('ownerId')).toBe('user-1');
    expect(sp.get('duplicate')).toBe('true');
    expect(sp.get('q')).toBe('riya');
    expect(sp.get('source')).toBe('MANUAL');
    expect(sp.get('priority')).toBe('HIGH');
    expect(sp.get('projectId')).toBe('project-1');
    expect(sp.get('from')).toBe('2026-01-01');
    expect(sp.get('to')).toBe('2026-01-31');
    expect(sp.get('sort')).toBe('name');
  });

  it('normalizes unknown sort values', () => {
    expect(buildLeadSearchParams({ ...BASE, sort: 'bad' }).get('sort')).toBe('newest');
  });
});
