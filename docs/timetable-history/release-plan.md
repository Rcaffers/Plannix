# Prospective planner release and separately approved test-data cleanup

Plan only for production. Launch date unset. P2 Part 1's gate stays closed until Part 2 writes, P3 consumers/UI and P4 validation pass. Preparing an empty timeline never imports, displays or falls back to legacy test data. Existing onboarding/provisioning remains unchanged until its separately reviewed release integration.

## Release order

1. Review and locally commit P2 Part 1 only after validation. Do not apply its migration implicitly.
2. Part 2: plan/URL CAS and safe same-day room/cancel/move/swap operations. No historical-correction or new ownership permission.
3. P3: empty first-time personal planner journey, draft/publication UI, all read consumers and old-tab recovery. Reuse saved settings only if the user explicitly chooses them. The new planner needs no lesson import or legacy compatibility display.
4. P4: run the fresh-account test below, full permissions/concurrency/security regressions, occurrence-volume checks, verified encrypted backup/isolated restore and rollback rehearsal. Operator separately approves migration application, deployment, release gate and initial activation/cutover. No real user invitation before these gates pass.
5. A future activation is armed with a persisted London cutover date. Keep the current legacy planner and its ordinary saves before that date; P3 must test its source selection against `scheduled`/effective reader states. Do not switch early on the stored selector bit. There is no Part 1 cancel/reschedule API for an armed cutover; choose/approve its date only after all release gates pass.
6. On failed activation: selector/fences roll back together; current planner remains usable. On uncertain commit: separate receipt readback, no automatic mutation replay. After real usage, rollback retains new versions/occurrences/plans/resources/receipts and serves a known-good version-aware build. Do not revert active reads to mutable test data or restore old test data over real plans.

## Cleanup options — neither is implemented or approved

These concern explicitly identified operator **test planner** scopes only. A future cleanup request must specify account/organisation, year(s), timeline(s), whether any real data exists and a reviewed backup. Prefer leaving old records inactive; a reset is not necessary to start clean.

P1 immutability intentionally prevents ordinary timeline/plan deletion. A scoped owner-maintenance/reset procedure, inspected dependency manifest, atomicity tests and separate approval would be necessary; do not evade this by deleting the personal organisation/account or disabling security globally. Reset must invalidate stale clients/operations and establish a fresh planner generation. No such reset capability is supplied by Part 1.

### Option 1: clear teaching placements and lesson planning, retain reusable settings

Exact selected-scope data to remove/reset under that future approved procedure:

- Legacy `plannix_timetable_sessions`: repeating and dated placements, room assignments, title/notes (including URLs in notes); dependent `plannix_session_teachers`; `plannix_timetable_session_collections`, including intentionally empty dated overrides. Advance/invalidate the relevant session revision rather than treating stale requests as current.
- For any selected **test-only new-model timelines**: `plannix_lesson_resources`, `plannix_lesson_plans`, `plannix_lesson_exceptions`, `plannix_lesson_occurrences`, `plannix_schedule_lines`, `plannix_schedule_periods`, `plannix_schedule_closures`, `plannix_schedule_versions`, `plannix_schedule_series`, `plannix_schedule_timelines` and their selection rows. Frozen periods/calendar here are version-owned duplicates, not the reusable live settings.
- Associated test-only `plannix_schedule_audit`, private previews and request receipts are dependent records. Retain a verified backup/export and an explicit reset manifest; choose their approved retention before deleting any parent. Resetting an active real timeline is outside this option. Organisation epoch must advance, not be blindly reset/reused; release gate remains closed. Request IDs from a discarded generation must not be accepted as fresh saves.

Retain: `plannix_classes` and existing defaults, `plannix_rooms` (including archived records), `plannix_academic_years`, `plannix_terms`, `plannix_holidays`; legacy `plannix_timetables` layout settings, `plannix_timetable_weeks` and `plannix_timetable_periods`. Retain class-teacher/student/subject associations, personal/events, year groups/subjects and profile/settings. A fresh launch timeline remains empty until explicit publication; retained configuration is not permission to import old lessons.

Notification preferences/subscriptions/jobs/delivery records are not lesson plans and are not reset here. During approved reset/release, existing delivery execution must be quiesced through its reviewed procedure so test messages cannot be issued; do not invent worker changes in this stage. Preserving jobs may preserve old references; the cleanup preview must identify them and obtain a separate decision if they must be retired.

### Option 2: also clear planner configuration

