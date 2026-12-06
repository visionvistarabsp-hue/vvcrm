# Customer Row Actions Implementation Plan

## REQUIRED SUB-SKILL (manual fallback)
Use `superpowers:subagent-driven-development` (recommended) for task-by-task implementation. If unavailable, use `superpowers:executing-plans` as the manual fallback. This plan was written manually because `writing-plans` is unavailable.

**Goal:** Add permission-aware inline `Edit` and `Delete` actions to each row on `http://localhost:3000/customers`. Editing updates only `name`, `phone`, and `email` through the existing `PATCH /api/customers/[id]` route. Deleting uses the existing hard-delete `DELETE /api/customers/[id]` route after explicit confirmation and shows clear inline errors when the server blocks the delete.

**Architecture:** Keep `CustomersPage()` in `C:\Users\User\Music\crm\src\app\(app)\customers\page.tsx` as the page-level owner of list state, auth state, edit state, and delete state. Add exported pure helpers in the same client module for deterministic tests: `canCustomerAction`, `toNullableText`, `customerEditErrorMessage`, and `customerDeleteErrorMessage`. Add one `Actions` column to the existing `Table`. Add two local dialogs, `EditCustomerDialog` and `DeleteCustomerDialog`, from existing UI primitives. Reuse `fetcher`, `useApi`, `Dialog`, `Field`, `Input`, `Button`, and the existing `onSaved`/`onDeleted` refresh callback pattern. Do not add routes, services, schema changes, dependencies, shared UI changes, or toast infrastructure.

**Tech Stack:** Next.js App Router, React/TypeScript, Tailwind CSS with existing clay tokens, shadcn-style local UI primitives, Vitest with `environment: 'node'`.

## Global Constraints
- Do not implement until this plan is explicitly approved.
- Do not commit; the working tree is already dirty and the user has not asked for a commit.
- Do not add code comments unless asked.
- Do not add temporary marker words or placeholder text.
- Do not change `C:\Users\User\Music\crm\src\components\ui.tsx`, `C:\Users\User\Music\crm\src\app\globals.css`, or `C:\Users\User\Music\crm\tailwind.config.ts`.
- Do not change `/api/customers`, `/api/customers/[id]`, auth, roles, permissions, database schema, migrations, services, validators, or dependencies.
- Do not import `hasPermission` from `@/lib/api` into client code; that module imports `NextRequest`, `NextResponse`, and server auth.
- Do not render a separate error for `/api/auth/me`; while permissions are unknown or that request fails, hide actions and keep the list usable.
- Do not optimistically remove a row on delete failure.
- Do not precheck bookings/payments or introduce soft delete.
- Do not use toast notifications.
- Do not change `q`, `ownerId`, or `page` when refreshing after edit/delete.
- Verification commands must run sequentially. Do not run `typecheck` concurrently with `build`.
- Do not print or share `.env` values, credentials, tokens, `CRON_SECRET`, Meta token values, or admin login details.
- Do not run `npm run check:meta`; it is expected to fail with empty Meta token values and is out of scope.
- `rg` is unavailable; use `grep` with `include` when searching.

---

## Task 0: Restore dependencies and confirm starting point

- [ ] **Step 1: Restore dependencies**

Run:

```powershell
npm install
```

Expected: `node_modules` restored from the lockfile; no dependency changes committed.

- [ ] **Step 2: Confirm the existing test suite starts from a clean baseline**

Run:

```powershell
npm test -- src/tests/dashboardClientImports.test.ts
```

Expected: `2 tests passed`.

- [ ] **Step 3: Stop if the baseline fails**

If this baseline fails, fix only the dependency/import environment needed to make it pass. Do not start row-action work.

---

## Task 1: Write failing tests for customer row-action helpers

**Files:**

- Create: `C:\Users\User\Music\crm\src\tests\customerRowActions.test.ts`

- [ ] **Step 1: Create the test file with this exact content**

