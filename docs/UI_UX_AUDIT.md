# Zodo Sales CRM: UI/UX audit

Date: 21 December 2026 · Code audited: `main` at `f63e22b8` ("AI calling settings: choose a male or female AI voice") · Nothing has been fixed yet. This is the list for review.

## How this was checked

- **Running app, local only.** The frontend at `main` ran against a local backend and a fresh local test database (demo roofing tenant, 55 leads and 40 accounts). It never touched sales.zodo.ca or its API. The live site was not opened for this audit.
  Note: with no `VITE_API_URL` set, `frontend/src/services/api/config.ts:1` falls back to the **live** API (`https://salesapi.zodo.ca`), so a plain `npm run dev` on a laptop talks to production data. See item X1.
- **Screenshot sweep.** A headless browser opened every route in `App.tsx` (158 paths, with real IDs for lead/account detail pages and a missing ID for the others) at **1440, 1024, 768 and 375 px**, each in **light and dark**: 1,264 page loads. Each load measured horizontal overflow, elements pushed off-screen or clipped by their parent, clipped text, low-contrast text, white panels in dark mode, failed API calls and console errors.
- **Hands-on form tests** in the browser: login, the full onboarding wizard, Add Lead (desktop and 375 px), Create Deal, and Settings at 690, 1280×760 and 1440 px.
- **Code review** of every page and form, done in four parts by module group. Each finding gives `file:line`. The P1s marked ✔ below were re-checked in the code or seen in the running app.

Severity: **P1** = broken, blocks the user or loses data · **P2** = clearly wrong or confusing · **P3** = polish.
Verified: **[seen]** = seen in the running app · **[code ✔]** = re-checked in the code · **[code]** = from code review only.
Paths are relative to `frontend/src/` unless they start with `backend/`.

**Totals:** about 690 findings: 39 P1, about 290 P2, about 360 P3. Part 1 is the short list to start from. Part 2 covers problems that affect many pages. Part 3 has every finding, page by page.

Limits of this audit:
- The sweep only loads each page. Dialogs and drawers were tested by hand for Leads, Deals and onboarding only; the rest come from code review.
- Some modules had little or no seed data: calls, invoices, contracts, sequences and the AI pages. For those, the empty states were checked and the full-data layouts were not.
- AI, Analytics, Reports, Forecast, Website Analytics and Booking Pages are Premium features. I switched the local tenant to Premium to screenshot them, but their data calls then returned 403, so those screenshots check layout only.
- `/automation` needs an `automation` permission that the seeded Owner role lacks, so it was reviewed in code only.
- The roofing modules (`/roof-estimator`, `/inspections`, `/construction-estimator`) are switched off for the Sales product and redirect to the dashboard. They were not reviewed.

---

## Fix status for the P1 rows (1–28)

All 28 P1 rows were worked on in this branch. They pass the frontend typecheck and the full test suite (92 files, 867 tests). These were also checked locally in the browser: rows 1–4, 5, 7, 23 and 24.

Fixed in full: 1–6, 8–13, 15–17, 19–25 and 28.

Fixed in part, with what is still left:
- **7 (invoice Reminders / Recurring):** the API and database have no fields for these, so nothing could be saved. The switches are now honest: reminders show as always on, which matches the server sending them for every invoice, and Recurring is disabled with "Coming soon". Making them real needs a backend change: Prisma columns, contract fields and a recurring scheduler.
- **14 (contract creator leaving without saving):** closing the browser tab and the "Contracts" back link now warn. Leaving through the sidebar or the browser Back button does not, because the app uses `BrowserRouter`, which has no route blocker.
- **18 (load more than 100):** Accounts and Contacts now load every page, up to 5,000 records, and show a notice when they hit that cap. Other pages that use `getClients` still get only the first 100. A shared "load all" helper in `clients-service.ts` would fix those.
- **26 (File Manager share):** link sharing and turning a link off work. Sharing with specific people, and Comment or Edit access, are disabled as "Coming soon" because there is no API for them yet.
- **27 (Mail forward):** the full message body is now forwarded. Attachments are listed but not attached, because the send API can't reference existing attachments.

## Part 1: Fix first (worst first)

### P1: broken, blocks the user or loses data

| # | Page | Problem | Where it shows | Likely file | Verified |
|---|------|---------|----------------|-------------|----------|
| 1 | /leads (mobile) | **You can't add or edit a lead on a phone.** The dialog is `overflow: hidden`, with 1,111 px of content in a 780 px box. Email, Phone and Company are required but sit below First/Last name, and you can't scroll to them. ![](ui-ux-audit/leads-add-mobile-375.jpg) | 375 px, both themes | `pages/Leads/AllLeads.tsx:1588`, `styles/planora/shell.css:1135` | [seen] |
| 2 | /settings (all tabs) | **The settings nav runs off the bottom of the screen and spills out of its card.** This is the issue in your screenshot. `.st-nav` is `position: sticky; top: 24px` with no `max-height` or `overflow-y`, so on a laptop-height window the lower tabs sit below the fold and can't be reached until the page itself scrolls. The card is 663 px tall but holds 809 px of tabs. The active pill and the "Need a hand?" box stick out past the card's right edge, and descriptions like "WhatsApp, SMS, Twilio and AI calling" get cut. ![](ui-ux-audit/settings-nav-1280x760.jpg) ![](ui-ux-audit/settings-nav-zoom.png) | 1024–1440 px wide, worst on short windows (≤800 px tall) and when the browser is zoomed out | `styles/planora/tpl/pages-settings.css:9-32` | [seen] |
| 3 | /settings (≈690 px case) | **The right panel and its inputs are cut off when the window is narrow but the browser is zoomed out.** At a true 690 px viewport the page correctly switches to a tab strip. If the browser is zoomed below 100%, though, the CSS viewport stays above 980 px and the desktop layout is kept: a fixed 270 px nav, two-column form rows that only stack below 560 px, and select labels with `nowrap` and no `min-width:0`. Every breakpoint uses the viewport width, not the space the panel actually has. | narrow window + browser zoom < 100% | `pages-settings.css:9-14, 829-845`, `styles/planora/tpl/ui.css:425-429, 478-503`, `tpl/shell.css:1225` | [code ✔] |
| 4 | /settings/channels | **You can't connect Twilio, SMS or WhatsApp unless the AI assistant module is on.** The whole tab shows only "Could not load the settings. The ai-assistant module is not enabled…". New workspaces get this because onboarding leaves "AI Sales Assistant" switched off. "Try again" can never succeed, and the owner is told to "contact your administrator". ![](ui-ux-audit/light-1440-settings_channels.jpg) | all widths | `features/ai-rep/channels/ChannelsAiPage.tsx:25-28` | [seen] |
| 5 | /invoice/create, /invoice/:id/edit | **Subtotal, tax lines, line amounts and "Amount in words" are almost invisible.** They use the `text-border` colour (94% lightness on a light card). | both themes | `components/invoices/CreateInvoice.tsx:968, 1247-1288, 2873-2901` (10 uses) | [code ✔] |
| 6 | /invoice/create | **Save does nothing and shows no message when the client email is missing or invalid.** The same happens for most other validation errors, because only the business-name and item-name errors are ever shown. | all | `CreateInvoice.tsx:218, 2479` | [code] |
| 7 | /invoice/create | **Payment Reminders, Recurring Invoice and Frequency are never saved.** They are left out of `buildInvoicePayload`, and editing an invoice resets Recurring to off. | all | `CreateInvoice.tsx:2008-2056, 1783` | [code] |
| 8 | /invoice | **Bulk Send emails every selected client at once, with no confirmation and no busy state.** A double click sends duplicate emails. | all | `pages/Invoice.tsx:2050-2066` | [code ✔] |
| 9 | /proposals | **"Delete Selected" deletes every selected proposal with no confirmation.** Deleting a single proposal does ask. | all | `pages/Quotes.tsx:1528-1545, 1795, 1896` | [code ✔] |
| 10 | /quote/:token, /proposal/sign/:token (public) | **One click on "Reject Proposal" rejects it for good.** The button sits right under "Sign Proposal" on mobile. After signing or rejecting, both buttons stay active. | public, mobile worst | `pages/PublicQuoteView.tsx:877-885, 426-435` | [code] |
| 11 | /calendar, /meetings | **The event form closes before the save finishes.** If the server rejects it, everything typed (attendees included) is lost and only a toast remains. The submit button has no saving state. | all | `pages/Calendar.tsx:473-495, 715-719` | [code ✔] |
| 12 | /time-tracking | **Paused time is counted as worked time, and timers misbehave.** Pause exists only in the browser and is lost on refresh or any save. "Continue" hides a running timer's Stop button. "Duplicate" can overwrite an entry you opened for editing earlier and then cancelled. | all | `pages/TimeTracking.tsx:171-181, 325-361` | [code] |
| 13 | /subscriptions | **The search box loses focus on every keystroke,** because the whole card is replaced by a loader while the search runs. | all | `pages/Subscriptions.tsx:65, 161-184` | [code] |
| 14 | /contracts/new, /contracts/:id/edit | **Leaving the page throws away the whole draft without warning.** `dirty` is tracked but nothing uses it. | all | `pages/ContractCreator.tsx:198, 772` | [code] |
| 15 | /leads/pipeline | **Deleting a lead has no confirmation,** from either the card menu or the mobile swipe. | all, mobile swipe worst | `pages/Leads/Pipeline.tsx:927-938, 418, 485` | [code] |
| 16 | /clients/groups | **Group member changes are never saved.** The page says "Members Updated", but `addGroupMembers` and `removeGroupMember` are imported and never called. | all | `pages/ClientGroups.tsx:10-11, 1447` | [code ✔] |
| 17 | /client-list | **Export (CSV, Excel, PDF) does nothing.** It shows an "Exporting…" toast; the code still has `// Implement actual export logic here`. | all | `pages/ClientList.tsx:939-945` | [code ✔] |
| 18 | /client-list, /contacts | **Only the first 100 accounts and contacts are ever loaded.** Search, counts and pages all work on those 100 in the browser, so anything after them can't be seen or found. | all | `pages/ClientList.tsx:715`, `pages/ClientContactList.tsx:381` | [code] |
| 19 | /client-list/:id, form builder (:id, edit, submissions, analytics) | **The page is blank when the record fails to load.** A toast appears, then nothing: no message and no way back. | all | `pages/ClientDetail.tsx:285, 494`, `pages/Forms/FormBuilderPage.tsx:641` | [code] |
| 20 | Form builder | **You can't type into the "Choices" box normally.** Every keystroke trims the text and drops empty lines, so Enter and spaces between words vanish. Options can only be pasted in. | all | `pages/Forms/FormBuilderPage.tsx:64, 816` | [code] |
| 21 | /forms/:publicId (public) | **Visitors can't read why their submission failed.** The error is red text on a red background. | public | `pages/Forms/PublicFormPage.tsx:103` | [code] |
| 22 | /onboarding | **A failed load shows "Loading your workspace setup…" forever, with no retry.** The onboarding lock sends every other page back here, so the user is stuck. | all | `pages/Onboarding.tsx:316-336, 379-385`, `App.tsx:394-397, 702` | [code] |
| 23 | /settings/security | **You can't type a second IP into the whitelist.** Each keystroke splits the text, drops empty lines and joins it again, so Enter never makes a new line. | all | `pages/settings/SettingsPage.tsx:2058-2062` | [code ✔] |
| 24 | /settings/team, /users | **A new user's one-time temporary password appears only in a toast that disappears.** | all | `SettingsPage.tsx:1126-1131`, `pages/Users.tsx:2578-2584` | [code] |
| 25 | /users | **Bulk Delete removes the selected users with no confirmation,** including selected users that the current filter hides. | all | `pages/Users.tsx:2990, 2622-2655, 2493` | [code] |
| 26 | /filemanager | **Bulk delete has no confirmation, and in Trash it deletes permanently.** Rename only shows a toast ("Rename dialog would open"). The Share dialog's access options and Share button aren't wired up. | all | `pages/FileManager.tsx:2632-2640, 2757-2838, 1425-1497` | [code] |
| 27 | /mail | **Escape, a backdrop click, X or Discard throw away the compose draft without asking.** Escape in the Schedule popover closes the whole compose window. Forward sends only a 120-character snippet and drops the attachments. | all | `pages/LetterBoxPage.tsx:627, 802-826, 358-367` | [code] |
| 28 | /integrations, /integrations/whatsapp | **The WhatsApp card always says "Not available yet".** `/integrations/whatsapp` redirects to it, while the working `WhatsAppIntegrationPage.tsx` isn't routed anywhere. | all | `pages/integrations/IntegrationsPage.tsx:83-94, 174-185`, `App.tsx:1183-1184` | [code] |

### Top P2s (wrong or confusing, high traffic)

| # | Page | Problem | Where it shows | Likely file | Verified |
|---|------|---------|----------------|-------------|----------|
| 29 | Whole app | **Turned-off modules bounce silently to the Dashboard.** `/ai/*`, `/reports/*`, `/analytics`, `/forecast`, `/website-analytics`, `/booking-pages` and `/automation` all do this when the plan or module is off. The URL changes, and no message says why or how to turn the module on. ![](ui-ux-audit/ai-deal-insights-redirects-to-dashboard.jpg) | all | `components/FeatureGuard.tsx:21-25` (`state.from` is never read) | [seen] |
| 30 | /dashboard | **The dashboard asks for 200 invoices and the API rejects it with 422 every time.** The rejection is swallowed by `quietly(...)`, so the invoice and revenue widgets are always empty. More generally, a failed load leaves every widget at "$0" and "0" as if those were real numbers, with no loading or error state. | all | `pages/Index.tsx:559-569, 608` | [seen] |
| 31 | Every page | **Each page change shows a near-blank screen for about 1.5–2 s.** The entrance animation starts every card at opacity 0, and about 100 animations run on each page. The app feels slow even when the data is already there. Cards below the fold stay hidden until they are scrolled into view. ![](ui-ux-audit/page-blank-fade-in.jpg) | all | `components/shell/PageStage.tsx:9-60`, `styles/planora/tpl/tokens.css` keyframes | [seen] |
| 32 | Whole app ≥981 px | **The whole UI is shrunk to 82% with CSS `zoom: 0.82` above 980 px.** Desktop body text becomes about 11 px, and everything jumps in size at 980/981 px. | ≥981 px | `styles/planora/tokens.css:128-140`, `tpl/_scope.css:62-64` | [seen] |
| 33 | Top module tab strip | **The module tabs are cut off at the right with no scroll hint or fade** (e.g. "Em…" on Sales; Finance cut on the left at 375). This happens on 60+ routes. ![](ui-ux-audit/light-768-calls.jpg) | 768 and 375 px | `nav.pl-tabs` in `styles/planora/shell.css` | [seen] |
| 34 | Onboarding | **The billing step accepts a blank invoice prefix and −30 payment-term days.** ![](ui-ux-audit/onboarding-accepts-invalid-billing.jpg) | all | `pages/Onboarding.tsx` (billing step) | [seen] |
| 35 | Onboarding | **Smaller onboarding problems:** step descriptions spill out of the left nav card and float over empty space, along with a stray "Optional" badge. The page has no left padding. "Step 8 of 8" is shown next to 9 nav items. The review step shows raw values (`sales_crm`). Currency defaults to USD for a Canadian workspace. "Close" sends you to /dashboard, the onboarding lock sends you straight back, and the wizard restarts at step 1. ![](ui-ux-audit/onboarding-nav-overflow.jpg) | 1024–1440 | `pages/Onboarding.tsx`, `pages/workspace-tpl/workspace-tpl.css:612`, `Onboarding.tsx:399` | [seen] |
| 36 | /deals Create Deal | **A missing Account is reported only in a toast, and the toast covers Cancel and Save Deal.** No field is highlighted. Deal Name isn't required. The date input shows dd/mm/yyyy although the workspace format is YYYY-MM-DD. ![](ui-ux-audit/deal-create-toast-covers-buttons.jpg) | desktop | `pages/Deals.tsx` (create dialog), toast position in `components/ui/toaster` | [seen] |
| 37 | /leads Add Lead | **Closing the form throws away what you typed without asking.** The form visibly resets with red error borders as it closes. Each field error is a large dismissible box. Office "Phone" is required but "Mobile" isn't, and only Canadian numbers are accepted. The subtitle reads "Capture a new software sales opportunity" for every tenant. ![](ui-ux-audit/lead-form-errors.jpg) | all | `pages/Leads/AllLeads.tsx` (LeadFormDialog) | [seen] |
| 38 | Dark mode | **Some screens stay light in dark mode:** login, signup, forgot-password and the marketing/product pages. On login the "Drive More Sales." headline becomes nearly invisible. Error toasts are white boxes on the dark UI. ![](ui-ux-audit/dark-1440-login.jpg) ![](ui-ux-audit/dark-1440-invoice_does-not-exist.jpg) | dark, all widths | `pages/Login.tsx` / `zodo-signin-*` CSS, `components/ui/toast` destructive variant | [seen] |
| 39 | Low contrast (many pages) | **Several colours fail contrast across the app:** chart axis and day labels (`#C3C4D9` on white is 1.7:1; `#4C5080` on the dark card is 2.3:1), green chips (`#45B88F` on pale green), "Not scored" badges and the "Enter to send" hints. Found on 128 of 158 routes in light mode and 52 in dark. | both themes | `styles/planora/tpl/charts.css`, `tpl/tokens.css` (`--ink-4`/muted tokens), `.chip.green` | [seen] |
| 40 | Mobile (≤560 px) | **On phones the shell hides controls with no other way to reach them:** the Settings gear, the priority filter, and secondary actions (Invite Users, Roles Export, Refresh). The notification dropdown runs 30–40 px off the left edge. Two floating buttons (page "+" and the AI sparkle) stack over the content, and the bottom dock covers the last card. ![](ui-ux-audit/light-375-employees_leave-requests.jpg) | 375 px | `styles/planora/shell.css:990-998`, `components/NotificationBell.tsx:451` | [seen] / [code] |
| 41 | /invoice/create (mobile) | **On mobile the invoice number and currency are cut without an ellipsis** ("INV-2026-432…", "USD - US Dolla"). The Tax Province select sits under the AI button. The currency defaults to USD for a Canadian tenant. ![](ui-ux-audit/light-375-invoice_create.jpg) | 375 px | `components/invoices/CreateInvoice.tsx` | [seen] |
| 42 | /dashboard | **A notification card in its swiped/hover state slides out past the left edge of its panel,** with the delete and edit actions showing. Clicking a task card in board view marks it done instead of opening it. ![](ui-ux-audit/dark-1440-dashboard.jpg) | 1440 | `pages/dashboard/*`, `pages/Index.tsx` | [seen] / [code] |
| 43 | Signup | **Changing the email after a code was sent never sends a new one.** The step says "Code sent" even when sending failed, and Resend has no cooldown. Signup accepts 6-character passwords while Reset Password demands 8+ with complexity. | all | `components/signup/useSignupWizard.ts:242, 348, 372`, `pages/Signup.tsx:429-450` | [code] |
| 44 | /login | **"Remember me" is ignored and several login buttons don't work.** The box is ticked by default. The "EN" language button and the Google/Microsoft/Apple buttons do nothing useful. The submit button is disabled with no explanation until both fields are filled. The wrong-password toast covers the "Your data is secure" note. | all | `pages/Login.tsx:914, 989, 1268` | [seen] / [code] |
| 45 | Top-bar search | **The search box says it searches leads, deals and invoices, but it only lists fixed menu items.** It also shows modules the user can't open. | all | `components/GlobalCommandPalette.tsx` | [code] |
| 46 | Settings | **Saving one card on the Email tab silently drops unsaved edits in the other cards.** The header has a second "Save Changes" button that duplicates each panel's own "Save changes". A failed settings load says "Access restricted…" instead of showing an error with a retry. | all | `SettingsPage.tsx:995-1084, 318-323, 659-722` | [code] / [seen] |
| 47 | /bookings | **The route is commented out, so the address shows Not Found.** | all | `App.tsx:1099-1106` | [code ✔] |

---

## Part 2: Problems that affect many pages

