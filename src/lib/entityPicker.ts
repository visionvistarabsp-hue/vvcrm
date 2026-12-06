/**
 * Pure helpers behind the lead/customer autocomplete.
 *
 * Kept free of React and database imports so the selection, keyboard and
 * submission rules can be unit-tested in the plain Node test environment.
 */

export type PickedEntity = { kind: 'lead' | 'customer'; id: string; label: string; meta?: string } | null;

export interface LeadHit {
  id: string;
  name: string;
  leadNo: string;
  phone?: string | null;
  status: string;
  ownerName?: string | null;
}

export interface CustomerHit {
  id: string;
  name: string;
  phone?: string | null;
  customerNo?: string | null;
}

export interface SearchHits {
  leads?: LeadHit[];
  customers?: CustomerHit[];
}

export type FlatHit =
  | { kind: 'lead'; id: string; label: string; meta: string; status: string; phone: string | null; leadNo: string }
  | { kind: 'customer'; id: string; label: string; meta: string; phone: string | null; customerNo: string | null };

/** Nothing is highlighted until the user explicitly arrows down or hovers. */
export const INITIAL_ACTIVE_INDEX = -1;

/** Flatten the grouped API response into the order shown in the dropdown. */
export function flattenHits(hits: SearchHits): FlatHit[] {
  const leadHits: FlatHit[] = (hits.leads ?? []).map((l) => ({
    kind: 'lead',
    id: l.id,
    label: l.name,
    meta: [l.leadNo, l.phone, l.ownerName ?? 'unassigned'].filter(Boolean).join(' · '),
    status: l.status,
    phone: l.phone ?? null,
    leadNo: l.leadNo,
  }));
  const customerHits: FlatHit[] = (hits.customers ?? []).map((c) => ({
    kind: 'customer',
    id: c.id,
    label: c.name,
    meta: c.phone || c.customerNo || 'customer',
    phone: c.phone ?? null,
    customerNo: c.customerNo ?? null,
  }));
  return [...leadHits, ...customerHits];
}

/** Turn a highlighted dropdown row into a stored selection (real id + type). */
export function hitToPicked(hit: FlatHit): NonNullable<PickedEntity> {
  return { kind: hit.kind, id: hit.id, label: hit.label, meta: hit.meta };
}

/**
 * Move the highlighted option, wrapping around. Returns -1 when there are no
 * options, and starts at the first/last option when nothing is highlighted yet.
 */
export function nextActiveIndex(current: number, delta: number, length: number): number {
  if (length <= 0) return -1;
  const start = current < 0 ? (delta > 0 ? -1 : 0) : current;
  return (start + delta + length) % length;
}

/**
 * Typing in the search box invalidates any previous selection. Arbitrary text
 * is never a selection, so a non-empty query always clears the picked record.
 */
export function selectionAfterTyping(current: PickedEntity, text: string): PickedEntity {
  return text.length > 0 ? null : current;
}

/** The state the autocomplete input renders from. */
export interface EntityPickerState {
  picked: PickedEntity;
  query: string;
}

/**
 * The value shown inside the original input.
 *
 * A selected record's name is rendered in the input itself (so the placeholder
 * disappears); otherwise the raw search query is shown.
 */
export function pickerInputValue(state: EntityPickerState): string {
  return state.picked ? state.picked.label : state.query;
}

/** Apply a dropdown selection: store the real id/type and clear the query. */
export function pickerPick(state: EntityPickerState, hit: FlatHit): EntityPickerState {
  return { picked: hitToPicked(hit), query: '' };
}

/**
 * Apply an edit to the search input. Any text typed while a record is selected
 * invalidates that record, so a stale selection can never be submitted.
 */
export function pickerQueryChange(state: EntityPickerState, text: string): EntityPickerState {
  return { picked: selectionAfterTyping(state.picked, text), query: text };
}

/** Clear the selection and restore the empty search input. */
export function pickerClear(): EntityPickerState {
  return { picked: null, query: '' };
}

/** The ids an API expects, derived from the picked record. */
export function entityIds(picked: PickedEntity): { leadId?: string; customerId?: string } {
  if (!picked) return {};
  return picked.kind === 'lead' ? { leadId: picked.id } : { customerId: picked.id };
}

/** The ids the follow-up API expects, derived from the picked record. */
export function followupEntityIds(picked: PickedEntity): { leadId?: string; customerId?: string } {
  return entityIds(picked);
}