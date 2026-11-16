# ZODO CRM — UI/UX Redesign: Audit & Execution Plan

Date: 2026-11-14
Scope: `frontend/` (primary), `crew-portal/` (secondary)
Reference: `D:\zodo-git\react-frontend-zodo-crm` (static visual prototype)

---

## 1. What the two projects actually are

| | Reference (`react-frontend-zodo-crm`) | Target (`Sales-Zodo-CRM/frontend`) |
|---|---|---|
| Runtime | React 19 + Vite, **no** Tailwind, plain CSS | React 18 + Vite + TS + Tailwind + shadcn/ui |
| Content | 46 HTML fragments injected with `dangerouslySetInnerHTML` | 174 TSX page files, 98 live routes |
| Logic | None (static markup + a few vanilla scripts) | Services, RBAC, React Query, forms, real API |
| Styles | `zodo.css` 18,273 lines + `Sidebar.css` 619 lines | `index.css` 923 lines + Tailwind tokens + 49 shadcn primitives |
| Icons | Lucide in the React sidebar; Font Awesome inside pages | Lucide everywhere (194 files) |
| API | None | `services/api/http-client.ts` (axios, JWT, locale headers) |

**Conclusion:** the reference is a design/markup spec, not a migration source. Copying its HTML would delete working product behaviour. The redesign must be implemented as a design-system + component refactor inside the target.

## 2. Current design state (target)

Already present and worth keeping:
- Purple brand token `--primary: 256 89% 58%` (`#6637F4`), 16px base radius, soft elevation classes.
- 240px-class white sidebar with sections, collapsible mode, mobile drawer, permission filtering, live badges.
- Shared primitives: `crm-module-header`, `crm-toolbar-*`, `card-shadow`, responsive table helpers.
- Route-level lazy loading, AccessGuard/FeatureGuard, workspace branding, dark-mode tokens.

Inconsistencies found:

| Issue | Evidence | Impact |
|---|---|---|
| Mixed accent colours | 1,786 legacy teal/cyan hardcodes (`#0891B2`, `#22D3EE`, `#14B8A6`) vs purple tokens | Sidebar logo, buttons, links, charts look like two products |
| Green active nav state | `#EAF7EF` / `#159A62` in `Sidebar.tsx`, purple bar beside it | Two active-colour languages in one control |
| Hardcoded palette | 9,603 hex literals across `.ts/.tsx`; 4,518 slate hexes | Dark mode cannot adapt; theme drift |
| Raw tables | 398 `<table>` tags in pages vs shadcn table primitive | Row height, borders, hover, density inconsistent |
| Inline styling | 937 `style={{ }}` props | Spacing/colour bypasses the design system |
| Typography | Urbanist everywhere; reference uses Inter (300–800) with 12–13px body | Different text rhythm; enterprise density not achieved |
| Radius scale | 16px cards, 6/8/10/14px controls mixed ad hoc | Visible radius inconsistency |
| Dark mode | Tokens exist but many components hardcode light hexes | Dark mode is partial, not production-grade |
| Two toast systems | shadcn `Toaster` + `Sonner` both mounted | Duplicate notifications |
| Dead surfaces | `Applications.tsx` (5.5k lines), `Ecommerce.tsx`, `Bookings.tsx`, `BookingPages.tsx` unrouted | QA/visual effort wasted |

## 3. Design system to implement

Derived from the reference + the brief. Tokens live in `src/index.css`, mapped through `tailwind.config.ts`.

### Colour
- Brand: `#6637F4` (primary), `#5546C7` (active text), `#F1EFFF` (active surface), `#F6F5FF` (hover surface).
- Canvas: `#F5F6FA` light / `#080B14` dark.
- Surfaces: `#FFFFFF` / `#0E1424`; subtle surfaces `#F8F9FC` / `#131A2B`.
- Text: `#0F172A` / `#E6E9F2`; muted `#64748B` / `#94A3B8`.
- Borders: `#E7EAF0` / `#222B3D`.
- Semantic: success `#01C44A`, warning `#F59E0B`, danger `#EF4444`, info `#3B82F6`.
- Charts: purple, blue, cyan, green, amber (dark-mode variants).

