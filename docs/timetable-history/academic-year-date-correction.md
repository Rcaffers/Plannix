# Academic-year date corrections — local review

Base `62f78bbec0c38cb6fde0407c86425b8c489ef09c`, branch `feature/academic-year-date-correction`. The separate checkout is now `/Users/caffers/Documents/Source/Plannix-worktrees/academic-year-date-correction`. The temporary checkout disappeared after reconnecting; recorded local source edits were recovered into this durable location. Current checks are rerun against the recovered files. Historical results do not substitute for the final evidence below.

No live academic year has been changed. Changes remain unstaged and uncommitted. No production connection, migration, push, planner activation or notification-setting change is performed by this work. Local fixtures are synthetic and delivery is disabled. Existing P3.3 teacher acceptance and the prototype audit remain open.

**Current UI follow-up:** independent start/end controls, checked on desktop and mobile. Evidence: `/Users/caffers/Documents/Source/Plannix-worktrees/academic-year-date-buttons-review-20261201/`.

## Settings flow

For a saved personal academic year, the start and end date pickers each have their own **Edit** button directly to the right. Clicking one unlocks only that date and changes only its button to **Save**. The other date stays read-only and its Edit button is disabled until the active edit is saved or cancelled. **Cancel date edit** restores the saved dates and unlocks both buttons. Initial creation still uses the existing year form and **Save academic year**; school accounts keep their existing controls.

Save validates the proposal and opens **Review academic-year dates** before committing. Invalid or rejected proposals remain in the fields. The proposal always combines the active date with the other date’s saved value. If the authoritative comparison reveals that the other saved date changed in another tab, it is refreshed and another review is required; it is never silently reverted. The review lists additional dated lessons, frozen class/room/time values, the A/B week pattern, affected dates that block shortening, and the unchanged go-live date. **Back to dates** retains the proposal; **Confirm date change** applies the reviewed correction. Successful saving shows the new dates, restores **Edit** and returns focus to it. Current draft/holiday edits and unfinished holiday-import reviews must be saved or resolved first.

Proposals and original pending requests have account/organisation/year-scoped session recovery. Failed previews keep inputs; stale saves require another review. An uncertain save offers **Check saving status** for its original request. A not-confirmed result does not authorize another submission. Storage failures block mutations and retain in-memory recovery; browser/tab closure can lose session storage. This is not cross-device durable recovery.

## Correction and preservation rules

- An earlier start extends the first published version's coverage and inserts only missing dates, using that version's frozen lines, periods and assigned rooms. An extended end uses the last published version. Saved closures and INSET dates are respected; newly created lessons have blank plans and no resource links.
- Existing occurrence rows, resolved dates, exceptions, rooms, titles, notes and resource associations are unchanged. No existing lesson is updated or deleted. Later publication boundaries stay in place.
- The original published cycle origin is retained separately from coverage. Earlier weeks count backwards. Adding days to the original partial opening week cannot flip already-published A/B weeks, including when the old opening days were fully closed. The public dated reader and private morning-summary copy use the same phase rule.
- Every saved draft copy receives an immutable new revision. Its placements and preferences are retained; newly covered saved closures are carried forward. Prepared-only drafts rebase their first effective date and calendar-Monday anchor to the corrected saved start. Stale tabs retain their local work and must reconcile the newer revision.
- Shortening is blocked when it would exclude saved occurrences (including cancelled/superseded history), moved destinations, saved events/closures, publication boundaries or the selected go-live date. The impact preview lists affected dates and reasons. Nothing is silently removed.
- Go-live and year coverage remain separate. The existing selection and its date/revision are preserved; this flow never activates a planner.

The server verifies confirmed marked personal-owner authority, serializes with existing schedule mutations, binds a 15-minute review to the complete saved source, and checks it again under lock at commit. Its preview trial rolls back all lesson/year/draft changes. Existing overlap constraints still apply. A private actor/transaction-bound context permits only the reviewed coverage metadata changes and new out-of-range INSERTs; existing historical UPDATE protections remain. Direct legacy date writes cannot bypass review on a prepared year.

