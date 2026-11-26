# P3.3 — familiar personal setup and draft-bound publishing

Base `9084623e29a8ecceae636fc874044debc152b35e`, verified reviewed P3.2 commit, direct parent `8bf0697e12c79f8937144d007b46018bec648982`. Worktree `/private/tmp/plannix-timetable-p3-part3`, branch `feature/timetable-p3-part3`. All changes uncommitted; index empty. Launch date unset, release gate closed.

## Revised personal journey

Personal setup now reuses the existing Plannix components and routes, rather than a separate catalogue/row editor:

- `/settings`: the actual Settings form, timetable name, periods per day, period length, school-day start, week cycle, registration, breaks, lunch and visibility controls; Save timetable layout.
- `/settings/academic-year`: the actual academic-year/Holidays forms, school/public holiday lists and inclusive dates; Save academic year. Initial year creation remains the existing path. After a timeline is prepared its horizon remains fixed; its holiday edits save to the draft. Use saved holidays in draft explicitly copies saved Settings closures. Imports still require review/save.
- `/classes`: actual Classes form, frequencies/default rooms and RoomsCard Add/Rename/Delete controls; Save classes. These are draft-only identities/labels, with no live catalogue writes.
- `/classes/input`: actual Input classes page and ProjectCard grid, palette, class/room selection, Week A/B, Edit classes and Finish editing. Repeating placement edits automatically save to the revisioned draft. Series identity follows an existing moved placement; replacing its class creates new lineage. Class frequencies and default rooms reload faithfully.
- `/setup`: existing setup checklist reads draft-backed completion while editing this personal draft. Existing account/year navigation and scope isolation remain.
- `/settings/planner/publish`: added publication review and approved teacher wording, saved closure changes, kept plans, required decisions, stale choices and uncertain-request recovery. Its validated change-week preview reuses ProjectCard and shows dated closures and frozen per-date labels. Before validation it shows a labelled repeating-layout illustration. P3.4 still owns the default dated reader and lesson editor.

SettingsSubnav and original component CSS/control labels are reused. The publication controls use existing Settings styles. Only draft/status/preview/publishing additions are new. Draft form edits survive route changes in scoped local recovery storage; typing during an in-flight draft save is retained separately from the confirmed saved document. An irregular saved layout that the uniform-period form cannot represent is explicitly blocked rather than silently reinterpreted.

The repeating grid does not expose title/notes or push/pull actions that would discard content when converted to a schedule line. Its modal explains that planning belongs to individual dated lessons. Dated plans, resource links and bulk planning remain P3.4. School accounts receive no new authority or workflow; personal authorization is verified by the existing marked-owner database check. Legacy timetable read consumers remain unchanged pending P3.4/P3.5; personal onboarding and first-account integration remain P3.6.

## Dates and recovery

First publication now uses the academic-year start saved in Settings, including past/midweek dates; later changes use any strictly future academic-year date after the last published boundary. Coverage and go-live are separate. A dated change-week preview preserves old Monday/Tuesday and uses the new schedule from Wednesday, with shared A/B phase and explicit duplicate-lineage blocking. See [implemented date rules](p3-date-rules.md). Prepared year horizons stay fixed; no general historical correction or cycle reset is enabled.

Keep as cancelled retains the original lesson's notes/resource links and cancels teaching occupancy; replacements start blank. A missing decision disables publishing. Refresh preserves only unchanged occurrence/token choices; changed lessons require review again, and replacements inherit no choice. Editing any lesson plan in another tab requires a fresh preview, including unrelated lessons elsewhere in that timeline.

Local recovery is scoped by account/organisation/year and retained across navigation/reload, including multiple draft copies and original pending requests. It is session storage, not cross-device durable storage; closing the browser may remove it. Explicit Save persists the revisioned document. Storage failure blocks mutations. Unknown saves/publication retain original request/preview/hash; status readback never replays a write. A failed preview instead offers Try preview again with inputs retained. No two-second client deadline, automatic mutation retry or false success.

## Backend, RLS and grants

The tested draft/publication/reconciliation/receipt machinery is retained. `20261125140000_add_schedule_workspace_reads.sql` adds authenticated-only `public.plannix_schedule_workspace(uuid)` with confirmed personal-owner authorization, SECURITY DEFINER and empty search path; it returns only the selected scope's saved calendar/drafts, revisions and selection/release state. More than 50 timelines fails explicitly. Two owner-only private invoker helpers compute opaque per-lesson tokens and planning fingerprints. Existing `private.plannix_p32_review` and `public.plannix_commit_schedule` add these tokens and precise stale-planning feedback, preserving their signatures/security/ACLs.

New `20261125141000_add_draft_editor_preferences.sql` permits optional bounded `editor` metadata inside the already immutable, hashed/revisioned draft document: timetable name/layout controls and declared-class frequency/default-room preferences. It adds one owner-only private validator and updates `private.plannix_p3_validate` without changing its signature, owner, security settings or grants. It checks metadata types/limits and references to classes/rooms declared in that scoped draft. Concrete draft periods/lines/closures remain the publication source; preferences do not grant catalogue access or change live names. Unsupported form/period mismatches block in the adapter. No new table or column is added by either migration.

