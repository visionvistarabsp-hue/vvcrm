# Google Stitch Prompt — SalesPoint CRM UI Refresh

Paste the entire block below into Google Stitch. If Stitch supports design-system upload, attach `STITCH_FEATURE_LIST.md` as context; the prompt is self-contained anyway.

---

## MASTER PROMPT

Design a polished, production-quality UI for **SalesPoint CRM**, an internal real-estate sales CRM used by Indian property sales teams. This is a data-dense B2B tool, not a consumer landing page. The product flow is: Lead → Follow-up → Site Visit → Booking → Collections → Commission → Payout. Keep the existing terminology, navigation, and information architecture; improve visual clarity, hierarchy, and trust.

### Visual direction

Use a calm **claymorphism** design system, not glassmorphism and not flat material design. Every raised surface shares the same soft clay base `#e7eaf3` and is lifted by a two-directional shadow: dark shade bottom-right, white highlight top-left. No borders on cards; separation comes from shadow and spacing.

**Tokens**
- Primary purple: `#8452c9` (500), `#6b38ab` (600), `#552a8b` (700), `#2f1757` (900), pale tint `#f7f3fc`
- Accent yellow: `#ebdd72`, soft tint `#faf4cc`
- Canvas / surface: `#e7eaf3`; deeper surface `#dfe3ee`
- Ink: `#33304d`; muted `#565377`; faint `#63607e` (must still pass 4.5:1)
- Radius: 12–24px; pill chips for statuses
- Shadows: `clay` = `9px 9px 20px rgba(163,177,198,.55), -9px -9px 20px rgba(255,255,255,.75)`; `clay-sm` = half that; `clay-inset` for pressed/search wells; `pop` for modals
- Fonts: Inter or Manrope for UI, tabular numerals for money and dates
- Icons: Lucide-style line icons, 1.75px stroke
- Motion: subtle 200ms fade/slide-in; no bouncy animation

Avoid: dark neon dashboards, heavy gradients, glass blur, purple-on-purple low contrast, emoji icons, lorem ipsum, generic SaaS hero sections.

### App shell — desktop (1440px)

Left sidebar, 240px, same clay surface, brand block at top: square “SP” logo, text `SalesPoint`, tiny subtitle `Real Estate CRM`. Navigation grouped as:
- WORKSPACE: Dashboard, Leads, Follow-ups, Meetings, Customers, Global Search
- INVENTORY & MONEY: Projects, Bookings, Collections, Documents, Integrations
- SALES: Targets, Commissions, Payouts, Reports
- OPERATIONS: Team, Incoming, Notifications, Settings

Active nav item uses a pressed clay-inset well with a purple icon and a small purple dot. Top bar: breadcrumb, global search (clay-inset), timezone `IST`, notification bell with count, user avatar with role chip `ADMIN` or `TEAM_LEADER`.

### Screens to generate

1. **Dashboard — `/` (desktop).** Header `Good morning, Ananya` with date `Tue, 1 Dec 2026`. Eight KPI tiles in a 4×2 grid, each a raised clay card with icon, label, large tabular value and small delta: Total Leads 1,248, New Leads 86, Contacted 342, Site Visits 74, Bookings 39, Booking Value ₹ 58.40 Cr, Collections ₹ 12.86 Cr, Pending Follow-ups 23. Below: a wide line/area chart `Leads vs Bookings — last 30 days`, a smaller donut `Lead source mix` (Meta Lead Ads 42%, WhatsApp 26%, Website 18%, Referral 14%), a `Today's focus` list with 4 rows (overdue follow-up, unclaimed lead, high-intent AI brief, collection due), and a compact `Recent activity` feed. Use the clay palette for charts, not default chart colors.

2. **Leads pipeline — `/leads` (desktop).** Page title `Leads`, subtitle `Manage every enquiry from first call to booking`. Toolbar: search, filters `Status / Source / Priority / Owner`, `Export CSV`, `Add lead` primary purple button. Status filter chips with counts. Dense table columns: checkbox, Lead (name + phone + WhatsApp icon), Project, Requirement, Budget, Status chip, Priority, Owner avatar, Last activity, actions. Include realistic rows (Rohit Sharma — Orchid Residency — 3 BHK — ₹ 1.25 Cr — Site Visit 1 — Hot — Amit Patel — 12 min ago). Colored but muted status chips. Show bulk-action bar when rows are selected and a polished empty state variant.