```ts
import { describe, expect, it, vi } from 'vitest'

vi.mock('next/link', () => ({
  default: ({ children }: { children: React.ReactNode }) => children,
}))

vi.mock('@/lib/useApi', () => ({
  useApi: () => ({ data: null, error: null, loading: false, reload: vi.fn() }),
}))

vi.mock('@/lib/fetcher', () => ({
  ApiErrorView: () => null,
  fetcher: vi.fn(),
}))

vi.mock('@/components/ui', () => ({
  Button: () => null,
  Dialog: () => null,
  EmptyState: () => null,
  Field: () => null,
  Input: () => null,
  PageHeader: () => null,
  Pagination: () => null,
  Spinner: () => null,
  Table: () => null,
}))

import {
  canCustomerAction,
  customerDeleteErrorMessage,
  customerEditErrorMessage,
  toNullableText,
} from '@/app/(app)/customers/page'

describe('customer row action helpers', () => {
  it('allows super admins', () => {
    expect(canCustomerAction({ user: { isSuperAdmin: true, permissions: [] } }, 'customers.delete')).toBe(true)
  })

  it('uses explicit permissions', () => {
    expect(canCustomerAction({ user: { isSuperAdmin: false, permissions: ['customers.update'] } }, 'customers.update')).toBe(true)
    expect(canCustomerAction({ user: { isSuperAdmin: false, permissions: ['customers.update'] } }, 'customers.delete')).toBe(false)
  })

  it('hides actions without usable auth data', () => {
    expect(canCustomerAction(null, 'customers.update')).toBe(false)
    expect(canCustomerAction({ user: null }, 'customers.update')).toBe(false)
    expect(canCustomerAction({ user: { isSuperAdmin: false } }, 'customers.update')).toBe(false)
  })

  it('normalizes optional text', () => {
    expect(toNullableText('  ')).toBe(null)
    expect(toNullableText(' 123 ')).toBe('123')
  })

  it('maps edit errors', () => {
    expect(customerEditErrorMessage(Object.assign(new Error('denied'), { status: 403 }))).toBe("You don’t have permission to edit customers.")
    expect(customerEditErrorMessage(Object.assign(new Error('missing'), { status: 404 }))).toBe('Customer not found; refresh the list.')
    expect(customerEditErrorMessage(Object.assign(new Error('Invalid email'), { status: 422 }))).toBe('Invalid email')
    expect(customerEditErrorMessage(Object.assign(new Error('Request failed (422)'), { status: 422 }))).toBe('Check the entered details and try again.')
    expect(customerEditErrorMessage(Object.assign(new Error('Request failed (400)'), { status: 400 }))).toBe('Check the entered details and try again.')
    expect(customerEditErrorMessage(Object.assign(new Error('boom'), { status: 500 }))).toBe("Couldn’t save this customer. Try again.")
  })

  it('maps delete errors', () => {
    expect(customerDeleteErrorMessage(Object.assign(new Error('denied'), { status: 403 }))).toBe("You don’t have permission to delete customers.")
    expect(customerDeleteErrorMessage(Object.assign(new Error('missing'), { status: 404 }))).toBe('Customer not found; refresh the list.')
    expect(customerDeleteErrorMessage(Object.assign(new Error('boom'), { status: 500 }))).toBe("Couldn’t delete this customer. It may still be referenced by bookings or payments.")
  })
})
```

- [ ] **Step 2: Run the new test to confirm it fails**

Run:

```powershell
npm test -- src/tests/customerRowActions.test.ts
```

Expected: RED. Failure should report missing named exports such as `canCustomerAction`, `toNullableText`, `customerEditErrorMessage`, or `customerDeleteErrorMessage`.

- [ ] **Step 3: If module import fails instead of missing exports**

Keep the mock factories inline as `() => null` or `vi.fn()`; do not reference outer variables from a mock factory. Do not change the helper contract.

---

## Task 2: Implement pure helpers in the customers page

**Files:**

- Modify: `C:\Users\User\Music\crm\src\app\(app)\customers\page.tsx`

- [ ] **Step 1: Add these exports after the imports and before `type Customer`**

