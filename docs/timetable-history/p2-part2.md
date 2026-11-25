# P2 Part 2: individual lesson editing

Base: `68a0f8e95065560a5394adc791c04c8f16e63525`. Isolated worktree `/private/tmp/plannix-timetable-p2-part2`, branch `feature/timetable-p2-part2`. P1 and Part 1 committed migrations are unchanged. This work adds database/API contracts only; it does not activate a planner or add visible controls, unsaved-draft handling or browser journeys.

## Scope and write protocol

The existing confirmed personal-owner/Organisation Admin authorization is reused. No school teacher ownership, HOD permission, historical scheduling correction, service-role proxy, cutover cancellation/rescheduling, file upload, cover, realtime, polling or notification feature is added.

Every edit has a preview and a commit. Input identifies the organisation indirectly through its verified academic year, an explicit new-model timeline, occurrence UUID, action, expected timeline/selection revisions and the occurrence's expected occurrence/exception/content revisions. Missing exception is represented by null, independently of revision zero. Only the server builds the same-class chain and determines target metadata; caller-provided replacement class or chain membership is rejected.

Preview and commit use the existing organisation → year → timeline lock order, then lock occurrences in UUID order. The personal academic-year horizon is bounded, so the current implementation locks all occurrences in that timeline; this favours a simple correct protocol over concurrent editing within one personal timetable. Authorization is rechecked after lock acquisition. The server London date is read after locks. No per-lesson-end locking is introduced.

A preview stores an owner-only snapshot of the relevant rows, resources, complete eight-week chain and destination metadata. Commit rebuilds it after locking and compares it exactly. Changes to content, resource membership, placement, cancellation, publication, selection or the London date invalidate the old preview. New destination occupancy and room eligibility are revalidated. No partial mutation is allowed.

Durable results reuse Part 1's private request ledger and its original status endpoint. `lesson_edit` has a distinct action and hash namespace; an ID cannot be reused across publication, preparation and lesson editing. The API confirms the receipt in a second transaction before announcing success. A lost response, failed readback or lost access produces an unconfirmed outcome; the client must retain the original ID and read status. No automatic replay or new operation ID is generated. A missing status record is not proof that an in-flight request failed.

## HTTP and DTO contracts

All routes use the existing user-scoped client and shipped authentication middleware, including server-managed Origin/CSRF/expected-session checks. Planning state is never fetched with privileged credentials.

| Route | Contract |
|---|---|
| POST `/api/planner/lessons/preview` | academicYearId, timelineId, previewId, command |
| POST `/api/planner/lessons/commit` | academicYearId, previewId, requestId, candidateHash |
| GET `/api/planner/requests/:id` | Existing owner-authorized receipt readback; no write replay |
| GET `/api/planner/lessons/week` | academicYearId, weekStartDate, optional timelineId; v3 resolved DTO |
| GET `/api/planner/lessons/periods` | academicYearId, timelineId, date; eligible published teaching periods |

Each command contains action, occurrenceId, expected, expectedTimelineRevision and explicit expectedSelectionRevision (null if absent). `expected` contains occurrenceRevision, exceptionRevision (nullable), contentRevision.

Actions:

- `content`: optional `plan` and optional `resources` operations. Omission preserves that component. `plan: null` explicitly clears title/notes without removing resources. A plan object supplies both title and notes. Resource operations are add (caller-generated new ID, URL, label, order), update (ID, expectedRevision, supplied changes), or remove (ID, expectedRevision). Removals are tombstones; IDs cannot be rebound to another occurrence. A URL can exist before any plan row.
- `room`: explicit roomId, including null for No room. Retaining the current archived assignment is allowed; newly selecting an archived or foreign room rejects. No class default is reapplied.
- `cancel`: marks the occurrence cancelled and releases occupancy, retaining identity, plan, notes, resources and room.
- `move`: date, periodVersionId and periodId. The server derives times/label; caller grid indices or arbitrary time strings are not accepted. An unchanged placement is a no-op.
- `swap`: otherId and otherExpected. Both lessons retain class, identity, planning, resources and rooms while exchanging their resolved destinations atomically.
- `push` / `pull`: server-built same-class planning transfer as specified below.

The v3 read exposes actual destination periodId/periodVersionId, baseline references, explicit plan existence and complete expected-revision tokens. Resources include their order. The existing strict v2 and legacy session DTOs are not extended or changed. Reading a week creates no occurrences, plans, exceptions or counters. Unavailable/incomplete content fails rather than becoming empty data.