- **X1 · Local dev talks to production by default (P1, developer safety).** Without `VITE_API_URL`, the frontend falls back to `https://salesapi.zodo.ca`, and `FormBuilderPage.tsx:92` has the same fallback. Anyone running the app locally edits live customer data. (`services/api/config.ts:1-4`)
- **X2 · Silent module redirects** to the Dashboard (Part 1 #29).
- **X3 · Entrance animations hide the content** for about 2 s on every page change, and below-the-fold cards stay hidden until scrolled (Part 1 #31).
- **X4 · `zoom: 0.82` on desktop** (Part 1 #32).
- **X5 · Breakpoints use the viewport width, not the space available**, so the layout breaks when the browser is zoomed out or the window is narrow (Part 1 #3).
- **X6 · Module tab strip** is cut off on tablet and phone (Part 1 #33).
- **X7 · Dark mode gaps:** login and other public pages, toasts, the `/crm` marketing page, and the hard-coded light colours listed per page in Part 3 (Part 1 #38).
- **X8 · Low-contrast tokens** for chart labels, chips and helper text (Part 1 #39).
- **X9 · No confirmation before deleting.** This affects proposals, invoices (bulk send), leads in the pipeline, users, files and notifications, plus the details in Part 3. The single-item versions often do ask, which makes it inconsistent.
- **X10 · Forms close before the save finishes,** so a failed save loses what was typed: calendar and meetings, tasks, client groups, the pipeline task dialog and several Settings cards. There is also no saving state on submit buttons (double-submit risk) in Tasks, Calendar, invoice bulk send and more.
- **X11 · A failed load looks like an empty page.** Dashboard, Kanban, Calendar, Contacts and Settings all show "No tasks yet", "$0" or "A free day" instead of an error with a Retry button. The server's own error message is replaced with generic text almost everywhere.
- **X12 · Lists capped at 100 or 200 items** with search running only in the browser: accounts, contacts, calendar events, dashboard tasks and invoices.
- **X13 · Unsaved changes are lost without warning** in Add Lead, Create Deal, ContractCreator, Mail compose and the Settings tabs.
- **X14 · Error toasts cover the dialog buttons** at the bottom right (Create Deal, Add Lead).

---

## Part 3: All findings, page by page

The four parts below are the full code-review lists. Each finding has severity, category and `file:line`. The sweep findings in Part 1 and Part 2 are not repeated here. Part D has its own detailed write-up of the Settings layout cause.


## 3A. A: app shell, auth/onboarding, dashboard, calendar, tasks, notifications, profile, help, 404

All paths are relative to `frontend/src/`. Every finding comes from reading the code; nothing was run.
Format: **Title**: what is wrong. *Severity · category* · `file:line`

---

### App shell (WorkspaceShell / WorkspaceTopBar / AppRail / NotificationBell / GlobalCommandPalette / SettingsDropdown / App keyboard handler)

- **Phone layout hides top-bar controls with no other way to reach them**: at ≤560px the CSS sets `display:none` on `.is-gear`, `.pl-select` (the priority filter) and `.is-secondary`. On phones this removes "Invite Users" (/users), "Export" (/roles), "Refresh" (/reports, /support) and the dashboard health filter. None of them has a fallback anywhere else on the page. *P2 · layout* · `styles/planora/shell.css:990-998`, `components/shell/WorkspaceTopBar.tsx:241-298`
- **Notification dropdown runs off the left edge on phones**: the panel uses `absolute right-0` with `w-[calc(100vw-2rem)]` and is anchored to the bell. The bell is not at the right edge, because the solid primary button (44px plus gap) comes after it. So the panel's left edge lands about 30–40px off-screen. *P2 · layout* · `components/NotificationBell.tsx:451`, `components/shell/WorkspaceTopBar.tsx:236,319`
- **Bell dropdown has no dialog/menu semantics**: it is a hand-rolled div. Escape does not close it (only an outside mousedown does). The trigger has no `aria-expanded`/`aria-haspopup`, focus is never moved into the panel, and the button label "Open notifications" leaves out the unread count. *P2 · a11y* · `components/NotificationBell.tsx:219-232,417-444`
- **Bell list blanks to "Loading…" on every open**: opening the bell calls `loadNotifications()` without silent mode, which sets `isLoading` and replaces the list it already has with "Loading notifications…". *P3 · feedback* · `components/NotificationBell.tsx:299-301,420-426,467`
- **Search bar promises a record search the palette cannot do**: the top bar says "Search leads, deals, invoices…" (and similar per route), but it opens a palette with about 19 fixed navigation and action items. Typing a lead or company name always returns "No matching pages or actions found". *P2 · feedback* · `components/shell/route-actions.ts:6-123`, `components/shell/WorkspaceTopBar.tsx:222-232`, `components/GlobalCommandPalette.tsx:74-241`
- **Palette shows modules the user cannot open**: "Go to Invoices/Proposals/Mail/Chats/AI…" appear whatever the user's features or permissions. Picking one goes through AccessGuard, which silently redirects to the default route with no message. *P2 · dead-control* · `components/GlobalCommandPalette.tsx:76-171`, `components/AccessGuard.tsx:58-60`
- **Dashboard "Priority filter" actually filters deal health**: the select reads "All priorities" (aria "Priority filter"), but on /dashboard its options are At Risk / Delayed / On Track / Completed, which are project health values, not priorities. *P2 · feedback* · `components/shell/WorkspaceTopBar.tsx:244-261`
- **Calendar filter: the two controls fall out of sync**: the top-bar priority select keeps its own local state. When the Filters popover on /calendar changes priority, the top bar keeps showing "All priorities" while the list is filtered. *P3 · feedback* · `components/shell/WorkspaceTopBar.tsx:177-179`, `pages/Calendar.tsx:1040,1547`
- **`hideSearch` is never applied**: routeCopy sets `hideSearch: true` for /notifications, /support and the invoice editor, but WorkspaceTopBar never reads the flag. The search bar still renders, falling back to a generic placeholder. *P3 · layout* · `components/shell/route-actions.ts:33,57,120`, `components/shell/WorkspaceTopBar.tsx:222`
- **Mac-only shortcut hints**: "⌘K" and the palette, Help and shortcut lists only ever show ⌘, while the handler also accepts Ctrl and the aria-label says "Ctrl K". Windows and Linux users see the wrong key. *P3 · a11y* · `components/shell/WorkspaceTopBar.tsx:231`, `components/GlobalCommandPalette.tsx:177-233`, `pages/HelpCenter.tsx:102-111`
- **Global shortcuts fire while typing**: the window keydown handler calls preventDefault on Cmd/Ctrl+N, S, Shift+E, Shift+I, Shift+A even when focus is in a text field. For example, Ctrl+Shift+I (DevTools) gets taken over and runs a fake "import" lookup instead. *P3 · a11y* · `App.tsx:626-688`
- **Help link and shortcut lead to a silent redirect**: the account menu always shows "Help & support" and ⌘/ always navigates to /help. But /help is guarded by `featureId="support"` + `support.view`, so users without it bounce to the default route with no explanation. *P2 · dead-control* · `components/shell/AppRail.tsx:81-86`, `App.tsx:517-519,1238`
- **Log out acts at once**: the account menu's "Log out" ends the session on a single select, with no confirmation. *P3 · feedback* · `components/shell/AppRail.tsx:43-46,88`
- **Unused SettingsDropdown holds fake data and dead items**: no file imports it. It defaults to "John Smith"/john@techcorp.com with a randomuser.me avatar; its "Theme", "Help & Support" and "Keyboard Shortcuts" items have no handler; and it uses `ring-white`, which breaks in dark mode. It is a hazard if anyone mounts it again. *P3 · dead-control* · `components/SettingsDropdown.tsx:45-50,107,155-160,194-204`

### NotFound (`*`)

- **404 page breaks out of the shell**: it renders inside the workspace shell with `min-h-screen bg-sunken`, which forces an extra full-screen block. "Return to Home" is a plain `<a href="/">` that does a full reload into the marketing landing page instead of /dashboard. It also calls `console.error` on every miss. *P2 · layout* · `pages/NotFound.tsx:8,12,16`

### /login, /signin

- **"EN" language button does nothing**: it is a `<button>` with no onClick. *P2 · dead-control* · `pages/Login.tsx:989-996`
- **Social sign-in buttons are placeholders**: Google, Microsoft and Apple are prominent buttons that only show a toast saying "Social sign-in is not configured". *P2 · dead-control* · `pages/Login.tsx:973-978,1268-1296`
- **"Remember me" is ignored**: `rememberMe` state is never passed to `login()` or `setAuthSession()`, so the checkbox has no effect. *P2 · form* · `pages/Login.tsx:914,925-963,1240-1250`
- **Errors only appear as toasts**: the form has `noValidate`, so a malformed email goes straight to the server. Failures appear only as a toast, with no inline message and no `aria-invalid` on the fields. *P3 · form* · `pages/Login.tsx:1174,955-961`
- **Desktop page height is locked to the viewport**: `.zodo-signin-page` is `height:100vh; overflow:hidden` at ≥861px. On short or zoomed windows the promo panel clips and the form scrolls inside its own nested scroller. *P3 · layout* · `pages/Login.tsx:25-28,416-418`

### /signup

- **Wizard is not a form**: there is no `<form>`, so Enter neither advances nor submits. `<Label>`s have no `htmlFor` and the inputs have no `id`, so labels are not tied to fields. There are no `autocomplete` hints (name, email, new-password, tel). *P2 · form* · `pages/Signup.tsx:139-221,238-247,302-335`
- **Phone field is plain text**: no `type="tel"` or `inputMode`, so phones show the full keyboard. *P2 · form* · `pages/Signup.tsx:325-331`
- **"Code sent" shows even when sending failed**: the step-5 badge reads "Code sent" whenever `!isSendingOtp`, including after `sendSignupOtp` failed. The timer then shows "Expires 00:00". *P2 · feedback* · `pages/Signup.tsx:429-438`, `hooks/useSignupWizard.ts:361-366`
- **Resend can be spammed**: the Resend link has no disabled state, cooldown or loading state, so every click sends another OTP email. *P2 · form* · `pages/Signup.tsx:443-450`
- **Stale code after an email change**: `hasSentOtp` is never reset. If the user goes back and changes the email, returning to step 5 sends no new code. The header shows the new email, the masked line shows the old one, and verification fails. *P2 · form* · `hooks/useSignupWizard.ts:242,348,372-376`, `pages/Signup.tsx:424,437`
- **Password rules differ between signup and reset**: signup accepts 6 characters ("Minimum 6 characters"), while Reset Password asks for 8+ with upper, lower, number and symbol. *P2 · form* · `hooks/useSignupWizard.ts:262,314`, `pages/Signup.tsx:180`, `pages/ResetPassword.tsx:14`
- **Selected cards are not announced**: company-type and plan cards are toggle buttons without `aria-pressed`; the selected state is visual only. *P3 · a11y* · `pages/Signup.tsx:257-276,361-394`

### /forgot-password

- No defects found. It has a real form, a labelled email input, a disabled and loading submit, an inline error and a neutral success message.

### /reset-password

- **Not a form, so Enter does nothing**: the fields sit in a `<div>` and the button uses onClick. *P2 · form* · `pages/ResetPassword.tsx:80-115`
- **Labels not tied to inputs and no password autocomplete**: `<Label>` has no `htmlFor`, and inputs have no `id` or `autocomplete="new-password"`, so password managers cannot offer to save or generate. *P2 · a11y* · `pages/ResetPassword.tsx:82-89,103-109`
- **Password rule is never checked**: the hint is displayed but never validated on the client. A mismatch shows up only as a toast after clicking Save, with no inline error. *P2 · form* · `pages/ResetPassword.tsx:14,31-34,99`

### /onboarding

- **Endless spinner when loading fails**: if `getTenantOnboarding()` throws or returns no tenant, `isLoading` turns false but `tenant` stays null. The page then shows "Loading your workspace setup…" forever, with no retry. Because App's onboarding lock forces every route back to /onboarding, the user is completely stuck. *P1 · feedback* · `pages/Onboarding.tsx:316-336,379-385`, `App.tsx:394-397,702-704`
- **"Close" just restarts the wizard**: it navigates to /dashboard, but `onboardingLocked` redirects straight back to /onboarding. The wizard remounts at step 1 and everything entered is lost. *P2 · dead-control* · `pages/Onboarding.tsx:399-401`, `App.tsx:702-704`
- **Teammate rows cannot be removed**: "Add teammate" appends rows, but there is no remove control (`X` is imported and unused). *P2 · form* · `pages/Onboarding.tsx:488-511`
- **Payment terms field fights the user**: clearing the number snaps it back to 14, so the user cannot clear and retype. It has no `min`, so negative days are accepted. *P3 · form* · `pages/Onboarding.tsx:518`
- **Country defaults to Canada**: any tenant without a country gets "Canada" and a 🇨🇦 flag, ignoring the locale already detected for currency and timezone. *P3 · feedback* · `pages/Onboarding.tsx:203,387-388`
- **Timezone is free text**: no validation; any string is saved. *P3 · form* · `pages/Onboarding.tsx:451`
- **Review shows raw keys**: Industry appears as e.g. `b2b_saas` instead of its label. *P3 · feedback* · `pages/Onboarding.tsx:627`
- **Placeholder KPI**: the "Sales Automation Ready" tile always shows 8 (the step count) as if it were a measured number. *P3 · feedback* · `pages/Onboarding.tsx:407`

### /dashboard (pages/Index.tsx + pages/dashboard/*)

- **Load failure looks like real zeros**: if `fetchDashboardData` fails, the error only goes to `console.error`. Every list and total resets to 0 with no error card or retry, so users see "$0" and "0 new leads" as real figures. The secondary loaders do the same with `console.warn`. *P2 · feedback* · `pages/Index.tsx:559-569,610-614`
- **No loading state**: `isLoading` only sets `aria-busy`. KPIs, charts and cards render zeros, "No prior data" and empty states while data is loading. *P2 · feedback* · `pages/Index.tsx:460,1070`
- **"New leads" KPI mixes two measures**: the value counts every lead currently in the "lead" stage (all time), while the delta and note compare leads created in the last 7 days. "Deals won" has the same all-time-value versus 7-day-delta mismatch. *P2 · feedback* · `pages/Index.tsx:902-923`
- **Amounts always use $**: `formatMoney` and `usd` hard-code $, although onboarding lets the tenant choose CAD, GBP, INR, EUR and others. *P2 · feedback* · `pages/Index.tsx:164-166,894`
- **Board view click completes the task**: in Today tasks › board view, clicking a task mini-card calls `onToggle` and marks it done or undone instead of opening it. *P2 · dead-control* · `pages/dashboard/Widgets.tsx:474`
- **Task rows not keyboard-usable**: Today-task rows are `<li onClick>` with no role, tabIndex or key handler. *P2 · a11y* · `pages/dashboard/Widgets.tsx:486`
- **Fake highlight count**: the line reads "`openDeals.slice(0,3).length` deals should have next action checked", which is always ≤3 and not a real measure. *P3 · feedback* · `pages/Index.tsx:1062`
- **Delete is shown automatically and is irreversible**: the notification card slides open its Delete/Open tray 2.6s after load. Delete has no confirm and no undo, and "Open" uses a pencil (edit) icon. *P3 · a11y* · `pages/dashboard/Widgets.tsx:63-67,104-109`
- **"Clear" marks everything read**: the card's "Clear" calls `markAllAsRead()` for the whole account, not just the 3 visible notifications. *P3 · feedback* · `pages/dashboard/Widgets.tsx:115-125`, `pages/Index.tsx:723-732`
- **"+N more" is not a link**: "+N more in Notifications" is plain text. *P3 · dead-control* · `pages/dashboard/Widgets.tsx:136`
- **Fixed "Synced just now" status**: the hero tooltip always says this, whatever the real sync state. *P3 · feedback* · `pages/dashboard/Top.tsx:38`

### /calendar (also /meetings)

- **Form closes before the save finishes, so input is lost on failure**: the event form calls `onSubmit(...)` and then `onClose()` straight away. The API call runs afterwards, so on any server error (validation, 403, network) the modal is already gone and only a toast remains. Reschedule does the same. *P1 · form* · `pages/Calendar.tsx:473-495,715-719,1212-1214,1260-1262`
- **Linked lead/customer pickers are incomplete**: they load only the first 100 records, silently drop any without an email, and have no search. *P2 · form* · `pages/Calendar.tsx:430-453,642,652`
- **Events capped at 200 with no date range**: busy calendars silently miss events in the months being viewed. *P2 · feedback* · `pages/Calendar.tsx:1089`
- **Modal and drawer keyboard handling**: Escape is a document-level listener per modal, so pressing Escape in the delete confirm that sits over the details drawer closes both. There is no focus trap or focus restore. A pointer-down on the backdrop throws away an unsaved event form without asking. *P2 · a11y* · `components/planora/tpl/ui.tsx:432-490`
- **Meeting link not validated**: a link typed without `https://` becomes a relative `href` on "Join meeting", which breaks. *P3 · form* · `pages/Calendar.tsx:593,881`
- **Wrong toast wording and tone**: toasts say "Event Created/Updated/Deleted" on /meetings, and the delete success toast uses the destructive (error) style. *P3 · feedback* · `pages/Calendar.tsx:1204,1274`
- **Delete can be sent twice**: the confirm button has no disabled or loading state, so a double click sends two deletes and the second shows an error. *P3 · form* · `pages/Calendar.tsx:2040`
- **Confusing reference field**: "Reference ID / name" is free text where the user must type a record ID, next to a "Reference type" select. *P3 · form* · `pages/Calendar.tsx:631`

### /tasks

- **Duplicate tasks on double click**: Create/Update Task has no pending state (it is only disabled when the title is empty), and each click awaits the API separately. *P2 · form* · `pages/Tasks.tsx:503-527,994-1006`
- **"Assignees" picker allows only one person**: `toggleAssignee` replaces the selection with `[assignee]`, so choosing a second member removes the first. *P2 · form* · `pages/Tasks.tsx:543-549`
- **"Recurring Task" toggle has no schedule**: the switch says "This task repeats on a schedule" but there are no frequency or interval fields. *P2 · form* · `pages/Tasks.tsx:687-701`
- **Misleading load error**: any failure to fetch tasks shows "Failed to load tasks. Please login." and empties the board. *P2 · feedback* · `pages/Tasks.tsx:1898-1901`
- **Cramped two-column form on phones**: the form uses `grid grid-cols-2` with no breakpoint inside the dialog, so selects and date pickers get squeezed. *P3 · layout* · `pages/Tasks.tsx:601,647,710,760`
- **Unlabelled icon buttons**: remove-assignee, subtask toggle and subtask remove have no `aria-label`. *P3 · a11y* · `pages/Tasks.tsx:832-838,928-940,948-954`
- **Medium and High look the same**: both priorities use the same warning colour. *P3 · layout* · `pages/Tasks.tsx:175-176`
- **Placeholder focus metric**: the Insights "focus hours" assume a hard-coded 600 minutes per week. *P3 · feedback* · `pages/Tasks.tsx:2396-2397`
- **Archive acts at once**: Archive sets the task to CANCELLED with no confirm or undo. *P3 · feedback* · `pages/Tasks.tsx:2247-2267`

### /notifications

- **Bulk delete without confirmation**: the bulk Delete permanently removes every selected notification at once. *P2 · feedback* · `pages/Notifications.tsx:236-248,335`
- **Single delete without confirmation**: the per-item trash deletes immediately. *P3 · feedback* · `pages/Notifications.tsx:416`
- **Clickable rows not keyboard-usable**: timeline items are `<li onClick>`, and the Inbox-status rows are `<li onClick aria-pressed>`, with no role, tabIndex or key handler. *P2 · a11y* · `pages/Notifications.tsx:368-372,501`
- **Two Refresh buttons**: the top bar and the page header both show one. *P3 · layout* · `components/shell/route-actions.ts:52-59`, `pages/Notifications.tsx:287`
- **No select-all**: bulk actions need ticking up to 50 rows one by one. *P3 · form* · `pages/Notifications.tsx:380`

### /profile

- **One failed request blanks the whole profile**: profile, leave requests and attendance load through one `Promise.all`. If leave or attendance fails (for example, no attendance permission), the page shows "Profile unavailable". *P2 · feedback* · `pages/Profile.tsx:348-366,425-441`
- **Edit dialog offers fields the user cannot change**: it reuses the admin AddEmployeeDialog, so email, position, department, employment type, join date and salary all look editable. The self-service payload drops them, and the user only learns this from a warning toast after saving. *P2 · form* · `pages/Profile.tsx:228-245,263-273,404-412,623-630`

### /help

- **"Live Chat" opens team chat, not support**: the card ("Start Chat", "Reply in your inbox") navigates to /chats, the internal team chat. *P2 · dead-control* · `pages/HelpCenter.tsx:187-190,239`
- **Listed shortcut does nothing**: the shortcut list documents ⌘B "Toggle sidebar", but App has no handler for it and the palette hides the sidebar command. *P2 · dead-control* · `pages/HelpCenter.tsx:105`, `App.tsx:626-688,1317-1327`
- **Feedback textarea unlabelled and unlimited**: no label (placeholder only) and no `maxLength`. *P3 · a11y* · `pages/HelpCenter.tsx:489-496`
- **Two "Contact Support" buttons**: one in the top bar and one in the page header. *P3 · layout* · `components/shell/route-actions.ts:106-112`, `pages/HelpCenter.tsx:247-249`

---

**Totals: 2 P1, 41 P2, 34 P3 (77 findings)**

---

## 3B. B: Leads, Accounts, Contacts, Deals, Notes, Data import

Scope: routes resolved through `frontend/src/App.tsx`. All paths below are relative to `frontend/src/`. Every finding was checked against the code. Nothing was run.

Severity: P1 = broken, blocks the user, or loses data · P2 = clearly wrong or confusing · P3 = polish

---

### /leads (pages/Leads/AllLeads.tsx)

- **The lead form can't scroll on mobile, so the fields and footer get cut off** (P1, layout). On mobile the `LeadFormDialog` content gets `overflow-hidden max-h-[92dvh] p-0` but no `overflow-y-auto`. Only desktop adds it. The global rule `.pl-dialog.p-0 > * { flex-shrink: 0 }` (styles/planora/shell.css:1135-1138) lets only children with an `overflow-y-auto` class shrink, and the `<form>` has none. The long six-tab form is clipped and can't be scrolled, and the sticky footer only works inside a scrolling container. `AllLeads.tsx:1588-1594`, footer `2736`.
- **Clicking a source row in "Leads by source" or "Top sources" filters by the wrong value** (P2, dead-control). `leadSourceSummary` is keyed by `lead.leadSourceName`, a name. But `setSelectedSource(source)` feeds `leadSourceId` in `getLeadPage`, so the API is filtered by a name used as an ID. The list comes back empty and the chip reads "Source: <name>". `AllLeads.tsx:4851-4858, 5159, 5394`, with the query at `3667`.
- **Header "Export CSV" exports only the current page of 50 leads** (P2, feedback). `exportLeadRecords(filteredLeads)` and `filteredLeads = leads`, which is one server page (`limit: 50`). Nothing tells the user the file is partial. `AllLeads.tsx:5102, 3664, 3825`.
- **Search sends one API request per keystroke and can show stale results** (P2, feedback). `searchQuery` is a direct dependency of `loadLeads`. There is no debounce and no request-id guard, so a slower earlier response can overwrite a newer one, and the skeleton flashes on every key. `AllLeads.tsx:3658-3692`.
- **Mobile bulk "Assign" button does nothing for users without assign permission** (P2, dead-control). The button is gated on `canUpdateLeads`, but the Assign dialog only renders when `canAssignLeads`. Desktop correctly gates on `canAssignLeads`. `AllLeads.tsx:5457-5461` vs `5615`.
- **"Save Draft" is not a draft** (P2, form). It calls the same `submitLeadForm()` as Submit: it runs full validation on every tab and saves the lead normally. Both add and edit label the final button "Submit Lead". `AllLeads.tsx:2744-2747, 2766`.
- **Schedule meeting dialog can't scroll** (P2, layout). `DialogContent` is `p-0 overflow-hidden` and the form has no scrolling container. On short viewports (phones, landscape) the submit button is clipped. `AllLeads.tsx:3232, 3255`.
- **Online meeting link defaults to `https://meet.google.com/new`** (P2, form). Every click on that URL creates a different room, so the host and the lead never meet in the same call. `AllLeads.tsx:3219`.
- **Default meeting date can be off by one day** (P3, form). The date is computed with `toISOString().split("T")[0]`, which is UTC. In Canadian evenings it lands a day later, and the weekend skip is checked against the local day. `AllLeads.tsx:3186-3192` (same pattern in `Pipeline.tsx:1221`).
- **KPI tiles and total aren't refreshed after add or delete** (P3, feedback). `handleAddLead`, `handleDeleteLead` and bulk delete only patch `leads`. `statistics` and `pageMeta.total` stay stale until the next reload. `AllLeads.tsx:4156, 4332, 4818`.
- **Phone, email and company are mandatory, and phone must be Canadian (NANP) format** (P3, form). Leads created by import or the public form without these fields can't be edited and saved until someone invents values. `AllLeads.tsx:1216-1230`.
- **Pressing Enter in the lead form does nothing until the last tab** (P3, form). `handleSubmit` returns early when `!isLastTab`. `AllLeads.tsx:1566-1574`.
- **Clickable table rows aren't keyboard accessible** (P3, a11y). `<tr onClick={p.onView}>` has no `tabIndex` or key handler. Card view has them. `AllLeads.tsx:646`.
- **Many dialog field grids use `grid-cols-2` / `grid-cols-3` with no breakpoint** (P3, layout). Inputs get cramped to about 140px at 375px width. `AllLeads.tsx:1715, 1836, 2055, 2241, 2295, 2853, 3259, 3319`.

### /leads/pipeline (pages/Leads/Pipeline.tsx)

- **Deleting a lead has no confirmation** (P1, feedback). `handleLeadDelete` calls `deleteLead` right away. It is reached from the card menu "Delete" and from the mobile swipe action (`SwipeActionCard` calls `onDelete` directly). `Pipeline.tsx:927-938`, menu `418`, swipe `485`.
- **The board shows only the first 100 leads** (P2, feedback). `getLeads()` defaults to `limit: 100` (features/leads/services/leads-service.ts:21). The header still says "N leads across stages", so stage counts and pipeline value are silently wrong for larger tenants. `Pipeline.tsx:747`.
- **Lead detail slide-over has no Escape key or focus handling** (P3, a11y). The custom `motion.aside` panel has no keydown handler, focus trap or initial focus. Only the backdrop click and the X button close it. `Pipeline.tsx:624-685`.
- **Schedule meeting dialog can't scroll** (P2, layout). Same `p-0 overflow-hidden` problem as on All Leads. `Pipeline.tsx:1777, 1791`.

### /leads/:id (pages/Leads/LeadDetailPage.tsx)

- **When related lists fail to load, the page says they are empty** (P2, feedback). Failures for documents, deals, tasks, quotes and emails only `console.error`, and the cards then show "No …" empty states. `LeadDetailPage.tsx:729-812`.
- **"Qualify lead" button has no loading or disabled state** (P3, feedback). A double click fires two status updates and two "qualification deal" toasts. `LeadDetailPage.tsx:1040-1043, 867-881`.
- **"Tasks", "Meetings" and the "View all" links open global lists, not this lead's records** (P3, dead-control). They navigate to `/tasks`, `/meetings`, `/deals` and `/quotes` without a lead filter. `LeadDetailPage.tsx:1034-1035, 1283, 1308, 1329`.
- **"Edit lead" sends the user away from the detail page** (P3, form). It navigates to `/leads` with `state.editLeadId`, and after saving the user stays on the list. `LeadDetailPage.tsx:1036, 1440`.

### /leads/sources (pages/LeadSources/LeadSources.tsx, AddSourceDialog.tsx)

- **"No lead sources match the current filters" shows while loading and after a load error** (P2, feedback). The table isn't gated on `isLoading`, and `fetchData` failures leave `sources=[]` with only a toast. `LeadSources.tsx:734-813` (row at 810), fetch at `387-402`.
- **Mobile filter drawer footer is hard-coded white** (P2, dark-mode). `DrawerFooter className="border-t bg-white"` shows as a white bar in dark mode. The Apply button also uses a hard-coded `bg-[#6637F4]`. `LeadSources.tsx:908, 919`.
- **Add-source wizard allows "Manual (specific person)" with nobody selected** (P2, form). `canProceed()` returns true for step 3 whatever `assignedUserId` is. The source is created with auto-assign on and no assignee. `AddSourceDialog.tsx:162-167, 263-275`.
- **API-endpoint validation only runs at the final step** (P3, form). The "API endpoint required" error appears on Create (step 5), after the user has passed the config step. `AddSourceDialog.tsx:118-128`.
- **If the source types fail to load, step 1 is blank** (P3, feedback). `/lead-sources/types` errors are swallowed and the grid renders nothing, with no message. `AddSourceDialog.tsx:72`.
- **"Edit" icon does the same thing as "View", and the "Trend" column is always "—"** (P3, dead-control). `LeadSources.tsx:780, 783-788`.

### /lead-sources/:id (pages/LeadSources/LeadSourceDetail.tsx)

- **"Regenerate" webhook secret has no confirmation** (P2, feedback). One click invalidates the secret that live Google Ads, Meta or website bridges use. `LeadSourceDetail.tsx:477`, handler `259-286`.
- **The auto-assign toggle can't choose a method or rep** (P3, form). Assignment method and assigned user aren't editable here, and the type-specific integration config set at creation can't be edited anywhere. `LeadSourceDetail.tsx:428`.
- **Source name can be saved blank** (P3, form). `handleSave` sends `editName` without checking it. `LeadSourceDetail.tsx:186-209`.

### /leads/sources/forms (+ new, :id, :id/edit, submissions, analytics) (pages/Forms/FormBuilderPage.tsx)

- **The "Choices" box can't be typed into normally** (P1, form). The textarea is controlled from `options.map(label).join("\n")`, and every keystroke goes through `labelsToOptions`, which trims and drops empty lines. Pressing Enter removes the new line at once, and a trailing space is trimmed, so "Real Estate" can't be typed. Dropdown, radio and checkbox fields can only be filled by pasting. `FormBuilderPage.tsx:812-818, 64-74`.
- **Blank page when the form fails to load** (P1, feedback). When `getForm(id)` fails (404, 403 or network) on `:id`, `:id/edit`, `/submissions` or `/analytics`, `form` stays null and the component returns `null` after a toast. There is no message or way back. `FormBuilderPage.tsx:641`.
- **Builder edits are lost on navigation with no warning** (P2, form). Back, the sidebar or a route change throws away unsaved fields. There is no dirty-state guard. `FormBuilderPage.tsx:209-224, 644-655`.
- **"Archive" takes a published form offline with no confirmation** (P2, feedback). `FormBuilderPage.tsx:872`, handler `306-315`.
- **Save does no client-side validation** (P2, form). An empty form name, duplicate or blank `internalName`, and choice fields with no options are all sent to the server. Duplicate internal names make submitted values collide. `FormBuilderPage.tsx:279-292, 776-778`.
- **Field width, help text and default value can't be edited** (P3, form). `width` (HALF/FULL) and `helpText` drive the preview and the public form but have no control, and hidden fields have no default-value input, so they submit nothing. `FormBuilderPage.tsx:757-828`.
- **If the forms list fails to load, it shows "No forms yet."** (P3, feedback). The error is only a toast. `FormBuilderPage.tsx:181-182, 488-494`.
- **The Publish button has no pending state** (P3, feedback). It can be clicked twice while save and publish are in flight. `FormBuilderPage.tsx:844`.
- **Submission "View" dumps raw JSON** (P3, a11y/UX). It shows `JSON.stringify` of submitted, mapped and tracking data instead of labelled fields. `FormBuilderPage.tsx:566-570`.

### /forms/:publicId (pages/Forms/PublicFormPage.tsx)

- **The submit error message can't be read** (P1, feedback). It renders as `bg-destructive … text-destructive`, red text on a red background, so visitors can't see why the submission failed. `PublicFormPage.tsx:103`.
- **A required file-upload field blocks submission forever** (P2, form). File upload renders as "not available", but the required check only skips heading, divider and hidden fields. A required `file_upload` field always counts as missing. `PublicFormPage.tsx:60-68, 116-118`.
- **Labels aren't tied to their inputs** (P3, a11y). `<Label>` has no `htmlFor` and inputs have no `id`. The choice `<Select>` and the checkbox group also don't enforce `required` natively. `PublicFormPage.tsx:125-142`.

### /organizations and /accounts (pages/Organizations.tsx)

- **Linked-record tables show raw API values** (P2, layout). `LinkedTable` prints `String(row[column])`: dates as ISO strings, money as bare numbers, enums like `IN_PROGRESS`, objects as `[object Object]`. Headers are camelCase split, for example "first Name". `Organizations.tsx:966-975`.
- **Currency is free text, and a bad code can crash rendering** (P2, form). `formatCurrency` passes the currency straight to `Intl.NumberFormat`, which throws a RangeError for codes like "CA" or "C$". If the backend accepts the value, the list, cards and detail view all crash. `Organizations.tsx:831, 108-110, 623, 677, 902`.
- **If organizations fail to load, the page says there are none** (P3, feedback). `loadOrganizations` only toasts, then shows "No organizations found. Create your first organization". `Organizations.tsx:219-228, 571-573`.
- **Validation is toast-only** (P3, form). Required fields aren't highlighted and the email format isn't checked client-side. `Organizations.tsx:378-381`.

### /client-list (pages/ClientList.tsx)

- **Only the first 100 accounts are ever loaded** (P1, feedback). `getClients()` requests `page: 1, limit: 100`, while search, filters, counts and pagination all run client-side. Accounts past 100 are invisible and can't be searched. `ClientList.tsx:715`, service `features/clients/services/clients-service.ts:60-62`.
- **Export (CSV, Excel, PDF) does nothing** (P1, dead-control). `handleExport` shows an "Exporting…" toast and contains `// Implement actual export logic here`. `ClientList.tsx:939-945, 992-994`.
- **Favourites are fake** (P2, dead-control). `handleToggleFavorite` only flips local state, and `fetchClients` resets `isFavorite: false`, so favourites disappear on refresh. `ClientList.tsx:931-937, 723`.
- **A partial bulk-delete failure leaves the list wrong** (P2, feedback). `Promise.all`: if any delete fails, the ones that succeeded are still deleted on the server, but the UI removes none of them and keeps the selection, so a retry hits 404s. `ClientList.tsx:770-800`.
- **Quick view "Outstanding Balance" can't be read** (P2, dark-mode/contrast). The card uses solid `bg-destructive` / `bg-success` with `text-destructive` / `text-success` text, the same colour on the same colour. `ClientList.tsx:1636-1660`.
- **Quick view shows "Edit Client" regardless of permission, and long emails overflow** (P3, a11y/layout). The email `<p>` in `grid-cols-2` has no `min-w-0` or `break-all`. `ClientList.tsx:1591-1608, 1700-1708`.

### /client-list/add and /client-list/:id/edit (pages/AddClient.tsx)

- **Logo uploads are capped at 10 KB** (P2, form). `file.size > 10 * 1024` rejects almost every real logo. `AddClient.tsx:605`.
- **Edit page says "All changes will be saved automatically"** (P2, feedback). Nothing autosaves: the user must press Update, and Back discards changes without a warning. `AddClient.tsx:698`.
- **Country is locked to "Canada" and the postal code must be Canadian** (P2, form). The country input is a disabled literal "Canada", even when address autocomplete has set `formData.country` to something else, and validation requires a Canadian postal code. Non-Canadian accounts, including ones created on /organizations, can't be saved here. `AddClient.tsx:893, 351-353, 851`.
- **Clearing a number field stores 0** (P3, form). `handleNumberChange` does `Number(value)`, so `""` becomes `0`. `AddClient.tsx:566`.

### /client-list/:id (pages/ClientDetail.tsx)

- **Blank page when the account fails to load** (P1, feedback). `fetchClient` only `console.error`s, then `if (!client) return null;`. There is no message or back link. `ClientDetail.tsx:285, 494`.
- **Header "Create Deal" loses the account context** (P2, dead-control). It goes to `/projects/add`, which redirects to `/deals?create=1` with no `clientId`. The empty-state CTA correctly passes `&clientId=`. `ClientDetail.tsx:524` vs `615`.
- **Create Deal, Add Note, Edit Organization and Add Task show without permission checks** (P2, a11y/permissions). Only `files.create` is checked, so users without permission see controls that fail or bounce. `ClientDetail.tsx:521-532, 662, 837`.
- **"Create task" with an empty title does nothing** (P3, form). `handleAddTask` returns silently and the button isn't disabled. `ClientDetail.tsx:443-444, 837`.
- **"Create invoice" doesn't pass the account** (P3, dead-control). It navigates to `/invoice/create` with no client. `ClientDetail.tsx:683`.

### /contacts and /client-contact-list (pages/ClientContactList.tsx, pages/contacts/*)

- **Only the first 100 contacts are ever loaded** (P1, feedback). `/contacts` is fetched with `limit: 100` and no page, while search and pagination run client-side. The company dropdown uses `getClients` (100) and deals use `limit: 200`. `ClientContactList.tsx:381, 397, 409`.
- **Every phone field must be in Canadian (NANP) format** (P3, form). Office, mobile and alternate phones all go through `getCanadianPhoneError`, so international contacts can't be saved. `contacts/ContactDialog.tsx:185-198`.
- **"Schedule meeting" in the drawer loses the contact** (P3, dead-control). It opens `/calendar?create=1` without the contact. `contacts/ContactDrawer.tsx:122`.

### /clients/groups (pages/ClientGroups.tsx)

- **Member changes are never saved** (P1, form/data loss). `handleUpdateMembers` only updates local state and shows "Members Updated". `addGroupMembers` and `removeGroupMember` are imported but never called, so every change disappears on reload. `ClientGroups.tsx:1447-1472`, imports `10-11`, save `786-790`.
- **The group form closes before the API call finishes** (P2, form). `handleSubmit` calls `onSubmit(formData); onClose();` without awaiting. On failure the typed data is gone and only an error toast remains. `ClientGroups.tsx:546-552, 1388-1442`.
- **"Auto-update Members" toggle is fake** (P2, dead-control). `isAutomatic` is never sent to `createGroupApi` or `updateGroupApi`, and there is no rules UI. `ClientGroups.tsx:700-713, 1392-1416`.
- **Group details "Email Group" and "Export" buttons have no onClick** (P2, dead-control). The card menu has a working `emailGroup`. `ClientGroups.tsx:1149-1156`.
- **Mobile card menu "Edit" and "Manage Members" open the view dialog instead** (P2, dead-control). `onEdit={onView} onManageMembers={onView}`. `ClientGroups.tsx:436`.
- **Header "Import" goes to the lead import page** (P2, dead-control). `/data-import` imports leads, not groups. `ClientGroups.tsx:1557`.
- **Duplicate colour swatches** (P2, form). Purple, Teal and Indigo are all `hsl(var(--primary))`, and Yellow and Orange are both `--warning`. Picking "Teal" highlights Purple and Indigo too. `ClientGroups.tsx:182-192`.
- **Colour tints use invalid CSS** (P3, layout). `${color}15` becomes `hsl(var(--info))15`, so icon tiles and the preview lose their background. `ClientGroups.tsx:680, 686`.
- **Swatch buttons have no accessible name** (P3, a11y). Icon-only buttons with only `title`. `ClientGroups.tsx:653-663`.

### /crm (pages/CRMPage.tsx)

- **This signed-in route shows a third-party marketing landing page** (P2, dead-control/mock data). It renders "YoursoftCRM" branding, a fixed z-50 marketing navbar, "Sign In" and "Start Free Trial" buttons, invented stats ("Trusted by 500+ Canadian companies", "+127%") and "© 2024 Yoursoft Digital". `CRMPage.tsx:311, 327-328, 552, 534, 1191`.
- **Dead buttons on /crm** (P2, dead-control). "Watch Demo", "View All Integrations" and "Talk to Sales" have no onClick. `CRMPage.tsx:430-433, 1048-1051, 1135-1138`.
- **Hard-coded light palette on /crm** (P2, dark-mode). `text-gray-900`, `text-gray-500`, `bg-gray-50`, `border-gray-100` and `from-red-50 via-white` on `bg-card` give dark-on-dark text in dark mode. `CRMPage.tsx:100-104, 267, 281, 386, 413, 550` and many more.
- **Mobile menu toggle has no aria-label** (P3, a11y). `CRMPage.tsx:352-357`.

### /deals (pages/Deals.tsx)

- **Deal modal tab bar is fixed at five columns** (P3, layout). `TabsList className="grid w-full grid-cols-5"`: at about 375px each tab is roughly 65px and "Lost Details" overflows. `Deals.tsx:505`.
- **Deal validation errors don't open the tab that needs fixing** (P3, form). "Lost reason required" or "Account required" are toast-only, even when the field is on a different tab from the one showing. `Deals.tsx:442-456`.
- **Deal modal labels aren't linked to inputs** (P3, a11y). `<Label>` without `htmlFor`. `Deals.tsx:515-560`.

### /notes (pages/crm/NotesPage.tsx)

- **Coming back to /notes without a projectId says "No deals available"** (P2, feedback). The effect `setProjectId(requestedProjectId)` sets `""` when you go from `/notes?projectId=x` to `/notes` (for example from the sidebar). The page then shows "No deals available. Create a deal first" while deals exist. `NotesPage.tsx:68, 231`.
- **The deal picker only lists the first 200 deals** (P3, feedback). `getProjects({ limit: 200 })` has no search, so later deals can't be picked. `NotesPage.tsx:56`.
- **Picking a deal wipes other URL parameters** (P3, layout). `setSearchParams({ projectId })` replaces them all, and the picker is a fixed `minWidth: 260` in the toolbar. `NotesPage.tsx:226`.

### /data-import (pages/crm/DataImportPage.tsx, pages/Leads/LeadImportDialog.tsx)

- **Closing the import dialog throws away all row edits with no warning** (P2, form). After preview, Cancel, Escape or an outside click runs `reset()`, discarding the mapping and per-row overrides. `LeadImportDialog.tsx:68-72`.
- **"Accepted format: CSV" is wrong** (P3, feedback). The dialog accepts CSV, JSON, XLSX and PDF. `DataImportPage.tsx:90` vs `LeadImportDialog.tsx:133-134`.
- **No result after import** (P3, feedback). `onImported` is a no-op: there is no link to the imported leads and no summary on the page. Lookup failures (`.catch(() => [])`) also show "0 lead sources" silently. `DataImportPage.tsx:22-23, 119`.

### Cross-cutting

- **Shared `SearchInput` has no accessible name** (P3, a11y). Its `<input>` has a placeholder only, no `aria-label`. It is used on leads, pipeline, sources, organizations, clients and groups. `components/planora/tpl/ui.tsx:191-203`.
- **Create and edit dialogs close on outside click or Escape and drop typed data without a prompt** (P3, form). Seen in the Organizations form, Notes editor, Contact dialog and Lead form. `Organizations.tsx:718`, `NotesPage.tsx:249`, `AllLeads.tsx:1587`.

---

Totals: P1 = 10 · P2 = 39 · P3 = 40 (89 findings)

---

## 3C. C: Sales, Finance and public signing/booking routes

Read-only code review of `frontend/src` (Sales-Zodo-CRM-uiaudit). Paths are relative to `frontend/src`.
Severity: P1 = broken/blocks user or loses data, P2 = clearly wrong/confusing, P3 = polish.

Route map notes: `/kanban` redirects to `/pipeline` (pages/Kanban.tsx); `/quotes` redirects to `/proposals` (pages/Quotes.tsx); `/expenses` redirects to `/bookkeeping?tab=transactions`; `/call-logs` renders the same CallsPage as `/calls`; `/bookings` has no live route (commented out).

### Sales


#### /pipeline (Kanban.tsx, /kanban redirects here)

- **A cleared due date is never saved** — `handleUpdateTask` sends `dueDate: task.dueDate ? … : undefined`, so emptying the date input leaves the field out of the PUT. The server keeps the old date, the toast says "Task updated", and the old date comes back on reload. `P2` · form · `pages/Kanban.tsx:907`
- **Due dates show a day early west of UTC** — a `YYYY-MM-DD` value is saved as `new Date(task.dueDate).toISOString()`, which is UTC midnight. The card then reads it back in local time, so US users see the previous day and the "late"/"soon" markers trigger a day off. `P2` · form · `pages/Kanban.tsx:850`, `pages/Kanban.tsx:907`, `pages/Kanban.tsx:250-251`
- **Load failure looks like an empty board and has no retry** — on error the columns reset to empty, so every lane says "No tasks yet". The toast says "Refresh the pipeline to try again", but the page has no refresh button and no error state. `P2` · feedback · `pages/Kanban.tsx:816-823`, `pages/Kanban.tsx:413-417`
- **Filtered lanes say "No tasks yet"** — when search or the priority filter hides every card in a lane, the empty state still reads "No tasks yet" and gives no hint to clear the filter. The header counts also use the unfiltered totals. `P3` · feedback · `pages/Kanban.tsx:416`, `pages/Kanban.tsx:1081-1094`
- **Server error messages are hidden** — create, update, delete and move failures all show fixed text ("Review your access and try again") and the API's `response.data.message` is never shown. A validation reason, such as a bad date, cannot reach the user. `P3` · feedback · `pages/Kanban.tsx:879-885`, `pages/Kanban.tsx:938-944`, `pages/Kanban.tsx:969-975`
- **Closing the task dialog drops edits without warning** — `onOpenChange={onClose}` means Escape, a backdrop click or Cancel throws the form away with no dirty check. If you close it while a save is still running, a failed save also loses the input, because the error toast fires after the form is gone. `P3` · form · `pages/Kanban.tsx:515`
- **Mobile FAB shadow class is invalid** — `shadow-[0_16px_36px_hsl(var(--primary) / 0.35)]` has spaces inside the arbitrary value, so Tailwind splits it and generates no shadow. `P3` · layout · `pages/Kanban.tsx:1205`

#### /meetings (Calendar.tsx)

- **The event form closes before the save finishes, so a failed save loses everything typed** — `submit()` calls `onSubmit(...)` without awaiting it and then calls `onClose()` straight away (`onSubmit` is typed `=> void`). If create or update fails (validation, permissions, network), the modal is already gone. Only an error toast is left and every field, including attendees, is lost. There is also no saving or disabled state on the submit button. `P1` · form · `pages/Calendar.tsx:473-495`, `pages/Calendar.tsx:1989`
- **Reschedule has the same problem and no date check** — `save()` fires `onSave` and closes without waiting. If the date field is cleared, the result is an Invalid Date, `toISOString()` throws, and the user only sees "Failed to update event." with the modal already closed. `P2` · form · `pages/Calendar.tsx:715-719`
- **Only the first 200 events are ever loaded** — `getCalendarEvents({ limit: 200 })` is called once, with no date range and no paging. The backend paginates (`meta.hasNextPage`), so moving to other months shows empty days once a tenant has more than 200 events. `P2` · feedback · `pages/Calendar.tsx:1089`
- **Multi-day events appear only on their first day** — `byDay` groups by `isoDay(e.start)` alone, so a 3-day holiday or an event past midnight is missing from later days in the month, week and day views and in the day panel. `P2` · layout · `pages/Calendar.tsx:1329-1336`
- **Load failure looks like a free, healthy schedule** — on fetch error `events` is set to `[]` and only a toast appears. The grid is empty, the side panel says "A free day — perfect for deep work" and insights say "Your schedule looks balanced", with no inline error or retry. `P2` · feedback · `pages/Calendar.tsx:1092-1100`, `pages/Calendar.tsx:1778-1786`, `pages/Calendar.tsx:1894-1905`
- **Escape closes the stacked modal and the drawer underneath** — the `Modal` and `Drawer` primitives each add a document `keydown` Escape listener. With Reschedule or Delete open on top of the event drawer, one Escape closes both layers. `P2` · a11y · `pages/Calendar.tsx:1994-2046` (primitive `components/planora/tpl/ui.tsx:432-447`)
- **"Duplicate" creates and emails right away** — the row-menu Duplicate calls `handleAddEvent({...e})` straight away with the original attendees, lead and client. Invitation emails go out again with no confirmation and no chance to change the time, and the copy lands on the same slot. `P2` · feedback · `pages/Calendar.tsx:1308`
- **Linked lead/customer choices are incomplete, so edit shows a blank** — only the first 100 leads and clients are fetched, and anything without an email is filtered out. An event linked to any other record opens with a value that is not in the options, and saving keeps a link the user cannot see. `P2` · form · `pages/Calendar.tsx:430-453`, `pages/Calendar.tsx:642`, `pages/Calendar.tsx:652`
- **Meeting link is not checked** — it is a plain text input with no URL check. A value like `meet.google.com/x` without `https://` is saved, and "Join call" (`window.open`) and "Join meeting" (`href`) then open it as a relative path inside the CRM, which 404s. `P2` · form · `pages/Calendar.tsx:592-594`, `pages/Calendar.tsx:271`, `pages/Calendar.tsx:881`
- **Misleading date error when the start date is empty** — clearing Start date makes `start` Invalid, so `badRange` is true and the error "Must be after the start" shows under the Ends time field, not under Start date. `P3` · form · `pages/Calendar.tsx:456-458`, `pages/Calendar.tsx:549`
- **Delete has no pending state** — the confirm modal's Delete button is never disabled while the request runs. A double-click sends two deletes, and the second shows an error toast after the first worked. `P3` · form · `pages/Calendar.tsx:2040`
- **Toast wording is wrong on the Meetings page and for successful deletes** — create and update always say "Event Created/Updated" even on /meetings. A successful delete uses the red `variant: "destructive"` style. `P3` · feedback · `pages/Calendar.tsx:1204`, `pages/Calendar.tsx:1252`, `pages/Calendar.tsx:1274`
- **No required marker on the title** — the title is the only required field but its label has no asterisk. The error only appears after a submit attempt shakes the modal. `P3` · form · `pages/Calendar.tsx:514`
- **Modals and drawers do not keep focus** — the primitives set `aria-modal` but do not trap Tab or return focus to the trigger, so keyboard users can tab into the page behind the event form and drawer. `P3` · a11y · `pages/Calendar.tsx:505`, `pages/Calendar.tsx:792`

#### /time-tracking (TimeTracking.tsx + components/time-tracking/*)

- **"Duplicate" can overwrite an entry you were editing earlier** — `editingEntry` is only cleared after a successful save. Cancel or Escape in the dialog only calls `setShowAddDialog(false)`. `handleDuplicateEntry` then goes through `handleSaveEntry`, which sees the stale `editingEntry` and calls `updateTimeEntry(editingEntry.id, …)`. The old entry is overwritten with the duplicate's data instead of a new one being created. `P1` · form · `pages/TimeTracking.tsx:325-329`, `pages/TimeTracking.tsx:353-357`, `pages/TimeTracking.tsx:429`
- **Pause time is kept only in the browser and is lost easily** — pause and resume only change React state, so the server keeps counting. Any `loadData()` resets `pausedTime: 0, isPaused: false`. That happens on Refresh, after any entry add, edit or duplicate, and on page reload. Stop then records the paused time as worked or billable time. `P1` · form · `pages/TimeTracking.tsx:171-181`, `pages/TimeTracking.tsx:298-313`, `pages/TimeTracking.tsx:332`
- **"Continue" on a row hides a running timer** — `handleContinueEntry` replaces state with `{...defaultTimerState, …}` (`isRunning: false`) even while a server clock-in is active. The Stop button disappears while the server keeps counting, and pressing Start then fails. The menu item is not disabled while a timer runs. `P1` · dead-control · `pages/TimeTracking.tsx:359-361`, `components/time-tracking/TimeEntriesTable.tsx:124`
- **"This Week" undercounts at the start of a month** — only `getTimeEntries("month")` is loaded, and the backend starts that range on the 1st. The Sunday-based week from `buildWeeklyData` can include previous-month days, which then show 0h in the Weekly Overview and in the "This Week" and "Billable" KPIs. `P2` · feedback · `pages/TimeTracking.tsx:65-76`, `pages/TimeTracking.tsx:168`, `pages/TimeTracking.tsx:255-257`
- **Hourly rate accepts negative values** — the input has `min="0"` but it sits outside a form, so nothing enforces it. `Number("-50")` is sent, and negative earnings show up in the table and the Earnings KPI. `P2` · form · `components/time-tracking/AddTimeEntryDialog.tsx:113`, `components/time-tracking/AddTimeEntryDialog.tsx:279-286`
- **Overnight entries cannot be logged or edited** — the dialog has one date and builds start and end on the same day. An end time earlier than the start (for example 22:00–02:00) is "Invalid time range". An existing entry that crosses midnight opens as invalid and cannot be saved unless its times are changed. `P2` · form · `components/time-tracking/AddTimeEntryDialog.tsx:63-67`, `components/time-tracking/AddTimeEntryDialog.tsx:88-93`
- **Timer controls are unlabelled icon buttons** — Start/Pause/Resume and Stop are `motion.button`s with only an icon and no `aria-label` or `type`. The billable `Switch` has no label either. `P2` · a11y · `components/time-tracking/ActiveTimer.tsx:212-246`, `components/time-tracking/ActiveTimer.tsx:189`
- **Deal Breakdown actions are invisible on touch and keyboard** — the "⋯" button is always `opacity-0 group-hover:opacity-100` with no breakpoint and no focus-visible fallback. On phones and tablets, "View Time Entries" and "Open Deal" cannot be found. `P2` · dead-control · `components/time-tracking/ProjectBreakdown.tsx:100`
- **Deal chips in the entries table have very low contrast** — project colours are `hsl(var(--…))` strings, so `getProjectColor(project.color)` always falls back to `teal`. The deal name then renders in `text-[#23D3EE]` on a 10% cyan tint over the card, roughly 2:1 contrast and fixed hex in both themes. The dot next to it uses a different colour. `P2` · dark-mode · `components/time-tracking/TimeEntriesTable.tsx:106`, `components/time-tracking/TimeEntriesTable.tsx:113`, `components/time-tracking/utils.ts:151`
- **Row action buttons are hidden from keyboard users** — the entries "⋯" button is `sm:opacity-0 sm:group-hover:opacity-100` with no `focus-visible:opacity-100`, so a desktop keyboard user tabs onto a button they cannot see. `P3` · a11y · `components/time-tracking/TimeEntriesTable.tsx:122`
- **Each date group is a separate table with no header** — every day renders its own `<Table>` with no column headers, so column widths shift from group to group. The group header also says "(1 entries)". `P3` · layout · `components/time-tracking/TimeEntriesTable.tsx:97`, `components/time-tracking/TimeEntriesTable.tsx:100`
- **Currency is fixed to USD** — `formatCurrency` always uses `en-US`/`USD` and the dialog label says "Hourly Rate ($)", whatever the tenant's currency. `P3` · feedback · `components/time-tracking/utils.ts:142-147`, `components/time-tracking/AddTimeEntryDialog.tsx:276`
- **Deal Breakdown only ever shows 5 deals** — it is capped at `slice(0, 5)`, and "View All" only clears the table filter, so other deals' totals cannot be seen. Long deal names have no `min-w-0`/`truncate` and push the numbers. `P3` · layout · `components/time-tracking/ProjectBreakdown.tsx:42-50`, `components/time-tracking/ProjectBreakdown.tsx:79`
- **A failed Duplicate leaves an unhandled rejection** — `handleSaveEntry` rethrows after its toast, and `onDuplicate={(e) => void handleDuplicateEntry(e)}` never catches it. `P3` · feedback · `pages/TimeTracking.tsx:336`, `pages/TimeTracking.tsx:394`


#### /calls and /call-logs (pages/Calls.tsx, CallDetailDrawer, useAiRep)
- **Long call notes stretch the table instead of truncating.** The `.person` inner `<div>` that wraps `<strong>/<small>` has no `min-width:0` and the cell has no `td-person`/max-width, so the `nowrap` + ellipsis never applies. A long `callNotes` makes the first column as wide as the whole note, and the table scrolls sideways for thousands of px. `P2` · layout · `pages/Calls.tsx:326`
- **Lead/Deal/Contact pickers only load the first 100 records and have no search.** `getLeads({limit:100})` / `getDeals({limit:100})` / `getAIContacts`: a call can't be linked to record 101+. When you edit a call already linked to such a record, the Select shows the "Select a lead (optional)" placeholder even though `leadId` is set, so it looks unlinked. `P2` · form · `pages/Calls.tsx:116`, `pages/Calls.tsx:360`
- **KPI tiles show 0 while calls load or after a load error.** `calls.length` etc. are computed from `[]` during loading/error, so "Total Calls 0" shows next to the spinner or the error message. `P3` · feedback · `pages/Calls.tsx:297`
- **Dialog labels are not tied to their controls.** Every `<Label>` in the Log/Edit Call dialog has no `htmlFor` and the inputs/Select triggers have no `id`, so screen readers announce unnamed fields. `P3` · a11y · `pages/Calls.tsx:352-387`
- **Unsaved call edits are lost on Escape or an outside click.** `onOpenChange` calls `closeCallDialog()`, which resets the form right away and never asks first. `P3` · form · `pages/Calls.tsx:345`
- **Follow-up date accepts past dates.** A "Callback Requested" call can be saved with a follow-up in the past; only a missing date is checked. `P3` · form · `pages/Calls.tsx:161`
- **AI call drawer flashes "Could not load this call." while closing.** When `callId` becomes null the query is disabled (`isLoading` false, `data` undefined), so for the ~260 ms exit animation the drawer shows the error alert branch. `P3` · feedback · `features/ai-rep/components/CallDetailDrawer.tsx:59`
- **Every page load fetches up to 50 sequential AI-call pages.** `allAiCalls` loops `aiRepApi.calls({limit:100})` up to 50 times before any "AI" chip or transcript button appears. This is slow on big tenants, and the chips pop in late. `P3` · feedback · `pages/Calls.tsx:85-96`
- **Date format is hard-coded to `en-CA`.** Follow-up dates always render in Canadian format whatever the user's locale. `P3` · layout · `pages/Calls.tsx:33`

#### /sequences (pages/Sequences.tsx)
- **Builder wraps buttons in a `<label>`, so clicking the label text changes the value.** `Field` renders a `<label>`. Under "Who gets enrolled", clicking the label forwards the click to the first button ("Lead") and resets the target type. Under "Status" it presses "Draft". `FieldGroup` exists for exactly this case and is not used here. `P2` · form · `pages/Sequences.tsx:206`, `pages/Sequences.tsx:218`, `pages/Sequences.tsx:221`
- **Pausing a sequence cancels open follow-up tasks with no confirmation.** The toggle and the "Pause" menu item call `actionMutation` straight away, even though the tooltip says "Pause and cancel open follow-up tasks". One mis-click wipes scheduled tasks. `P2` · feedback · `pages/Sequences.tsx:118`, `pages/Sequences.tsx:127`
- **Wrong error message for an invalid delay; the delay check is unreachable.** `save()` sets `tried` but does not return. In the mutation, `hasRunnableSteps` (which also checks delays) fails first and toasts "Add a title to every task or call step." for a delay of 400 or -1, so the delay-specific message at line 333 can never run. `P3` · form · `pages/Sequences.tsx:174-178`, `pages/Sequences.tsx:332-333`
- **Delay field can't be cleared.** `onChange={Number(e.target.value)}` turns an empty field into 0, so the field shows "0" or "05" while typing. `P3` · form · `pages/Sequences.tsx:233`
- **Builder edits are lost on Escape or a backdrop click.** The template `Modal` closes on Escape or a veil click with no dirty check, so a half-built multi-step sequence is thrown away. `P3` · form · `pages/Sequences.tsx:182-184`
- **Enroll record search fires a request on every keystroke.** `targetSearch` is in the query key with no debounce. `P3` · feedback · `pages/Sequences.tsx:295`, `pages/Sequences.tsx:612`
- **Template Modal/Drawer have no focus trap or focus return.** `Modal`/`Drawer` handle Escape but do not trap Tab or restore focus to the opener. Affects the builder, the enroll modal, the booking modals and the AI call drawer. `P3` · a11y · `components/planora/tpl/ui.tsx:446`, `components/planora/tpl/ui.tsx:475`

#### /email-templates (pages/EmailTemplates.tsx)
- **Merge variables are never shown in the editor.** The KPI says "5 merge fields per email", but the dialog never lists `{{contactName}}`, `{{companyName}}` and the rest. The only hint is the body placeholder, so users have to guess the names. `P3` · form · `pages/EmailTemplates.tsx:16`, `pages/EmailTemplates.tsx:176`
- **No required markers; Save is disabled with no explanation.** Name, Subject and Body are all required (Save stays disabled until filled), but no field is marked or explained. `P3` · form · `pages/EmailTemplates.tsx:173-180`
- **Category not in the fixed list shows a blank Select.** Editing a template whose `category` isn't one of the 5 hard-coded values shows an empty trigger. `P3` · form · `pages/EmailTemplates.tsx:15`, `pages/EmailTemplates.tsx:174`
- **Edit dialog title changes to "Create Template" while closing.** `useEffect(() => { if (!open) setForm(emptyTemplate) })` clears `form.id` during the exit animation. `P3` · feedback · `pages/EmailTemplates.tsx:58`
- **KPIs show 0 while loading.** Total/Active/Categories render 0 above the loading card. `P3` · feedback · `pages/EmailTemplates.tsx:104-111`
- **Body preview is cut at 260 characters with no ellipsis.** `slice(0, 260)` stops mid-word with no sign the text continues. `P3` · layout · `pages/EmailTemplates.tsx:148`
- **Labels not associated with inputs.** `<Label>` has no `htmlFor`/`id` pairing. `P3` · a11y · `pages/EmailTemplates.tsx:173-176`

#### /booking-pages (pages/BookingPages.tsx, AvailabilityForm, MeetingsPanel, useBooking)
- **Unsaved availability edits are thrown away when switching tabs.** `AvailabilityForm` keeps `draft` in local state and is unmounted when the tab changes to Upcoming/Past. There is no prompt and no persistence. `P2` · form · `pages/BookingPages.tsx:66`, `features/ai-rep/booking/AvailabilityForm.tsx:16`
- **Number fields snap to defaults when cleared.** `num(v, fallback)` swaps an empty value for 30 (meeting length) or 14 (days ahead), so deleting the value to retype it puts "30" back in the field. `P3` · form · `features/ai-rep/booking/AvailabilityForm.tsx:51`, `features/ai-rep/booking/AvailabilityForm.tsx:131`, `features/ai-rep/booking/AvailabilityForm.tsx:142`
- **Meeting length longer than the booking window is accepted.** `windowValid` only checks start < end, so 09:00–09:15 with a 60-minute meeting saves as valid and produces no bookable slots. `P3` · form · `features/ai-rep/booking/AvailabilityForm.tsx:52-58`
- **Move-meeting errors are reported twice.** `useBookingAction` already toasts "Could not do that" on every error, and `MoveDialog` also shows the same error inline (including the 409 "time was just taken"). `P3` · feedback · `features/ai-rep/booking/MeetingsPanel.tsx:108`, `features/ai-rep/booking/MeetingsPanel.tsx:117-122`
- **Destructive "Cancel meeting" uses the primary accent style.** The button that cancels and notifies the guest is styled `btn accent`, the same as a safe primary action. `P3` · feedback · `features/ai-rep/booking/MeetingsPanel.tsx:87`

#### /services (pages/ServicesPage.tsx)
- **Search box loses focus while typing in grid view.** The grid branch is a Fragment `<>…</>` while the loading branch is a `<FinCard>`. After the 250 ms debounce, `loading` flips true, React remounts the toolbar, and the `FinSearch` input loses focus after every pause. `P2` · form · `pages/ServicesPage.tsx:1097-1098`, `pages/ServicesPage.tsx:1166-1168`
- **Icon-only row actions have no accessible name.** The View, Edit and More buttons are icon-only `Button size="icon"`, and the Radix tooltip doesn't name them, so screen readers announce just "button". `P2` · a11y · `pages/ServicesPage.tsx:248`, `pages/ServicesPage.tsx:257`, `pages/ServicesPage.tsx:267`
- **Checkboxes and pager buttons are unlabeled.** The select-all and row checkboxes (list view) and the first/prev/next/last pager buttons have no `aria-label`. `P3` · a11y · `pages/ServicesPage.tsx:208`, `pages/ServicesPage.tsx:1127`, `pages/ServicesPage.tsx:976-997`
- **Detail dialog tint backgrounds are invalid CSS for 7 of 8 categories.** `${categoryInfo.color}15` gives `hsl(var(--primary))15`, which is invalid, so the icon tile and category pill lose their background. Only "Design" (`#EC4899`) works. `P3` · layout · `pages/ServicesPage.tsx:661`, `pages/ServicesPage.tsx:674`
- **Hard-coded light status colours in the detail dialog.** `bg-green-50 text-green-600` / `bg-red-50 text-red-600` don't adapt to dark mode (a light pill on a dark card). `P3` · dark-mode · `pages/ServicesPage.tsx:680`
- **Grid cards and service names open only on mouse click.** `<article onClick>` and `<div className="person fin-click" onClick>` have no role, tabIndex or key handler. `P3` · a11y · `pages/ServicesPage.tsx:215`, `pages/ServicesPage.tsx:348`
- **Edit dialog changes to "Create New Service" during close.** Closing sets `editService` to null, and the reset effect runs and empties the form during the exit animation. `P3` · feedback · `pages/ServicesPage.tsx:461-479`
- **Price/Duration row is two columns on every width.** `grid grid-cols-2` has no breakpoint, so on phones both icon-padded number inputs are squeezed to about 140 px. `P3` · layout · `pages/ServicesPage.tsx:574`
- **Currency is hard-coded to CAD / en-CA.** `formatCurrency` and the "Base Price (CAD)" label ignore the tenant's currency. `P3` · layout · `pages/ServicesPage.tsx:140-146`, `pages/ServicesPage.tsx:576`

#### /subscriptions (pages/Subscriptions.tsx)
- **Search and filters lose focus or remount on every keystroke.** `filters` is in the query key with no `placeholderData`. Each keystroke makes the query pending, `isLoading` true replaces the whole card (toolbar included) with `FinLoading`, and the search input unmounts. You can type one character at a time, and there is no debounce. `P1` · form · `pages/Subscriptions.tsx:65`, `pages/Subscriptions.tsx:161-184`
- **Money is rounded to whole dollars.** `money()` uses `maximumFractionDigits: 0`, so a $49.99 plan shows as "$50/month" in the plan picker, and invoice totals and payment amounts in the detail dialog are rounded too, which is wrong for financial records. `P2` · layout · `pages/Subscriptions.tsx:19-20`, `pages/Subscriptions.tsx:252-253`, `pages/Subscriptions.tsx:262`
- **Renewal date range is not validated.** A "Renewal from" later than "Renewal to" is accepted and quietly returns nothing. `P3` · form · `pages/Subscriptions.tsx:188`
- **Edit allows a renewal date before the start date.** Only "is set" is checked. `P3` · form · `pages/Subscriptions.tsx:86`
- **Account search fires a request per keystroke, and the selection can vanish.** `accountSearch` has no debounce. After a new search, the chosen `clientId` may not be in the new results, so the Select shows the placeholder while an account is still selected. `P3` · form · `pages/Subscriptions.tsx:68`, `pages/Subscriptions.tsx:261`
- **Labels not associated with inputs.** None of the create/edit dialog `<Label>`s use `htmlFor`. `P3` · a11y · `pages/Subscriptions.tsx:261-264`

#### /pricing-plans (pages/PricingPlans.tsx)
- **Plan dialog can't scroll, so Save is unreachable on short screens.** `DialogContent` has no `max-h`/`overflow-y-auto` (other pages add `max-h-[90vh] overflow-y-auto`). On a phone, 6 fields stacked plus a 5-row textarea are taller than the viewport, and the centred, translated dialog clips the footer. `P2` · layout · `pages/PricingPlans.tsx:190`
- **"Starting at" / "Top tier" KPIs include inactive plans.** `Math.min/max` runs over all plans, including those not available for sale. `P3` · feedback · `pages/PricingPlans.tsx:106-107`
- **Edit dialog title changes to "Create Plan" during close.** The reset-on-close effect clears `form.id` mid-animation. `P3` · feedback · `pages/PricingPlans.tsx:100-102`
- **No required marker on Plan Name; labels not associated.** Save is silently disabled until a name is typed, and `<Label>`s have no `htmlFor`. `P3` · a11y · `pages/PricingPlans.tsx:193-198`

### Finance


#### /proposals (pages/Quotes.tsx)

- **Bulk "Delete Selected" deletes with no confirmation**: `handleBulkDelete` runs `deleteQuoteApi` for every selected id as soon as the bulkbar button is clicked. There is no AlertDialog, although single delete has one. On mobile, a long-press selection followed by one tap on Delete also wipes them. `P1` · dead-control/feedback · `pages/Quotes.tsx:1528` (buttons `:1795`, `:1896`)
- **Bulk actions can hit hidden rows**: selection is never cleared when the page, search or filter changes. "Delete Selected" or "Send" then acts on proposals that are no longer visible. The header checkbox's checked state compares `selectedQuotes.size === paginatedQuotes.length`, so it misreports when the selection holds rows from other pages. `P2` · form · `pages/Quotes.tsx:1927`, `:1314`
- **Send for Signature emails the customer with no confirm and no in-flight lock**: the row icon, card button, detail footer, mobile quick action and bulk "Send" all call `sendQuoteEmail` straight away. Nothing is disabled while the request runs, so a double click sends duplicate signature emails. `P2` · feedback · `pages/Quotes.tsx:1427`, `:185`, `:1630`, `:1553`
- **No discount/total validation**: Discount only has `min=0`. A discount larger than subtotal plus tax gives a negative Total, which is shown and saved (`total = subtotal + taxAmount - discount`). `P2` · form · `pages/Quotes.tsx:552`, `:857`
- **Empty line items are accepted**: a proposal can be saved with blank descriptions and a rate of 0. Nothing validates the items before `onSubmit`. `P2` · form · `pages/Quotes.tsx:554`
- **Submit is disabled with no explanation**: Create/Update stays disabled until a client or lead is picked from the dropdown (`hasRecipient`). A user who types a name without clicking a result, or edits a legacy proposal with no `clientId`, sees a dead button and no message. `P2` · feedback · `pages/Quotes.tsx:881`
- **Edit forces the currency to CAD**: `handleSubmit` always sends `currency: "CAD"`, so saving a USD or EUR proposal silently changes its currency. Every list, card, detail and KPI also calls `formatCurrency(quote.total)` without `quote.currency`, so non-CAD proposals display as CAD. `P2` · form · `pages/Quotes.tsx:573`, `:178`, `:934`
- **Unsaved proposal edits are lost on Escape or outside click**: the form Dialog uses `onOpenChange={onClose}` with no dirty check, so a stray Escape or backdrop click throws away a long line-item form. `P2` · form · `pages/Quotes.tsx:584`
- **Lookup failures are swallowed in the form**: `getClients`, `getLeads` and `getDeals` use `.catch(() => {})`. If they fail, the recipient search shows "No accounts found" or "No leads found" as if there were no data. `P2` · feedback · `pages/Quotes.tsx:441-443`
- **List silently capped at 200**: `getQuotes({ limit: 200 })` has no further paging. Records past 200 never appear, and the KPIs, win rate and "N proposals" header are computed only on the first 200. `P2` · data · `pages/Quotes.tsx:1161`
- **Mobile card shows the wrong label for a value**: the third stat's `<dt>` is "Client" or "Lead" but its `<dd>` is "Created {date}". `P2` · layout · `pages/Quotes.tsx:390-391`
- **Delete menu item is unreadable on focus or hover**: `text-destructive focus:text-destructive focus:bg-destructive` puts red text on a solid red background when it is highlighted. `P2` · dark-mode/contrast · `pages/Quotes.tsx:212`
- **Header says "active value" but sums every proposal**: `stats.totalValue` includes rejected and expired proposals, yet the sub-header reads "...with $X in active value". `P3` · data · `pages/Quotes.tsx:1696`, `:1261`
- **Line-item remove buttons are icon-only with no label**: the X `<button>`s have no `aria-label`. `P2` · a11y · `pages/Quotes.tsx:763`, `:836`
- **Form inputs have no programmatic labels**: Tax % and Discount inputs sit next to plain `<span>`s, and desktop line-item Description/Qty/Rate inputs have none. Every `<Label>` in the form lacks `htmlFor`/`id`. `P3` · a11y · `pages/Quotes.tsx:851`, `:857`, `:827-832`, `:600`
- **Totals are not rounded before saving**: `amount = qty * rate`, `taxAmount = subtotal * tax/100` and `total` are sent unrounded (for example 0.30000000000000004). The UI rounds only for display. `P3` · form · `pages/Quotes.tsx:531`, `:550-552`
- **Duplicate and Convert have no pending state**: repeated clicks create several duplicate proposals or deal conversions. `P3` · feedback · `pages/Quotes.tsx:1504`, `:1442`
- **Grid card is mouse-only**: `QuoteCard` uses `onClick` on the article with no role, tabIndex or keyboard handler. The mobile card handles this; the grid card does not. `P3` · a11y · `pages/Quotes.tsx:238-243`
- **Mobile status chip shows the raw lowercase status**: it does not apply the "Expired" override the desktop chip uses. `P3` · layout · `pages/Quotes.tsx:378`
- **Detail line-item table has no horizontal scroll**: it uses `overflow-hidden` and no min-width, so on narrow phones long amounts or descriptions are squeezed or clipped. The header row (`flex justify-between`, no gap or `min-w-0`) lets a long title collide with the total. `P3` · layout · `pages/Quotes.tsx:975`, `:923`
- **Contact link reloads the whole app**: it uses a plain `<a href="/contacts?...">` instead of a router `Link`. `P3` · ux · `pages/Quotes.tsx:950`
- **Page buttons are rendered for every page**: with no ellipsis, 20+ buttons appear for large lists. `P3` · layout · `pages/Quotes.tsx:1663`
- **Mobile empty state ignores active filters**: it always says "Create a proposal..." and offers no clear-filters action. `P3` · feedback · `pages/Quotes.tsx:1805`

#### /contracts, /contracts/:id (pages/Contracts.tsx)

- **Create Invoice runs with no confirm and no pending state**: the row menu and the detail footer call `createInvoiceFromContract` immediately, with no disabled state. A double click creates duplicate invoices. `P2` · feedback · `pages/Contracts.tsx:1000`, `:547`, `:1351`
- **Dates shift by a day in western timezones**: start, end and created dates are shown with `new Date(iso).toLocaleDateString()`. A UTC-midnight `startDate` displays as the previous day in the Americas. Payments uses a calendar-date parser; Contracts does not. `P2` · data · `pages/Contracts.tsx:1275-1277`, `:521-524`
- **"Pipeline Value" KPI mixes currencies**: it adds `value` across contracts in any currency and formats the sum as CAD. `P2` · data · `pages/Contracts.tsx:875-877`, `:1064`
- **PDF preview iframe is fully sandboxed (`sandbox=""`)**: Chromium does not render its built-in PDF viewer inside a fully sandboxed frame. "View PDF" and "View signed document" will likely open a blank or blocked frame. Inferred from known Chrome behaviour; not checked in a browser. `P2` · dead-control · `pages/Contracts.tsx:589`
- **"Save to Documents" has no pending state or guard**: repeated clicks save duplicate copies. `P3` · feedback · `pages/Contracts.tsx:546`, `:1348`
- **Delete confirm has no pending state**: the dialog closes immediately and nothing shows while the request is in flight. `P3` · feedback · `pages/Contracts.tsx:1426`
- **"Unavailable contract" banner never clears**: `detailError` is reset only when another contractId is opened. After closing, the red alert stays on the list page. `P3` · feedback · `pages/Contracts.tsx:1054`, `:804`
- **Closing the PDF preview does not return to the detail dialog**: "View PDF" from detail closes the detail first. `P3` · ux · `pages/Contracts.tsx:1383`
- **Send dialog says "contractor" on sales contracts**: copy and errors read "Enter valid contractor and company Owner email addresses" for customer contracts too. `P3` · copy · `pages/Contracts.tsx:624`, `:628`
- **No pagination**: the whole contract list renders in one table. `P3` · layout · `pages/Contracts.tsx:1250`

#### /contracts/new, /contracts/:id/edit (pages/ContractCreator.tsx)

- **No unsaved-changes guard**: `dirty` is tracked but there is no `beforeunload` or router blocker. The "Contracts" back link, sidebar navigation or a tab close drop the whole draft (details plus the edited document) without warning. `P1` · form · `pages/ContractCreator.tsx:198`, `:772`
- **Switching to "Parse and edit" silently drops the uploaded PDF**: the toggle calls `setUploadedPdf(null)` with no confirmation, and the next save sends the edit-mode `design` over the ready-made PDF. `P2` · form · `pages/ContractCreator.tsx:816`
- **"Send for signature" is disabled with no reason**: `canSend` also needs a fresh preview (`pdfUrl`), a clean state (`!dirty`), a saved record and no pending import. Only `sendDesignError` is shown, so after any edit the button greys out with no explanation. `P2` · feedback · `pages/ContractCreator.tsx:490`, `:876`
- **Form is editable while the contract loads**: in edit mode the Details step renders an empty form during `busy === "loading"`. Anything typed is overwritten when `getContractById` resolves. `P3` · form · `pages/ContractCreator.tsx:786-787`
- **Search errors stick in the page banner**: a failed company search sets the page-level `lookupError` banner, and nothing clears it on a later successful search. `P3` · feedback · `pages/ContractCreator.tsx:435`
- **Review shows $0.00 for a blank value**: with "Include contract value" on and no value entered, `money("")` displays "$0.00" instead of "Not entered". `P3` · form · `pages/ContractCreator.tsx:871`
- **Screen readers announce the asterisk**: the picker's `aria-label` is the visible label, so it reads "Company star". The send toast says "contractor email" for sales agreements. `P3` · a11y/copy · `pages/ContractCreator.tsx:104`, `:715`

#### /payments (pages/Payments.tsx, pages/payments-data.ts)

- **No overpayment check**: picking an invoice pre-fills `amountDue`, but any larger amount is accepted on create and edit. The only check is `amount > 0`. `P2` · form · `pages/Payments.tsx:480-487`, `:881`
- **Edit shows a blank Invoice field for fully-paid invoices**: the select's options are only invoices with `amountDue > 0`. When editing a payment that settled its invoice, the disabled select has no matching item and shows the "Select invoice" placeholder. `P2` · form · `pages/Payments.tsx:276-281`, `:864-869`
- **Record/Edit and Detail dialogs can't scroll**: both use the default `DialogContent` (fixed and centred, no `max-h` or `overflow-y-auto`). On short or landscape phones the form footer (Save button) or lower detail tiles are cut off and unreachable. `P2` · layout · `pages/Payments.tsx:856`, `:903`
- **Default payment date can be tomorrow**: `emptyForm.paymentDate` is `new Date().toISOString().slice(0,10)`, taken once at module load. In evening hours in North America it defaults to tomorrow, and it goes stale if the tab stays open past midnight. `toDateInputValue` has the same UTC shift. `P2` · form · `pages/Payments.tsx:132`, `:119`
- **"Net Collected" KPI mixes currencies**: it sums `effectiveAmount` across payments in any currency and formats as CAD (`money(total)`). Rows show each payment's own currency. `P2` · data · `pages/Payments.tsx:349`, `:509`
- **Row icon buttons have no accessible name**: View (Eye), Edit (Pencil) and More (MoreHorizontal) are icon-only `Button`s without `aria-label`. A Radix Tooltip does not name them. `P2` · a11y · `pages/Payments.tsx:782`, `:796`, `:811`
- **Form labels are not tied to inputs**: Invoice, Amount, Date, Method, Reference and Notes use `<Label>` with no `htmlFor`/`id`. `P3` · a11y · `pages/Payments.tsx:863-892`
- **Sort direction flips when switching field**: every Sort menu click toggles asc/desc, even when changing from Date to Amount. Picking a new field can unexpectedly reverse the order. Contracts handles this correctly with `changeSort`. `P3` · ux · `pages/Payments.tsx:626-651`
- **Void is offered on FAILED and REFUNDED payments**: the condition is `canDelete && status !== "VOIDED"`. `P3` · ux · `pages/Payments.tsx:824`
- **Client name shown but not searchable**: the table falls back to `client.name` (`getClientName`), but search only checks `client.clientName`. The detail "Customer" field shows "-" for those rows. `P3` · data · `pages/Payments.tsx:338`, `:924`
- **KPI sparklines skip empty months**: `buildMonthlyTrend` only emits months that have records, so zero months collapse and the trend shape is misleading. `P3` · data · `pages/payments-data.ts:26-29`
- **Sort button can be hidden off-screen on phones**: the filter selects sit in an `overflow-x-auto` row, and on a 375px screen the Sort button can be scrolled out of view with no cue. Contracts uses a wrapping `fin-filter-row`. `P3` · layout · `pages/Payments.tsx:550`
- **No empty-state CTA and no pagination**: "No payments yet" says "Record your first payment" but has no action button, and the full payment list renders unpaginated. `P3` · feedback · `pages/Payments.tsx:737-738`
- **Rows are mouse-only**: row click opens details with no keyboard equivalent besides the separate icon button. `P3` · a11y · `pages/Payments.tsx:747-750`

#### finance-tpl/kit (as surfaced above)

- No kit defects found in these pages. Kit tables are wrapped in `.table-wrap { overflow-x: auto }`, and KPI and toolbar grids have breakpoints. Note: `FinSearch` takes `label` but every page here relies on the placeholder as the accessible name.


#### /invoice (pages/Invoice.tsx)

- **A stray "0" shows under the total of every unpaid invoice** — `{invoice.amountPaid && invoice.amountPaid > 0 && ...}`: `normalizeInvoice` sets `amountPaid` to `0` when nothing is paid, and React renders the falsy `0` as text in the Amount cell. `P2` · layout · `pages/Invoice.tsx:637`
- **Record Payment is offered on Paid, Draft and Cancelled invoices, and over-payment passes the client check** — the row menu shows "Record Payment" whenever `canMarkPaid` is true, whatever the status. The dialog's over-balance check is `amountDue > 0 && ...`, so on a fully paid invoice (amountDue 0) any amount is accepted. The user only finds out from the backend error ("Payment cannot exceed invoice balance" / "Cancelled invoices cannot accept payments"). `P2` · form · `pages/Invoice.tsx:688` / `pages/Invoice.tsx:1008`
- **Delete is offered on every invoice, but the backend only deletes drafts without payments** — the row menu, grid card menu, mobile swipe-left and bulk delete all offer Delete for Sent/Paid/Partial invoices. Each attempt fails with "Only draft invoices without payments can be deleted" after the confirmation dialog. `P2` · dead-control · `pages/Invoice.tsx:711` / `pages/Invoice.tsx:816` / `pages/Invoice.tsx:2374`
- **Send is offered on Paid/Partial/Cancelled invoices, which the backend rejects** — the row menu "Send Invoice" (`canSend` only), the grid card Send button and menu, and bulk Send don't check status. The backend throws "Invoices with payments or a closed status cannot be sent". `P2` · dead-control · `pages/Invoice.tsx:682` / `pages/Invoice.tsx:857`
- **Bulk Send emails clients with no confirmation and no busy state** — `handleBulkSend` fires `sendInvoice` for every selected id right away. There is no confirm dialog and no disabled/loading state on the bulk-bar button, so a double click sends duplicate emails. It also sends invoices with no client email and closed invoices. `P1` · feedback · `pages/Invoice.tsx:2050` / `pages/Invoice.tsx:2484`
- **Selection survives filter/page changes, so bulk actions hit hidden invoices** — `selectedInvoices` is never cleared when search, filter, sort or page changes, and the bulk bar shows only a count. Bulk Delete/Send then act on invoices the user can no longer see. Select-all only adds the current page, and its `checked` test (`selected.length === paginated.length`) shows as checked when the count merely matches. `P2` · form · `pages/Invoice.tsx:1570` / `pages/Invoice.tsx:2003` / `pages/Invoice.tsx:2510`
- **A failed load shows "No invoices found – Create your first invoice"** — `loadInvoices` only toasts on error and leaves `invoices=[]`, so the page shows the first-run empty state with no error message and no retry, even for tenants that have invoices. `P2` · feedback · `pages/Invoice.tsx:1538` / `pages/Invoice.tsx:2500`
- **The empty state ignores active filters** — when search or filters match nothing, it still says "Create your first invoice" instead of offering to clear filters. `P3` · feedback · `pages/Invoice.tsx:1323`
- **"Amount Due" label in the Record Payment dialog is almost invisible** — `text-border` uses the border token (light mode `--border: 240 31% 94%`) as text colour, giving near-white text on `bg-background`. `P2` · dark-mode · `pages/Invoice.tsx:1092`
- **Currency amounts can show one decimal place** — `formatCurrency` uses `minimumFractionDigits: 0, maximumFractionDigits: 2`, so $1,234.50 renders as "$1,234.5". Undefined amounts render "$0" whatever the invoice currency. `P2` · form · `pages/Invoice.tsx:250`
- **KPI and rail totals add up different currencies and label the sum CAD** — Total/Paid/Pending/Overdue, Revenue, Taxes and Payment Methods sum `total`/payments across invoices of any currency, then call `formatCurrency(n)` with the CAD default. `P3` · form · `pages/Invoice.tsx:1806` / `pages/Invoice.tsx:2283`
- **The Overdue KPI tile does nothing on mobile** — its `onClick` sets `filterStatus`, but on mobile the list filters by `mobileStatusTab` (`activeStatusFilter = isMobile ? mobileStatusTab : filterStatus`). The tile looks clickable (role=button) and has no effect. `P2` · dead-control · `pages/Invoice.tsx:2296` / `pages/Invoice.tsx:1746`
- **Mobile can't filter by Viewed, Partially Paid or Cancelled** — the mobile tabs offer only All/Draft/Sent/Paid/Overdue, and the filter drawer has no status control, so those statuses can't be isolated on mobile. `P3` · layout · `pages/Invoice.tsx:217`
- **Duplicate, Print, Download and Save-to-Documents have no busy state** — each list action is fire-and-forget with no loading or disabled state. A double click on Duplicate creates two invoices, Save PDF creates duplicate documents, and Print (which first fetches the full invoice) can open several print dialogs. `P2` · feedback · `pages/Invoice.tsx:1701` / `pages/Invoice.tsx:1688`
- **"Deleting..." spinner in the delete dialog never shows** — Radix `AlertDialogAction` closes the dialog on click, so `isDeleting` / "Deleting..." are never visible. The dialog is gone while the request is still running. `P3` · feedback · `pages/Invoice.tsx:2916`
- **Pagination isn't clamped after deletes** — deleting the last rows on the last page (single or bulk) doesn't adjust `currentPage`. The list shows an empty page with "Showing 21-20 of 20". `P3` · form · `pages/Invoice.tsx:1584` / `pages/Invoice.tsx:2032`
- **Partial import failure re-imports the CSV on retry** — CSV and PDF imports run one after the other in a single try. If the CSV succeeds and the PDF import throws, the user sees "Import failed", `onImported` isn't called (list stays stale) and `csvFile` isn't cleared. Pressing Import again creates the CSV invoices a second time. `P2` · feedback · `pages/Invoice.tsx:1363`
- **Import dialog shows a file name it no longer holds** — after an import with skipped rows the dialog stays open and state is cleared (`setCsvFile(null)`), but the uncontrolled `<input type=file>` still shows the old file name. Pressing Import then says "Choose files". The "up to 10 PDFs" limit isn't enforced client-side. `P3` · form · `pages/Invoice.tsx:1382` / `pages/Invoice.tsx:1428`
- **Record Payment dialog carries notes and method over to the next invoice** — on Cancel/close only the amount is re-derived, so notes typed for invoice A are pre-filled when recording a payment for invoice B. Cancel isn't disabled while the payment is submitting. `P3` · form · `pages/Invoice.tsx:970` / `pages/Invoice.tsx:1171`
- **A list refresh overwrites the payment amount the user typed** — the effect `setAmount(String(amountDue))` depends on `selectedInvoice`, which is rebuilt whenever `invoices` changes (refresh, pull-to-refresh, another row update). A partial amount being typed gets replaced with the full balance. `P3` · form · `pages/Invoice.tsx:1001`
- **Send dialog accepts invalid emails** — the send button only checks `email.trim()`, so "abc" is submitted and rejected by the server. `P3` · form · `pages/Invoice.tsx:1303`
- **Dialog labels aren't tied to their inputs** — in Record Payment, Send and the mobile filter drawer, `<label>` has no `htmlFor` and the inputs/Selects have no `id`/`aria-label`, so screen readers announce unlabeled fields. The payment-method toggle buttons have no `aria-pressed`. `P3` · a11y · `pages/Invoice.tsx:1101` / `pages/Invoice.tsx:1261` / `pages/Invoice.tsx:1133`
- **Table rows and grid cards open only on mouse click** — `motion.tr onClick` and `InvoiceCard onClick` have no role, tabIndex or key handler, and the invoice number isn't a link. Keyboard users have to go through the ⋮ menu. `P3` · a11y · `pages/Invoice.tsx:586` / `pages/Invoice.tsx:768`
- **"View History" just opens the invoice** — the menu item calls `navigate('/invoice/:id')` (the same as View), and there's no history view. "Recent Activity › View All" goes to `/notifications`, not invoice activity. `P3` · dead-control · `pages/Invoice.tsx:2543` / `pages/Invoice.tsx:2715`
- **List and detail format dates differently** — list `formatDate` uses `en-IN` while the detail page and print use `en-CA`, so the same date shows in two formats. `P3` · form · `pages/Invoice.tsx:275`
- **Weekly revenue bars carry their values only in `title`** — `fin-bars` has an aria-label on the container, but each bar's amount exists only as a hover `title`, so it isn't available on touch or to screen readers. `P3` · a11y · `pages/Invoice.tsx:2630`

#### /invoice/:id (pages/InvoiceDetail.tsx)

- **Any load error is shown as "Invoice Not Found"** — the `getInvoiceById` catch only toasts, leaving `invoice=null`. A network or 500 error renders "doesn't exist or has been deleted", with no retry. `P2` · feedback · `pages/InvoiceDetail.tsx:172` / `pages/InvoiceDetail.tsx:360`
- **Dates can show one day early, and overdue can trigger on the due date** — `formatDate` and `isOverdue` use `new Date(dateString)` directly. Date-only/UTC-midnight values shift to the previous day in Canadian time zones. The list page parses these as local calendar dates (`parseInvoiceCalendarDate`), so the two pages can disagree on the due date and overdue status. `P2` · form · `pages/InvoiceDetail.tsx:81` / `pages/InvoiceDetail.tsx:109`
- **Unsent drafts show as "Overdue"** — `effectiveStatus` becomes OVERDUE for any non-paid, non-cancelled invoice past its due date, including DRAFTs never sent. `P3` · feedback · `pages/InvoiceDetail.tsx:376`
- **Mobile users can't Edit or Save Document** — on mobile the header buttons are hidden and the bottom bar only has Send/Payment/PDF/Duplicate. There's no Edit or Save Document action anywhere on the page on mobile. `P2` · dead-control · `pages/InvoiceDetail.tsx:414` / `pages/InvoiceDetail.tsx:762`
- **Send emails the client at once with no confirmation, and shows on invoices the backend refuses** — `handleSend` sends to the derived recipient without showing who it is or asking first. It's offered for PARTIALLY_PAID invoices (`canCollect` only excludes PAID/CANCELLED), and the backend rejects any invoice with payments. `P2` · feedback · `pages/InvoiceDetail.tsx:178` / `pages/InvoiceDetail.tsx:393`
- **Record Payment drawer has no over-payment cap when amountDue is 0 or missing** — the check is `outstanding > 0 && amount > outstanding`, and `outstanding` uses `amountDue ?? 0`, while the prefill uses `amountDue ?? total - amountPaid`. If `amountDue` is missing or 0, any amount passes the client check. `P3` · form · `pages/InvoiceDetail.tsx:206` / `pages/InvoiceDetail.tsx:335`
- **Payment drawer labels aren't associated** — the `<label>`s for Amount/Method/Reference/Notes have no `htmlFor`/`id`. `P3` · a11y · `pages/InvoiceDetail.tsx:695`
- **Partial refund uses `window.prompt`** — a native, unstyled prompt that only accepts raw text such as "1,000" (rejected as NaN), then a second confirm dialog. It's inconsistent with the app's dialogs and doesn't fit mobile. `P3` · form · `pages/InvoiceDetail.tsx:305`
- **Bookkeeping and Documents links are hidden for standalone invoices** — "View Bookkeeping" and "View Documents" sit inside the "Sales Relationships" card, which only renders if the invoice has a project, quote or contract. `P2` · dead-control · `pages/InvoiceDetail.tsx:479` / `pages/InvoiceDetail.tsx:500`
- **Duplicate saves a new invoice right away** — Duplicate POSTs a new invoice and then opens the editor. Leaving the editor leaves a stray draft, and there's no confirmation. `P3` · feedback · `pages/InvoiceDetail.tsx:243`
- **No empty state for line items** — an invoice with no items renders an empty table (or empty mobile list) under "Invoice Items". `P3` · feedback · `pages/InvoiceDetail.tsx:551`
- **`formatCurrency(undefined)` returns "$0.00" in any currency** — EUR/USD invoices with a missing value show a CAD-style "$0.00". `P3` · form · `pages/InvoiceDetail.tsx:72`

#### /invoice/list (components/invoices/InvoiceList.tsx, App.tsx:1029)

- **Double layout?** No — `Layout` only adds `<div class="min-h-full"><div class="... overflow-hidden"><main class="overflow-auto"><Outlet/></main>`, with no sidebar, so there's no double sidebar compared with `/invoice`. It does put a second `<main>` landmark inside the shell's `<main class="pl-main">`, and adds an `overflow-hidden` wrapper that `/invoice` doesn't have. `P3` · a11y · `App.tsx:1029` / `components/Layout.tsx:7`
- **Only the first 100 invoices are shown, with no notice** — `getInvoices(filters)` uses the service default `limit: 100`, and the page has no pagination, search, filter or sort. Older invoices can't be reached from this route. `P2` · layout · `components/invoices/InvoiceList.tsx:76`
- **Delete is offered on every row** — the backend only deletes drafts without payments, so Delete on Sent/Paid rows fails after the confirm. `P2` · dead-control · `components/invoices/InvoiceList.tsx:215`
- **Invoice-number button has no focus outline** — `style={{ all: "unset" }}` removes the focus ring, so keyboard focus on the row's only link is invisible. `P3` · a11y · `components/invoices/InvoiceList.tsx:177`
- **Statuses show as raw backend enums** — the chip renders e.g. "PARTIALLY_PAID"/"SENT" verbatim, unlike `/invoice`'s labels. `P3` · feedback · `components/invoices/InvoiceList.tsx:194`
- **Dates can show one day early** — `new Date(issueDate).toLocaleDateString()` applies the UTC offset. `P3` · form · `components/invoices/InvoiceList.tsx:192`
- **Deep-link filters are invisible** — `?contactId=` and similar filters aren't shown and can't be cleared. A filtered empty result says "No invoices yet". `P3` · feedback · `components/invoices/InvoiceList.tsx:63` / `components/invoices/InvoiceList.tsx:146`

#### Print / duplicate utilities (features/invoices/utils)

- **Printed invoice loses its colours** — the iframe `srcdoc` document doesn't load the app stylesheet, but its CSS uses `hsl(var(--foreground))`, `hsl(var(--primary))`, `hsl(var(--subtle))` and similar. All of these are invalid there: summary/logo backgrounds disappear and the primary-coloured total, Amount Due and header rule fall back to plain text colour. `P3` · layout · `features/invoices/utils/invoice-print.ts:134`
- **Printed dates can be one day early** — print `formatDate` uses `new Date(value)` on issue and due dates (the same UTC-midnight issue as the detail page). `P2` · form · `features/invoices/utils/invoice-print.ts:63`
- **Printout omits Paid and Balance lines and the logo** — `mapInvoiceToPrintableDocument` sends only Subtotal/Discount/Tax summary lines, never sets `brandLogoUrl`, and drops payments. A partly paid invoice prints Total with no "Paid" line, while the header shows a different Amount Due. `P3` · feedback · `pages/Invoice.tsx:518`
- **Duplicates get an off-sequence number** — `buildDuplicateInvoicePayload` builds `invoiceNumber` as `${prefix}${year}-${last6digitsOfTimestamp}` (e.g. INV-2026-834512) instead of the tenant's next sequence, so numbering jumps. `P3` · form · `features/invoices/utils/invoice-duplicate.ts:37`


#### /invoice/create and /invoice/:id/edit (components/invoices/CreateInvoice.tsx)

- **Subtotal, tax amounts and line Amount are drawn in the border colour, so they are close to invisible** — These figures use `text-border`, which is `hsl(var(--border))`: 94% lightness in light mode and 21% in dark mode, sitting on `bg-subtle` or a card. The line-item Amount column, Subtotal, HST/GST/PST and "Amount in Words" in both the summary card and the Live Preview are effectively unreadable in both themes. `P1` · dark-mode · `components/invoices/CreateInvoice.tsx:968` (also 1247, 1258, 1265, 1273, 1288, 2873, 2886, 2893, 2901)
- **Save does nothing, with no message, when the client email is missing or invalid (and for most other validation errors)** — The schema requires `billedTo.email` to be a valid email (and the default is ""). Yet AddressBlock only renders an error for `businessName`, and line items only turn the name input red. Errors for email, quantity/rate, invoiceNumber, dates and "At least one item" (empty items array) are never shown, and handleSubmit has no onInvalid toast. Clicking "Save Draft" / "Save & Send" silently does nothing. The "Email Required" toast in handleSaveAndSend can never run, because zod rejects the form first. `P1` · form · `components/invoices/CreateInvoice.tsx:218` (display only at 735, 930; submit at 2479, 2329)
- **Payment Reminders, Recurring Invoice and Frequency toggles are never saved** — `sendReminder`, `isRecurring` and `recurringFrequency` are in the form but missing from `buildInvoicePayload`. On edit, hydration also hard-resets `isRecurring: false`. A user who enables "Recurring Invoice – Monthly" is told nothing, and no recurrence is ever created. `P1` · dead-control · `components/invoices/CreateInvoice.tsx:2944` (payload 2008-2056; reset 1783)
- **"Add New Organization" item in the organization picker does nothing** — The `DropdownMenuItem` has no onClick/onSelect. The working `handleNewOrganization` is only wired to the separate header button. `P2` · dead-control · `components/invoices/CreateInvoice.tsx:711`
- **Organization search input inside DropdownMenu loses keystrokes to menu typeahead** — The `<Input>` sits directly in a Radix `DropdownMenuContent` with no `onKeyDown` stopPropagation. Radix typeahead/roving focus grabs letter keys and moves focus to matching items, so typing to search is unreliable. `P2` · form · `components/invoices/CreateInvoice.tsx:678`
- **"Digital Signature – Sign here" is a static placeholder** — It is a dashed box with italic "Sign here" text: no canvas, no upload, no handler, and nothing goes into the payload. It suggests the invoice can be signed when it cannot. The fixed `w-64` in a non-wrapping flex row also squeezes the text on phones. `P2` · dead-control · `components/invoices/CreateInvoice.tsx:3015`
- **Autosave quietly creates CRM organizations and draft invoices** — Once a business name and valid email are typed, 2.5s of idle triggers `createClient` (a new PROSPECT organization) and `createInvoice`, padding empty items with "Draft invoice item". Typos or abandoned forms leave junk organizations and draft invoices. The only notice is a small header chip, which is `display:none` on small screens (finance-tpl.css:1095), and on failure it just says "Autosave failed" with no reason or retry. `P2` · feedback · `components/invoices/CreateInvoice.tsx:2132` (timer 2206-2217)
- **Live Preview goes stale for most fields** — The preview gets `data={getValues()}`, which does not subscribe. The component only re-renders for watched names (items, discount, tax, currency, clientProvince, paymentTerms, invoiceDate, isRecurring). Typing in Billed By/Billed To, invoice number, due date, notes or terms does not update the "Live Preview". `P2` · feedback · `components/invoices/CreateInvoice.tsx:3085`
- **Preview mode forces a two-column grid at every width** — `showPreview ? "grid-cols-2" : "grid-cols-1"` has no breakpoint. On phones and tablets the whole form and the A4-style preview (p-8, `grid-cols-3` dates, `w-72` totals) each get half the screen. `P2` · layout · `components/invoices/CreateInvoice.tsx:2499` (preview internals 1157, 1180, 1196, 1244)
- **Line-item table has no min-width, so the item name column collapses on narrow screens** — `.table` is `width:100%` and the other columns have fixed `w-24/w-28/w-32/w-12` hints. `table-wrap` scrolls horizontally, but the table shrinks first, crushing the Item name and Description inputs to a few characters. `P2` · layout · `components/invoices/CreateInvoice.tsx:1078`
- **Per-row Tax/Total columns disagree with the invoice totals** — The row-level gst/pst/hst/total are unrounded and ignore the discount (lines 896-899). The summary uses `calculateInvoiceTotals`: discount applied before tax, one rounded combined rate. With any discount, or with rounding, the row "Total" column does not add up to the invoice Total. `P2` · form · `components/invoices/CreateInvoice.tsx:896`
- **No due-date ≥ invoice-date, tax ≤ 100% or percentage-discount ≤ 100% validation** — `dueDate` is only `min(1)`. Tax rates and discount are only `min(0)`. A due date before the issue date, a 500% HST, or a 150% discount (silently capped to the subtotal) is all accepted. `P2` · form · `components/invoices/CreateInvoice.tsx:195` (rates 200-204, discount 230)
- **Quantity must be a whole number ≥ 1** — `quantity: z.coerce.number().min(1)` and `min={1}` block fractional quantities such as 0.5 hours or 2.5 units. Combined with the missing error display above, those rows just block saving. `P2` · form · `components/invoices/CreateInvoice.tsx:182`
- **Default dates use the UTC day, and due-date maths breaks across DST** — `new Date().toISOString().split("T")[0]` gives tomorrow's date for Canadian users in the evening. `calculateDueDate` parses YYYY-MM-DD as UTC, adds local days, then reads back UTC, so Net-30 terms crossing the spring DST change come out one day short. `P2` · form · `components/invoices/CreateInvoice.tsx:268` (defaults 1371-1372, 1613)
- **Back button / Cancel drop unsaved edits with no prompt** — Neither the header Back nor the mobile Cancel checks `formState.isDirty`, and there is no `beforeunload` or blocker. In edit mode (autosave is off there) all changes are lost. `P2` · form · `components/invoices/CreateInvoice.tsx:2439` (also 3043)
- **Line and preview money ignores the selected currency** — `formatCurrency(amount)` defaults to CAD for row Amount/Tax/Total, Subtotal, discount, taxes and preview rates. Only the grand total passes `data.currency`, so a USD invoice shows "$" rows next to a "US$" total. "Amount in Words" always says Dollars. `P3` · form · `components/invoices/CreateInvoice.tsx:968` (also 975-983, 1235-1236, 2873-2901)
- **Drag handle suggests reordering that does not exist** — `GripVertical` with `cursor-grab` appears on hover, but there is no drag-and-drop on the line items. `P3` · dead-control · `components/invoices/CreateInvoice.tsx:918`
- **Only the first 5 services can be quick-added, and the per-row product picker is unused** — `products.slice(0, 5)` limits the choice. `onSelectProduct` is passed to LineItemRow but never rendered, so services beyond the fifth cannot be picked. `P3` · dead-control · `components/invoices/CreateInvoice.tsx:1049`
- **Tax Province help tooltip works on hover only** — It is a CSS `group-hover` span on a non-focusable icon, so keyboard and touch users cannot reach it. `P3` · a11y · `components/invoices/CreateInvoice.tsx:2608`
- **Form labels are not associated with inputs** — Every `<Label>` in AddressBlock, Invoice Details, Tax Controls and Discount lacks `htmlFor`/`id`. The line-item inputs (name, qty, rate) have no label or aria-label at all, only placeholders. `P3` · a11y · `components/invoices/CreateInvoice.tsx:722` (line items 925-961)
- **Address block is two columns at every width** — `grid grid-cols-2` with no breakpoint puts Email/Phone and City/Province side by side at about 140px each on phones. `P3` · layout · `components/invoices/CreateInvoice.tsx:720`
- **Invoice number is random and can collide** — `generateInvoiceNumber` uses `Math.random()` with 4 digits per year, so duplicates are possible and only surface as a server error on save. `P3` · form · `components/invoices/CreateInvoice.tsx:261`

#### /bookkeeping (pages/Bookkeeping.tsx), also reached from /expenses and /expenses/:id

- **?tab= and ?expenseId= from the /expenses redirect are honoured, but the result is poor** — `requestedTab` seeds and syncs the active tab (lines 417-428), and the deep-link effect matches `item.expenseId` and forces tab=transactions (597-631). However: (a) it opens the "AI Decision Timeline" JSON dialog instead of showing or highlighting the ledger row, which may sit on another page of the 50-row ledger. (b) If the ledger is empty or failed to load, the `transactions.length === 0` guard means nothing happens and no message is shown. `P2` · feedback · `pages/Bookkeeping.tsx:611`
- **"Open source record" on expense-sourced rows only reopens the same row's AI timeline, and does nothing the second time** — `sourcePath` sends expense rows back to `/bookkeeping?tab=transactions&expenseId=…`, so the deep-link handler opens the timeline for the row the user is already looking at. Because `handledDeepLink` stays set to that key, clicking it again after closing the dialog does nothing. `P2` · dead-control · `pages/Bookkeeping.tsx:88` (button 1254)
- **No loading state; empty states flash as real data** — `loading` only disables Refresh. During the first load (13 parallel requests, up to 5000 transactions) the page shows "No bookkeeping transactions yet…", "No transactions found." and $0.00 KPIs as if they were real. `P2` · feedback · `pages/Bookkeeping.tsx:872` (also 933, 800)
- **Each keystroke in search refetches the whole workspace** — `filters` depends on `search` with no debounce. Every keystroke re-runs all 13 API calls, including `getTransactions({limit: 5000})` and four reports. `P2` · feedback · `pages/Bookkeeping.tsx:475` (effect 477-540)
- **Void transaction runs immediately with no confirmation** — The "Void" dropdown item calls `voidTransaction` straight away. Delete has an AlertDialog; void, which reverses balances, does not. `P2` · feedback · `pages/Bookkeeping.tsx:1293`
- **Vendor deactivate, recurring rule deactivate, reconciliation Complete/Void: no confirmation** — These inline ghost buttons run destructive or irreversible API calls on a single click. `P2` · feedback · `pages/Bookkeeping.tsx:1008` (also 1407, 1446)
- **Setup, Sync Finance and Run Due allow double submit** — None of them has a pending or disabled state. A double click fires two `syncBookkeeping` / `runDueRecurringRules` calls, and a doubled Run Due can post recurring transactions twice. `P2` · form · `pages/Bookkeeping.tsx:781` (also 782, 1424)
- **Reconciliation tab is two columns on phones** — `grid grid-cols-2 gap-6 lg:grid-cols-3` puts the New Reconciliation form and the reconciliations table side by side at mobile and tablet widths. Without reconcile permission, the table takes only half the width. `P2` · layout · `pages/Bookkeeping.tsx:1383`
- **SimpleCreateDialog (Account, Category, Vendor, Recurring Rule) has no client validation or required markers** — Name, Type and Amount can be blank, and the number field accepts negatives. Errors only come back from the server. Form state is kept after Cancel and reappears on reopen. `P2` · form · `pages/Bookkeeping.tsx:343` (fields 985, 996, 1006, 1434-1443)
- **Receipt upload has no file type or size check** — Both the TransactionDialog receipt `<Input type="file">` and the per-row Upload/Replace input take any file, with no `accept` and no size limit, then upload it to Documents. The row upload also has no progress or disabled state while uploading. `P2` · form · `pages/Bookkeeping.tsx:322` (also 1270)
- **Transaction table creates a nested scroll trap** — A `max-h-[500px] overflow-scroll` table (always-on scrollbars, `min-w-[1500px]`) sits inside the page scroll. Its top mirror scrollbar width is measured only when rows change, not on resize. `P3` · layout · `pages/Bookkeeping.tsx:1233` (1138-1143)
- **Default dates use the UTC day** — `today()` is `toISOString().slice(0,10)`, so a manual transaction or reconciliation entered on a Canadian evening defaults to tomorrow. `monthStart` has the same problem. `P3` · form · `pages/Bookkeeping.tsx:72`
- **No validation that date From ≤ To** — The two toolbar date inputs accept an inverted range, and the ledger silently shows nothing. `P3` · form · `pages/Bookkeeping.tsx:834`
- **Labels not tied to controls; select-all and row checkboxes have no accessible name** — `Field` renders `<Label>` as a sibling, with no `htmlFor`. The ledger header and row `Checkbox`es have no aria-label. `P3` · a11y · `pages/Bookkeeping.tsx:169` (checkboxes 1237, 1242)
- **CSV export revokes the blob URL synchronously after click()** — `URL.revokeObjectURL(url)` runs right after `link.click()` and the link is never attached to the DOM. Some browsers (Firefox, Safari) can cancel the download. There is no pending state either. `P3` · feedback · `pages/Bookkeeping.tsx:907` (also 1455-1460)
- **New accounts are always created in CAD** — `createAccount({ ...data, currency: "CAD" })` with no currency field, and every KPI is formatted with `money(value)` defaulting to CAD. `P3` · form · `pages/Bookkeeping.tsx:986`
- **Ledger summary tiles overflow on small phones** — Two columns of `text-2xl` currency values (e.g. "$1,234,567.89") at 320–375px have no truncate or min-w-0. `P3` · layout · `pages/Bookkeeping.tsx:881`

#### /bookkeeping?tab=ai-assistant (components/bookkeeping/AiAccountantChat.tsx)

- **Auto-scroll to the newest message never works** — `scrollRef` is attached to the Radix `ScrollArea` Root (which is `overflow-hidden`), not the Viewport that actually scrolls, so setting `scrollTop` has no effect. Long answers leave the user scrolled up. `P2` · feedback · `components/bookkeeping/AiAccountantChat.tsx:81` (effect 34-38)
- **Server error message is dropped** — The catch block only `console.error`s and shows a generic "I'm sorry, I encountered an error…" bubble. The API reason (quota, permission, timeout) never reaches the user. `P3` · feedback · `components/bookkeeping/AiAccountantChat.tsx:54`
- **Icon-only Send button has no aria-label; chat input has no label** — `<Button size="icon">` contains only `<Send/>`, and the input relies on its placeholder. `P3` · a11y · `components/bookkeeping/AiAccountantChat.tsx:167`
- **Fixed `h-[600px]` chat panel** — On short viewports (phones in landscape, small laptops) this fixed-height box with its own scroll pushes the input below the fold inside the page scroll. `P3` · layout · `components/bookkeeping/AiAccountantChat.tsx:70`

#### /bookkeeping (AI Timeline dialog, components/bookkeeping/DecisionTimelineDialog.tsx)

- **Timeline shows raw JSON and the time without the date** — Each event renders `JSON.stringify(event.details)` in 10px monospace, with `toLocaleTimeString()` only, so events from different days cannot be told apart. The error state says "Close and try again" but offers no retry. `P3` · feedback · `components/bookkeeping/DecisionTimelineDialog.tsx:72` (JSON 75-77, error 54)

#### /bookkeeping?tab=bank and ?tab=credit-cards (components/bookkeeping/StatementImportPanel.tsx)

- **"Post ready transactions" posts to the ledger with no confirmation, and ignores the filters** — `finalize` posts every postable row in the session (`postableCount` uses unfiltered `rows`), while the badges and table show only the filtered subset. A user filtered to one month posts the whole statement with one click. `P2` · feedback · `components/bookkeeping/StatementImportPanel.tsx:404` (count 312)
- **CSV upload has no size check and only a weak type check** — `accept=".csv,text/csv"` is a hint only. `upload()` sends any file of any size and creates an import session before the server rejects it, leaving empty "Bank statement - x.pdf" sessions in the picker. `P2` · form · `components/bookkeeping/StatementImportPanel.tsx:222` (input 372)
- **A bad currency code from the statement row can crash the tab** — `money(normalized.amount, normalized.currency)` passes the raw row currency to `Intl.NumberFormat`. An empty string or a non-ISO value such as "$" throws RangeError, because the default only covers `undefined`, and the whole panel stops rendering. `P2` · feedback · `components/bookkeeping/StatementImportPanel.tsx:523`
- **Session picker always offers "No imports yet"** — The `NONE` option keeps that label even when sessions exist, and picking it blanks the panel as if nothing had been imported. `P3` · feedback · `components/bookkeeping/StatementImportPanel.tsx:389`
- **No loading state for sessions or rows** — While `loadSessions` / `loadSession` run, the "No statement rows yet / Upload a CSV" empty state shows. `P3` · feedback · `components/bookkeeping/StatementImportPanel.tsx:456`
- **Min-widths overflow narrow screens** — `min-w-72` (288px) on the session select and `min-w-64` / `min-w-56` on the direction and account selects, inside a `p-5` section inside the page padding, overflow at 320–360px. `P3` · layout · `components/bookkeeping/StatementImportPanel.tsx:380` (also 338, 348)
- **TRANSFER rows always show as "+" in green** — The amount sign and colour only check `=== "EXPENSE"`, so outgoing transfers look like income. `P3` · feedback · `components/bookkeeping/StatementImportPanel.tsx:522`

### Public pages and routing

#### Routing (App.tsx) for routes in scope
- **/bookings route is commented out, so the URL shows Not Found** — the `/bookings` `<Route>` (BookingsPage) is inside a JSX comment; typed/bookmarked `/bookings` falls through to the `*` NotFound route. Only notification links are remapped (to /calendar). `P2` · dead-control · `App.tsx:1099-1106`, `features/notifications/utils/notification-navigation.ts:140`
- **/kanban means three different things** — the route redirects `/kanban` to `/pipeline` (Task Pipeline), but Copilot context labels `/kanban` "Deals Pipeline" and notification links rewrite `/kanban` to `/deals`. Same URL lands on different pages depending on entry point. `P3` · dead-control · `App.tsx:915`, `contexts/CopilotContext.tsx:67`, `features/notifications/utils/notification-navigation.ts:94`
- **/proposal-view/:proposalId ignores the proposal id** — `LegacyProposalRedirect` only reads `?token`; without it, it navigates to `/proposal/sign/invalid`, which fires two failing API calls and shows a generic "Proposal Unavailable". `P3` · feedback · `App.tsx:230-238`

#### /quote/:token, /proposal/sign/:token, /estimate/sign/:token (pages/PublicQuoteView.tsx)
- **"Reject Proposal" rejects immediately with no confirmation** — one click (or mis-tap on mobile, the button sits directly under "Sign Proposal") posts the reject/decline and makes the proposal read-only for good; no confirm dialog, no reason field. `P1` · feedback · `pages/PublicQuoteView.tsx:877-885`, `:366-401`
- **After a successful sign or reject the form stays live** — success only updates `status`/`signedAt`; `canSign`/`canReject` are not cleared, so `isClosed` stays false and the name/signature form plus enabled "Sign" and "Reject" buttons remain under the "Proposal Accepted" banner, inviting a second submit or a reject after signing. `P2` · feedback · `pages/PublicQuoteView.tsx:426-435`, `:291-294`, `:812`, `:871`, `:881`
- **Line Items table has no horizontal scroll** — the wrapper is `overflow-hidden` (no `overflow-x-auto`, unlike the takeoff table at :646) with fixed `w-20`/`w-28` columns and `px-4` cells, so on a ~320-375px phone the Rate/Amount columns are clipped or the description is squeezed to a few characters. `P2` · layout · `pages/PublicQuoteView.tsx:692-699`
- **Signature canvas backing size is set once** — width/height are computed from `getBoundingClientRect()` only when the quote loads or mode changes; rotating the phone or resizing the window changes the CSS size but not the bitmap, so strokes land offset/stretched from the pointer. `P2` · layout · `pages/PublicQuoteView.tsx:271-289`
- **Signature ink hard-coded to #0F172A on `bg-card`** — in a browser with the stored dark workspace theme (e.g. staff previewing the link) the ink is near-black on a dark card and invisible. `P3` · dark-mode · `pages/PublicQuoteView.tsx:286`, `:330`, `:833`
- **Status badge and alert boxes use fixed light palettes** — `bg-green-100/text-green-600`, `bg-blue-50 border-blue-200` (with `text-foreground` text inside, which becomes light-on-light in dark theme), `bg-green-50`, `bg-red-50`, `bg-amber-50`, `bg-red-100`. `P3` · dark-mode · `pages/PublicQuoteView.tsx:149-163`, `:458`, `:763-767`, `:775`, `:789`, `:801`
- **Error message not announced and hidden when closed** — validation/server errors render as plain `<p className="text-red-600">` (no `role="alert"`) and only inside the `!isClosed` block. `P3` · a11y · `pages/PublicQuoteView.tsx:865`
- **Typed-signature input has no label** — only a placeholder "Type your signature". `P3` · a11y · `pages/PublicQuoteView.tsx:848`
- **Client-side "Expired" banner contradicts enabled Sign button** — `isExpired` is computed from the browser clock and shows "no longer available for signature" while the Sign button is still enabled whenever the server says `canSign`. `P3` · feedback · `pages/PublicQuoteView.tsx:296-299`, `:800-810`, `:871`
- **Wording fixed to "Sales Proposal" on every variant; "Contract Status" card shows only the total** — estimate and signed-contract links still read "Sales Proposal"/"Sign Proposal"; the sidebar "Contract Status" card repeats the Total and no status. `P3` · feedback · `pages/PublicQuoteView.tsx:484`, `:752-756`

#### /contract/sign/:token (pages/PublicContractSign.tsx)
- **"Agree and sign" is disabled with no hint why** — `canSubmit` needs PDF ready, name ≥2 chars, signature, placement, agreement and (if a date was added) a placed date; nothing tells the signer which is missing. Adding the date but not placing it silently blocks signing. `P2` · feedback · `pages/PublicContractSign.tsx:83`, `:271`
- **Drawn-signature ink colour never applies; black ink on dark card** — `ContractSignaturePad` sets `strokeStyle`/`fillStyle` to `"hsl(var(--foreground))"`, which canvas cannot parse, so it falls back to black. On a dark theme (owner countersigning from their CRM browser) the stroke is black on dark `bg-card` and barely visible. `P2` · dark-mode · `features/contracts/components/ContractSignaturePad.tsx:22`, `:26`, `:60`
- **Signature pad exposed as `role="img"`** — screen readers announce a static image, not an input; no hint to use "Type" instead. `P3` · a11y · `features/contracts/components/ContractSignaturePad.tsx:58`
- **Catch-all "This contract is being processed" message** — shown for any `!canSign` state, including an owner link opened before the customer signs, so the owner is told to refresh instead of "waiting for customer". `P3` · feedback · `pages/PublicContractSign.tsx:273`
- **Width/height sliders can get max < min** — width `max` is `floor(min(0.8, 1-x)*100)` with `min=12`; a signature placed with x > 0.88 (or y > 0.96 for height, min 4) yields an invalid range. `P3` · form · `pages/PublicContractSign.tsx:248`, `:252`
- **Success treated as failure when timestamps are missing** — if `/sign` returns 200 without `customerSignedAt/signedAt`, the page shows an error and leaves `canSign` true, inviting a second signature. `P3` · feedback · `pages/PublicContractSign.tsx:129-136`
- **Fallback logo is the dark-ink Zodo logo on `bg-card`** — invisible in dark theme. `P3` · dark-mode · `pages/PublicContractSign.tsx:182`, `:190`

#### /book/:token, /book/manage/:token (pages/PublicBooking.tsx)
- **Manage view fetches slots it may never show** — `useSlots` runs on mount (also for cancelled meetings) and re-runs on every timezone change although `meetingSlots` ignores the zone. `P3` · feedback · `pages/PublicBooking.tsx:258-259`
- **"Move to 3:00 PM" button omits the date** — label uses `timeLabel` only; with several days of slots the confirm button is ambiguous. `P3` · feedback · `pages/PublicBooking.tsx:336`
- **Day picker is a tablist with no tabpanel** — `role="tab"` buttons have no `aria-controls` and the slot grid has no `role="tabpanel"`. `P3` · a11y · `pages/PublicBooking.tsx:84-110`, `:115`
- **Stale pick/notice after "Keep this time"** — toggling the move panel off keeps `picked`, so reopening shows a pre-selected slot; the success `notice` and `error` banners never clear on later actions. `P3` · feedback · `pages/PublicBooking.tsx:316`, `:309-310`

---

## 3D. D: Communication, AI, Team, Analytics, Settings

Read-only code review of `frontend/src` (repo: Sales-Zodo-CRM-uiaudit). Every finding was checked against the code. Each one gives a title, the problem, severity (P1 = broken, blocks the user or loses data; P2 = clearly wrong or confusing; P3 = polish), category and file:line.

**Totals: P1 12 · P2 98 · P3 129** (P1/P2/P3 by section: Settings 3/14/14 · Communication 6/31/38 · AI+Team 2/33/45 · Analytics/Integrations/Automation/Import/Security 1/20/32)

Sections:
1. Settings (/settings/*, incl. the ~690px layout root cause)
2. Communication (/mail, /letterbox, /chats, /documents, /filemanager)
3. AI and Team (/ai/*, /users, /roles, /employees/*)
4. Analytics, Integrations, Automation, Data import, Security (/reports*, /analytics, /forecast, /website-analytics, /integrations*, /automation, /data-import, /security)

---


Paths are relative to `frontend/src`. Read-only review.

### D1. Settings

#### Layout: the "~690px" report (nav off the bottom, General panel cut off on the right)

How the layout is built:
- `.pl-tpl .st-layout` is a fixed `270px minmax(0,1fr)` grid (styles/planora/tpl/pages-settings.css:9-14).
- The only breakpoint that folds it is a **viewport** query at 980px. That query also hides `.st-nav` and shows `.st-mobile-tabs` (pages-settings.css:829-845).
- At the same 981px viewport the whole template page switches to `zoom: 0.82` (styles/planora/tokens.css:128-133; tpl/_scope.css:62-64).

What the code does at a true 690px CSS viewport: it takes the mobile path (no side nav, horizontal tabs). The sweep screenshot at 768px confirms this. So the reported state, with the side nav showing *and* the panel clipped, means the desktop two-column layout is running in a narrow visible area. That happens when the CSS viewport is still above 980px, for example with browser zoom below 100% or a scaled-down preview pane. The real defect is that every breakpoint keys off the viewport, not the width actually available.

The specific rules behind each symptom:

- **The sticky nav has no max-height or scroll, so its lower tabs fall off-screen**
  `.st-nav` is `position: sticky; top: 24px` with no `max-height` or `overflow-y` (pages-settings.css:26-32). It holds 10 tabs, Integrations and the help card, about 12 rows of roughly 60px. On a short window it is taller than the viewport. On long tabs (Email, Billing, Security) it stays stuck while the panel scrolls, so Security, General, Integrations and Help stay below the fold until the very end of the page.
  Severity: P2 · Category: layout · styles/planora/tpl/pages-settings.css:26-32

- **The nav column is a fixed 270px and folds only on viewport width**
  `grid-template-columns: 270px minmax(0,1fr)` (pages-settings.css:11) is folded only by `@media (max-width: 980px)` (pages-settings.css:829-835). There is no container query and no intermediate step, so the panel gets whatever is left after 270px + 22px gap + 56px card padding.
  Severity: P2 · Category: layout · styles/planora/tpl/pages-settings.css:9-14, 829-845

- **General form rows stay two columns until a 560px viewport, and select text can't shrink**
  `.field-row` is `grid-template-columns: 1fr 1fr` (tpl/ui.css:425-429) and becomes one column only at `max-width: 560px` (tpl/shell.css:1225-1227). The Select trigger is `white-space: nowrap`, and `.select.block span` has `flex:1` but no `min-width:0`, `overflow:hidden` or `text-overflow` (tpl/ui.css:478-503). In a narrow panel the select labels and chevrons spill past the right edge of their boxes and the card, which matches "inputs clipped". The same rows are used by Profile, Company, Email (SMTP/IMAP) and the Invite modal.
  Severity: P2 · Category: layout · styles/planora/tpl/ui.css:425-429, 478-503; styles/planora/tpl/shell.css:1225

- **Mobile tab strip hides its scrollbar and gives no hint of more tabs**
  `.st-mobile-tabs` sets `overflow-x: auto; scrollbar-width: none` (pages-settings.css:836-844). At 768px the strip cuts off mid-word ("Cha…"), and Channels, Security, General and Integrations are reachable only by a sideways scroll nobody can see. There is no fade or arrow.
  Severity: P3 · Category: layout · styles/planora/tpl/pages-settings.css:836-844

- **Tab descriptions are cut off at desktop widths**
  `.st-tab-txt small` is `nowrap` + ellipsis (pages-settings.css:98-105). At 1024px "Personal mailbox, sync, and t…" and "WhatsApp, SMS, Twilio and AI …" are cut, and there is no title or tooltip.
  Severity: P3 · Category: layout · styles/planora/tpl/pages-settings.css:98-105; pages/settings/SettingsPage.tsx:2402-2405

- **Other fixed grids with viewport-only breakpoints**
  - `.st-profile` is `210px minmax(0,1fr)` and folds at 860px (pages-settings.css:196-201, 846-848). It is used by both Profile and Company.
  - `.st-groups` (Notifications) is 3 columns and folds at 1050px (pages-settings.css:474-478, 824-827).
  - `.st-mail-split` is `290px 1fr` and folds at 980px (settings-planora.css:162-167, 223-228).
  - With the 270px nav, all three squeeze the same way the General form does.
  Severity: P3 · Category: layout · styles/planora/tpl/pages-settings.css:196-201, 474-478; pages/settings/settings-planora.css:162-167

#### Every settings tab (pages/settings/SettingsPage.tsx)

- **A failed load shows "Access restricted" instead of an error**
  `loadSettingsData` uses `Promise.allSettled`, and rejected results are dropped silently (SettingsPage.tsx:659-722). The state stays `null`, so General, Company, Billing, Email, Security and Notifications render `AccessDeniedCard`: "You do not have permission to view…" (SettingsPage.tsx:318-323). A 500 or a network blip tells an admin they lack permission, and there is no retry.
  Severity: P2 · Category: feedback · pages/settings/SettingsPage.tsx:659-722, 318-323, 1503, 1632, 1803, 2141, 2179

- **No warning about unsaved changes when leaving Settings**
  Drafts live in SettingsPage state, so they survive switching tabs. But the "Integrations" nav item, "Need a hand?", "Full employee profile" and any shell navigation drop all unsaved Profile, General, Company, Security, Notifications and SMTP edits with no prompt. There is no `beforeunload` or `useBlocker` handler.
  Severity: P2 · Category: form · pages/settings/SettingsPage.tsx:2397, 2410, 1303

#### /settings/general

- **The timezone list has only 9 entries**
  The `timezones` constant holds 9 zones (SettingsPage.tsx:175-185), plus the user's own zone. A workspace in, say, Dubai, Paris or Sydney can't pick its zone, even though the currency list offers AED. The popover list also has no search or type-ahead.
  Severity: P2 · Category: form · pages/settings/SettingsPage.tsx:175-185, 615-618, 1492

- **Currency list is cut to 5 and ignores the larger list in data.ts**
  The page uses its own `currencies = ["CAD","USD","EUR","GBP","INR"]` (SettingsPage.tsx:195), while `settings/data.ts:84` lists 10, including AED, AUD, SGD and JPY.
  Severity: P3 · Category: form · pages/settings/SettingsPage.tsx:195

- **Saving Company leaves General falsely dirty**
  After a Company save the code writes `organizationName` into `general` but not into `generalBase` (SettingsPage.tsx:783-785). General then shows Reset enabled, and the top-bar Save re-saves it.
  Severity: P3 · Category: form · pages/settings/SettingsPage.tsx:783-785, 1205

#### /settings/channels (features/ai-rep/channels/*)

- **The whole Channels tab is blocked when the AI module is off**
  `ChannelsAiPage` returns only an error alert if `useAiRepSettings()` fails (ChannelsAiPage.tsx:25-28). On a tenant without the `ai-assistant` module the alert reads 'The "ai-assistant" module is not enabled…' (seen in the 768px sweep). As a result, Twilio, SMS and WhatsApp connection, which are basic channels per the self-serve channel rule, can't be set up at all. /integrations sends WhatsApp users nowhere either (see review-D-analytics).
  Severity: P1 · Category: dead-control · features/ai-rep/channels/ChannelsAiPage.tsx:25-28

- **Top-bar "Save Changes" shows on Channels but does nothing**
  route-actions.ts hides the button only for appearance, billing, email and team (components/shell/route-actions.ts:88). On /settings/channels it shows, and clicking it falls to `default:` and toasts "Nothing to save here" (SettingsPage.tsx:970-972).
  Severity: P2 · Category: dead-control · components/shell/route-actions.ts:86-91; pages/settings/SettingsPage.tsx:970-972

- **Long webhook URLs overflow the card**
  `Copy` puts the callback/webhook URL in a bare `<code>` inside the `.ai-rep-plan-actions` flex row (ChannelCards.tsx:43-44, 335). The `code` has no `overflow-wrap`; only `.ai-rep-conn code` and a few other code blocks get one (ai-rep.css:130-135). At narrow widths the unbroken URL or verify token runs past the card edge.
  Severity: P3 · Category: layout · features/ai-rep/channels/ChannelCards.tsx:43-44, 335

- **"New token" rotates the Meta verify token at once, with no confirm**
  It rotates without asking (ChannelCards.tsx:337), while every other change on this page asks through `confirmDialog`. If the verify-token copy fails, the error is swallowed (`() => undefined`, line 336). The generic `Copy` shows an error toast in the same case.
  Severity: P3 · Category: feedback · features/ai-rep/channels/ChannelCards.tsx:336-337

- **Clearing a number field forces it to 0**
  Limit fields use `Number(e.target.value)`, so clearing one sets it to 0 and the field shows "0" (ChannelCards.tsx:195-196, 536-538).
  Severity: P3 · Category: form · features/ai-rep/channels/ChannelCards.tsx:195-196

#### /settings/security

- **Can't type a second IP address into the whitelist**
  `onChange` splits on `\n`, trims and `filter(Boolean)`s, then the value is re-rendered with `join("\n")` (SettingsPage.tsx:2059-2062). Pressing Enter adds an empty line, which is filtered out at once, so the caret never reaches a new line. Spaces are also stripped as you type. Multiple IPs can only be pasted.
  Severity: P1 · Category: form · pages/settings/SettingsPage.tsx:2058-2062

- **IP whitelist and policy numbers have no validation**
  - Any text is saved as an IP. A typo can lock the whole workspace out, and the save has no confirm or warning (SettingsPage.tsx:914-925).
  - `passwordMinLength` and `sessionTimeoutMinutes` have no min or max (SettingsPage.tsx:2050, 2053).
  Severity: P2 · Category: form · pages/settings/SettingsPage.tsx:914-925, 2050-2062

- **Number fields snap back to the default when cleared**
  `Number(event.target.value || 8)` and `|| 30` (SettingsPage.tsx:2050, 2053) refill the field with 8 or 30 the moment it is emptied. Retyping "12" after select-all and Backspace then gives "812". SMTP and IMAP Port do the same, using `|| 0`, so clearing the field shows 0 (SettingsPage.tsx:1835, 1946).
  Severity: P2 · Category: form · pages/settings/SettingsPage.tsx:2050, 2053, 1835, 1946

- **Revoke session has no confirm, and the sessions list has no failed state**
  `Revoke` runs immediately (SettingsPage.tsx:2088-2090). If the sessions load fails, the card says "No active sessions were found."
  Severity: P3 · Category: feedback · pages/settings/SettingsPage.tsx:2073-2094

#### /settings/email

- **Saving one email card wipes unsaved edits in the other cards**
  `handleSaveSmtp`, `handleSaveImap`, `handleSaveTemplate` and signature upload/remove each call `setEmailSettings(next)` with the full server object (SettingsPage.tsx:995, 1069, 1084, 1027, 1045). Any edits not yet saved in another card on the same tab are silently reverted: IMAP fields after an SMTP save, other templates after a template save, SMTP fields after a signature upload.
  Severity: P2 · Category: form · pages/settings/SettingsPage.tsx:995, 1027, 1045, 1069, 1084

- **Template edits look saved when you switch templates**
  Choosing another template keeps the first one's unsaved edits in state, with no dirty marker. "Save template" saves only the selected one (SettingsPage.tsx:1078-1084, 1994-2004).
  Severity: P3 · Category: form · pages/settings/SettingsPage.tsx:1994-2004, 1078-1084

- **SMTP, IMAP and template Save buttons are always enabled**
  They are not disabled when nothing changed, and host, username and sender email have no client-side validation (SettingsPage.tsx:1924, 1975, 2024).
  Severity: P3 · Category: form · pages/settings/SettingsPage.tsx:1924, 1975, 2024

#### /settings/team

- **Role changes apply instantly with no confirm, and you can demote yourself**
  The role `Select` calls `handleRoleChange` on pick (SettingsPage.tsx:2246-2256). There is no confirm and no guard on the "You" row, so an admin can demote themselves and lose access to Settings in one click.
  Severity: P2 · Category: feedback · pages/settings/SettingsPage.tsx:2246-2256, 1138-1148

- **You can remove yourself or the owner**
  The trash button shows for every row, including your own (SettingsPage.tsx:2268-2272).
  Severity: P2 · Category: form · pages/settings/SettingsPage.tsx:2268-2272

- **Temporary password only appears in a toast**
  When no SMTP invite is sent, the one-time password shows only in an auto-dismissing toast, with no copy button and no way to see it again (SettingsPage.tsx:1126-1131). /users has the same problem.
  Severity: P1 · Category: feedback · pages/settings/SettingsPage.tsx:1126-1131

- **Invite modal has no email validation or required markers**
  The button is enabled for any non-empty string, such as "abc". Email and Role have no required marker, and Phone is a plain text field (SettingsPage.tsx:2589, 2596-2615).
  Severity: P3 · Category: form · pages/settings/SettingsPage.tsx:2589-2615

#### /settings/billing

- **"Choose <plan>" changes a paid plan in one click**
  The plan-card button calls `handleSaveBilling` straight away (SettingsPage.tsx:2510-2518). There is no confirm step showing the new price, any proration, or the cycle being switched to.
  Severity: P2 · Category: feedback · pages/settings/SettingsPage.tsx:2507-2521

- **Billing cycle toggle on the plan card only creates a hidden draft**
  The cycle toggle changes `billingDraft`. A separate "Save billing" button then appears in a different card, "Subscription" (SettingsPage.tsx:1644-1654, 1709-1711). Users who flip the cycle and move on think it was applied.
  Severity: P3 · Category: form · pages/settings/SettingsPage.tsx:1644-1654, 1709-1711

#### /settings/notifications

- **Notification toggles look instant but need a small "Save" in the header**
  Appearance toggles on the next tab apply immediately, but here the toggles only change local state. The Save button is a small outline button in the card header (SettingsPage.tsx:2154-2159). There is no unsaved indicator, and leaving Settings drops the changes.
  Severity: P2 · Category: form · pages/settings/SettingsPage.tsx:2150-2175

#### /settings/profile and /settings/company

- **Phone fields use plain text inputs, and required fields aren't marked**
  - Phone inputs have no `type="tel"` (SettingsPage.tsx:1325, 1553, 2612).
  - First name and email are required but not marked; they only show a red border.
  - Company email and domain have no validation (SettingsPage.tsx:1545-1552).
  Severity: P3 · Category: form · pages/settings/SettingsPage.tsx:1312-1327, 1541-1555

---

### D2. Communication

Root: `frontend/src`. Read-only review; every finding was checked against the code. Line numbers are as of this review.

---

#### /mail  (pages/LetterBoxPage.tsx, pages/LetterBoxPage.css; template CSS styles/planora/tpl/pages-inbox.css)

- **Compose discards the whole draft with no confirmation**
  The compose `Modal` closes the moment you press Escape, click the backdrop, click X or click "Discard". `onClose` resets everything, and nothing asks first or autosaves a draft. There is a second bug: Escape pressed in the Schedule popover also reaches the modal's document-level Escape listener (`useEscape` in ui.tsx), so it closes the whole compose window too.
  Severity: P1 · Category: feedback · LetterBoxPage.tsx:627, 802-804, 826; components/planora/tpl/ui.tsx:431-451

- **Forward sends only a 120-character snippet and drops the attachments**
  `getInitialComposeValues` builds the forwarded body from `forwardEmail.preview`. `mapEmailResponseToEmail` cuts that preview to 120 characters. The original attachments are never added to the forward, so the recipient gets a cut-off message with no files.
  Severity: P1 · Category: form · LetterBoxPage.tsx:358-367, 265-267

- **Bulk archive / spam / read / unread show "Action Completed" before the API call and hide failures**
  The success toast fires on the optimistic update. If the API call fails, the `catch` only runs a silent `loadEmails(true)`, so the emails quietly jump back and no error is shown.
  Severity: P2 · Category: feedback · LetterBoxPage.tsx:2126-2144

- **A failed mailbox load looks like an empty inbox**
  `loadEmails` only does `console.error` in its `catch` and keeps no error state. The list then shows "Nothing here / Your inbox is empty." with no retry button.
  Severity: P2 · Category: feedback · LetterBoxPage.tsx:1690-1691, 3203-3208

- **Snoozed emails disappear with no way to find or un-snooze them**
  `isEmailSnoozed` takes the email out of every folder view and count. There is no "Snoozed" folder (`folders` at lines 132-145) and no un-snooze action.
  Severity: P2 · Category: dead-control · LetterBoxPage.tsx:292-299, 1793, 2318-2342

- **Built-in fallback labels look like real labels**
  If the labels API returns nothing or fails, `DEFAULT_EMAIL_LABELS` (Work/Personal/Clients/Finance/Urgent/Social, with made-up ids such as "work") are shown as real labels. Applying one sends a made-up id to `apiSetEmailLabels`, which will fail or store a label that doesn't exist.
  Severity: P2 · Category: dead-control · LetterBoxPage.tsx:147-154, 1617-1622

- **Labels can't be reached on narrower screens**
  At viewport ≤1082px the template CSS hides `.ib-folders` with `display:none !important`. Only the folder picker (`ib-fsel`) replaces it. The label filter, "Create label", the "Inbox zero" meter and the side "Mailbox settings" link all disappear, including in a ~690px window.
  Severity: P2 · Category: layout · pages-inbox.css:678-687; LetterBoxPage.tsx:2959-2994

- **Quick-reply chips send an email to the customer in one click**
  "Thanks, sounds great!" and the other chips call `send(q)` straight away. There is no preview, no confirmation and no undo, so a stray click sends a canned reply.
  Severity: P2 · Category: feedback · LetterBoxPage.tsx:1168-1173

- **"Turn this into a deal" carries no email context**
  The text promises to "Add an opportunity for {sender} in one click". The handler only runs `navigate("/deals?create=1")` and passes no contact, email or subject.
  Severity: P2 · Category: dead-control · LetterBoxPage.tsx:1106-1116, 3234

- **The mailbox list is capped at 200 emails with no paging**
  Both `apiGetEmails` calls use `limit: 200` and there is no "load more" or paging. Older mail can't be reached, and search only looks at the loaded rows.
  Severity: P2 · Category: feedback · LetterBoxPage.tsx:1673-1678, 1807-1814

- **The mailbox settings form is lost on Escape or a backdrop click**
  The same `Modal` behaviour as compose applies here. A user typing SMTP/IMAP hosts and passwords loses everything on one stray click outside the dialog.
  Severity: P2 · Category: form · LetterBoxPage.tsx:1365-1372

- **No client-side checks on the mailbox form beyond host + username**
  A new account can be saved with no SMTP password. Ports aren't range-checked (`type=number` accepts 0 or 99999). No field is marked required.
  Severity: P3 · Category: form · LetterBoxPage.tsx:2550-2565, 1387-1428

- **Compose has no address validation and no required markers**
  To/Cc/Bcc are plain text inputs split on `,`/`;` with no email-format check. To and Subject are required, but there is no `*`.
  Severity: P3 · Category: form · LetterBoxPage.tsx:375-380, 497-505, 639-704

- **Save draft, Schedule and Disconnect have no pending state**
  `handleSaveDraft`, `handleScheduleSend` and the Disconnect button don't disable while the request runs. A double-click creates duplicate drafts or schedules, or fires disconnect twice.
  Severity: P3 · Category: feedback · LetterBoxPage.tsx:528-594, 806, 837, 3352

- **The reading pane is blank while the email body loads**
  List rows are summaries with no body (`bodyLoaded:false`). `Reader` renders `email.body` (empty) with no loading state. If the fetch fails, the body stays blank and only a toast appears.
  Severity: P3 · Category: feedback · LetterBoxPage.tsx:2189-2204, 1086

- **Closing compose reloads the list with the full-screen loader**
  `onClose` calls `loadEmails()` without `silent`, so every Discard or Send flashes "Loading mailbox…" over the list.
  Severity: P3 · Category: feedback · LetterBoxPage.tsx:3332

- **Row quick actions only appear on hover**
  `.ib-quick-acts` sits at `opacity:0; pointer-events:none` and only shows on `.ib-item:hover`, with no `:focus-within`. Keyboard users tab onto invisible buttons. The row is also a `role="button"` div that contains other buttons (checkbox, star, quick actions), which screen readers handle badly.
  Severity: P3 · Category: a11y · pages-inbox.css:322-362; LetterBoxPage.tsx:3103-3197

- **"Account settings" shows for users who aren't allowed to use it**
  In the send-only state the button is always shown. Users without `canAccessMailboxSettings` click it and only get a "Permission Required" toast.
  Severity: P3 · Category: dead-control · LetterBoxPage.tsx:2928-2930

- **The emoji button always inserts 🙂**
  It is labelled "Insert emoji" but there is no picker. It runs `insertText "🙂"` every time.
  Severity: P3 · Category: dead-control · LetterBoxPage.tsx:767-769

- **"⌘ + Enter to send" is shown on every OS**
  The handler accepts Ctrl as well, but the hint always shows ⌘, which is confusing on Windows and Linux.
  Severity: P3 · Category: feedback · LetterBoxPage.tsx:1182, 1217

- **Download email revokes the blob URL right after `click()`**
  `revokeObjectURL` runs synchronously after `anchor.click()`. This can cancel the download in Safari and Firefox.
  Severity: P3 · Category: feedback · LetterBoxPage.tsx:2386-2392

- **Insert link and Create label use `window.prompt`**
  Native prompts don't match the app's styling, can't be validated and are blocked in some embedded contexts.
  Severity: P3 · Category: form · LetterBoxPage.tsx:758, 2412

- **The minimize button is absolutely positioned over the modal header**
  `.ib-minimize { position:absolute; top:22px; right:62px }` keeps no room clear in `.modal-head`. A long "From name@company.com" subtitle or title can run underneath it on narrow modals.
  Severity: P3 · Category: layout · LetterBoxPage.css:277-281; LetterBoxPage.tsx:627, 636

- **Arrow keys are taken over across the whole page**
  The window `keydown` handler calls `preventDefault` on ArrowUp/Down whenever focus isn't in an editable field. That blocks normal keyboard scrolling and arrow use on focused buttons and menus elsewhere on the page.
  Severity: P3 · Category: a11y · LetterBoxPage.tsx:2451-2504

---

#### /chats  (pages/Chat.tsx, pages/Chat.css, components/chat/NewChatDialog.tsx; template CSS styles/planora/tpl/pages-messages.css)

- **"Reply" shows a reply banner, but the sent message has no reply link**
  `setReplyingTo(m)` shows "Replying to X". `send()` then clears it and calls `handleSendMessage(text)` without the quoted message, so recipients see an ordinary message.
  Severity: P2 · Category: dead-control · Chat.tsx:935-941, 1393, 1441-1452

- **Reactions only exist on this screen**
  `react()` only updates local `reactions` state. Nothing is saved or sent, the count is hard-coded to `1`, and reactions disappear on reload. Other teammates never see them.
  Severity: P2 · Category: dead-control · Chat.tsx:780-791, 1401-1408

- **Deleting a message has no confirmation**
  The "Delete" menu item calls `handleDeleteMessage` straight away. Deleting a whole chat is confirmed, but deleting a message, which can't be undone, is not.
  Severity: P2 · Category: feedback · Chat.tsx:1351, 728-743

- **Message actions can't be reached on touch screens or by keyboard**
  `.ms-rbar` (reactions, Reply, Copy/Forward/Star/Edit/Delete menu) is `opacity:0; pointer-events:none` until `.ms-bwrap:hover`, with no `:focus-within`. On phones and tablets there is no way to edit, delete or forward a message, and keyboard focus lands on invisible buttons.
  Severity: P2 · Category: a11y · pages-messages.css:321-351; Chat.tsx:1384-1399

- **The details / chat settings panel only exists at ≥1181px**
  `withInfo = wide && info && !!chat`, and the toggle only renders when `wide`. Below 1181px, including a 690px window, the page-menu item "Chat settings" just calls `setInfo(true)`, which does nothing visible. The group member list, shared files and per-chat settings can't be reached at all.
  Severity: P2 · Category: dead-control · Chat.tsx:405, 1059, 1088-1098, 1282-1293, 1514

- **Attachments are sent as base64 data URLs with no size limit, and "Photo or video" doesn't accept video**
  `handleFileUpload` reads every file into a data URL inside the message JSON, with no size check (a 50 MB file becomes a ~67 MB request). Both "Photo or video" and "Document" open the same picker, and its `accept` list has no `video/*`.
  Severity: P2 · Category: form · Chat.tsx:943-970, 1469-1476

- **A failed group chat creation loses the group name and members**
  `NewChatDialog.handleCreateGroup` clears the name and selection and closes the dialog before the async `onCreateGroupChat` finishes. If the API fails, the user gets only an error toast and has to start over.
  Severity: P2 · Category: form · components/chat/NewChatDialog.tsx:67-74; Chat.tsx:655-670

- **"Delivered" is hard-coded**
  `toMessage` always sets `status: "delivered"`, and every sent group shows "· Delivered" no matter what actually happened.
  Severity: P3 · Category: feedback · Chat.tsx:147, 1415

- **The "Chat is unavailable" state has no retry**
  If `loadDirectory` fails, the page shows a dead-end empty state with no Retry button. The user has to reload the page.
  Severity: P3 · Category: feedback · Chat.tsx:1102-1120

- **Edit Save and Forward have no pending state**
  `saveEdit` and `forwardTo` don't disable while the request runs. A double-click forwards twice or saves twice.
  Severity: P3 · Category: feedback · Chat.tsx:1657, 1689

- **The thread jumps to the bottom on every message-count change**
  The effect runs `scrollTo(scrollHeight)` whenever `visibleMessages.length` changes, including from the 5-second poll. Someone reading older messages gets pulled to the bottom. The poll also replaces `messages`, which can briefly drop a pending optimistic message.
  Severity: P3 · Category: feedback · Chat.tsx:596-612

- **The conversation row menu is invisible until hover**
  `.ch-conv-menu { opacity:0 }` only shows on `:hover` or `:focus-within`. On touch devices the Pin/Mute/Archive/Delete menu is invisible.
  Severity: P3 · Category: a11y · Chat.css:79-93

- **NewChatDialog accessibility and empty states**
  The remove-participant "×" button has no `aria-label`. The group-name input has only a placeholder. The user rows have no `min-w-0`/truncate, so long emails overflow. The Group tab shows nothing when a search has no matches.
  Severity: P3 · Category: a11y · NewChatDialog.tsx:145-150, 161-166, 131-134, 185-215

- **The video call toast claims more than it does**
  It opens `meet.google.com/new` and says "Opened a video call room for X. Invite them at …", but no invite is sent and the meeting link isn't posted in the chat.
  Severity: P3 · Category: feedback · Chat.tsx:912-915

- **A fake email shows as a real address**
  `toChatUserFromEmployee` falls back to `"unknown@zodo.ca"`. That address then appears in the info panel and is used by the Email/Copy actions.
  Severity: P3 · Category: feedback · Chat.tsx:103, 1527-1528, 1554

- **There is no message history beyond 200**
  `getMessages(conversationId, { limit: 200 })` has no "load older", so older history can't be reached.
  Severity: P3 · Category: feedback · Chat.tsx:513

---

#### /documents  (pages/Documents.tsx)

- **The upload dialog keeps a stale, hidden file after it is closed**
  Closing the dialog (Cancel or Escape) unmounts the file `<input>` but doesn't clear `uploadFileValue`. On reopen the picker shows "No file chosen", yet "Detected as …" still shows and the Upload button is enabled. Clicking it uploads the earlier file.
  Severity: P2 · Category: form · Documents.tsx:136, 656-689, 687

- **"Revoke share" breaks a public link with no confirmation**
  The dropdown calls `shareMutation.mutate` straight away. For shared documents that revokes the public link everyone outside is using, with no prompt.
  Severity: P2 · Category: feedback · Documents.tsx:805, 391-407

- **The KPI tiles only count the first 100 results**
  `filters.limit: 100`, and `stats` count/size/shared/starred are worked out from that page alone. The tiles say "in CRM storage" and "used by these files", but they undercount once a company has more than 100 documents.
  Severity: P2 · Category: feedback · Documents.tsx:204, 253-258, 470-475

- **PDF preview probably won't load (sandboxed iframe)**
  Non-image previews render `<iframe sandbox="">` with a blob URL. Chrome's PDF viewer refuses to run in a fully sandboxed frame, so PDFs (the most common type here) are likely to show a blocked or blank frame. Not tested in a browser.
  Severity: P2 · Category: feedback · Documents.tsx:730-733

- **"Link to record" asks for a raw database ID and keeps the last value**
  The user has to "Paste record ID" with no search or picker. `linkForm` is never reset, so opening Link for another document pre-fills the previous document's ID.
  Severity: P2 · Category: form · Documents.tsx:189, 756-765

- **Form labels aren't tied to their controls**
  Every `<Label>` in the Upload, Create Folder, Edit and Link dialogs has no `htmlFor`, and the inputs have no `id`. The file input has no label at all, so screen readers announce the fields without names.
  Severity: P3 · Category: a11y · Documents.tsx:661-668, 675-684, 699-707, 742-749, 760-761

- **Upload progress isn't reset after an error, and Cancel doesn't stop the upload**
  `onError` leaves `uploadProgress` at its last value, so a full bar can stay on screen. Cancel during an upload only closes the dialog while the request keeps going.
  Severity: P3 · Category: feedback · Documents.tsx:309-317, 685, 687

- **Starring shows a generic "Document updated" toast**
  Star/Unstar goes through `updateMutation`, so the toast says "Document updated" instead of starred or unstarred.
  Severity: P3 · Category: feedback · Documents.tsx:334, 613

- **"Select all" shows as checked when there are no documents**
  `checked={selected.size === documents.length}` is true when a folder holds only subfolders (0 === 0).
  Severity: P3 · Category: form · Documents.tsx:562

- **Grid view has no selection, but a selection made in list view stays active**
  Switching to grid keeps the `selected` set and the bulk "Delete selected" bar, while the cards have no checkboxes. Users can bulk-delete items they can no longer see as selected.
  Severity: P3 · Category: feedback · Documents.tsx:518-525, 621-651

- **Refresh gives no feedback**
  `invalidate()` runs with no spinner and no toast.
  Severity: P3 · Category: feedback · Documents.tsx:442

---

#### /filemanager  (pages/FileManager.tsx, pages/field/field.css)

- **Rename doesn't work anywhere; it only shows a placeholder toast**
  Every Rename action (folder or file, grid or list) shows the toast "Rename dialog would open". `renameFile`/`renameFolder` are imported but never called.
  Severity: P1 · Category: dead-control · FileManager.tsx:2757-2759, 2778-2780, 2813-2815, 2836-2838 (imports 132-133)

- **Bulk Delete and bulk "Delete Permanently" in Trash run with no confirmation**
  The bulk-bar button calls `handleBulkDelete` directly. In the Trash view that permanently deletes every selected file and folder with no prompt. Single-item deletes do get an AlertDialog.
  Severity: P1 · Category: feedback · FileManager.tsx:2632-2640, 2191-2230

- **The Share dialog is mostly decoration, and its Share button does nothing**
  The Access Type (View/Comment/Edit) buttons, the "Share with People" email input and the Privacy radios ("Only people added", "Only you – Private") are not wired to anything, and the footer "Share" button has no `onClick`. The privacy options suggest restricted access while the link stays public, which misleads users about security.
  Severity: P1 · Category: dead-control · FileManager.tsx:1425-1497

- **Uploads in Client / Lead / Job Files aren't linked to that record**
  `handleUpload` only passes `{ folderId }`. The linked view reloads filtered by `leadId`/`clientId`/`projectId`, so a file just uploaded "to this client" vanishes from the view, and to the user it looks lost.
  Severity: P1 · Category: form · FileManager.tsx:1997-2005, 1892-1898

- **The "Shared" tab shows every file, not shared ones**
  `loadData` has no branch for `activeTab === "shared"`, so it falls through to the default root listing. The heading says "Shared Files".
  Severity: P2 · Category: feedback · FileManager.tsx:1881-1906, 2324-2325

- **There is no loading or error state; failures look like an empty folder**
  `loading` is set but never rendered. While loading, or after a failed load (only `console.error`), the page shows "This folder is empty. Upload files…". Storage errors are also only logged.
  Severity: P2 · Category: feedback · FileManager.tsx:1794, 1910-1912, 1923-1925, 2852-2889

- **Search is ignored in Recent/Starred/Trash, and in the other views it fires on every keystroke with no ordering guard**
  The recent/starred/trash branches drop `searchTerm`. Elsewhere each keystroke calls the API (no debounce) and nothing stops an older response from replacing a newer one.
  Severity: P2 · Category: feedback · FileManager.tsx:1881-1916, 2581-2586

- **Several buttons do nothing**
  "Move to" in the folder and file menus has no `onClick`. The Filter dropdown items (All/Documents/Images/Videos/Audio) have no handler. Bulk "Download" and "Share" have no `onClick`. The "Tags" items and their "+" button have no handler. "Upgrade Storage" has no handler.
  Severity: P2 · Category: dead-control · FileManager.tsx:743-745, 815-817, 1014-1016, 2664-2668, 2612-2619, 2472-2488, 2520-2526

- **Hard-coded tags and owner are shown as real data**
  The sidebar Tags list is the static `tags` array (Important/Work/Personal/Client/Archive), not real tags. `owner` is always "You" for every file and folder, including in the list view's owner column.
  Severity: P2 · Category: feedback · FileManager.tsx:212-218, 2477, 1848, 1865, 968

- **The folder colour picker is ignored, and the dialog closes before the create call returns**
  `handleCreateFolder(name, _color)` throws the colour away. `folderToItem` always uses primary. `CreateFolderDialog` calls `onClose()` straight after `onCreate`, so a failure leaves only a toast and the typed name is lost.
  Severity: P2 · Category: form · FileManager.tsx:1273-1281, 2041-2052, 1870

- **A folder created in a linked-record view never appears**
  In Client/Lead/Job views `apiFolders = []` is always used, but "New Folder" is still offered. The new folder is created and is never visible there.
  Severity: P2 · Category: feedback · FileManager.tsx:1892-1898, 2356

- **Upload Cancel/Close don't stop the upload, and errors give no reason**
  The X on an uploading row only removes it from the list while `apiUploadFile` keeps running. Closing the panel hides the uploads. A failure shows "Failed" with no message and no toast (only `console.error`).
  Severity: P2 · Category: feedback · FileManager.tsx:2901-2906, 2009-2013, 1240-1248

- **Card checkboxes and action menus only appear on hover**
  These use `opacity-0 group-hover:opacity-100` with no focus or touch fallback. On touch devices and for keyboard users, selecting items, the ⋯ menu, download and star on cards are invisible.
  Severity: P2 · Category: a11y · FileManager.tsx:708, 775, 787, 970, 1058, 1070

- **Copy share link has no error handling**
  `navigator.clipboard.writeText` is awaited without try/catch. When the clipboard is blocked (insecure context or no permission) the promise rejects unhandled and the user gets no feedback.
  Severity: P2 · Category: feedback · FileManager.tsx:1371-1381

- **Many icon-only buttons have no accessible name**
  Star, ⋯ menu and Download on cards and rows, the upload panel close/cancel, search clear, the bulk-bar clear, the grid/list view toggles (also missing `aria-pressed`), the colour swatches and the copy-link button all lack an `aria-label`.
  Severity: P3 · Category: a11y · FileManager.tsx:710, 720, 792, 971, 975, 985, 1073, 1083, 1144, 1205, 1241, 1314, 1410, 2588, 2641, 2710, 2721

- **Tints are invalid CSS, so backgrounds are missing**
  `` `${folder.color}20` ``, `` `${iconColor}15` ``, `` `${color.color}20` `` and `` `${tag.color}15` `` turn `hsl(var(--primary))` into `hsl(var(--primary))20`, which the browser rejects. The tinted icon, swatch and tag backgrounds don't render.
  Severity: P3 · Category: dark-mode · FileManager.tsx:688, 872, 951, 1325

- **Two pairs of folder colours are identical**
  "Teal"/"Purple" both use `hsl(var(--primary))` and "Gold"/"Orange" both use `hsl(var(--warning))`. Picking one highlights two swatches.
  Severity: P3 · Category: form · FileManager.tsx:201-210, 1320

- **The storage limit falls back to a made-up 10 GB**
  When `totalLimit` is missing, the KPI and sidebar show "x% of 10 GB".
  Severity: P3 · Category: feedback · FileManager.tsx:2312-2313, 2362

- **"Total Files" and "Shared Files" tiles are misleading**
  They count only the items in the current folder or tab. "Shared Files – With team members" actually means public-link shares.
  Severity: P3 · Category: feedback · FileManager.tsx:1958-1963, 2361-2363

- **Low-contrast text on the destructive button and in the text preview**
  The delete AlertDialog action uses `text-foreground` on `bg-destructive`, which gives dark text on red in light mode. The text preview uses `bg-foreground text-border`, an inverted pair that reads poorly in both themes.
  Severity: P3 · Category: dark-mode · FileManager.tsx:2958, 1677

- **The drag overlay flickers**
  `onDragLeave` on `<main>` fires when the pointer enters any child, including the overlay, which sets `isDragging(false)` and then `true` again in a loop.
  Severity: P3 · Category: layout · FileManager.tsx:2036-2039, 2371-2397

- **The fixed 290px side panel squeezes the file area at 768-1100px**
  `.file-manager-control-panel { width:290px; flex-shrink:0 }` shows from `md` (768px viewport) up. With the app sidebar also open, the main area gets only ~350-450px, and list rows (name + modified + owner + 3 hover buttons) crowd the name.
  Severity: P3 · Category: layout · pages/field/field.css:188-194; FileManager.tsx:2403, 957-970

- **The preview leaks blob URLs, autoplays media and reuses one SVG id**
  The preview cleanup revokes a stale `blobUrl` (captured as null), so blob URLs leak. Video and audio previews `autoPlay`. Every folder card defines the same SVG `id="zodo-folder-artwork-gradient"`.
  Severity: P3 · Category: feedback · FileManager.tsx:1560-1566, 1632, 1645, 609

- **About 240 lines of leftover mock data**
  `initialFolders`, `initialFiles` and `storageInfo` are unused, but they could easily be wired back in by mistake.
  Severity: P3 · Category: dead-control · FileManager.tsx:220-470

---

### D3. AI and Team

Read-only review. Paths are relative to `frontend/src`. Severity: P1 = broken, blocks the user or loses data; P2 = clearly wrong or confusing; P3 = polish.

---

#### /ai/sales-assistant (pages/ai/AISalesAssistant.tsx, pages/ai/agent/*)

- **If the status check fails, the page quietly drops to read-only mode**
  `agentMode = Boolean(statusQuery.data?.configured)`. When `agentApi.status` errors, or is still loading, the page renders the read-only copilot: no history, no actions, different prompts. There is no error message or retry. A network blip makes the agent look like it was switched off.
  P2 · feedback · pages/ai/AISalesAssistant.tsx:100-101

- **End users see a server env-var name**
  Both hello and the info panel say finding businesses "uses the Google Places key ... (GOOGLE_PLACES_API_KEY), which is not set on the server". That is operator jargon shown to tenant users, and they can do nothing about it.
  P2 · feedback · pages/ai/AISalesAssistant.tsx:578, :829

- **"Clear chat" wipes the conversation with no confirmation and a misleading icon**
  In read-only mode the header button calls `setItems([])` right away. The conversation is lost, and the icon is `refresh`, not clear or trash.
  P3 · dead-control/feedback · pages/ai/AISalesAssistant.tsx:707-709

- **Retry and Copy buttons sit inside a `<time>` element**
  `<time className="agx-meta">` wraps interactive `<button>`s (Retry, Copy). That is invalid content for `<time>`, and screen readers announce the whole thing as a timestamp.
  P3 · a11y · pages/ai/AISalesAssistant.tsx:532-555

- **The shared `Modal` (Delete / Rename conversation) has no focus trap and does not restore focus**
  `Modal` in components/planora/tpl/ui.tsx:446 handles Escape only. Focus stays on the page behind the dialog. Rename uses `autoFocus`; the Delete confirmation leaves focus behind the veil.
  P3 · a11y · components/planora/tpl/ui.tsx:446-473 (used at AISalesAssistant.tsx:847)

- **Conversation row menu only appears on hover or focus (desktop)**
  `.agx-conv-menu { opacity:0 }` until hover or focus-within. Rename, Pin and Delete are invisible on desktop until the user hovers, so they are hard to discover.
  P3 · layout · pages/workspace-tpl/workspace-tpl.css:731-733

- **Nested scroll containers on narrow screens**
  At ≤860px the layout gets `height: calc(100dvh - 190px); min-height: 520px` inside a page that also scrolls. On short viewports the 520px minimum is taller than the screen, so the page and the `.ms-body` both scroll.
  P3 · layout · pages/workspace-tpl/workspace-tpl.css:780

- **Approval card checkbox has no accessible name**
  `<label className="agx-check"><input type="checkbox" …/></label>` has no text or aria-label, so a screen reader announces a bare "checkbox".
  P3 · a11y · pages/ai/agent/ActionCards.tsx:30-32

- **Microphone errors fail silently**
  `rec.onerror = () => setListening(false)`. A denied microphone permission or no speech gives no message. Each recognition result also replaces whatever the user had typed (`setInput(text)`).
  P3 · feedback · pages/ai/agent/useVoice.ts:36-39, AISalesAssistant.tsx:127-130

- **Lead-finder import errors look like success text**
  `onError` puts the error into the same `agx-result` span used for success messages, with no error styling or toast.
  P3 · feedback · pages/ai/agent/FinderTable.tsx:39, :103

#### /ai/email-generator (pages/ai/AIEmailGenerator.tsx)

- **Template text is presented as an AI draft**
  When no LLM is configured, the backend falls back to `fallbackEmail(...)` and returns `aiAvailable:false`. The UI never reads `aiAvailable`, so a canned template appears under "Compose with AI".
  P2 · feedback · pages/ai/AIEmailGenerator.tsx:51, :148-158 (backend sales-ai.service.ts:158, :181)

- **"Draft saved" appears only when a record with an email is chosen; otherwise nothing is said**
  The draft is stored only if `context.toEmail` exists. With no lead, contact or organization selected, nothing is saved and nothing tells the user, while the card copy says "Stays editable before you send it". The page has no Send or Copy button at all.
  P2 · feedback · pages/ai/AIEmailGenerator.tsx:149-158

- **The in-page Generate button skips the goal check that the top-bar action has**
  The top-bar action refuses an empty goal (lines 108-112). The page button calls `mutation.mutate()` with an empty goal. Goal has no required marker.
  P3 · form · pages/ai/AIEmailGenerator.tsx:130, :142

- **Body can be edited before any result exists, while Subject cannot**
  Subject is `disabled={!result}` but Body is not. Typing in Body creates a partial `result` object.
  P3 · form · pages/ai/AIEmailGenerator.tsx:152-156

- **Record pickers only load the first 200 records**
  `getLeads({limit:200})` and `getProjects({limit:200})` have no server-side search. Older leads and deals cannot be picked, and the picker gives no hint about this.
  P3 · form · pages/ai/AIEmailGenerator.tsx:31-34

#### /ai/lead-scoring (pages/ai/AILeadScoring.tsx)

- **A rule-based score is labelled "AI Score"**
  The backend `getLeadScore` is a fixed point system (`scoringMethod:'rules'`, `aiAvailable:false`), yet the UI says "AI weighs fit, engagement and intent" and labels the ring "AI Score".
  P2 · feedback · pages/ai/AILeadScoring.tsx:66, :127 (backend modules/leads/lead-scoring.ts:26-40)

- **Temperature chip shows the raw enum and is always the same colour**
  `<Chip tone="accent">{result.temperature}</Chip>` shows "HOT", "WARM" or "COLD" in uppercase, all in accent colour.
  P3 · feedback · pages/ai/AILeadScoring.tsx:68

- **The primary button says "Re-score Lead" before anything has been scored**
  On first use, "Re-score" is confusing. "Apply Score to Lead" has no pending label either.
  P3 · feedback · pages/ai/AILeadScoring.tsx:54, :83-85

#### /ai/deal-insights (pages/ai/AIDealInsights.tsx)

- **Rule-based risk and canned email are shown as AI "Deal Intelligence"**
  The backend works out `riskLevel`, `stuckReason` and `nextBestAction` with if/else thresholds. `suggestedEmail` falls back to a template. `aiAvailable` is returned but ignored.
  P2 · feedback · pages/ai/AIDealInsights.tsx:77, :91-121 (backend sales-ai.service.ts:197-201)

- **A failed deal list looks like an empty list**
  `dealsQuery.isError` is never shown. The picker just has no options and the Analyze button stays disabled, with no explanation.
  P2 · feedback · pages/ai/AIDealInsights.tsx:25, :79

- **The "linked deal not found" alert stays after the user picks a deal**
  `contextMessage` is not cleared when the user picks a different deal. The tone flips to accent while still saying "not found".
  P3 · feedback · pages/ai/AIDealInsights.tsx:79, :85-89

- **Suggested email is a read-only textarea with no Copy button**
  The user has to select the text by hand.
  P3 · feedback · pages/ai/AIDealInsights.tsx:119

#### /ai/sales-rep (pages/ai/AISalesRep.tsx, features/ai-rep/*)

- **An overview error hides the approvals count with no indication**
  `overview.isError` is not handled at page level, so the Approvals tab count silently disappears. OverviewTab does handle its own error.
  P3 · feedback · pages/ai/AISalesRep.tsx:29-35
- Spot checks of the tabs (Approvals, Leads, Calls/Messaging settings) found destructive actions confirmed with `confirmDialog`, secrets in `type="password"` fields, and error states present. No further defects found.

---

#### /users (pages/Users.tsx)

- **Bulk Delete removes the selected users with no confirmation**
  The selection-bar "Delete" item calls `handleBulkAction("delete")` directly, and that runs `deleteUserApi` for every selected id. Bulk Suspend and Deactivate also apply at once. Single delete does use an AlertDialog.
  P1 · dead-control/feedback · pages/Users.tsx:2990, :2622-2655

- **A one-time temporary password is shown only in a toast that disappears**
  When no invite email is sent, the only copy of the temporary password is the toast description. There is no copy button or persistent dialog. If the toast auto-dismisses, the admin has no way to get the password back.
  P1 · form · pages/Users.tsx:2578-2584

- **Bulk actions also hit selected users that the current filters hide**
  `selectedUsers` is kept when search or filters change, and bulk actions use the full list. Users the admin can no longer see get deleted or suspended.
  P2 · feedback · pages/Users.tsx:2493-2497, :2622-2636

- **Single-word names get "Member" (or "Team") saved as a name**
  `splitFullName` defaults `lastName` to "Member" and `firstName` to "Team". "Madonna" is saved as "Madonna Member". Bulk invite builds names from the email local part, so `jo@x.com` becomes "jo Member".
  P2 · form · pages/Users.tsx:330-336, :2604

- **If roles fail to load, Create User is disabled with no explanation**
  Roles, permissions, departments, employees and audit failures all fall back to `[]` with no message; only the users list toasts. Submit needs `roleId` (`disabled={… || !formData.roleId}`), and the Role field has no required marker. With no roles, the button stays greyed out.
  P2 · form/feedback · pages/Users.tsx:2287-2312, :979, :1078

- **The users list is capped at 200**
  `getUsers({limit:200})` has no pagination, so larger tenants are cut off without warning. The stats ("Total Users") are wrong as well.
  P2 · layout · pages/Users.tsx:2252, :2329

- **Department card menu actions also trigger the card's click**
  The card `motion.div` has `onClick={() => onViewMembers(department)}`. The Edit and Delete menu items only call `preventDefault()`. React events bubble through the Radix portal, so choosing Edit or Delete also switches to the Users tab with a department filter.
  P2 · dead-control · pages/Users.tsx:1916-1924, :1950-1975

- **"Task Logs", "Deal Logs" and "Recent Logins" look like per-user metrics but are counts of the last 200 audit rows**
  The numbers come from the 200 most recent tenant-wide audit logs grouped by user, so they are truncated, unbounded in time, and misleading.
  P2 · feedback · pages/Users.tsx:2347-2376, :624-626, :1424-1435

- **The profile dialog shows two close buttons stacked in the top-right**
  `DialogContent` already renders its own close button (components/ui/dialog.tsx:64). The profile adds a second `X` at `absolute right-4 top-4` with no aria-label and a hard-coded `bg-white/20`.
  P2 · layout/a11y · pages/Users.tsx:1343-1350

- **List-view row actions are invisible until hover, and the icon buttons have no names**
  `opacity-0 group-hover:opacity-100` has no `focus-within`, so keyboard and touch users cannot see the actions. The Eye, Pencil and MoreVertical buttons have no aria-label (tooltip only).
  P2 · a11y · pages/Users.tsx:736-762

- **Several icon-only toolbar controls have no accessible name**
  Select-all checkboxes (2938, 3111), clear selection `X` (2997), Grid/List toggles (3049-3066), Refresh (3069), and row checkboxes (675).
  P2 · a11y · pages/Users.tsx:675, :2938, :2997, :3049-3069, :3111

- **The role form puts a fake read-only "field" next to Role Name**
  "Permission Count" is styled like an input. Role Name has no required marker. The permission list has no search and no select-all per module, even though there can be hundreds of permissions.
  P3 · form · pages/Users.tsx:1205-1222, :1249-1271

- **The user form's camera badge suggests a photo upload that does not exist**
  The Camera badge sits on the avatar, but the text says initials are automatic.
  P3 · dead-control · pages/Users.tsx:899-910

- **Form labels are not tied to their inputs**
  `<Label>` has no `htmlFor`, and inputs have no `id`, in the user, role and invite forms.
  P3 · a11y · pages/Users.tsx:915-1075, :1207-1224, :1617-1631

- **Empty state tells the user to "Add your first user" while filters are active**
  The body only checks `searchTerm`, not role, status or department filters. The same text appears when loading failed.
  P3 · feedback · pages/Users.tsx:3165-3170

- **Department grid is always two columns on small screens**
  `grid-cols-2 md:grid-cols-2 lg:grid-cols-3` gives cramped cards on phones. Budget is hard-coded as `$`.
  P3 · layout · pages/Users.tsx:1914, :2000

- **Invite is not available on mobile**
  "Invite Users" uses `hide-sm`, and the mobile button only opens Add User.
  P3 · layout · pages/Users.tsx:2905, :3254-3283

#### /roles (pages/roles/RolesPage.tsx, data.ts)

- **Changing a role or suspending a user reloads the whole page**
  `handleChangeUserRole` and `handleToggleUserStatus` call `loadData()`, which sets `loading` true. The page returns `<TplLoading>` and the whole screen (tabs, search, scroll position) flashes away after every row action.
  P2 · feedback · pages/roles/RolesPage.tsx:325-326, :557, :584, :753-759

- **Suspend and role changes apply instantly with no confirmation and no pending state**
  The Suspend/Activate button and the role `<select>` change a live account on click or change. A double-click toggles the status back. The select has only a `title`, no label.
  P2 · feedback/a11y · pages/roles/RolesPage.tsx:1110-1121, :1158-1185

- **Double-clicking Create Role makes duplicate roles**
  `handleCreateRole` and `handleDuplicateRole` have no in-flight flag, and their buttons are never disabled while saving.
  P2 · form · pages/roles/RolesPage.tsx:381-412, :448-463, :826

- **Create Role labels are not linked to their inputs**
  The labels have no `htmlFor`, and the required name is only enforced by a toast after clicking.
  P3 · a11y/form · pages/roles/RolesPage.tsx:816-822

- **Users with no role show the first role in the dropdown**
  `value={emp.role?.id || ""}` has no matching empty option, so the browser shows the first role as if it were assigned.
  P3 · form · pages/roles/RolesPage.tsx:1109, :1159

- **Tiny text in the user assignment table**
  `text-[10px]` is used for emails, selects, status chips and buttons, which hurts legibility.
  P3 · layout · pages/roles/RolesPage.tsx:1150-1182

- **data.ts still ships unused mock roles, users and audit data**
  `defaultRoles`, `roleUsers` and `auditLog` are not shown, but they sit next to the one used export (`rolesTabs`), so they could easily be wired back in by mistake.
  P3 · dead-control · pages/roles/data.ts:159-238

#### /employees and /employees/all (pages/employees/AllEmployees.tsx, components/employees/*)

- **A failed load shows the "Add your first employee" empty state**
  The initial load calls `refreshData(false)` (no toast), and the error leaves `employees=[]`. The user is told to "Get started by adding your first team member".
  P2 · feedback · pages/employees/AllEmployees.tsx:396-403, :1030-1053

- **A partial bulk-delete failure leaves stale rows**
  `Promise.all` rejects on the first failure. Some employees are already deleted, but `refreshData` never runs and the selection stays, so the list still shows deleted people.
  P2 · feedback · pages/employees/AllEmployees.tsx:640-653

- **Add/Update Employee has no submitting state, so double-click creates duplicates**
  The last-step submit button is never disabled while `onSubmit` (`/employees/create-portal-access`) is in flight.
  P2 · form · components/employees/AddEmployeeDialog.tsx:849-857

- **Salary and phone are required, which blocks edits to existing records**
  The schema requires `salary.min(1)` and a valid Canadian phone. Editing an employee with no salary or a non-Canadian phone cannot be saved until those are invented. Required fields have no markers.
  P2 · form · components/employees/AddEmployeeDialog.tsx:68, :74, :417-470

- **The add/edit employee form uses fixed two- and five-column layouts on mobile**
  The TabsList is `grid-cols-5` ("Basic Info … CRM Access"), and the field rows are `grid-cols-2` with no breakpoint. On a phone bottom sheet the tab labels clip and inputs are about 150px wide.
  P2 · layout · components/employees/AddEmployeeDialog.tsx:372, :417, :548, :602, :668, :698

- **Employee detail panel icon buttons have no names**
  Close (`text-white`), Edit, Delete and document Download use `size="icon"` with no aria-label. The panel also lacks `role="dialog"`.
  P2 · a11y · components/employees/EmployeeDetailPanel.tsx:252-258, :284-299, :526

- **Email input has the wrong type**
  `<Input {...field}>` for Email has no `type="email"`, so mobile users don't get the email keyboard.
  P3 · form · components/employees/AddEmployeeDialog.tsx:458

- **Default join date can be tomorrow**
  `new Date().toISOString().split('T')[0]` uses the UTC date, which is tomorrow during Canadian evenings.
  P3 · form · components/employees/AddEmployeeDialog.tsx:144-146

- **Avatar upload button has no name, and SVG uploads are allowed**
  It is icon-only with no aria-label. `accept` includes `image/svg+xml`.
  P3 · a11y · components/employees/AddEmployeeDialog.tsx:390-408

- **Low-contrast cyan badge**
  `text-[#23D3EE]` on `bg-[#23D3EE]/10` ("Full Time", "Annual Leave") is about 1.7:1 on light backgrounds.
  P3 · dark-mode/contrast · components/employees/utils.ts:25, :48 (rendered at EmployeeDetailPanel.tsx:311)

- **Email ellipsis on the employee card does not work**
  The `dd` has `overflow:hidden; text-overflow:ellipsis` but no `white-space:nowrap`, so long emails wrap or clip instead of truncating.
  P3 · layout · components/employees/EmployeeCard.tsx:66

- **Import is hidden on mobile**
  The Import button is `hide-sm`, and there is no other way to reach it on a phone.
  P3 · layout · pages/employees/AllEmployees.tsx:916-924

- **Attendance table actions trigger has no name**
  It is an icon-only `Button size="icon"` dropdown trigger with no aria-label.
  P3 · a11y · components/employees/AttendanceTable.tsx:240

- **Importing the employees barrel runs mock data at load time**
  `export * from './data'` runs `generateAttendanceRecords()` (the mock data) whenever a page imports `@/components/employees`.
  P3 · perf · components/employees/data.ts:494, index.ts:4

#### /employees/departments (pages/employees/Departments.tsx, AddDepartmentDialog.tsx)

- **Duplicate colour values: picking "Purple" also highlights Teal and Indigo**
  Teal, Purple and Indigo are all `hsl(var(--primary))`, and Amber and Gold are both `--warning`. Several swatches show as selected at once, the saved colour is not what was picked, and `key={color.value}` gives duplicate React keys. The swatches have no aria-label or aria-pressed (title only).
  P2 · form/a11y · components/employees/AddDepartmentDialog.tsx:54-64, :259-271

- **The department form demands fields it should not**
  Description must be at least 10 characters and Budget is required, with no required markers. A "Sales" department with no budget cannot be saved, and an existing short description blocks every edit.
  P2 · form · components/employees/AddDepartmentDialog.tsx:37, :39

- **A failed load shows "Create your first department"**
  `refreshData(false)` on load hides the error.
  P2 · feedback · pages/employees/Departments.tsx:187-190, :450-462

- **Budget display is wrong for small amounts and uses USD**
  `formatCurrency(budget/1000)+'k'` shows $400 as "$0k" and $0 as "$0k". `formatCurrency` hard-codes USD in a Canadian CRM (default country "Canada").
  P3 · feedback · components/employees/DepartmentCard.tsx:77, components/employees/utils.ts:69-76

- **List view with no results renders an empty table plus the empty card**
  When `filteredDepartments` is empty in list view, both appear.
  P3 · layout · pages/employees/Departments.tsx:439-463

- **Delete confirm has no pending state**
  A double-click sends a second delete, which then shows an error.
  P3 · feedback · pages/employees/Departments.tsx:491-498

- **Department Head only lists people with matching job titles**
  The list is limited to positions containing manager, lead or head. Other employees can never be chosen as head.
  P3 · form · components/employees/AddDepartmentDialog.tsx:120-124

#### /employees/leave-requests (pages/employees/LeaveRequests.tsx, AddLeaveRequestDialog.tsx)

- **The "supporting documents" upload area does nothing**
  The dashed "Drag and drop supporting documents here · PDF, DOC, or images up to 5MB" box has `cursor-pointer` but no input, `onClick` or drop handler.
  P2 · dead-control · components/employees/AddLeaveRequestDialog.tsx:242-250

- **Sick leave cannot be backdated**
  Start Date has `min={today}` (default tomorrow), so an employee cannot record yesterday's sick day.
  P2 · form · components/employees/AddLeaveRequestDialog.tsx:172

- **"Total Duration" label is nearly invisible**
  `className="text-border"` sets the text to the border colour.
  P2 · contrast · components/employees/AddLeaveRequestDialog.tsx:208

- **A failed load or initial load shows a blank card**
  `isLoading` shows no spinner, and a failed initial load (`refreshData(false)`) ends on "Employee leave requests will appear here".
  P2 · feedback · pages/employees/LeaveRequests.tsx:185-193, :451-487

- **Weekend-only ranges count as one business day**
  `differenceInBusinessDays(end,start)+1` returns 1 for a Saturday or a Saturday–Sunday range.
  P3 · form · components/employees/AddLeaveRequestDialog.tsx:75-80

- **Leave balances are never shown**
  The page passes `leaveBalances.filter(b => b.total > 0)`, and `total` is always 0, so all the balance logic in the dialog is dead.
  P3 · dead-control · pages/employees/LeaveRequests.tsx:550, :121-124

- **Status tabs and Status filter conflict**
  Tab "Approved" plus filter "Pending" always gives zero results. The Approved and Rejected tabs show no counts while All and Pending do.
  P3 · feedback · pages/employees/LeaveRequests.tsx:388-448

- **The table Actions column disappears during any review action**
  `showActions={isAdminUser && !isActionLoading}` removes the whole column, so the table layout jumps.
  P3 · layout · pages/employees/LeaveRequests.tsx:472

- **Submit errors cause an unhandled rejection**
  `handleSubmit` has try/finally with no catch. The page re-throws, so `form.handleSubmit` rejects with an unhandled promise. The dialog does stay open.
  P3 · form · components/employees/AddLeaveRequestDialog.tsx:85-94, LeaveRequests.tsx:350-353

#### /employees/attendance (pages/employees/Attendance.tsx)

- **Editing a record does not check that check-out is after check-in**
  `handleSaveRecord` only requires a check-in date and time. A check-out earlier than check-in is sent as-is.
  P2 · form · pages/employees/Attendance.tsx:1092-1120

- **Records filter has no "Absent" status**
  The Status filter offers Present, Late, Half Day and On Leave. Absent records (in the status config) cannot be filtered.
  P3 · form · pages/employees/Attendance.tsx:1427-1436

- **Inconsistent filter widths on mobile and tablet**
  The employee select is fixed at `w-[200px]` inside a grid that is single-column below `lg`, while the other selects fill the width. The calendar tab uses a fixed `w-[250px]`.
  P3 · layout · pages/employees/Attendance.tsx:1386, :1398, :1487

---

### D4. Analytics, Integrations, Automation, Data import, Security

Read-only code review. Root: `frontend/src`. Paths below are relative to it.

General notes
- The template CSS for these pages (`styles/planora/tpl/pages-analytics.css`, `pages-integrations.css`, `pages-workflows.css`, `pages/workspace-tpl/workspace-tpl.css`) does have breakpoints (1017/980/640px). `analytics-page.css` adds `.an-row.half` / `.an-kpis.three` and folds them at 1017px. `integrations-planora.css` has no grids. I found no missing `@media` in the page CSS files.
- **`pages/reports/data.ts`, `pages/analytics/data.ts` and `pages/integrations/data.ts` are dead code.** Nothing imports them. They are full of hard-coded mock numbers ("Alex Johnson $620,000", "$3.44M revenue", a fake expense list, fake integrations with `eventsToday`). They are not shown today, but anyone who imports them would show fake data as real. Severity P3, category dead-control. Files: reports/data.ts:80-157, analytics/data.ts, integrations/data.ts.

---

#### /reports, /reports/sales, /reports/revenue, /reports/custom (pages/reports/ReportsPage.tsx)

- **/reports/custom is not a custom report.** It renders the same page as /reports. Only the title and subtitle change: "Build a report with date, owner, and reporting-granularity filters". There is no builder, no saved report and no column choice, and Export still sends `"sales"`. P2, category dead-control. ReportsPage.tsx:103, 325-334, 190.
- **A failed refresh is silent once data has loaded.** `loadData` only calls `console.error` and sets `loadError`. The error card renders only when `!summary` (`loadError && !summary`). So when a refresh or filter change fails after the first load, the old numbers stay on screen with no notice, labelled with the new filter. P2, category feedback. ReportsPage.tsx:145-147, 410-412.
- **Custom date range is not validated.** "From" can be later than "To". There is no `min`/`max` and no check, and the request goes out on every change. A reversed range quietly returns empty or odd data. P2, category form. ReportsPage.tsx:385-405, 123-129.
- **The top-bar "Export CSV" fails for users without `reports.export`.** The page export button is hidden when `!canExport` (ReportsPage.tsx:368). The shell still shows "Export CSV" for /reports, and `route-actions.ts:96-102` sets no `primaryEvent`. So it falls back to `triggerExportUiAction()`, finds no button, and shows the toast "No export action found". P2, category dead-control. components/shell/route-actions.ts:96; App.tsx:605-613.
- **The pipeline donut centre mixes a count with a money label.** The centre heading says "Rep pipeline", the big number is the deal count (`format={num}`), and the note is a dollar value ("$Xk open value"). The legend rows are counts too. A user reads the big number as pipeline value. P3, category feedback. ReportsPage.tsx:541-548.
- **Stale data shows during a re-fetch with no indicator.** Changing the preset or rep keeps the old KPIs and charts (`loading && !summary` is false). Only the small refresh icon spins. P3, category feedback. ReportsPage.tsx:410.
- **Currency is hard-coded to `$` / en-US** (`k$`, `usd0`) in a multi-tenant app. P3, category feedback. ReportsPage.tsx:79-81.

#### /reports/expenses (App.tsx:1270-1273)

- **The redirect to `/bookkeeping?tab=reports` makes sense** (spending lives in Bookkeeping), and Bookkeeping syncs the `?tab=` value (Bookkeeping.tsx:417-428). The catch: the target is guarded by `finance` / `bookkeeping.view`, and the tab needs `bookkeeping.reports`. A user with only `reports.view` is either denied or quietly lands on the Overview tab with no explanation. P3, category feedback. App.tsx:1272; Bookkeeping.tsx:418-421.

#### /analytics and /forecast (pages/analytics/AnalyticsPage.tsx, parts.tsx, analytics-page.css)

- **The Rep and Source filter lists shrink to the selected value.** The options come from the filtered API result (`reps`, `sources`). The backend returns only the chosen rep when `salesRepId` is set (backend analytics.repository.ts:805, `...(repId ? { id: repId } : {})`). After picking a rep, the dropdown holds only "All reps" plus that rep, so you cannot switch straight to another rep. A narrow date range also hides reps with no activity. Source works the same way. P2, category form. AnalyticsPage.tsx:812-821.
- **Stage and Plan filters are hard-coded lists** (`STAGES`, `PLANS`, `ACCOUNT_STATUSES`). They do not come from the tenant's pipeline or plans. A tenant with custom stage names gets filters that match nothing. P2, category form. AnalyticsPage.tsx:32-34, 829, 836.
- **The whole page turns into "Loading sales analytics…" on every range or filter change.** The query key changes, there is no `placeholderData`, so `isLoading` is true and every card unmounts, then everything plays its entrance animation again. P3, category feedback. AnalyticsPage.tsx:121-140, 866.
- **The top-bar action on /analytics is a generic "Create".** `routeCopy` has no `/analytics` entry, so it falls to `{ action: "Create" }`. Clicking it opens the command palette with the toast "Choose what to create". On a read-only analytics page this is confusing. P3, category dead-control. components/shell/route-actions.ts:122; App.tsx:547-552.
- **The "Renewal risk" KPI on /forecast always shows "—"** with the note "Shown in the full analytics workspace". It is a permanently empty tile on the page. P3, category feedback. AnalyticsPage.tsx:410.
- **Clickable table rows cannot be reached by keyboard.** `TableCard` and `Leaderboard` put `onClick` on `<tr>` with no `tabIndex`, `role` or key handler. Deal drill-down, rep filter and source filter are mouse-only. P3, category a11y. parts.tsx:117, 202.
- **The donut legend works on hover only** (`onMouseEnter`/`onMouseLeave`). There is no focus or tap equivalent, so touch users cannot see a slice's value or share. Colours cycle after 6 slices (`SERIES_COLORS`), so stages 1 and 7 share a colour. P3, category a11y. parts.tsx:11, 301.
- **Export report gives no success feedback.** `downloadCsv` runs silently, with no toast. P3, category feedback. AnalyticsPage.tsx:247-273, 802.
- **Currency is hard-coded to USD** (`usd`, `compact` with a `$` prefix, Leaderboard `$${…}`). P3, category feedback. parts.tsx:216; AnalyticsPage.tsx:88.

#### /website-analytics (pages/WebsiteAnalytics.tsx)

- **The session and recording detail sheets have no error state.** If `getWebsiteSession` or `getWebsiteRecording` fails, the sheet shows "Loading session..." / "Loading recording..." forever. `sessionDetailQuery.isError` is never checked. P2, category feedback. WebsiteAnalytics.tsx:342-346, 2326, 2390.
- **Webhook "events" field: the placeholder contradicts the parser.** The default value is comma-separated (`session.started,behavior.detected,…`). The placeholder shows a JSON array with different event names (`["session.created", "behavior.rage_click"]`). The parser just splits on `,`, so entering what the placeholder suggests saves events like `["session.created"`. P2, category form. WebsiteAnalytics.tsx:297, 842, 2169.
- **The webhook signing secret is a plain-text input.** It has no `type="password"`, so it is visible on screen and in screen shares. There is no URL validation either: Save is enabled with an empty webhook URL and name. P2, category form. WebsiteAnalytics.tsx:2167-2172.
- **Non-webhook providers can be saved but do nothing.** For GA, GTM, Shopify and Ads the form says "OAuth is not enabled yet. Save this provider…" and still lets you create an integration that the list then shows like a real one. P2, category dead-control. WebsiteAnalytics.tsx:2161, 2171.
- **Text filters fire a request on every keystroke.** `analyticsFilters` is rebuilt from raw `filters` with no debounce. Every keystroke in Country, Browser, Path, Referrer, User ID, Tags and so on changes the query key of the active tab's queries. P2, category feedback. WebsiteAnalytics.tsx:315-334, 1276-1284.
- **The heatmap canvas breaks in dark mode.** It uses `bg-gradient-to-b from-white to-background` with `border-white/80` bands, so the top of the canvas is bright white on a dark theme. It is also a fixed `h-[520px]`, and the "page" is a blank box labelled "Page preview placeholder". P2, category dark-mode. WebsiteAnalytics.tsx:1144-1149.
- **Privacy checkboxes default to "on" when the setting is missing.** `checked={privacy[key] !== false}` treats `undefined` as enabled. A site whose saved settings omit `consentMode` or `maskTextByDefault` shows them as on when they are not stored as on. P2, category form. WebsiteAnalytics.tsx:1430.
- **The funnel builder lets you remove every step** and still enables "Save Funnel" (it only checks the name). The remove-step button is icon-only with no `aria-label`. P2, category form/a11y. WebsiteAnalytics.tsx:1909, 1938.
- **Icon-only buttons have no accessible name.** The recording favourite star (1538) and the session tag remove "X" (2298) have no `aria-label`. P3, category a11y.
- **Many inputs have no programmatic label.** In Advanced filters, every `<Label>` lacks `htmlFor` and every input lacks `id` (1269-1312). The same goes for Add Website name/domain (1357-1358), privacy retention and selector fields (1435-1455), live filters (1578-1592), and heatmap fields (1696-1712). The webhook form, Visitor ID and External user ID have placeholders only (1466-1467, 2163-2169). P3, category a11y.
- **Disable Website uses native `window.confirm`,** while every other destructive action on the page uses `confirmDialog`. It is unstyled and blocks the page. P3, category feedback. WebsiteAnalytics.tsx:1388.
- **Light-only hard-coded colours** look wrong in dark mode: tracking status `text-emerald-700` / `text-amber-700` / `text-slate-600` (1194), `text-red-700` (1367), `border-l-[rgba(15,23,42,0.06)]` and the timeline `bg-[rgba(15,23,42,0.06)]` with a `border-white` dot (2280, 2312-2315), and `hover:bg-red-50` on delete buttons (1303, 2189). P3, category dark-mode.
- **Session detail rows overflow.** "Entry:" / "Exit:" values sit in `flex justify-between` with no `truncate` / `min-w-0`, so long URLs push past the sheet on narrow widths. The recording sheet truncates them; the session sheet does not. P3, category layout. WebsiteAnalytics.tsx:2287-2288.
- **The Admin tab dumps raw JSON** (`JSON.stringify`) for ingestion health and retention preview. Recording storage is always shown in KB (`/1024`), so large sizes read like "5242880 KB". P3, category feedback. WebsiteAnalytics.tsx:2253, 2262, 2268.
- **Clickable session rows cannot be reached by keyboard** (`<tr onClick>`). P3, category a11y. WebsiteAnalytics.tsx:1495.

#### /integrations and /integrations/whatsapp (pages/integrations/IntegrationsPage.tsx, WhatsAppIntegrationPage.tsx)

- **The WhatsApp card says "Not available yet" even though connecting works elsewhere.** The card is hard-coded `status: "unavailable"` with the text "this workspace has no server-side WhatsApp connection", and the button is disabled. But the app does connect and disconnect WhatsApp through `aiRepApi`: `/settings/channels` and `WhatsAppIntegrationPage.tsx`, which has Twilio/Meta connect modals and a disconnect confirm. `/integrations/whatsapp` and `/settings/integrations/whatsapp` both redirect to this dead card. `WhatsAppIntegrationPage` is not routed anywhere (only tests import it). Users following the WhatsApp link are told it cannot be done, and the card does not link to `/settings/channels`. This also goes against the self-serve channels rule. P1, category dead-control. IntegrationsPage.tsx:83-94, 174-185; App.tsx:1183-1184.
- **The "set up" count and "Set up only" filter ignore real setup.** Website analytics and Lead capture sources can only ever be `"available"`, even with sites or sources added (status lines 194 and 212 never return `"configured"`). The header can read "0 / 5 set up" for a workspace with websites and lead sources. "Set up only" hides them, and the button still says "Set up". The denominator also counts WhatsApp, which can never be set up. P2, category feedback. IntegrationsPage.tsx:194, 212, 278, 295.
- **The footer note talks about WhatsApp billing** ("billed by your provider (Meta or Twilio)") right under a card saying WhatsApp is not available. P3, category feedback. IntegrationsPage.tsx:396-398.
- **The `?focus=` highlight never clears.** `ig-focus` stays on for the whole visit, and the "Connect App" highlight (`highlight` state) is never reset either. P3, category feedback. IntegrationsPage.tsx:226-233, 266.
- **On a status load failure, the card still shows an active "Set up" button.** When email settings fail to load, the card text says "could not be loaded", but the status is "unavailable" with a route, so `ConnectControl` renders an enabled "Set up" button. That mixes the messages. P3, category feedback. IntegrationsPage.tsx:145-154, 69-80.

#### /automation (pages/Automation.tsx)

- **"Retry" on a failed run re-runs side effects with no confirmation.** It goes straight to `retryAutomationRun`, which can resend emails or SMS. The admin Repair panel puts the same kind of action behind a "Requeue failed event?" modal that warns about side effects. P2, category feedback. Automation.tsx:227, 338-346.
- **"Cancel" on a scheduled reminder is irreversible and has no confirmation.** P2, category feedback. Automation.tsx:489, 328-336.
- **The rule toggle has no pending state.** `Toggle` is not disabled while enable/disable runs, and the action is chosen from the stale `rule.isActive`. A double-click sends two "disable" calls, or two toggles race. P2, category form. Automation.tsx:144, 317-326.
- **"Seed defaults" has no loading or disabled state** (three buttons: 371, 461, 515). It can be clicked several times while the request runs, and nothing shows progress. P2, category feedback. Automation.tsx:307-315.
- **There is no way to create, edit or delete a workflow.** The top-bar "Workflow Templates" just jumps to "Seed defaults". Rules can only be installed from defaults and switched on or off. That is a big gap for a page called Automation, but it may be intended. P3, category dead-control. Automation.tsx:279-294; route-actions.ts:94.
- **The Entity column shows raw IDs** (`lead · 3f2a…uuid`) in the runs and reminders tables. P3, category feedback. Automation.tsx:220, 482.
- **After every action, `load()` sets `loading=true`,** so all KPI tiles flash "..." after each toggle, cancel or retry. P3, category feedback. Automation.tsx:254-257, 395-426.
- **The shared `Modal` has no focus management.** It handles Escape and outside click, but focus does not move into the dialog, is not trapped, and is not restored on close (components/planora/tpl/ui.tsx:446-470). This affects the Repair review and requeue modals. P3, category a11y.

#### /data-import (pages/crm/DataImportPage.tsx, pages/Leads/LeadImportDialog.tsx)

- **Load errors are swallowed and shown as zero.** `getEmployees().catch(() => [])` and `getLeadSources().catch(() => [])` turn a failure into "0 Lead sources" / "0 Assignable reps", and the import dialog then offers no source or rep choices. There is no error state or retry, and no loading state either (it shows 0 until loaded). P2, category feedback. DataImportPage.tsx:20-31, 88-89.
- **The "Accepted format: CSV" KPI is wrong.** The dialog accepts `.csv,.json,.xlsx,.pdf` and the steps text says "CSV or spreadsheet". P3, category feedback. DataImportPage.tsx:90 vs LeadImportDialog.tsx:134.
- **Tags are created before the import and are left behind if it fails.** `resolveTagIdsByNames` posts the new tags one at a time, before `/leads/import`. If the import then fails, the tags stay. P3, category form. DataImportPage.tsx:46-56; LeadImportDialog.tsx:105-107.
- **Several labels are not linked to their controls.** "Default lead source", "Default assigned rep" and the column-mapping header `Label`s have no `htmlFor` and the Select triggers have no id. P3, category a11y. LeadImportDialog.tsx:153-155, 164-165.
- **The "Edit row" panel opens below the paginated table** inside a scrolling dialog and is not scrolled into view. Clicking "N need attention" appears to do nothing if the panel is off screen. P3, category feedback. LeadImportDialog.tsx:146, 176.

#### /security (pages/SecurityInfoPage.tsx, components/public-v2/TrustPageTemplate.tsx)

- **This is a public marketing trust page,** not an app module (it is in `PUBLIC_SITE_PATHS`). Content is static from `data/trustContent.ts`, and there are no forms or fetched data.
- **Opacity classes that are not in Tailwind 3.4's default scale are probably not generated:** `bg-white/6` and `text-section-dark-foreground/72` (Tailwind ^3.4.17). If so, the intended dimming does not apply. P3, category layout. TrustPageTemplate.tsx:101, 106, 167.
- **The copy says "roofing teams"** on the generic Security page (trustContent.ts:151). The CRM is multi-industry, so this reads as an outdated label. P3, category feedback.

---

#### Counts
- P1: 1
- P2: 20
- P3: 32

---