### Type (Inter)
- `11px` micro / `12px` caption / `13px` body-sm / `14px` body / `16px` body-lg / `20px` section / `24px` page title / `30px` display.
- Weights 400/500/600/700 only. Tracking `-0.01em` to `-0.02em` on headings.

### Shape & elevation
- Controls `10px`, inputs `10px`, cards `18px`, modals `20px`, pills `999px`.
- Shadows: `soft` (0 1px 2px), `card` (0 1px 3px + 0 8px 24px -12px), `pop` (0 16px 40px -12px), `glow` (purple 0 0 0 4px).

### Density
- Nav rows 40px, table rows 44px, inputs 38px, page gutter 24–32px, card padding 20–24px.

## 4. Execution phases

### Phase 1 — Foundation (this batch)
- [x] Audit both repositories
- [ ] Design tokens: colour, type, radius, shadow, dark mode (`index.css`, `tailwind.config.ts`)
- [ ] Inter font wiring (`index.html`)
- [ ] Premium utilities: `surface-card`, `page-shell`, `page-title`, `section-label`, `premium-table`, `empty-state`, `kpi-tile`
- [ ] Reference graphics copied to `frontend/public/graphics-images`
- [ ] Sidebar unified to purple/10px/40px, 240px width, no green active state
- [ ] Verify `tsc --noEmit` + `vite build`

### Phase 2 — Shell
- [ ] App shell spacing, mobile navbar, bottom nav, command palette
- [ ] Global header pattern (breadcrumb + title + actions + search) used by every module
- [ ] Sidebar submenu/active/tooltip polish; collapsed state at 80px
- [ ] Theme toggle surfaced in header; dark-mode audit of shell

### Phase 3 — Shared primitives
- [ ] `Button`, `Input`, `Select`, `Card`, `Badge`, `Table`, `Dialog`, `Sheet`, `Tabs`, `DropdownMenu`
- [ ] `DataTable` wrapper (sort/filter/pagination/empty/loading)
- [ ] `PageHeader`, `StatCard`, `EmptyState`, `StatusBadge`, `Toolbar`, `FilterBar`
- [ ] Chart theme (`Recharts` tooltip/grid/axis/palette)

### Phase 4 — Module rollout (batch order)
1. Dashboard (`pages/Index.tsx`)
2. Leads (`AllLeads`, `LeadDetailPage`, `Pipeline`, `LeadSources`)
3. Clients (`ClientList`, `ClientDetail`, `ClientGroups`, `ClientContactList`)
4. Deals/Projects (`Deals`, `ProjectDetail`)
5. Finance (`Invoice`, `InvoiceDetail`, `CreateInvoice`, `Payments`, `Bookkeeping`, `Subscriptions`)
6. Tasks/Calendar (`Tasks`, `Calendar`, `Kanban`)
7. Communication (`LetterBoxPage`, `Chat`, `Calls`, `EmailTemplates`, `Sequences`)
8. Files (`FileManager`, `Documents`)
9. Team/Settings (`Users`, `Roles`, employees, settings pages, integrations)
10. AI (`RoofEstimator*`, `ConstructionEstimator`, AI pages)
11. Support/Analytics (`Support`, `HelpCenter`, `Analytics`, `Reports`, `WebsiteAnalytics`)

For each module: presentation-only edits, preserve hooks/services/props; verify no console/network errors; verify light + dark; verify 375/768/1024/1440.

### Phase 5 — Sweeps
- [ ] Replace remaining teal/cyan literals with tokens
- [ ] Replace raw `<table>` with shared table styles
- [ ] Remove dead pages/duplicate toast
- [ ] Responsive pass (320/375/390/768/1024/1366/1440/1920)
- [ ] Final visual QA per route

## 5. Non-negotiables
- No backend files, endpoints, payloads, auth, permissions or schemas touched.
- No service or hook logic rewritten for visual reasons.
- No mock data introduced.
- Every route keeps its guard and lazy boundary.