Disposable comparison: **zero policies added/changed/removed**, existing table/old-column grants, ownership and RLS unchanged for **123 tables across 31 roles**, including TRUNCATE/MAINTAIN. Before the date-rule migration, exactly three distinct existing bodies changed. The date-rule migration changes seven existing bodies, overlapping one of those three, for a final total of nine distinct existing bodies relative to the P3.2 commit. The workspace RPC is the sole new public routine and authenticated EXECUTE grant. Private helpers remain owner-only. Earlier committed migration bytes remain unchanged. Production permission preflight remains P4, including this metadata validator.


### Migration and existing-function inventory against the P3.2 base

The comparison base is `9084623e29a8ecceae636fc874044debc152b35e`. All three P3.3 migrations are additive files; the catalog evidence compares installed definitions against that exact committed base.

| Migration | Existing bodies changed by that migration |
|---|---|
| `supabase/migrations/20261125140000_add_schedule_workspace_reads.sql` | `private.plannix_p32_review`, `public.plannix_commit_schedule` |
| `supabase/migrations/20261125141000_add_draft_editor_preferences.sql` | `private.plannix_p3_validate` |
| `supabase/migrations/20261125150000_add_timetable_date_boundaries.sql` | `private.plannix_schedule_guard`, `private.plannix_schedule_week_code`, `private.plannix_p32_slots`, `private.plannix_p32_review`, `private.plannix_p1_allocate`, `private.plannix_p3_raw_preview`, `private.plannix_p3_raw_commit` |

The final **nine distinct existing signatures** are:

1. `public.plannix_commit_schedule(uuid,uuid,uuid,text)`
2. `private.plannix_p1_allocate(uuid,bigint,date,integer,date,jsonb,jsonb,jsonb)`
3. `private.plannix_p3_raw_commit(uuid,uuid,uuid,text)`
4. `private.plannix_p3_raw_preview(uuid,uuid,uuid,text,bigint,bigint,jsonb)`
5. `private.plannix_p3_validate(uuid,jsonb)`
6. `private.plannix_p32_review(uuid,jsonb,jsonb)`
7. `private.plannix_p32_slots(uuid,jsonb)`
8. `private.plannix_schedule_guard()`
9. `private.plannix_schedule_week_code(uuid,date)`

The earlier **three** referred to the first two migrations: two workspace/staleness changes plus one editor validator change. The last migration modifies seven existing bodies, including `private.plannix_p32_review` again. Therefore **3 + 7 − 1 = 9**, rather than ten. Newly added helpers and the new workspace RPC are excluded from this existing-function count. Signatures, owners, SECURITY settings, search paths and execution ACLs are verified separately from body changes by the disposable catalog comparison.

## Verification

Historical pre-date-rule gate: `/private/tmp/plannix-p33-familiar-reviewed/`; historical evidence (the current summary supersedes it). **607 SQL assertions**, including 22 workspace/editor contracts; **38 desktop/mobile rendered checks in the full run, expanded to 40 in the fresh preview run**; both loopback SQL HTTP auth modes and all retained publication/draft/lesson races pass. Account erasure and disposable cleanup pass. Additional focused checks: **23 client/model/adapter tests**, **27 setup/class/layout regressions**, **108 auth/API/session/account-erasure regressions**, **20 calendar regressions**, existing rendered Settings-name and setup-checklist tests, production build and server-auth bundle checks pass. Whitespace/secret checks are recorded at handoff.

The browser checks exercise actual familiar components, frequency/layout metadata reload, draft-only room saves, automatic grid placement, Holidays, stale tabs/account/year switches, changed planning, valid/changed decisions, greater-than-two-second progress, failed preview, lost publication reply with one mutation and scheduled/effective rendering. The final focused browser rerun reaches the real false database gate for failed activation; the workspace readiness override is display-only and does not enable it. Synthetic scheduled/effective displays never arm a selector. Actual PostgREST/signup and full fresh-account rehearsal remain P4; actual teacher acceptance remains pending. Early browser runs exposed missing year navigation and a restored-scope loading state; both were fixed before final passing checks. Failed runs are not passing evidence.

## Local Mac review and remaining gates

Use the refreshed loopback URL recorded below. Synthetic accounts, notes and example.test resource links only; no hosted environment or tunnel. Before explaining choices ask **“What do you think will happen to your Tuesday Year 9 notes?”** Compare Cancel and keep plan only if Keep as cancelled is unclear. Record unprompted interpretation, return-to-draft, stale-preview refresh and original-request status recovery. [Help walkthrough](p3-part3-help-walkthrough.md) lists preserved instructions and the limited new wording. [Administrator design note](p3-part3-administrator-workspace-design.md) preserves the separate workspace as a future possibility; no school workflow is implemented.

No teacher session has occurred. Prototype audit remains unknown/incomplete after the denied 403 lookup. P3.4 dated rooms/editor/source handover, P3.5 Monitor/print/summary worker scopes and P3.6 personal-only setup/provisioning remain launch prerequisites. The approved date rules are included below; optional cutover cancellation/rescheduling remains separately scoped. No production connection/change, hosted preview, real activation, staging, commit or push.