Existing untyped P1 prototype date/time exceptions are not guessed into a destination identity: v3 reads/swaps reject them. They are retained, and an explicit valid future move can supply a typed destination. There is no automatic legacy migration, room-null reinterpretation or repair. P3 activation preflight must identify any such prototype records before enabling the new reader.

## Destination and historical protection

A destination period is identified by the tuple (published schedule version UUID, period UUID), scoped to the same timeline/organisation. It must belong to the version effective on the destination date, be an enabled visible teaching period, lie within the allocated horizon, and fall on an open Monday–Friday date. The server returns its frozen label and times. Changing current catalogue settings does not change those values.

Ordinary dated scheduling changes require the currently resolved lesson date and proposed destination to be today or later in server Europe/London. Completed actual lessons remain protected. The original nominal date remains frozen: if a lesson was moved forward before it occurred, later changes to that still-future lesson do not put it back into its completed original date. The existing guard is narrowly updated to enforce this distinction; publication's immutable-baseline protection is unchanged. Room/cancel upserts carry existing placement fields even during BEFORE INSERT validation.

Bulk planning is restricted to occurrences actually dated today or later. Individual own planning/URL edits remain distinct from schedule corrections and can update past content under the existing personal-owner authority. No historical scheduling mutation or new role is granted.

## Planning transfer semantics

