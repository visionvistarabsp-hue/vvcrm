'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Search, UserRound, UsersRound, X } from 'lucide-react';
import { cn, Spinner, StatusBadge } from '@/components/ui';
import { fetcher } from '@/lib/fetcher';
import {
  flattenHits,
  nextActiveIndex,
  pickerClear,
  pickerInputValue,
  pickerPick,
  pickerQueryChange,
  INITIAL_ACTIVE_INDEX,
  type FlatHit,
  type PickedEntity,
  type SearchHits,
} from '@/lib/entityPicker';

export type Picked = PickedEntity;

/** `datetime-local` needs a local-time string, not an ISO/UTC one. */
export function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Searchable lead/customer selector with YouTube-style autocomplete.
 *
 * The input is always editable. Picking a row stores the real database id and
 * entity type; typing afterwards clears that selection so arbitrary text can
 * never be mistaken for a record.
 */
export default function EntityPicker({
  value,
  onChange,
  label = 'Lead or customer',
  hint,
  autoFocus,
}: {
  value: Picked;
  onChange: (v: Picked) => void;
  label?: string;
  hint?: string;
  autoFocus?: boolean;
}) {
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [hits, setHits] = useState<SearchHits>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(INITIAL_ACTIVE_INDEX);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const flat = useMemo(() => flattenHits(hits), [hits]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    if (value || debounced.length < 2) {
      setHits({});
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetcher<SearchHits>(`/api/search?q=${encodeURIComponent(debounced)}&scope=people&limit=6`)
      .then((d) => {
        if (cancelled) return;
        setHits({ leads: d.leads ?? [], customers: d.customers ?? [] });
        setOpen(true);
      })
      .catch((err) => {
        if (cancelled) return;
        setHits({});
        setError((err as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debounced, value]);

  // A fresh result set never keeps a stale highlight: nothing is auto-selected.
  useEffect(() => {
    setActiveIndex(INITIAL_ACTIVE_INDEX);
  }, [hits]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const pick = (hit: FlatHit) => {
    const next = pickerPick({ picked: value, query: q }, hit);
    onChange(next.picked);
    setQ(next.query);
    setDebounced(next.query);
    setOpen(false);
    setActiveIndex(INITIAL_ACTIVE_INDEX);
  };

  const clear = () => {
    const next = pickerClear();
    onChange(next.picked);
    setQ(next.query);
    setDebounced(next.query);
    setOpen(false);
    setActiveIndex(INITIAL_ACTIVE_INDEX);
    inputRef.current?.focus();
  };

  const handleQueryChange = (text: string) => {
    // Editing the search after a selection clears the previous record so the
    // wrong customer/lead can never be submitted.
    const next = pickerQueryChange({ picked: value, query: q }, text);
    if (next.picked !== value) onChange(next.picked);
    setQ(next.query);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) setOpen(true);
      setActiveIndex((i) => nextActiveIndex(i, 1, flat.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) setOpen(true);
      setActiveIndex((i) => nextActiveIndex(i, -1, flat.length));
    } else if (e.key === 'Enter') {
      if (open && activeIndex >= 0 && flat[activeIndex]) {
        e.preventDefault();
        pick(flat[activeIndex]);
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  const total = flat.length;
  const showDropdown = open && (debounced.length >= 2 || loading);

  return (
    <div>
      <span className="mb-1.5 block text-sm font-semibold text-ink-muted">
        {label} <span className="text-rose-500">*</span>
      </span>

      <div ref={boxRef} className="relative">
        <div className="relative">
          <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-faint" />
          <input
            ref={inputRef}
            className={cn('input !pl-12', (loading || value) && 'pr-12')}
            value={pickerInputValue({ picked: value, query: q })}
            onChange={(e) => handleQueryChange(e.target.value)}
            onKeyDown={onKeyDown}
            onFocus={(e) => {
              // Selecting the existing name on focus makes a new search replace
              // it cleanly instead of appending to the old value.
              if (value) e.target.select();
              if (debounced.length >= 2) setOpen(true);
            }}
            autoFocus={autoFocus}
            placeholder={value ? undefined : 'Search by name, phone or lead no…'}
            aria-label={label}
            autoComplete="off"
            role="combobox"
            aria-expanded={showDropdown}
            aria-controls="entity-picker-listbox"
            aria-autocomplete="list"
            aria-activedescendant={activeIndex >= 0 && flat[activeIndex] ? `entity-opt-${activeIndex}` : undefined}
          />
          {value ? (
            <button
              type="button"
              onClick={clear}
              aria-label="Clear selection"
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-ink-faint transition hover:bg-clay-deep hover:text-ink"
            >
              <X size={16} />
            </button>
          ) : loading ? (
            <Spinner className="absolute right-4 top-1/2 -translate-y-1/2 text-ink-faint" />
          ) : null}
        </div>

        {value && (
          <div className="mt-1.5 flex items-center gap-2 text-xs text-ink-faint">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-primary-100 text-primary-700">
              {value.kind === 'lead' ? <UsersRound size={13} /> : <UserRound size={13} />}
            </span>
            <span className="chip bg-emerald-100 text-emerald-800">{value.kind === 'lead' ? 'Lead' : 'Customer'}</span>
            <span className="truncate">{value.meta ?? value.kind}</span>
          </div>
        )}

        {showDropdown && (
          <div
            id="entity-picker-listbox"
            role="listbox"
            className="absolute z-30 mt-2 max-h-72 w-full overflow-y-auto rounded border border-outline-variant bg-surface p-2 shadow-pop animate-pop-in"
          >
            {error ? (
              <p role="alert" className="px-4 py-6 text-center text-sm font-medium text-rose-700">{error}</p>
            ) : loading && total === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-ink-faint">Searching…</p>
            ) : total === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-ink-faint">
                {debounced.length < 2 ? 'Type at least 2 characters.' : 'No matches found.'}
              </p>
            ) : (
              flat.map((hit, i) => {
                const prev = flat[i - 1];
                const showHeader = i === 0 || prev?.kind !== hit.kind;
                const active = i === activeIndex;
                const isLead = hit.kind === 'lead';
                return (
                  <div key={`${hit.kind}-${hit.id}`}>
                    {showHeader && (
                      <p className="section-label !px-3 !py-1.5">{isLead ? 'Leads' : 'Customers'}</p>
                    )}
                    <button
                      id={`entity-opt-${i}`}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onMouseEnter={() => setActiveIndex(i)}
                      onClick={() => pick(hit)}
                      className={cn(
                        'flex w-full items-center gap-3 rounded px-3 py-2.5 text-left transition-colors',
                        active ? 'bg-surface-container' : 'hover:bg-surface-container',
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-ink">{hit.label}</p>
                        <p className="truncate text-xs text-ink-faint">{hit.meta}</p>
                      </div>
                      {isLead ? (
                        <StatusBadge status={hit.status} />
                      ) : (
                        <span className="chip bg-emerald-100 text-emerald-800">Customer</span>
                      )}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {hint && <span className="mt-1.5 block text-xs text-ink-faint">{hint}</span>}
    </div>
  );
}

/** Compact read-only display of an already-picked entity (e.g. in a list row). */
export function PickedChip({ picked }: { picked: NonNullable<Picked> }) {
  return (
    <span className="chip bg-primary-100 text-primary-800">
      <Check size={14} />
      {picked.label}
    </span>
  );
}