```ts
export type CustomerActionMe = {
  user?: {
    isSuperAdmin?: boolean;
    permissions?: string[];
  } | null;
} | null;

export function canCustomerAction(me: CustomerActionMe, perm: string): boolean {
  const user = me?.user;
  return Boolean(user?.isSuperAdmin || user?.permissions?.includes(perm));
}

export function toNullableText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function customerEditErrorMessage(error: unknown): string {
  const status = (error as { status?: unknown } | null)?.status;
  const message = error instanceof Error ? error.message : '';
  if (status === 403) return "You don’t have permission to edit customers.";
  if (status === 404) return 'Customer not found; refresh the list.';
  if ((status === 400 || status === 422) && message && !message.startsWith('Request failed (')) return message;
  if (status === 400 || status === 422) return 'Check the entered details and try again.';
  return "Couldn’t save this customer. Try again.";
}

export function customerDeleteErrorMessage(error: unknown): string {
  const status = (error as { status?: unknown } | null)?.status;
  if (status === 403) return "You don’t have permission to delete customers.";
  if (status === 404) return 'Customer not found; refresh the list.';
  return "Couldn’t delete this customer. It may still be referenced by bookings or payments.";
}
```

- [ ] **Step 2: Run the focused test to confirm it passes**

Run:

```powershell
npm test -- src/tests/customerRowActions.test.ts
```

Expected: all tests pass.

---

## Task 3: Add auth state and permission-aware action cells

**Files:**

- Modify: `C:\Users\User\Music\crm\src\app\(app)\customers\page.tsx`

- [ ] **Step 1: Add auth and action state in `CustomersPage()`**

Immediately after the existing `useApi<{ items: Customer[]; total: number }>(url, ...)` line, add:

```ts
const { data: me, loading: meLoading } = useApi<CustomerActionMe>('/api/auth/me');
const actionsVisible = !meLoading && Boolean(me?.user);
const canEdit = canCustomerAction(me, 'customers.update');
const canDelete = canCustomerAction(me, 'customers.delete');
const [editTarget, setEditTarget] = useState<Customer | null>(null);
const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);
```

Expected: `/api/auth/me` is fetched once for this page; no visible error is added when it fails.

- [ ] **Step 2: Add the `Actions` column header**

Replace:

```ts
<Table head={['Customer', 'Contact', 'Lead', 'Owner', 'Created']}>
```

With:

```ts
<Table head={['Customer', 'Contact', 'Lead', 'Owner', 'Created', 'Actions']}>
```

- [ ] **Step 3: Add the action cell after the `Created` cell**

After:

```tsx
<td className="td text-ink-faint">{new Date(c.createdAt).toLocaleDateString('en-IN')}</td>
```

Add:

```tsx
<td className="td">
  {actionsVisible && (
    <div className="flex items-center gap-2">
      {canEdit && <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setEditTarget(c)}>Edit</Button>}
      {canDelete && <Button variant="danger" className="px-2 py-1 text-xs" onClick={() => setDeleteTarget(c)}>Delete</Button>}
    </div>
  )}
</td>
```

Expected: admins/super admins see both buttons, team leaders see only `Edit`, users without either permission see none, and a loading/failed auth request renders none.

- [ ] **Step 4: Mount the dialogs at the bottom of `CustomersPage()`**

After the existing `<CustomerDialog ... />`, add:

```tsx
{editTarget && (
  <EditCustomerDialog
    key={editTarget.id}
    customer={editTarget}
    onClose={() => setEditTarget(null)}
    onSaved={() => { setEditTarget(null); reload(); }}
  />
)}
{deleteTarget && (
  <DeleteCustomerDialog
    key={deleteTarget.id}
    customer={deleteTarget}
    onClose={() => setDeleteTarget(null)}
    onDeleted={() => { setDeleteTarget(null); reload(); }}
  />
)}
```

Expected: successful edit/delete closes the dialog and refreshes the existing `url`; query, `ownerId`, and page remain unchanged.

---

## Task 4: Implement `EditCustomerDialog`

**Files:**

- Modify: `C:\Users\User\Music\crm\src\app\(app)\customers\page.tsx`

- [ ] **Step 1: Append this component after `CustomerDialog`**