Includes Option 1, plus selected legacy `plannix_timetables`, weeks and periods; `plannix_classes` (including frequency/order/default room), their `plannix_class_teachers`, `plannix_class_subjects`, `plannix_class_students`; selected `plannix_terms`, `plannix_holidays`, `plannix_academic_years`; and organisation `plannix_rooms` only if no retained year/timeline/class/session references them. Other years can share rooms: never clear them through an unscoped organisation-wide delete. Retain subject catalogues, year groups, students and identity/membership rows unless separately approved; removing an association is not deleting the student/subject/user.

Dependencies make “delete the year” insufficient as a safe specification:

- `private.plannix_personal_events` and public `plannix_events` reference academic years with CASCADE. Public event class links can also cascade with a class. These are **retained by default**, so deleting those parent rows must block until the operator explicitly chooses to retain the year shell/settings, separately map events to a valid year, or separately approve their deletion. Do not let a cascade make that choice.
- `private.plannix_morning_summary_jobs` references the year with CASCADE; deliveries depend on jobs. Keep notification preferences/subscriptions and history; either retain the year shell or obtain a separate reviewed retirement/retention decision for jobs/deliveries. No notification reset is implied.
- P1/P2 scoped rows and any remaining room/class references must be listed by the future catalog-driven dependency check before a destructive command is prepared. Applied immutability guards and active fences must be handled by an explicitly reviewed maintenance design, not by an ordinary API delete.

Keeping an empty academic-year shell and deleting only its term/holiday/layout/class settings is the least destructive variation when dependent events/security-adjacent delivery history must remain. The exact variation needs explicit approval.

### Always retain for both options

Auth users/identities, passwords/MFA, personal organisation and its marker, `plannix_users`, memberships/access roles, all sign-in/session/callback history, browser-reset retirement/proof records, cookie generations, issuance fences, rate-control/counter state and other authentication/security records. Retain AI connection settings and notification consent/preferences/subscriptions. Do not reset auth because timetable data is test data. No account erasure is authorized by planner cleanup. Future file uploads/storage erasure remain a separate design.

## P4 fresh-database/new-account release test — required, not yet runnable end to end

Status: **documented, not run**. Part 2 and P3 publication/planning journeys are not complete. Part 1 HTTP tests use synthetic verified identity repositories and real disposable SQL; they do not satisfy this gate.

Use a freshly created unlinked disposable Supabase database/auth/mail capture with the complete release migration chain. Bind unused loopback ports; no production `.env`, linked project, email provider or notification worker. Confirm all frontend/server/database/auth URLs are local; no external jobs. Create a **new account through the real sign-up UI**, not a seeded user or reused operator identity.

1. Sign up, obtain the confirmation email only from local mail capture, confirm once, reject reused/expired callback, then sign in through shipped server-managed authentication. Check expected-session, CSRF/origin and logout/re-login; no secrets in artifacts.
2. Confirm exactly one marked personal organisation with existing permissions. No school/HOD/teacher-ownership grants. First use shows a genuinely empty new timeline; no sample/legacy fallback or unexpected active selection. Verify a second disposable account cannot read or change it.
3. First-time setup: real dates/year, A/B phase, teaching/fixed/hidden periods, holidays/INSET including full-week pause and partial closure, classes and active/archived rooms. Save draft, reload, confirm it does not change the currently selected planner before activation. Handle an interrupted setup without discarding draft data.
4. Preview and publish an initial future Monday; explicit separately controlled local readiness/activation. Test the dates immediately before/on/after the boundary and a held save crossing London midnight. Confirm all ordinary legacy saves and their displayed plans remain usable before it; only eligible lessons appear. Confirm stable occurrence IDs and that a second click/lost response uses receipt readback, never automatic replay.
5. Everyday planning through the actual UI: title/notes and separate URL before/after notes; reload and edit; retain existing URLs in notes; a plan/resource stays with its occurrence. Exercise Part 2 same-day room/No room, move/swap/cancel and safe restore/copy as shipped. Validate keyboard/mobile/desktop and failed/uncertain saves.
6. Advance a controlled London date, publish a later schedule with a class/period/room/calendar change, and prove earlier resolved scheduling/planning/resources are identical. Already-planned future conflicts must block rather than silently remap plans. Test London midnight/DST, old tab/account/year/week transitions and denied direct writes/TRUNCATE.
7. Check timetable, print, monitor/Excel and the existing summary resolver/preview/detail use the same source and permissions; keep real notification sending disabled. No new notification mechanism is part of the test. Verify horizon/rollover behaviour is explicit rather than an empty lesson list caused by an allocation failure.
8. Preserve auth retirement/proof/fences through the release backup/restore rehearsal. Rehearse failed activation and version-aware rollback without dropping new planning. Record exact revisions, migration versions, browser/viewport, results and cleanup proof; remove only uniquely created disposable resources/plaintext.

A failed step blocks real-user invitations. The completed gate must be reviewed after P3, not assumed from this document.