The existing source helpers are `src/utils/timetablePushClassForward.js` and the dated caller in `ProjectCard.jsx`. Their dated search spans the pivot calendar week and seven following weeks. The new server uses resolved date/time order (matching the current grid's chronological segment order), same class UUID and that same eight-calendar-week boundary. Cancelled and superseded occurrences are excluded and their content is retained.

- Push requires populated source content and cascades through occupied matching lessons to the first empty matching lesson, then clears the source. It stops there; later populated lessons remain unchanged. No blank within the window means no changes, not a ninth-week search or dropped tail.
- Delete-and-pull deliberately replaces selected planning with the next matching payload, continues one step through the last later populated matching lesson (including blank gaps), then clears the tail. If there is no later populated lesson it does not clear the selection.
- Populated means non-whitespace title/notes or an active URL resource. Stored text, including URLs already inside notes, is transferred exactly; whitespace is used only to decide emptiness.
- Active URLs move with the text. Old associations are soft-removed and new destination associations receive new IDs, because an association cannot change its occurrence. URL values, labels and displayed order are preserved. Copy ranks are normalized so tied source ranks cannot be reordered by newly generated UUIDs. No file is copied.
- Resource-only transfers do not manufacture blank plan rows. Existing cleared plan rows remain as conservative history rather than being hard-deleted. Part 1 still conservatively blocks publication across affected plan/exception/resource records; reconciliation is not expanded here.
- Lesson UUIDs, dates, classes, periods and room assignments never change through push/pull. All affected payloads are captured before writing, so neither iteration order nor a mid-operation failure can overwrite an unsaved source.

The server works on committed content only. Resolving visible editor drafts and presenting destructive pull confirmation remain P3 responsibilities. P3 must not present separate API calls as one atomic form save.

Limits are explicit: 50 active URLs per lesson, at most 50 resource operations per request, the existing 200/5000-character plan limits and 4096-character URLs, and an eight-week preview capped at 512 reviewed occurrences/4 MiB. Oversized operations fail without truncating the chain or changing content. The existing HTTP JSON-body limit also applies.

## Additive migration and security

`20261124140000_add_individual_lesson_editing.sql` (SHA-256 `626e2b6641fa033a098c27c4f3fbbade409d5245a710dec4b0fb4bf959ed56d1`) adds:

- Public `plannix_lesson_content_revisions`: one scoped FK row per occurrence and a nonnegative monotonic content revision. Authenticated SELECT is constrained by the existing occurrence read policy; no app DML/TRUNCATE/REFERENCES/TRIGGER grant.
- Private `plannix_lesson_occupancy`: a derived occurrence/FK projection of occupied local date/time intervals. A deferred GiST exclusion constraint rejects overlaps within a timeline, even with different version/period IDs. Adjacent intervals are permitted. Only noncancelled/nonsuperseded lessons reserve intervals. The `btree_gist` extension supplies UUID equality support. This is timetable-slot protection, not room booking/conflict detection.
- Private `plannix_lesson_edit_previews`: owner-only candidates, snapshots, hashes, expiry and consumption metadata. Both private tables revoke ALL app privileges, including TRUNCATE, and enable RLS.
- Two scoped target-period columns/FKs on exceptions. The FKs cascade during authorised organisation-root erasure; ordinary version/period/exception deletion remains denied by the existing history guards. This avoids blocking erasure or accumulating deferred FK events in ordinary edits.

Triggers maintain content revisions for plan/resource changes and occupancy for publication/exception changes. The projection cannot be independently edited by app roles. Swaps defer overlap validation until both final positions exist, then check before saving the receipt. Publication uses the same projection and validates it before its receipt; it cannot silently invalidate new collision protections. Migration seeds only derived bookkeeping for existing NEW-model occurrences and fails on pre-existing overlaps. It does not read, migrate, delete or reset legacy timetable records.

Only two existing function bodies are adjusted: the resolved-date branch of the P1 guard, and Part 1 publication's cross-action request check/final occupancy validation. Their signatures, owners, security modes and execution grants are preserved. Existing table grants/policies remain unchanged; one SELECT policy is added for the new content-revision table. Four new public RPCs are authenticated-only: three narrow personal-owner definer operations and the RLS/invoker v3 reader. Every private edit helper is owner-only with empty search paths.

The production release gate remains closed and unchanged. No activation/provisioning behaviour is enabled. Cutover cancellation/rescheduling remains a separately estimated option: 3–5 engineering days for DB/API/tests, plus 1–2 P3 days for its UI; neither is implemented.

## Validation and remaining gates

Disposable runner: `python3 scripts/test-timetable-p2-part2-db.py --output /private/tmp/plannix-part2-review`. It accepts no existing database/project URL, sanitizes environment, replays the 48-migration chain in a uniquely named network-none database, and removes only its own resources. No production connection is required.

The P1 inventory assertion is adjusted from twelve to thirteen public foundation tables, so the existing privilege assertions now cover the new revision table. One old resource-preservation fixture moved into an occupied period; its disposable adapter now chooses the free typed P2 while retaining the same preservation assertion. Committed P1/Part 1 fixtures and migrations are untouched. New logs keep lesson-edit contracts separate from Part 1 contracts.

Initial implementation validation on 25 November 2026: **all passing**, superseded by the focused review results below. Evidence: `/private/tmp/plannix-p2-part2-final5/`; [machine summary](p2-part2-validation.json).

- **500 SQL assertions:** foundation 71, new lesson-edit contracts 68, Part 1 contracts 65, cycle 9, resource/metadata 31, legacy rooms 172 and legacy sessions 84. The lesson fixture uses a controlled Wednesday; production London/DST conversion and held-lock boundary checks remain independently exercised. No required acceptance assertion is skipped.
- **108 existing API/auth/client regressions**, **two supported-layout/monitor checks**, and **seven real-SQL loopback HTTP test results** passed. Both HTTP auth modes exercise dropped committed responses, failed durable confirmation, rollback and original-receipt readback. Exactly one mutation is made when its reply is lost.
- Held transactions passed for competing plan saves, duplicate URL saves, competing moves, the exclusion constraint independently of the preview API, intervening bulk resource changes, injected mid-bulk failure, room archival and London midnight. Full bulk rollback includes plans, URL associations, content revisions and the request receipt. Earlier Part 1 activation/publication races remain passing.
- **Policies: one added, zero changed, zero removed.** The addition is `public.plannix_lesson_content_revisions.lesson_content_read`. All 116 existing table ACLs, effective grants (including TRUNCATE), old column grants, ownership and RLS flags match across 31 roles. Existing routine signatures, grants, owners, security modes and search paths match. The two new exception columns inherit the existing scoped SELECT privilege; no direct-write privilege is added.
- New mutation authority remains restricted to the confirmed marked personal owner/admin. Staff, Read Only, Student, unconfirmed and cross-organisation callers cannot mutate; existing student class restrictions apply to content revision reads. anon/service_role cannot execute the new public RPCs. New private tables/helpers have no app-role access; the content-revision table has authorized SELECT only. Gate privileges and legacy rules are unchanged.
- Account-erasure cascades passed with the new guards/FKs installed. No legacy data is copied or changed. Disposable container/volume/network cleanup verified.
- Workload: **1,458 occurrences over 339 calendar days**; approximately **0.68 s** allocation and **7.2 ms mean authenticated inner-resolver read** on this machine. The new lesson-edit races use that occurrence volume. These inherited allocator/inner-resolver timings are not v3 HTTP or bulk-preview latency measurements and are not a school-scale guarantee.
- JavaScript/Python syntax checks, whitespace checks and a redacted Gitleaks scan of the changed-file snapshot passed. Dependency/test-harness failures encountered during final reruns were corrected; the final complete run above supersedes them. No runtime change was required for those harness failures. The SQL-to-Supabase HTTP transport, provider identities and session repository are synthetic; the actual shipped authentication middleware and real disposable SQL/RLS/functions are exercised in both modes. Actual PostgREST/schema-cache transport, fresh-account signup/email confirmation and rendered P3 journeys remain P4 release checks. There is no live historical-protection claim.

Remaining P3/P4 foundation allowance is 10–17 engineering days, but it excludes the now-explicit general-launch plan-reconciliation follow-up (8–14 additional days). If that requirement is accepted, revised remaining allowance is 18–31 days, plus review/operator time; avoid double-counting overlapping P3 work during design. Cutover cancellation/rescheduling remains separate (3–5 backend/API/tests plus 1–2 UI days). See the release-plan work register for stage ownership and launch decisions. No follow-up implementation is authorized by this estimate.


## Files and review state

Changed existing file: `server/app.js` (register the guarded lesson API).

New files:

- `supabase/migrations/20261124140000_add_individual_lesson_editing.sql`
- `server/routes/lesson-edit-routes.js`
- `server/routes/lesson-edit-routes.database.test.js`
- `scripts/test-timetable-p2-part2-db.py`
- `tests/timetable-p2-part2/contracts.sql`
- `tests/timetable-p2-part2/workloads.py`
- `tests/timetable-p2-part2/catalog.sql`
- `tests/timetable-p2-part2/README.md`
- `docs/timetable-history/p2-part2.md`
- `docs/timetable-history/p2-part2-validation.json`

At the initial implementation sign-off there were eleven changed/new files; the review also adds `tests/timetable-p2-part2/review.sql` and updates `docs/timetable-history/release-plan.md` (thirteen total). The index remains empty. HEAD remains the exact requested Part 1 base. Committed P1/Part 1 migrations, their documentation and prior planning documents are unchanged. No commit, push, production migration/connection, live activation or legacy test-data cleanup was performed. The new planner is not active and no live historical-protection claim is made.


## Focused pre-commit review — 25 November 2026

The 11-file implementation was reviewed against exact base `68a0f8e95065560a5394adc791c04c8f16e63525`. One confirmed Part 2 defect was corrected: `btrim` treated tabs/newlines/Unicode whitespace as populated planning unlike the original JS `trim()`. A new owner-only immutable helper matches ECMAScript trim emptiness, and push/pull use it without altering stored text. The migration hash above identifies the final validated correction. HTTP runtime routes remain unchanged; the other changes are tests and release documentation.

The original `pushLessonDetailsForwardAcrossWeeks` and `pullLessonDetailsBackwardAcrossWeeks` were read alongside `ProjectCard.jsx:828` and executed in four bundled helper tests. The caller supplies exactly eight calendar weeks, starting with the selected week. Original push cascades to the first blank; pull includes intermediate gaps through the last later populated match; both preserve placement and leave input untouched. Matching uses class UUID, not its label. No later detail means no deletion; a full push window means no dropped tail. The new SQL/HTTP tests preserve those semantics and explicitly extend population to active URLs and exclusion to cancelled/superseded occurrences. Resource-only transfers work without plan rows. Push and pull each have a mid-write failure/complete rollback test. Lost **push** response recovery is now tested in both HTTP auth modes through the original receipt with exactly one mutation call. Original helpers trimmed text; the new path deliberately preserves stored notes/title bytes while testing trimmed emptiness, as required for existing note URLs. There is no old resource/cancellation behaviour to infer from those legacy helpers.

Historical date rule: ordinary dated changes use the currently resolved source and proposed destination dates, both today/future in server Europe/London. A lesson moved ahead while still eligible stays editable at its actual future date after its nominal date passes. Its nominal date/baseline is immutable, and edits leave the completed original date's resolved display unchanged. A past actual lesson cannot be moved forward to evade protection. Repeating publication still cannot change today/completed baselines; past individual content edits remain a separate existing personal-owner right. Midnight after a lock wait rechecks and rejects bulk edits.

Cross-version test: publish a later bundle with different period UUIDs, move a v1 occurrence into a v2 period and preserve its identity, then reject another occurrence in that interval through both the real API and the database constraint. The exclusion is on timeline plus date/time interval, not version/period ID. An owner-only injected projection conflict after publication preview proves the final publication constraint raises before the receipt and rolls back new versions/occurrences/content; this is fault injection, not an exposed app-role bypass. Regular publication also retains P1's overlap and planned-future conflict validation.

Two existing function body changes remain exactly as originally implemented:

- `private.plannix_schedule_guard()`: remove the nominal-baseline-past test only from dated-exception protection; keep actual source/destination/horizon checks and all other immutable publication guards.
- `public.plannix_commit_schedule(uuid,uuid,uuid,text)`: accept prior receipts only for activate/publish actions (not lesson-edit request reuse), and force final occupancy validation before producing its receipt.

Their signatures, execution grants, owners, security modes and search paths match the Part 1 base. The one new `lesson_content_read` policy uses the scoped occurrence RLS subquery; it grants only authorized counter reads. All existing policies/grants remain unchanged. Private previews/occupancy/helpers are not app-write paths, and no release-gate setter or permission is added.

Publication of already-planned future weeks still **blocks**, even for a continuing lesson and even if a retained plan row has been cleared. `plan:null` is not row deletion. Active URLs and any exception independently block; removed URLs alone do not. The API gives HTTP 422 with “Future plans, resources or lesson exceptions conflict. They have not been changed.” The owner-only conflicts endpoint returns occurrence IDs, dates and hasPlan/hasResources/hasException flags; blank-plan classification and resolution choices are not yet implemented. Clearing/deleting content is not the proposed launch workaround.

The four launch statuses, stage owners, proposed retention policy and production read-only preflight are recorded in [release-plan.md](release-plan.md#p2-part-2-pre-commit-review-launch-work-register-25-november-2026):

1. **Reconciliation is not implemented.** Separate backend follow-up plus P3 UI must preserve continuing IDs/plans/URLs and require explicit removed/replaced-lesson choices before general launch, or a restricted pilot must explicitly accept blocking.
2. **Cutover cancellation/rescheduling is not implemented.** Separately estimated; decide if needed before launch. Cutover must remain aligned with the first immutable published version.
3. **Production permissions are not checked here.** P4 owns a separately authorized read-only actual-production baseline/after-migration comparison before activation, distinct from disposable results.
4. **Closures:** real saved school-INSET data excludes lessons once mapped into the published bundle; omission is currently accepted. P3 owns the missing Settings/calendar draft-to-publication adapter and authoritative omission checks. Retention is also unimplemented: previews expire at 15 minutes but remain stored; proposed preview cleanup cannot delete durable request identity. Initially keep committed receipts until deliberate account erasure; a future compaction design must retain idempotency tombstones, never allow old requests to execute again.

Review evidence and updated totals are recorded in the machine summary. No new product choice is silently treated as approved. The release gate stays closed, production is untouched and all changes remain uncommitted.


### Final review result

**Passing for the scoped Part 2 backend contracts; not launch-ready.** Final disposable evidence: `/private/tmp/plannix-p2-part2-review-final3/`. **531 SQL assertions** passed (the original 500 plus 31 review assertions, including reused setup assertions), with account erasure and disposable cleanup verified. The **108 existing regressions**, **two layout/monitor checks**, **four executable original-helper parity tests** and **seven HTTP results** passed; no HTTP skips. The conflict error mapper separately passed the exact HTTP 422 feedback assertion. Both push and pull fault-injection rollback tests passed. The lost-push response tests read the original receipt in both auth modes without replay. Policy/grant/definition results remain one added policy, zero changed/removed, 116 existing tables across 31 roles unchanged, and exactly the same two changed existing routine definitions. The migration changes only for the new owner-only text-population helper and its three uses; existing routine grants/policies remain unchanged. The regression covers the full ECMAScript whitespace set, whitespace-only source/destination lessons and exact stored-text retention.

This review corrects the whitespace-population defect and adds tests, test runner coverage, validation and release documentation. The initial added test used an unsupported `closureType='inset'`; it was corrected to the existing documented `closure` enum. No runtime or schema change was needed. Existing test planner records and the release gate were not touched. A future local commit would contain thirteen files rather than the initial eleven because of the review fixture and release-plan update; no staging/commit was performed.

Decisions before general launch: approve reconciliation follow-up versus explicitly restricted blocking; decide whether cutover cancellation/rescheduling is required; agree proposed retention grace periods before enabling maintenance; and review P3's explicit calendar/closure classification and publication-completeness contract. Production preflight, actual PostgREST/schema-cache transport, fresh signup and rendered journeys remain P4 gates. None is represented as already verified here.