## Schema and permission inventory

One additive migration: `supabase/migrations/20261130120000_add_academic_year_date_corrections.sql`.

It adds `public.plannix_schedule_timelines.phase_start`, an owner-only/RLS-enabled `private.plannix_year_date_reviews` table with a partial unique context index, and a date-review trigger on academic years. Three new authenticated-only public RPCs provide preview, commit and original-request status. Four new private helpers remain owner-only.

Six existing bodies change, preserving their signatures, owners, security modes, search paths and execution ACLs:

1. `private.plannix_schedule_guard()`
2. `private.plannix_p2_legacy_row()`
3. `private.plannix_p33_week_code(uuid,date,date,jsonb)`
4. `private.plannix_schedule_week_code(uuid,date)`
5. `public.plannix_read_lesson_week(uuid,date,uuid)`
6. `private.plannix_p35_read_lesson_week(uuid,uuid,date,uuid)`

Existing policies, table grants, old-column grants and RLS are compared before/after installation. The new public RPC EXECUTE grants and inherited read access to the new timeline metadata column are intentional. No lesson table, room catalogue or existing notification authority is changed. Deployment requires a separately reviewed additive migration; this document does not authorize application.

## Once the feature is live: correct 2026/2027

1. Open **Settings → Academic year** and select **2026/2027**. Save any current holiday/draft edits first.
2. Click **Edit** directly to the right of the start-date picker. Change the start from **1 October 2026** to **1 September 2026**. Keep the existing end date.
3. Click **Save**. Expand **Review additional lessons** and **Review week pattern**. Check saved holidays/INSET days and confirm the go-live date is unchanged. September uses the first published timetable; October and later existing lessons keep their dates, rooms, notes and links.
4. Click **Confirm date change**. The dates return to read-only with **Edit** available.
5. Open the normal **Timetable**, choose the week commencing **31 August 2026**, and inspect teaching dates from Tuesday 1 September. Reopen an existing October lesson to check its saved plan and resources. Do not choose a new go-live date for this correction.

The actual A/B label depends on the saved calendar and is shown in the preview; correcting the start does not reset Week A.

## Earlier full gate and current local preview

