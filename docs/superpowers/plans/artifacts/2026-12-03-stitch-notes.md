# Aether Light Stitch References — Task 1

## Baseline
- `git status --short`: dirty pre-existing worktree (many unrelated modified/deleted files); no redesign files reverted.
- `npm run lint`: PASS (baseline, captured by controller).
- `npm run typecheck`: PASS (baseline, captured by controller).
- Baseline HEAD: `69e57c1de99c2d19b06587fe8b97440b035aa030`.

## Stitch Project
- Project: `projects/16541644292930633479`
- Title: `SalesPoint Aether Light Redesign`
- Visibility: `PRIVATE`
- Device/type: `DESKTOP`, `PROJECT_DESIGN`

## Design System
- Design system: `assets/13854785837408131724` (version `1`)
- Name: `Aether Light`
- Theme: `LIGHT`, `NEUTRAL`, `customColor=#6D4AFF`, `ROUND_EIGHT`, fonts `INTER/INTER/INTER`
- Requested tokens/fonts in brief: Manrope UI/headings, Inter fallback, Aether Light palette. Stitch theme uses Inter family (Manrope unavailable in Stitch theme enum used); implementation should follow brief tokens (Manrope/Inter fallback) in code.

## Generated Reference Screens

| Requested | Screen ID | Title | Device | Status | Notes |
|---|---|---:|---|---|---|
| Dashboard (desktop 1440) | `projects/16541644292930633479/screens/bd6dc38a85e048748982afdafa080471` | SalesPoint Dashboard | DESKTOP 2560x2468 | Complete | In `list_screens`. Aether Light, SalesPoint nav/KPIs, Indian data, no Loans/Expenses. |
| Dashboard (desktop 1440, duplicate) | `projects/16541644292930633479/screens/3fcef368a1f442ceb77a7ae6c80ac5b9` | SalesPoint Dashboard | DESKTOP 2560x2418 | Complete | Extra generation; use as alternate reference. |
| Leads (desktop 1440) | `projects/16541644292930633479/screens/147f72b4cf624c9b9037b5aaa7ce142d` | SalesPoint CRM — Leads List | DESKTOP 2560x2048 | Complete | In `list_screens`. |
| Leads (desktop 1440, duplicate) | `projects/16541644292930633479/screens/510e6c7a589b490e813a8cb7b008a504` | SalesPoint CRM — Leads List | DESKTOP 2560x2048 | Complete | Confirmed via `get_screen`; not seen in latest `list_screens` response but generation returned success. |
| Lead Detail (desktop 1440) | `projects/16541644292930633479/screens/194ecb11f4fd4d43a918dabaf6f7c807` | Lead Detail - Aarav Sharma | DESKTOP 2560x2838 | Complete | In `list_screens`. |
| Follow-ups (desktop 1440) | `projects/16541644292930633479/screens/f357912fedb043e4bbc72b35026f82eb` | SalesPoint CRM - Follow-ups | DESKTOP 2560x2080 | Complete | In `list_screens`. |
| Collections (desktop 1440) | `projects/16541644292930633479/screens/1b4a4095f4a14533a94255c0dd6552b6` | SalesPoint CRM — Collections | DESKTOP 2560x2132 | Complete | Confirmed via `get_screen`; generation returned success. |
| Booking Detail (desktop 1440) | — | — | DESKTOP | **Not confirmed** | Multiple `generate_screen_from_text` calls timed out (MCP -32001). `list_screens` showed no Booking Detail. Retry generation before implementation if needed. |
| Mobile Home (390 mobile) | `projects/16541644292930633479/screens/b0f66d7dd3044bfeba074284b060d67c` | SalesPoint CRM — Mobile Home | MOBILE 780x2220 | Complete | Confirmed via `get_screen`; generation returned success. Width 780px in Stitch output; use as 390px mobile reference. |
| Login (desktop) | `projects/16541644292930633479/screens/347750d2047a4c59a0eb845a3848b4df` | SalesPoint Real Estate CRM — Login | DESKTOP 2560x2048 | Complete | In `list_screens`. |

## Deviations / Limitations
- **Stitch font availability:** Design system/fonts in Stitch are Inter; brief requires Manrope UI/headings with Inter fallback. Code implementation must use Manrope/Inter per brief, not Stitch font limitation.
- **Generation timeouts:** Booking Detail generation timed out repeatedly (`MCP error -32001: Request timed out`). Some other requests also timed out; screens may be eventually generated server-side, but not confirmed in this pass.
- **List consistency:** `list_screens` did not include some screens whose generation calls returned success and `get_screen` confirmed (`510e6c7a589b490e813a8cb7b008a504`, `1b4a4095f4a14533a94255c0dd6552b6`, `b0f66d7dd3044bfeba074284b060d67c`). Use `get_screen` IDs above as canonical refs.
- **Viewport fidelity:** Stitch desktop outputs are 2560px wide; mobile home is 780px wide. Treat as visual/layout references; implement responsive 1440/390 targets per brief.
- **No Loans/Expenses:** All prompts explicitly excluded Loans/Expenses; verify during implementation.

## How To Use Refs
- Use Stitch screens as **visual direction only** for layout, hierarchy, spacing, and Aether Light tone; do not copy generated HTML/CSS blindly.
- Preserve existing SalesPoint IA/routes/data terms/role behavior and `SIMPLE_UI_ENABLED` gate.
- Apply brief tokens in code (Manrope/Inter fallback, specified hex palette, 2px primary focus ring, 44px mobile touch targets, `prefers-reduced-motion`).
- For missing Booking Detail, follow existing booking detail structure and Aether Light patterns from Dashboard/Collections/Lead Detail refs; optionally regenerate Stitch ref before Task 6+.