```tsx
function EditCustomerDialog({ customer, onClose, onSaved }: { customer: Customer | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    name: customer?.name ?? '',
    phone: customer?.phone ?? '',
    email: customer?.email ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = form.name.trim();
    if (!name) {
      setError('Enter the customer name.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await fetcher(`/api/customers/${customer?.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name,
          phone: toNullableText(form.phone),
          email: toNullableText(form.email),
        }),
      });
      onSaved();
    } catch (err) {
      setError(customerEditErrorMessage(err));
      setSaving(false);
    }
  };

  if (!customer) return null;

  return (
    <Dialog open onClose={onClose} title="Edit customer"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={submit} loading={saving}>Save</Button></>}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Full name"><Input value={form.name} onChange={set('name')} required autoFocus placeholder="Customer name" /></Field>
        <Field label="Phone"><Input value={form.phone} onChange={set('phone')} placeholder="+91 …" /></Field>
        <Field label="Email"><Input type="email" value={form.email} onChange={set('email')} placeholder="Optional" /></Field>
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      </form>
    </Dialog>
  );
}
```

Expected: save sends only `name`, `phone`, and `email`; blank phone/email become `null`; dialog stays open on failure.

---

## Task 5: Implement `DeleteCustomerDialog`

**Files:**

- Modify: `C:\Users\User\Music\crm\src\app\(app)\customers\page.tsx`

- [ ] **Step 1: Append this component after `EditCustomerDialog`**

```tsx
function DeleteCustomerDialog({ customer, onClose, onDeleted }: { customer: Customer | null; onClose: () => void; onDeleted: () => void }) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setDeleting(true);
    setError(null);
    try {
      await fetcher(`/api/customers/${customer?.id}`, { method: 'DELETE' });
      onDeleted();
    } catch (err) {
      setError(customerDeleteErrorMessage(err));
      setDeleting(false);
    }
  };

  if (!customer) return null;

  return (
    <Dialog open onClose={onClose} title="Delete customer"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" onClick={submit} loading={deleting}>Delete</Button></>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-muted">
          Delete <span className="font-semibold text-ink">{customer.name}</span> ({customer.customerNo})? This removes the customer permanently.
        </p>
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      </div>
    </Dialog>
  );
}
```

Expected: cancel leaves the row untouched; confirm calls hard delete; FK-blocked delete shows the generic inline error and the row remains.

---

## Task 6: Manual UAT

- [ ] **Step 1: Log in with an approved account**

Use an approved admin account and the active dev server. Do not enable demo mode and do not bypass auth.

- [ ] **Step 2: Verify permission visibility**

On `/customers`, confirm:
- admin/super admin sees `Edit` and `Delete`;
- team leader sees only `Edit`;
- an authenticated user without `customers.update` or `customers.delete` sees none;
- a loading or failed `/api/auth/me` request does not block the list.

- [ ] **Step 3: Verify edit**

Open `Edit`, confirm the name field receives focus, change phone/email, save, and confirm the dialog closes and the list refreshes with new values.

- [ ] **Step 4: Verify blank optional fields**

Clear email, save, and confirm the row no longer shows an email.

- [ ] **Step 5: Verify delete**

Open `Delete`, confirm the dialog shows the customer name and `customerNo`, press `Cancel` and confirm the row remains, then delete a safe customer and confirm the row disappears.

- [ ] **Step 6: Verify delete failure**

Delete a customer referenced by bookings/payments and confirm the inline generic error appears while the row remains.

- [ ] **Step 7: Verify responsive behavior**

At a narrow viewport, confirm the new column stays within the existing table wrapper and no new page-level horizontal scrolling is introduced.

---

## Task 7: Full verification

- [ ] **Step 1: Focused tests**

Run:

```powershell
npm test -- src/tests/customerRowActions.test.ts
```

Expected: all tests pass.

- [ ] **Step 2: Full tests**

Run:

```powershell
$env:NODE_OPTIONS="--require=/tmp/opencode/pg-preload.cjs"; npm test
```

Expected: no new failures.

- [ ] **Step 3: Lint**

Run:

```powershell
npm run lint
```

Expected: clean.

- [ ] **Step 4: Typecheck**

Run:

```powershell
npm run typecheck
```

Expected: clean.

- [ ] **Step 5: Build**

Run:

```powershell
npm run build
```

Expected: successful production build.

- [ ] **Step 6: Final self-review checklist**

Confirm:
- no temporary marker words or placeholder text;
- no code comments;
- no server-only imports in the client page;
- no route/service/schema/validator/auth/dependency changes;
- no toast system or shared UI primitive changes;
- no commit.
