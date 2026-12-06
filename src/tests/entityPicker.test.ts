import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import EntityPicker from '@/components/EntityPicker';
import {
  flattenHits,
  hitToPicked,
  nextActiveIndex,
  selectionAfterTyping,
  followupEntityIds,
  entityIds,
  pickerInputValue,
  pickerPick,
  pickerQueryChange,
  pickerClear,
  INITIAL_ACTIVE_INDEX,
} from '@/lib/entityPicker';

describe('flattenHits', () => {
  it('flattens leads before customers and carries real ids', () => {
    const flat = flattenHits({
      leads: [{ id: 'l1', name: 'Riya', leadNo: 'LD-02', phone: '98765', status: 'NEW', ownerName: 'Alice' }],
      customers: [{ id: 'c1', name: 'Priya', phone: '900', customerNo: 'CUST-1' }],
    });

    expect(flat.map((h) => h.kind)).toEqual(['lead', 'customer']);
    expect(flat[0]).toMatchObject({ kind: 'lead', id: 'l1', label: 'Riya', leadNo: 'LD-02' });
    expect(flat[0].meta).toContain('LD-02');
    expect(flat[0].meta).toContain('98765');
    expect(flat[1]).toMatchObject({ kind: 'customer', id: 'c1', label: 'Priya' });
    expect(flat[1].meta).toContain('900');
  });

  it('tolerates a missing group', () => {
    expect(flattenHits({ leads: [{ id: 'l1', name: 'A', leadNo: 'LD-01', status: 'NEW' }] })).toHaveLength(1);
    expect(flattenHits({})).toEqual([]);
  });
});

describe('selection', () => {
  const lead = flattenHits({ leads: [{ id: 'l1', name: 'Riya', leadNo: 'LD-02', status: 'NEW' }] })[0];
  const customer = flattenHits({ customers: [{ id: 'c1', name: 'Priya', phone: '900', customerNo: 'C1' }] })[0];

  it('stores real id and entity type separately from the label', () => {
    expect(hitToPicked(lead)).toEqual({ kind: 'lead', id: 'l1', label: 'Riya', meta: 'LD-02 · unassigned' });
    expect(hitToPicked(customer)).toMatchObject({ kind: 'customer', id: 'c1', label: 'Priya' });
  });

  it('submits leadId for leads and customerId for customers', () => {
    expect(followupEntityIds(hitToPicked(lead))).toEqual({ leadId: 'l1' });
    expect(followupEntityIds(hitToPicked(customer))).toEqual({ customerId: 'c1' });
  });

  it('never submits ids without a selection (arbitrary text is not a record)', () => {
    expect(followupEntityIds(null)).toEqual({});
  });

  it('clears the selection when the search text is edited', () => {
    const picked = hitToPicked(lead);
    expect(selectionAfterTyping(picked, 'Riya')).toBeNull();
    expect(selectionAfterTyping(picked, '')).toBe(picked);
  });
});

describe('keyboard navigation', () => {
  it('does not auto-select the first result', () => {
    expect(INITIAL_ACTIVE_INDEX).toBe(-1);
  });

  it('moves down/up with wrapping and handles empty lists', () => {
    expect(nextActiveIndex(-1, 1, 3)).toBe(0);
    expect(nextActiveIndex(0, 1, 3)).toBe(1);
    expect(nextActiveIndex(2, 1, 3)).toBe(0);
    expect(nextActiveIndex(-1, -1, 3)).toBe(2);
    expect(nextActiveIndex(0, -1, 3)).toBe(2);
    expect(nextActiveIndex(0, 1, 0)).toBe(-1);
  });

  it('requires explicit selection among multiple matches', () => {
    const flat = flattenHits({
      leads: [
        { id: 'l1', name: 'A', leadNo: 'LD-02', status: 'NEW' },
        { id: 'l2', name: 'B', leadNo: 'LD-0205', status: 'NEW' },
      ],
    });

    expect(flat).toHaveLength(2);
    expect(INITIAL_ACTIVE_INDEX).toBe(-1);
    expect(nextActiveIndex(INITIAL_ACTIVE_INDEX, 1, flat.length)).toBe(0);
  });
});

describe('picker input state', () => {
  const leadHit = flattenHits({ leads: [{ id: 'l1', name: 'Riya', leadNo: 'LD-02', status: 'NEW' }] })[0];
  const customerHit = flattenHits({ customers: [{ id: 'c1', name: 'Priya', phone: '900', customerNo: 'C1' }] })[0];
  const leadPicked = hitToPicked(leadHit);
  const customerPicked = hitToPicked(customerHit);

  it('shows the selected name inside the input after a pick', () => {
    const state = pickerPick({ picked: null, query: 'Riy' }, leadHit);

    expect(state.picked).toMatchObject({ kind: 'lead', id: 'l1', label: 'Riya' });
    expect(state.query).toBe('');
    expect(pickerInputValue(state)).toBe('Riya');
  });

  it('shows the raw query while nothing is selected', () => {
    expect(pickerInputValue({ picked: null, query: 'Riy' })).toBe('Riy');
  });

  it('clears the selection and restores the empty input', () => {
    const state = pickerClear();

    expect(state.picked).toBeNull();
    expect(state.query).toBe('');
    expect(pickerInputValue(state)).toBe('');
  });

  it('typing a different search invalidates the previous selection', () => {
    const state = pickerQueryChange({ picked: leadPicked, query: '' }, 'Priya');

    expect(state.picked).toBeNull();
    expect(state.query).toBe('Priya');
    expect(pickerInputValue(state)).toBe('Priya');
  });

  it('submits the correct lead/customer id and type', () => {
    expect(entityIds(leadPicked)).toEqual({ leadId: 'l1' });
    expect(entityIds(customerPicked)).toEqual({ customerId: 'c1' });
    expect(followupEntityIds(customerPicked)).toEqual({ customerId: 'c1' });
  });

  it('never submits an id without a selection', () => {
    expect(entityIds(null)).toEqual({});
    expect(entityIds(pickerQueryChange({ picked: leadPicked, query: '' }, 'x').picked)).toEqual({});
  });
});

describe('EntityPicker rendering', () => {
  const lead = hitToPicked(
    flattenHits({ leads: [{ id: 'l1', name: 'Riya Sharma', leadNo: 'LD-02', status: 'NEW' }] })[0],
  );

  it('renders the selected name inside the input and omits the placeholder', () => {
    const html = renderToStaticMarkup(createElement(EntityPicker, { value: lead, onChange: () => {} }));

    expect(html).toContain('value="Riya Sharma"');
    expect(html).not.toContain('placeholder=');
  });

  it('shows the placeholder when nothing is selected', () => {
    const html = renderToStaticMarkup(createElement(EntityPicker, { value: null, onChange: () => {} }));

    expect(html).toContain('value=""');
    expect(html).toContain('placeholder="Search by name, phone or lead no…"');
  });

  it('offers a clear control while a record is selected', () => {
    const html = renderToStaticMarkup(createElement(EntityPicker, { value: lead, onChange: () => {} }));

    expect(html).toContain('aria-label="Clear selection"');
  });
});