**Current preview:** [Academic year](http://127.0.0.1:50443/settings/academic-year). This fresh instance still has **1 October 2026** saved. Its banner switches between the published and prepared-only examples. Use Edit → 1 September 2026 → Save, review the impact, then Confirm date change. Local failure/reply-loss controls affect only this disposable clone. Use the original Check saving status after a lost reply.

**Earlier full-gate evidence (SQL remains unchanged; frontend follow-up below supersedes its UI counts):** `/Users/caffers/Documents/Source/Plannix-worktrees/academic-year-date-correction-accepted-files-20261201`. The final SQL run is `confirmed-owner-sql/`: **1,019 retained SQL assertions**, the full 172-entry P3.3 accounting, and focused correction RPC readbacks passed. This includes historical backfill while the timetable is active, two published versions, first/last frozen rooms and times, saved INSET/full holidays, all existing lesson rows and A/B phases, moved notes/links, blocked shortening, stale reviews, original receipts and denial for another confirmed synthetic personal owner. Prepared-only correction followed by first publication from the corrected start also passed. The SQL transaction rolled back and its own clone was removed and verified.

**126 client/route tests** (including 13 date-editor model tests), **17 desktop/mobile checks** at 1365px/390px and both authentication-mode production builds/audits passed. The native Edit button was exercised with keyboard Enter; confirmation restored focus. Validation, reload recovery, shorter-year blocking and a committed-but-lost reply resolved through original status passed. Four additional read-only checks verified the untouched final preview. Desktop/mobile screenshots were inspected in `browser/`; the completed browser-test fixture was stopped and removed. The fresh review preview is independent and remains running.

The final manifest covers **668 execution files**, SHA-256 **`8fc7b4bcd745fa05d5291707c1f3469f9bea08c85c71a9661e86c2dc3e51d412`**. SQL/migration inputs are bound to their full run, and final frontend inputs to their later client/build/browser checks. The only change after frontend checks was strengthening the SQL fixture to use another confirmed owner; that final fixture reran the complete SQL gate. `final-input-verification.json`, `sql-input-verification.json`, the before/after frontend manifests and `final-reviewed-inputs.json` record those boundaries. No runtime file changed after its final checks. Documentation is excluded from execution manifests.

All 55 committed migrations byte-match the exact base. The new migration SHA-256 is **`87576d22fead756ef11ba06259067f95028f09a6c1b3a43ece13a64a7b0cce3b`**. Catalog comparison verifies the six-body inventory and preserved existing routine security/ACLs, table/old-column permissions, owners and RLS; no policies change. The three new public RPCs are authenticated-only, and all four new private helpers plus their review table deny app/service access. See `confirmed-owner-sql/catalog-comparison.json` and `new-permissions-and-preview-safety.json`. These are disposable checks; actual PostgREST schema-cache/API deployment checks remain part of the separately authorised release preflight.

Earlier development failures are not passing evidence. They included local fixture/bootstrap assumptions and a partial-year probe that directly changed an already-published fixture year. The retained runner now gives that probe an independent initial year, preserving all 31 assertions in its suite. Original committed fixtures and the 172-case inventory remain unchanged. After the temporary checkout/evidence disappeared, current verification was rerun rather than treating lost historical artifacts as final proof.

Stop the current preview only after resolving any uncertain save, using `python3 /Users/caffers/Documents/Source/Plannix-worktrees/academic-year-date-buttons-review-20261201/stop-preview.py`. The guard checks the process start, Node command, loopback binding and exact labelled synthetic container/database before stopping only this server and dropping only its clone. Original source fixtures and existing records remain intact.

Changes remain unstaged and uncommitted. No migration application, push, live-year correction, planner activation or notification change is authorised by this handoff. Teacher acceptance and the prototype audit remain open.

## Per-date Edit/Save controls — 1 December 2026

The heading-level button is removed. Both date/button rows reuse existing field and button styling, with aligned control columns and the existing 22px form spacing. Buttons remain beside their own picker at 1365px desktop, 390px mobile and 320px narrow mobile. Cancel and confirmed saving return focus to the matching row’s Edit button. Invalid input and failed previews retain the chosen field’s proposal; an uncertain save keeps the original request and cannot unlock another edit. Recovery also remembers which row was being edited.

The current follow-up passed **133 client/route tests** (20 date-editor model tests), **35 rendered checks**, and both production authentication-mode bundle audits. The rendered checks include both date buttons, mutual locking, cancellation, invalid dates, failed preview/retry, start-date save with lost-reply status recovery, end-date saving paired with the newly saved start, reload recovery, matching-row keyboard focus and all three layout widths. Desktop/mobile screenshots were inspected in `browser-final/`. A preview-only failure now asks for a fresh preview instead of suggesting commit-status recovery when no commit was submitted.

No SQL, migration, policy or grant changed in this UI follow-up. Those inputs byte-match the previous full **1,019-assertion** evidence; that count is not claimed as a newly rerun SQL gate. `reviewed-inputs.json`, `reviewed-files.json` and the updated validation summary bind the follow-up files and evidence.

The new human-review preview remains untouched at http://127.0.0.1:50443/settings/academic-year . The prior preview remains available for existing work/original-request recovery. Stop only the new preview after resolving any uncertain save with `python3 /Users/caffers/Documents/Source/Plannix-worktrees/academic-year-date-buttons-review-20261201/stop-preview.py`. Existing source records and live data are unchanged. Changes remain unstaged/uncommitted; no production change, push, activation or notification enablement.