Current Mac preview: **[http://127.0.0.1:53654/settings](http://127.0.0.1:53654/settings)**. The two earlier screen-share URLs are retired. Stop with `python3 /private/tmp/stop-plannix-p33-familiar-preview.py` (checks process identity before signalling; runner removes only its own fixtures). Restart with `python3 scripts/test-timetable-p3-part3-db.py --browser-only --serve-preview --output /private/tmp/plannix-p33-next-review` from this worktree. Browser-only is not the full SQL gate.

## Local Settings routing correction

Reproduced Events and Notifications tab clicks showing timetable Settings in the local preview. Direct URL loads/refreshes returned HTTP 404. `App.jsx` already routes these to their own pages; no production router change was needed. The preview's generic fallback selected the layout for unrecognised client paths, while its local HTTP allowlist omitted both URLs.

The preview now explicitly mounts the existing Events/Notifications components, provides synthetic read-only page services, and serves their URLs on direct load. Each page and timetable Settings has the correct selected tab. Unknown client paths show a local not-available page; unknown direct paths stay 404. Notification permission/registration/subscription/delivery and preference writes remain disabled in the preview. This is a routing demonstration, not a new Events/Notifications backend integration.

Before-fix evidence: `/private/tmp/plannix-p33-settings-routes-before/`; focused passing checks: `/private/tmp/plannix-p33-settings-routes-final/` (14 checks covering tabs, direct URLs, refreshes, selected tabs and disabled notifications). The disposable runner now includes these checks alongside the existing 40 rendered P3.3 checks. No SQL, migration, policy, grant or app-router changes were required for this fix. The earlier full SQL gate remains unchanged.

The current preview above retains this routing correction. Events `/settings/events`, Notifications `/settings/notifications` and Timetable settings `/settings` each have their own page/tab, including direct load and refresh. Real notification delivery stays disabled.

## Approved timetable date rules — supersedes the earlier pending-date notices

The requested first-start and midweek rules are implemented for review: [date rules and validation](p3-date-rules.md). First empty publication uses the saved academic-year start, including past/midweek dates, with blank planning and the saved calendar. Later changes use a strictly future academic-year date after the last boundary. Wednesday preserves old Monday/Tuesday and continuing planning/links; A/B does not restart. Ambiguous same-week lineage crossings block with date/draft recovery. The actual dated preview reuses ProjectCard and is read-only. Go-live is a separate UK date; the release gate remains closed.

The initial 53-migration date-rule gate used 59 date-contract assertions and 435 compatible SQL assertions; the completed follow-up below restores the other applicable regressions and adds isolation checks. Prior 607-count evidence is historical, not a claim that old date expectations passed unchanged. Both HTTP auth modes and the expanded rendered first-setup/split-date/routing journeys are exercised. Earlier prototype audit, teacher acceptance, P3.4–P3.6 and P4 gates remain open. No production access or activation.

### Historical date-rule verification and how to try it

Final evidence: `/private/tmp/plannix-p33-dates-reviewed-final/`; [current machine summary](p3-part3-validation.json). **494 SQL assertions, 52 rendered desktop/mobile checks, 14 Settings routing checks, three real-SQL HTTP results across both auth modes, and 72 client/calendar/setup/class/layout tests passed.** Production build and both auth-mode bundle audits passed. Date controls were changed only after the backend date fixtures passed. Held transactions cover content staleness, concurrent duplicate receipts, competing publications and the London date crossing a lock wait. That date-rule serving fixture has since stopped, with account erasure and cleanup verified. The independent clean preview URL above is the only serving instance; its cleanup remains deferred until stopped.

Use Teacher A's existing year to preview Wednesday changes. Monday/Tuesday retain the old bundle; Wednesday onwards uses the reviewed bundle. Teacher B provides the A/B example. Teacher A also has separate empty years starting on a future Wednesday and a past Wednesday: select one, create an empty draft, then use Timetable settings, Classes and Input classes in the familiar order. Save a placement and preview/publish: coverage starts on that saved year start, while Planner goes live has its own date. Real activation remains denied. The fixed horizon and saved INSET dates are shown in Holidays.

To see split blocking, move an existing repeating placement across the proposed midweek boundary so the same series would appear twice that week. Revise the placement or choose a later whole-week boundary. Unsaved work and provisional decisions survive failed previews; uncertain publication uses its original status receipt. Teacher acceptance is pending. All work remains uncommitted for review, with the release gate closed and launch date unset.

## Input classes apply action — current review

For personal planners the repeating timetable action now belongs to Input classes, below the familiar grid. Settings no longer has the publishing action. **Apply timetable changes** opens **When should these changes start?** First setup instead uses **Finish timetable setup** and shows the saved academic-year start. Later changes accept the already-tested future UK date rule, including midweek.

The dialog reviews the whole draft from the chosen date inclusive, including pending Settings, class, room and holiday edits. Preview changes saves local draft edits first, then loads the authoritative comparison. Period comparisons include frozen times, type, enabled and visibility flags; repeating comparisons identify class, phase, day, period and room. Existing saved closures, dated grid, kept plans, required cancelled-retention choices and clash/staleness feedback are reused. The final apply action remains disabled until a publishable preview and all required decisions are confirmed. Go-live remains separate and gated.

Back to draft, Back to Input classes and Escape retain work and choices; Escape restores focus to the action. Closing after an uncertain apply leaves Check publishing status on Input classes, bound to the original request. A status check confirms the original publication without replay. Help Assistant retains the existing setup order and controls and adds these apply steps only. The old direct publishing route remains available for recovery; the personal entry point is Input classes. School workflows and lesson-editor work remain outside this change.

Evidence: `/private/tmp/plannix-p33-apply-final2/`. **61 rendered desktop/mobile assertions, 14 routing checks, 37 focused client/model/setup tests and three real-SQL HTTP results across both auth modes passed**, along with held date/concurrency races, permission comparison, build and production auth-bundle checks. Mobile screenshots were inspected. Earlier runs exposed an obsolete navigation expectation and Escape handling; these were corrected before the passing run, and failures are retained separately. This browser-only rerun does not claim a new SQL assertion gate: the prior 494-assertion date-rule evidence remains the backend gate. Backend, migration and shared model/API utility bytes match that reviewed snapshot; no database/RLS/grant changes were needed in this refinement.

Earlier apply-flow preview (retired): **http://127.0.0.1:53297/classes/input** (HTTP 200 verified, as are Settings, Events and Notifications). That independent synthetic fixture has stopped; its account erasure and cleanup passed. The superseded date-rule preview has been stopped. Notifications remain disabled. No teacher session has occurred, no hosted preview or production access, no activation/staging/commit/push. Gate closed and launch date unset.

## Settings cleanup before final review — 26 November 2026

Removed the repeated top-of-page draft notice and generic status block. Save feedback is visible next to the Settings, Classes and Academic year save controls; Input classes retains its local status and original-receipt recovery. Actual pending-request/storage problems still show recovery below the editor. Timing stays in the apply dialog and Help Assistant.

New empty drafts already copy saved Settings holidays. For existing drafts, the reuse control now appears only inside Academic year → Holidays when saved rows are missing. It adds missing IDs and skips equivalent holiday duplicates, preserving existing/unsaved draft names, dates and closure types. Explicitly deleted saved rows can be restored through the control, with a warning; normal holiday editing/save continues independently. The control disappears when no saved holidays remain to add.

The loopback preview hides the facilitator panel and synthetic account switch by default. `?localTest=1` enables local controls for the tab session; `?localTest=0` or Hide local test controls disables them. Both production auth-mode bundle audits now explicitly reject facilitator/test markers. No production entry imports the local preview. No new database migration, RLS or grant change is made in this cleanup. Current evidence/URL and final checks are recorded below after validation. No teacher session, production action, activation, staging or commit.

Historical Settings-cleanup check evidence: `/private/tmp/plannix-p33-clean-final2/`. The [final evidence handoff](#p33-final-evidence) is the authoritative test run for the final runner and fixtures; its disposable resources were cleaned up and verified. The separate local teacher preview associated with the cleanup screenshots remains running and cleans only its own resources when stopped. The earlier cleanup checks passed: **71 desktop/mobile rendered checks, 14 routing checks, 47 focused client/calendar/setup/model tests and three SQL-backed HTTP results across both auth modes passed**. Held concurrency/date races and unchanged-permissions comparison pass. Production builds in bearer and server modes explicitly contain no facilitator panel, fixture-control endpoints, synthetic account/model hooks or local-test option markers. Settings/Holidays screenshots inspected. Earlier failures were test assumptions (saved holidays were already present) and a reload-observation race, both corrected before this final run; no failed run is reported as passing. That cleanup run was browser-only and is not the final SQL gate; the authoritative handoff below records the complete 684-assertion run.

Clean local preview: **[http://127.0.0.1:53654/settings](http://127.0.0.1:53654/settings)**. Academic year/Holidays, Input classes, Events and Notifications direct URLs all return HTTP 200. Optional local test controls: `http://127.0.0.1:53654/settings?localTest=1`; disable with `?localTest=0` or Hide local test controls. Notifications stay disabled. The intentionally running fixture cleans only its own resources when stopped using `python3 /private/tmp/stop-plannix-p33-familiar-preview.py`. Superseded previews are retired. Uncommitted, index empty, exact original P3.3 base/branch; release gate closed, launch date unset. No production or live activation.

## Final P3.3 review — 26 November 2026

**Automated regression follow-up is complete; the former 172-assertion coverage gap is closed. Local teacher acceptance remains pending separately.** The final-runner/fixture rerun also passed on the exact frozen execution inputs; see the final evidence handoff below. Migration-hash and nine-function comparison verification are complete. Exact branch/base remain `feature/timetable-p3-part3` / `9084623e29a8ecceae636fc874044debc152b35e`, with no staged changes. Reviewed current source against the saved draft/date/reconciliation/apply contracts and the latest Settings cleanup. No confirmed runtime defect was found in these requested paths. No runtime code, migration or grant was changed during this final review.

Prior selected-suite evidence: `/private/tmp/plannix-p33-final-review-20261126/`. That runner passed **494 SQL assertions, 71 rendered desktop/mobile checks, 14 routing checks and three real-SQL HTTP results across both auth modes**. All 72 client/calendar/setup/class/layout tests and both production auth-mode bundle audits passed. Account erasure and unique disposable-resource cleanup verified. These remain synthetic identity/session/SQL transport tests with actual middleware and SQL/RLS; actual PostgREST/signup are not claimed. The independent clean review preview remains running at `http://127.0.0.1:53654/settings`; real notifications stay disabled.

### Verified behaviour

- First publication is bound to the saved year start and calendar-Monday Week A anchor, including past/midweek starts. Only an empty, unselected first timeline gets the past INSERT exception; later historical UPDATE protections remain. Lessons start blank, saved INSET/full/partial closures are respected, and first coverage does not arm activation. Go-live has an independent covered, in-year, non-past date; the false gate rejects actual activation.
- A future Wednesday version retains earlier Monday/Tuesday baseline row digests, frozen labels, continuing occurrence IDs, plan rows and URL association IDs/values. Shared per-date calendars preserve A/B phase, full closed weeks pause, partial weeks advance once, and ordinary versions cannot reset the anchor/cadence. Compatible moves and their frozen destinations are preserved. Cross-version overlaps and duplicate same-week series crossings block publication before anything is applied; a move is not rejected merely because it crosses a version boundary. SQL rejects a blocked candidate even if its hash is supplied directly. Stale resource decisions and injected seal failure preserve full row digests, including occupancy/counters/previews/receipts.
- Input classes owns the first/later apply actions and exact dialog title. It shows the pending whole draft (Settings/class/room/holiday edits), saves pending edits before preview, displays the authoritative comparison and dated grid, and requires existing retention decisions before enabling apply. Back/Escape preserve work; valid choices survive refresh and changed choices require review. Progress continues beyond two seconds. Lost apply replies survive closing; the original request status confirms one publication without replay or a new ID.
- Help Assistant labels/steps match Settings → Save timetable layout, Classes → Save classes, Input classes → Edit classes / Finish editing → Finish timetable setup or Apply timetable changes → Preview changes. It explains whole-draft timing and saved academic-year start without adding lesson-editor instructions. The human unprompted Tuesday Year 9 notes test remains unrun.
- Latest cleanup is re-exercised: no repeated Settings draft notice; save feedback stays with the relevant editor; holiday reuse appears only in Academic year/Holidays when missing, preserves unsaved draft edits and survives reload, and disappears once all saved entries are present. Facilitator/account controls are absent by default, explicitly available with `?localTest=1`, and their markers/endpoints/hooks are absent from both production bundles. Events/Notifications/Settings tab and direct-refresh routing remains correct.

### SQL counts reconciled — do not add successive runs

| Gate | SQL assertions | Composition/status |
|---|---:|---|
| Original P3.3 | 602 | 435 retained + 85 P3.1 + 65 P3.2 + 17 workspace. Historical pre-date evidence. |
| Familiar editor preferences | 607 | Adds five editor checks to the workspace file (22 total). Historical pre-date evidence. |
| Initial date-rule gate and prior review | 494 | 607 − (85 + 65 + 22) + 59 replacement date assertions = 435 + 59. Passing selected suites. |
| Browser-only apply/Settings reruns | 0 SQL | Re-ran races/HTTP/rendered checks/catalogue and cleanup; not extra SQL assertions. |
| Completed regression follow-up | **684** | 494 + 172 accounted/restored target assertions + 18 new authenticated-role isolation checks. |

**Historical medium finding, now resolved by the follow-up below:** all 172 assertions from `tests/timetable-p3-part1/contracts.sql`, `tests/timetable-p3-part2/contracts.sql` and `tests/timetable-p3-part3/contracts.sql` were omitted by the prior runner. They include authorization/isolation, immutable revisions, raw/old-preview bypass rejection, hash/expiry/type validation, exceptional/moved/archived-room reconciliation, blank-plan and workspace/editor validation cases, not merely obsolete Monday expectations. The 59 date assertions and structural permission comparison overlap some guarantees but are not a one-for-one replacement. That passing 494 count alone did not establish all prior P3 regressions passing; the completed follow-up now re-executes their applicable cases. An exact assertion inventory is in `retired-contract-inventory.json` beside this review evidence. **This P3.3 obligation is now satisfied by the 172-entry map, standard-runner checks and fresh full run below; it was not deferred to P4.**

The permissions comparison still passes: zero policies added/changed/removed, unchanged old table/column ACLs/ownership/RLS across 123 tables and 31 roles, and preserved existing routine security/ACLs. Three additive P3.3 migrations, one new narrow workspace public RPC and the previously documented nine modified bodies remain the full implementation change; this final review adds no schema/security changes.

### Documentation corrections and later gates

Corrected stale release-plan instructions that required an initial future Monday or made go-live equal coverage, and clarified which Settings adapters are delivered. The approved saved-start/separate-go-live/any-future-change rule takes precedence. The test README records the completed restoration and its one obsolete-rule replacement; workspace/editor cases are again part of the standard passing gate.

The P3.3 automated coverage follow-up is complete; P3.3 still owns one-or-two-teacher local acceptance (including unprompted notes question, cancelled retention, Back to draft, stale-choice refresh and uncertain status). P3.4 owns default dated timetable/lesson editor and draft-created dated room eligibility; P3.5 owns Monitor/print/summary per-date consumers and exact worker access/cross-org denial. P3.6 owns personal-only first-account onboarding/provisioning and the unresolved prototype audit (403/unknown, no new hosted query here). P4 owns real fresh signup/email/PostgREST rehearsal, production read-only grant preflight after approved migration, encrypted backup/restore/rollback and final release acceptance. Cutover cancellation/rescheduling, retention maintenance and cleanup remain separately scoped.

No commit/staging/push, production connection or live activation. Gate closed, launch unset, notifications disabled. The original coverage finding is closed by the automated follow-up below. Teacher acceptance remains pending; no commit or launch is performed by this review.

### Documentation checks completed in the regression follow-up

The three-migration/nine-function inventory and all migration hashes have been verified against the exact-base catalog report. The completed 172-case coverage follow-up retains the 3 + 7 − 1 explanation and executable checks distinguishing compatible moves (preserved) from cross-version overlaps and duplicate same-week series crossings (publication blocked). No migration-hash or coverage-accounting item remains open.

The test boundary is explicit: automated checks used **synthetic sessions/identities and SQL HTTP transport with real shipped middleware and real disposable SQL/RLS/functions**. **Actual PostgREST and signup/email remain P4 checks.** The local human check must still ask, before any explanation, **“What do you think will happen to your Tuesday Year 9 notes?”** That unprompted teacher check is **pending**, not satisfied by browser automation.

The evidence handoff verifies that `/private/tmp/plannix-timetable-p3-part3/docs/timetable-history/p3-part3.md` exists and locates its `Final P3.3 review` heading after the last report edit; historical line numbers are not reused. These documentation checks are complete alongside the 172-case map (171 restored and one named obsolete-rule replacement). They do not close the pending teacher acceptance or P4 gates. No runtime, migration, policy or grant change was required. Keep the work uncommitted, the release gate closed and notifications disabled.

## Initial completed P3.3 automated regression follow-up — 26 November 2026

This section records the initial passing restoration run. The [final evidence handoff](#p33-final-evidence) is authoritative for the final runner and SQL fixtures. Both test runs cleaned their own disposable resources; the independent local teacher preview will clean up when stopped. The automated coverage finding is closed. Runtime/backend/UI code and the three migration files are unchanged in this follow-up. Test fixtures, runner accounting and documentation changed; no schema, policy, grant or activation change was made.

### Every original assertion accounted for

The reviewed `retired-contract-inventory.json` is now preserved in `tests/timetable-p3-part3/`. The adjacent `restored-contract-map.json` accounts for all 172 entries by original file/line/description/SHA-256 and exact executable target file/line/description/SHA-256. `scripts/p33_regression_coverage.py` checks complete/unique accounting and assertion bytes before database setup. The standard runner asserts that all mapped target suites are scheduled and checks their expected TAP counts/plans. It reports failure for any failed suite; no assertion is skipped or silently truncated.

| Original suite | Current target | Original cases accounted | Result |
|---|---|---:|---|
| P3.1 `contracts.sql` | `tests/timetable-p3-part3/restored-drafts.sql` | 85 | 84 restored; one obsolete rule replaced below; 85 target assertions pass. |
| P3.2 `contracts.sql` | `tests/timetable-p3-part3/restored-reconciliation.sql` | 65 | All restored and passing. |
| P3.3 workspace/editor `contracts.sql` | `tests/timetable-p3-part3/restored-workspace.sql` | 22 | All restored and passing. |

**Only obsolete-rule replacement:** original `tests/timetable-p3-part1/contracts.sql:45`, “dates before initial effective boundary stay empty with no legacy fallback”, maps to `tests/timetable-p3-part3/restored-drafts.sql:48`, **“before the saved year start is outside the horizon, never a legacy fallback”**. It requires `22023/P1_OUTSIDE_ALLOCATED_HORIZON`. First publication now equals saved year start, so an in-year pre-effective empty timetable is no longer a possible first-publication state. The map includes the full exact replacement SQL. Accounting is **171 restored + 1 explicitly replaced = 172; zero unexplained exclusions**.

Original committed P3.1/P3.2 fixture bytes and the reviewed original workspace fixture remain unchanged. Restored copies align their saved year/Week A start with the first publication; the legacy-preservation probe uses an in-year week. A protected-today case freezes its offset origin and advances only the disposable clock to an in-year Wednesday. Existing stale-plan checks expect P3.3's specific PLANS_CHANGED feedback. Assertions for immutable revisions, denied callers, direct-RPC bypass, receipts, plans/resources and rollback retain their guarantees. Intermediate failures exposed these fixture assumptions (including an out-of-year prototype anchor); failed runs are not counted as passing evidence.

### Commands and complete passing results

Run from `/private/tmp/plannix-timetable-p3-part3`:

```sh
python3 scripts/test-timetable-p3-part3-db.py --output /private/tmp/plannix-p33-regressions-final-20261126
node --test src/utils/plannerDates.test.js src/utils/plannerWorkspace.test.js src/utils/personalDraftAdapters.test.js src/utils/plannerApi.test.js src/utils/academicYear.test.js src/utils/academicYearApi.test.js src/utils/setupProgress.test.js src/utils/setupGuidance.test.js src/utils/classPersistence.test.js src/utils/timetableLayoutPersistence.test.js
node scripts/test-server-auth-bundle.js
```

The full runner passed **684 SQL assertions**: foundation 71, lesson editing 68, restored drafts 85, restored reconciliation 65, restored workspace/editor 22, dates 59, additional isolation 18, A/B cycle 9, resources/metadata 31, legacy rooms 172 and legacy sessions 84. This is **494 + 172 + 18**, not a sum of repeated historical runs. It also passed held transactions, three SQL-backed HTTP results across bearer/server authentication, **71 rendered desktop/mobile checks** and **14 Settings routing checks**. All **72 client regressions**, both production auth-mode bundle audits, account erasure and unique disposable-resource cleanup passed. That passing run preceded the last runner/comment refinements. The exact-final-input rerun and its before/after hashes are recorded in the evidence handoff below; earlier results are not substituted for that verification.

Evidence: `/private/tmp/plannix-p33-regressions-final-20261126/`, including `results.json`, per-suite TAP logs, `restored-contract-accounting.json`, `exact-base-comparison.json`, base/final permission catalogs, client/build audit logs and browser screenshots. The prior final-review and intermediate failing evidence remains separate. Development commands `python3 scripts/test-timetable-p3-part3-db.py --output /private/tmp/plannix-p33-regressions-first` and `--output /private/tmp/plannix-p33-regressions-second` exited nonzero on fixture assumptions (respectively pre-year read state, then two prototype-anchor checks). Both removed their own disposable resources. Neither run contributes to the passing count. The final command above supersedes them.

Coverage now directly includes account/year isolation; authenticated Staff/Read Only/Student/other-owner/unconfirmed denials for workspace/save/preview plus valid scoped reads; immutable draft/preview binding, strict types, labels/digest/expiry and raw/old-preview rejection; intervening edits and original receipts; blank Unicode plan rows; continuing/replacement IDs, plans and URL associations; archived-room and compatible-move retention; cross-version overlaps, duplicate same-week series blocking, historical protection and rollback; workspace no-write reads and editor frequency/default-room/type validation. No known omitted applicable assertion remains in this 172-case inventory. This does not certify unimplemented later-stage journeys.

### Exact-base migration and function comparison

Compared against **`9084623e29a8ecceae636fc874044debc152b35e`**. All **50 committed migration files byte-match that commit**. All three P3.3 SHA-256 values match the pinned review manifest and the files replayed into the disposable database:

| Migration | Verified SHA-256 |
|---|---|
| `20261125140000_add_schedule_workspace_reads.sql` | `7ce6171bd4d3af089e3d366ef059ac92f9dbc4bd26073beee95b228276927681` |
| `20261125141000_add_draft_editor_preferences.sql` | `4abc753613c766f37a6495e744b7e9a4e7974047d02ed91bdf2654155d4eca7b` |
| `20261125150000_add_timetable_date_boundaries.sql` | `8cc0ab7057a6b9c14b5c34b97e0eb8ba78aec4b248f8d78bb5a596113160cc84` |

`exact-base-comparison.json` records **comparisonResult=verified** and the same **nine distinct existing signatures** listed in the inventory above. Existing signatures, owners, SECURITY modes, search paths and execution ACLs match. The count remains **3 + 7 − 1 = 9**, because `private.plannix_p32_review` is changed in both the workspace and date migrations. Full base/final definitions and grants are in `base-permissions.json` and `final-permissions.json`; no migration/hash/signature verification item is open. Existing table/column permissions, owners and RLS match for 123 tables across 31 roles; zero policies added/changed/removed. This is disposable comparison evidence, not production certification.

### Separate acceptance and later-stage boundaries

Automated checks used **synthetic sessions/identities and SQL HTTP transport with real shipped middleware and real disposable SQL/RLS/functions**. Actual PostgREST/schema cache and real signup/email remain P4 checks.

**Local teacher acceptance remains pending:** no one-or-two-teacher session has occurred. Before explaining the screen, ask **“What do you think will happen to your Tuesday Year 9 notes?”** Record understanding of cancelled retention, return to draft, stale-choice refresh and original-request status recovery. Automation does not satisfy this human check. It remains local-only unless a hosted preview is separately approved.

P3.4 default dated editor/rooms/source handover, P3.5 Monitor/print/summary and worker isolation, P3.6 personal-only onboarding/prototype audit (still unknown after 403), and P4 full fresh-account/production permission/backup rehearsal remain open as previously scoped. Compatible moves are preserved; cross-version overlaps and duplicate same-week series crossings block publication. Cutover management remains separate.

Worktree remains uncommitted and unstaged, exact requested branch/base, gate closed, launch unset, notifications disabled. No production connection/change, real activation or push. The existing clean local preview is not modified by the regression run.

<a id="p33-final-evidence"></a>

## Final P3.3 evidence handoff — 26 November 2026

**Complete:** the migration-hash/nine-function comparison and all 172 inventory dispositions are verified. **The exact final runner and SQL fixture revision passed the standard disposable suite**, including the ancestry guard and final fixture comments. No post-run source refinement is substituted for that proof.

Command, run from `/private/tmp/plannix-timetable-p3-part3`:

```sh
python3 scripts/test-timetable-p3-part3-db.py --output /private/tmp/plannix-p33-handoff-final-20261126
```

Exit status **0**. This single run passed **684 SQL assertions, 71 desktop/mobile rendered checks, 14 routing checks**, held transactions and three SQL-backed HTTP results across both authentication modes. Account erasure and unique disposable-resource cleanup passed. The same final inputs also passed **72 client regressions** and both production authentication-mode bundle audits. Counts from previous runs are not added.

Before/after manifests cover **597 execution inputs**: runner/helpers, all relevant SQL fixtures/migrations, application and build sources/configuration. Documentation is explicitly excluded so this handoff can be completed after execution. Both manifests have SHA-256 **`dc19c9349d3f5fc328531e9b76569287cc2830d583e211850b9840218a6c7579`**. No captured input changed. The base remains `9084623e29a8ecceae636fc874044debc152b35e`; this digest identifies the tested uncommitted inputs, not a new Git commit. `exact-revision-verification.json` records `exactFinalRevisionPassed=true`, the command/exit status, matching hashes and totals.

Current evidence: **`/private/tmp/plannix-p33-handoff-final-20261126/`**. Use `results.json`, `inputs-before.json`, `inputs-after.json`, `exact-revision-verification.json`, `restored-contract-accounting.json`, `exact-base-comparison.json`, base/final catalog files, TAP/race/HTTP/browser logs and client/build audit logs. The fresh catalog comparison again byte-matches 50 committed migrations to the exact base, matches all three SHA-256 values in the table above and verifies all nine distinct existing-function signatures/security/ACLs. No hash or coverage-verification item is open.

`failure-history.json` keeps both earlier failures separate:

| Evidence | Outcome | Passing totals |
|---|---|---|
| `/private/tmp/plannix-p33-regressions-first/` | Failed fixture assumption: pre-year read expected an obsolete empty state. Own disposable cleanup verified. | Excluded |
| `/private/tmp/plannix-p33-regressions-second/` | Failed fixture assumptions: two prototype anchors fell outside the revised year. Own disposable cleanup verified. | Excluded |
| `/private/tmp/plannix-p33-handoff-final-20261126/` | Exact final input revision passed; own disposable cleanup verified. | 684 SQL, 71 rendered, 14 routing |

The earlier passing restoration run remains historical evidence. It does not replace this final-input rerun. No failure is relabelled as passing and no historical totals are summed.

**Local teacher acceptance is pending**, including the unprompted “What do you think will happen to your Tuesday Year 9 notes?” question. Automated sessions/identities and SQL HTTP transport are synthetic; shipped middleware and disposable SQL/RLS/functions are real. **Actual signup/email and PostgREST/schema-cache checks remain P4.** Other P3.4–P3.6 and P4 release gates remain as scoped above.

Changes remain unstaged/uncommitted, gate closed, launch unset and notifications disabled. No production change, live activation or push. The test run’s disposable database/container, volumes and network were cleaned up and verified. The independent local teacher preview at `http://127.0.0.1:53654/settings` is separate and will clean only its own disposable resources when stopped with `python3 /private/tmp/stop-plannix-p33-familiar-preview.py`. Local teacher acceptance remains pending; signup/email and PostgREST remain P4.

## Local teacher walkthrough prepared — outcome pending

The preview and synthetic account/year/date/notes were checked read-only. Exact facilitator clicks and a blank, anonymised observation sheet are in [teacher walkthrough and observation sheet](p3-part3-teacher-walkthrough.md). Teacher A uses the 9 December change and Tuesday 15 December Year 9 notes; Teacher B is an independent A/B example. No controls were invoked, no publication was performed and no teacher outcome is recorded. Await operator observations before recording acceptance. This documentation-only preparation does not change the completed automated test evidence, release gate or notification state; real signup/PostgREST remain P4.

## Local commit preparation — teacher walkthrough deferred

At the operator's request, local teacher acceptance is **deferred and pending before release**. No teacher observations or outcome have been recorded. The unprompted Tuesday Year 9 notes check remains required; automated checks do not substitute for it. Actual signup/email and PostgREST remain P4. This deferral permits preparation of the guarded local commit, not release or activation.

The guarded operator script is `/private/tmp/plannix-p3-part3-guarded-commit.py`; its default mode is read-only, and `--commit` is for the operator to run. It pins the exact branch/P3.2 base, empty initial index and final 63-file content/mode manifest; stages only that set, checks staged bytes/whitespace/secrets and verifies the new commit's direct parent and contents before printing its full SHA as P3_4_BASE. The separately prepared manifest is `/private/tmp/plannix-p3-part3-commit-manifest.json`. No staging or commit is performed during preparation. Gate closed, launch unset, notifications disabled; no production changes, migration application, push or live activation.
