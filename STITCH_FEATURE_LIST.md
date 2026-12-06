# SalesPoint CRM — Feature List

Verified against the source in `C:\Users\User\Music\crm` on 2026-12-01.
Note: the older `featurelist.txt` is stale (40 tables / 73 routes / 8 roles). Current source: **43 DB tables, 95 API route files, 35 pages, 34 services, 2 roles**.

---

## 1. Product snapshot

- **Name:** SalesPoint CRM (internal brand; docs still say "EstateFlow CRM")
- **Domain:** Real-estate sales CRM for Indian property sales teams — lead → follow-up → site visit → booking → collections → commission → payout.
- **Stack:** Next.js 15 App Router, React 19, TypeScript strict, Tailwind CSS 3, Radix primitives, Lucide icons, Recharts, Drizzle ORM + Neon PostgreSQL, Cloudflare R2 (local disk fallback), Zod, Vitest.
- **Two surfaces:** full desktop CRM with left sidebar, and a mobile-first "simple" field UI with bottom nav.
- **Roles:** `ADMIN` (owner/manager, full access) and `TEAM_LEADER` (sales/field user, scoped access). Exactly one ADMIN is allowed by DB constraint.

---

## 2. Screen inventory (what to design)

### Authenticated desktop CRM — `src/app/(app)/`

| # | Screen | Route | Purpose | Key UI elements |
|---|--------|-------|---------|-----------------|
| 1 | Dashboard | `/` | Command centre | 8 KPI tiles (Total Leads, New Leads, Contacted, Site Visits, Bookings, Booking Value, Collections, Pending Follow-ups), trend charts, focus queue |
| 2 | Leads | `/leads` | Pipeline table | Search, status/source/priority/owner filters, bulk actions, CSV export, pagination, status chips |
| 3 | New Lead | `/leads/new` | Quick capture | Minimal form: name, phone, WhatsApp, preferred location, project, requirement, notes |
| 4 | Lead Detail | `/leads/[id]` | Single lead 360 | Contact card, status stepper, owner assignment, AI brief (score + recommended action), activity composer, unified operations timeline, duplicate banner |
| 5 | Follow-ups | `/followups` | Task list | Today / upcoming / overdue / completed tabs, type icons, reminder time, complete-and-schedule-next |
| 6 | New Follow-up | `/followups/new` | Schedule task | Lead picker, type, due date/time, notes |
| 7 | Meetings | `/meetings` | Visits & meetings | List by date/status, meeting vs site-visit types, visit number 1/2/3 |
| 8 | New Meeting | `/meetings/new` | Schedule visit | Lead, project, unit number, date/time, agenda, email preview |
| 9 | Customers | `/customers` | Customer master | Searchable table, "New customer" dialog, row actions (edit/delete needed) |
| 10 | Customer Detail | `/customers/[id]` | Customer 360 | Profile, timeline of activities, bookings, documents, payments |
| 11 | Bookings | `/bookings` | Booking list | Booking no., customer, project/unit, value, status, salesperson |
| 12 | New Booking | `/bookings/new` | Create booking | Entity picker (lead/customer), project + unit selection, sale value, booking amount, attribution, email preview/send |
| 13 | Booking Detail | `/bookings/[id]` | Booking workspace | Unit details, payment list, collection schedule, cancel flow, email actions |
| 14 | Projects | `/projects` | Inventory master | Projects, towers, units, size/price ranges, project entries, unit statuses (available/hold/booked/sold/cancelled) |
| 15 | Collections | `/collections` | Receivables | Outstanding, ageing buckets (0-30/31-60/61-90/90+), instalment milestone schedule, record payment, send schedule email, receipts |
| 16 | Commissions | `/commissions` | Rules & ledger | Rule table (percentage/fixed, sale-value/collection basis), versioned rules, New rule dialog, snapshots |
| 17 | Payouts | `/payouts` | Payout batches | Batch list, create → process → finalize, transactions, reversals, financial summary |
| 18 | Targets | `/targets` | Monthly targets | Booking value / collection / lead count / booking count targets, achievement bars, weighted forecast, focus queue |
| 19 | Reports | `/reports` | Sales & cancellations | Date/project/owner filters, summary cards, charts, export-ready tables |
| 20 | Global Search | `/search` | Cross-entity search | One search box, grouped results (leads, customers, bookings, units, projects) |
| 21 | Documents | `/documents` | File vault | Upload, metadata, verification states, download, size/MIME hints |
| 22 | Notifications | `/notifications` | Inbox | Unread badge, filters, mark-read, deep links |
| 23 | Team | `/team` | Team directory | Members, role labels, ownership counts |
| 24 | Incoming | `/incoming` | Webhook receipts | Raw lead payloads, status, retry failed delivery |
| 25 | Settings | `/settings` | Org settings | Timezone, automation rules, readiness checks |
| 26 | Settings → Keys | `/settings/keys` | Credentials | Encrypted integration key editor, masked values |
| 27 | Integrations | `/integrations` | Connection status | Meta, WhatsApp, email, Tally ERP 9, external ERP — status, test, sync actions |

### Mobile-first "simple" UI — `src/app/(easy)/`