3. **Lead detail — `/leads/[id]` (desktop).** Two-column layout. Left: contact header (avatar initials, name, phone, WhatsApp/email/call icon buttons), status stepper `New → Contacted → Qualified → Site Visit → Negotiation → Booked`, owner assignment card, requirement card, and a big `Activity` composer with tabs `All / Calls / WhatsApp / Email / Notes`. Right: `AI brief` card with intent score 82/100, 3-line summary, recommended next action and a `Generate brief` button; `Duplicate alert` soft-yellow card with `Merge` action; `Quick actions` (Schedule follow-up, Add site visit, Convert to customer, Create booking). Below activity: unified timeline with icons, timestamps, and small document thumbnails.

4. **Follow-ups — `/followups` (desktop).** Tabs `Today (12) / Upcoming (18) / Overdue (5) / Completed`. Each row: type icon (call, WhatsApp, email, meeting, site visit), lead name, note, due time, owner, `Complete` and `Reschedule` buttons. Overdue rows use a subtle warm-red left accent, not a full red background. A right rail shows `Reminder settings` and `Escalation: unclaimed after 30 min`.

5. **Collections — `/collections` (desktop).** Header with four summary tiles: Total outstanding ₹ 46.20 Cr, Due this week ₹ 3.10 Cr, Overdue ₹ 1.84 Cr, Collected this month ₹ 12.86 Cr. Ageing buckets `0–30 / 31–60 / 61–90 / 90+` as small bar cards. Main section: booking-wise instalment schedule with milestone rows (Booking amount 20%, Foundation 20%, Floors 25%, Possession 30%, Registration 5%), due date, amount, paid amount, balance, status chip, `Record payment` and `Email schedule` actions. Include a `Record payment` side drawer with amount, mode (cash/cheque/bank/UPI/card/NEFT/RTGS), reference, allocation preview and receipt preview.

6. **Booking detail — `/bookings/[id]` (desktop).** Booking header with number `BK-2026-0148`, customer Rohit Sharma, project Orchid Residency, tower B, unit 1204, 3 BHK / 1,420 sq.ft., sale value ₹ 1,28,50,000, booking amount ₹ 25,70,000, status `Active`. Tabs `Overview / Payments / Documents / Commission / Activity`. Overview shows a unit-floor mini map, attribution cards (salesperson, team leader, broker), payment progress bar, and quick actions `Cancel booking`, `Send confirmation`, `View receipt`.

7. **Mobile field UI — `/home` (390×844).** Big four clay tiles `Today`, `New Lead`, `My Leads`, `Money`, each with icon and one-line caption. Bottom nav with Home, Today, Leads, Add (raised purple action), Money. Secondary screens: `Today` with large tap targets for completing follow-ups, `My Leads` with swipeable status chips, and `New Lead` with a thumb-friendly 5-field form. Keep the same clay tokens and purple accent, simplified layout, no tables.

8. **Login — `/login` (desktop + mobile).** Centered clay card on the same canvas, “SP” mark, `SalesPoint` title, `Real Estate CRM` subtitle, email and password inputs as clay-inset wells, purple `Sign in` button, subtle `Forgot password?` link. Footer line `Internal use only · Sales teams`. No marketing imagery.

### Content and behaviour rules

- Use realistic Indian real-estate sample data only: names like Priya Mehta, Amit Patel, Rohit Sharma; projects like Greenfield Towers, Skyline Avenue, Orchid Residency; locations Andheri West, Baner, Whitefield; sources Meta Lead Ads, WhatsApp, Website, Referral.
- Format money with Indian grouping: `₹ 1,25,00,000`, `₹ 58.40 Cr`, `₹ 12.86 Cr`. Dates in IST.
- Every list screen must show: search, filters, empty state, hover/focus states, and a primary action.
- Every detail screen must show: breadcrumb, status, owner, quick actions, timeline, and at least one chart or progress indicator.
- Design for `ADMIN` and `TEAM_LEADER` roles; admin sees all data, team leader sees only owned/unassigned leads. Indicate with a small role chip, not a separate product.
- Accessibility: 4.5:1 text contrast, visible 3px purple focus ring, keyboard-reachable controls, no color-only status meaning — pair chips with text/icons.
- Do not invent new modules. Do not include a Loans/Expenses feature. Keep the existing 35-route structure.

### Deliverable

Generate the screens above as separate Stitch screens, named exactly `SP Dashboard`, `SP Leads`, `SP Lead Detail`, `SP Follow-ups`, `SP Collections`, `SP Booking Detail`, `SP Mobile Home`, `SP Login`. Desktop at 1440px, mobile at 390px. Keep one shared design system across all screens. After generating, list the color tokens, type scale, and reusable components you used.
