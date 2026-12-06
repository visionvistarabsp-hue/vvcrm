'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button, Dialog, Field, Select } from '@/components/ui';
import { fetcher } from '@/lib/fetcher';
import { leadStatusOptions, type Me } from '@/lib/leadUi';

export type LeadActionMode = 'status' | 'assign' | 'delete';

type UserOption = { id: string; name: string; role: string };

type Props = {
  open: boolean;
  mode: LeadActionMode | null;
  leadIds: string[];
  leadLabel?: string;
  currentStatus?: string;
  me: Me;
  users: UserOption[];
  onClose: () => void;
  onDone: () => void;
};

export default function LeadActionsDialog({
  open,
  mode,
  leadIds,
  leadLabel,
  currentStatus,
  me,
  users,
  onClose,
  onDone,
}: Props) {
  const [status, setStatus] = useState('');
  const [userId, setUserId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ updated: number; skipped: string[] } | null>(null);

  useEffect(() => {
    if (open) {
      setStatus('');
      setUserId('');
      setError(null);
      setResult(null);
    }
  }, [open, mode, currentStatus]);

  const options = useMemo(
    () => leadStatusOptions(currentStatus, me?.user?.role),
    [currentStatus, me?.user?.role],
  );
  const title = mode === 'delete' ? 'Delete lead' : mode === 'assign' ? 'Assign leads' : 'Change status';
  const canSubmit = mode === 'delete' ? true : mode === 'assign' ? Boolean(userId) : Boolean(status);

  const run = async () => {
    if (!mode || !canSubmit) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      if (mode === 'delete') {
        await fetcher(`/api/leads/${leadIds[0]}`, { method: 'DELETE' });
        onDone();
        onClose();
        return;
      }

      let updated = 0;
      const skipped: string[] = [];
      for (const id of leadIds) {
        try {
          if (mode === 'assign') {
            await fetcher(`/api/leads/${id}/assign`, {
              method: 'POST',
              body: JSON.stringify({ userId }),
            });
          } else {
            await fetcher(`/api/leads/${id}/status`, {
              method: 'POST',
              body: JSON.stringify({ status }),
            });
          }
          updated += 1;
        } catch (err) {
          skipped.push((err as Error).message);
        }
      }

      setResult({ updated, skipped });
      onDone();
      if (skipped.length === 0) onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button
            variant={mode === 'delete' ? 'danger' : 'primary'}
            loading={busy}
            disabled={!canSubmit}
            onClick={run}
          >
            {mode === 'delete' ? 'Delete' : mode === 'assign' ? 'Assign' : 'Apply status'}
          </Button>
        </>
      }
    >
      {mode === 'delete' ? (
        <p className="text-body-md text-ink-muted">
          Permanently delete {leadLabel ? `the lead “${leadLabel}”` : 'this lead'}? This cannot be undone.
        </p>
      ) : mode === 'assign' ? (
        <Field label="Assign to">
          <Select value={userId} onChange={(e) => setUserId(e.target.value)}>
            <option value="">Select user…</option>
            {users.map((user) => (
              <option key={user.id} value={user.id}>
                {user.name} ({user.role.replace(/_/g, ' ')})
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <Field label={`Status for ${leadIds.length} lead${leadIds.length === 1 ? '' : 's'}`}>
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Select status…</option>
            {options.map((option) => (
              <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>
            ))}
          </Select>
        </Field>
      )}

      {error && <p role="alert" className="mt-4 rounded-md bg-error-container px-3 py-2 text-sm text-error">{error}</p>}
      {result && (
        <div className="mt-4 rounded-md border border-outline-variant bg-surface-container px-3 py-2 text-sm text-ink-muted">
          <p>{result.updated} updated{result.skipped.length ? `, ${result.skipped.length} skipped` : ''}.</p>
          {result.skipped.length > 0 && (
            <ul className="mt-2 list-disc pl-4">
              {result.skipped.map((message, index) => <li key={index}>{message}</li>)}
            </ul>
          )}
        </div>
      )}
    </Dialog>
  );
}