| # | Screen | Route | Purpose |
|---|--------|-------|---------|
| 28 | Home | `/home` | Big 4 tiles: Today, New Lead, Leads, Money |
| 29 | Today | `/today` | Today's follow-ups and dues, one-tap complete |
| 30 | My Leads | `/my-leads` | Owned leads, quick status update |
| 31 | New Lead | `/new-lead` | Thumb-friendly minimal lead form |
| 32 | New Payment | `/new-payment` | Quick payment entry with allocation |

### Auth & print

| # | Screen | Route | Purpose |
|---|--------|-------|---------|
| 33 | Login | `/login` | Email + password (role hint optional; stored role wins) |
| 34 | Signup | `/signup` | Self-register as TEAM_LEADER |
| 35 | Receipt | `/receipts/[paymentId]` | Printable payment receipt, print button |

---

## 3. Capability modules (backend behaviour the UI must expose)

1. **Auth & RBAC** — scrypt passwords, opaque `sp_session` cookie, sliding TTL, granular permission matrix, scoped row visibility, bootstrap admin, demo mode (dev only), edge cookie guard.
2. **Leads** — 19 statuses with validated transitions + admin-only reopen, activity timeline, status history, assignment/reassignment, duplicate detection + merge, CSV export, AI brief.
3. **Incoming lead pipeline** — durable raw receipts, webhook idempotency (`sourceRef`), queued retries with backoff, manual retry endpoint.
4. **Meta lead ads** — webhook signature verification, verification-token handshake, form→source mapping, auto project matching.
5. **WhatsApp** — approved-template messages via Cloud API, queued with retries, message log, encrypted credentials.
6. **Email** — Resend HTTP or SMTP (465 implicit TLS / 587 STARTTLS); optional — app works with in-app notifications only.
7. **AI** — Groq lead brief (summary, intent score, next action), strict JSON coercion, optional; conversational assistant with confirm-before-act.
8. **Follow-ups** — CALL/WHATSAPP/EMAIL/MEETING/SITE_VISIT/OTHER; scheduled → due → completed/overdue; reminders, new-lead alerts, unclaimed-lead escalation.
9. **Meetings & site visits** — visit 1/2/3, status lifecycle, unit number, feedback, automatic lead-status transitions on completion.
10. **Customers** — lead→customer conversion, Customer 360 timeline, activity log, booking/document history.
11. **Inventory** — projects, towers, auto-generated units, BHK/type/size/price ranges, holds with expiry, project entries, unit search.
12. **Bookings** — booking numbers, row-locked unit allocation, sale value/booking amount, salesperson/team leader/broker attribution, cancellation, commission snapshot.
13. **Payments & collections** — cash/cheque/bank/UPI/card/NEFT/RTGS, instalment milestones (percentage or fixed), oldest-due-first allocation, unallocated tracking, receipts, voiding, ageing buckets.
14. **Targets & forecast** — monthly/quarterly targets, achievement, weighted pipeline forecast with stale-lead discount, focus queue.
15. **Commissions** — percentage/fixed, sale-value or collection basis, versioned rules, immutable snapshots, ledger, adjustments, reversal on cancellation.
16. **Payouts** — batch create → process → finalize, transactions, reversals, dashboard + financial summary.
17. **Documents** — multipart upload, R2 or local disk, MIME allowlist, size cap, SHA-256, verification states, authenticated downloads.
18. **Automation & jobs** — 5 triggers, rule actions, DB-backed queue, cron every 5 minutes, opportunistic in-request processing.
19. **Notifications** — in-app centre, unread counts, mark-read, reminders, digests, alerts, escalation.
20. **Reporting** — dashboard KPIs/trends, sales report, cancellations report, ageing, commission/payout dashboards.
21. **Cross-cutting** — audit log, encrypted credential store, outbound message log, health endpoint, strict TS, migration journal checks.
22. **Not implemented** — `expenses` table exists in schema but has no UI/feature wired to it.

---

## 4. Current design language (keep, do not replace)

- **Style:** claymorphism — every surface uses the same clay base and is raised by a two-directional shadow (light top-left, dark bottom-right) instead of a border.
- **Palette:** primary purple `500 #8452c9`, `600 #6b38ab`, `25 #f7f3fc`, `900 #2f1757`; accent yellow `#ebdd72`; canvas/surface `#e7eaf3`; ink `#33304d`, muted `#565377`, faint `#63607e`.
- **Shadows:** `clay`, `clay-sm`, `clay-xs`, `clay-inset`, `clay-inset-sm`, `pop`; animations `fade-in`, `pop-in`.
- **Shared classes:** `.card`, `.btn*`, `.input`, `.th`, `.td`, `.chip`, `.chip-clay`, `.section-label`; 3px primary focus outline.
- **Icons:** Lucide. **Charts:** Recharts (current dashboard still uses default `#8884d8` / `#82ca9d` / `#f6e05e` — should be retokenized to clay palette).
- **Brand mark:** "SP" square block + "SalesPoint" + "Real Estate CRM"; purple gradient house favicon.

---

## 5. Sample data vocabulary for mockups

Use realistic Indian real-estate content — no lorem ipsum: names like Rohit Sharma, Priya Mehta, Amit Patel; projects like "Orchid Residency", "Greenfield Towers", "Skyline Avenue"; locations "Andheri West", "Baner", "Whitefield"; leads from "Meta Lead Ads", "WhatsApp", "Website", "Referral"; statuses "New", "Contacted", "Qualified", "Site Visit 1", "Negotiation", "Booked"; money in ₹ with Indian digit grouping (₹ 1,25,00,000); dates in IST.
