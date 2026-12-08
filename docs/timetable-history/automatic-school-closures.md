# School closures — automatic cancellation and ordered planning transfer

**Current review supersedes the cancellation-only review and its retired commit guard.** Exact base `fe20b6e3ae26a73ae446d3acc1ed2b18fc04e65d`; branch `fix/academic-year-closure-review`; worktree `/private/tmp/plannix-academic-year-closure-review`. Unstaged/uncommitted. No production connection/write, migration, push, activation, notification send or new backup/restore process ran.

## Save behaviour and planning order

**Save academic year** first persists the existing revisioned holiday draft, then automatically applies its added closures and transfers planning in one server transaction. No impact dialog or Input classes detour is introduced. An unpublished first timetable retains its saved calendar for first publication. Draft-only changes are clearly distinguished from an applied calendar, and a definitive failure explicitly leaves the published calendar/planning unchanged.

For each class UUID, lessons are processed by resolved UK date, start time and UUID. Populated school/INSET closure sources enter a FIFO queue. Each next open, non-cancelled lesson of that same class receives the first bundle; any planning already there joins the queue behind the earlier bundles. Titles, notes and active resource links travel together. A/B phase, frozen labels, lesson UUIDs, dates/times, periods, rooms, placements and go-live do not move. Resource-only bundles count as populated. Unicode whitespace alone follows the existing empty-planning rule. New destination resource associations preserve URL, label and sparse display order; source/old-destination associations are soft-removed, not deleted.

Example: closed A, B, C followed by populated D, E and enough blank lessons becomes A, B, C, D, E on eligible following lessons. It never overwrites D/E or assigns any bundle to a holiday, INSET date, cancelled lesson, another class, or an unassigned grid slot. Published closures and all additions in this same save are excluded from destinations, including public holidays. The transfer/completion-hiding extension is specifically for newly school/INSET-closure-cancelled lessons; manual, publication-retained, pre-existing cancelled and public-holiday cancellations retain their existing treatment/display.

## Eight-week bound and atomic blockers

Each continuous cascade starts at its first cancelled lesson **containing planning** and is bounded by that calendar week plus the next seven: destination date strictly before that Monday + 56 days, additionally bounded by the saved academic-year horizon. A later displaced bundle does not restart/extend the bound. Once a queue fully empties, a later separate closure can start a new wave with its own bound. Empty cancelled lessons need no planning capacity.

If any class cannot finish its queue within that window, or there are insufficient destinations before year end, the entire application fails atomically. No new calendar closure, cancellation, planning write, marker or transfer receipt survives. The holiday draft stays saved; existing planning stays accessible on its unchanged original lessons. The page distinguishes the eight-week blocker from the year-end blocker. No partial application or silent truncation/drop is allowed.

## Originals, visibility and recovery

Before changing any source or destination, private history stores its complete original resolved lesson, title, notes and resource associations. Active planning is then cleared from each successfully transferred source and written to its destinations. Original lesson rows remain; original resource rows remain soft-removed; original content remains in owner-only private history. There are no duplicated active source bundles. This is retained history, not a second active plan.

A guarded marker records the original transfer request and the source's final content revision. Only a cancelled lesson with a complete, revision-matching marker can disappear from the **below-timetable Cancelled lessons** list. Manual cancellations and incomplete/stale/malformed markers are not hidden. A later source content edit invalidates hiding. Local unsaved source edits or a pending lesson-save request also keep that source reachable.

If a holiday application reply is lost, its original pending request is retained in scoped session recovery. The source stays visible on this device even if the database already committed, with **Check holiday saving status** on Timetable. Opening it retrieves **Original planning retained for recovery** through an authenticated, confirmed personal-owner, year/occurrence/original-request-scoped read. A failure loading history leaves an explicit error and does not hide the unresolved source. Storage failure also keeps sources visible and blocks writes. Confirmation clears the original pending state, reloads the timetable and hides only completed closure sources. Not-confirmed never authorizes a new apply, automatic retry or mutation replay. Session recovery is tab-local, not durable cross-device storage; server history/receipts are durable.

Overlapping closures are membership tests over the same lesson IDs, so a lesson enters the queue once. Repeating Save with another request finds already-applied closures and does not transfer them again; repeating the original request returns its receipt. Removing a saved closure **does not** reopen published dates, uncancel lessons, or reverse transfers. A later safe reopening/reversal would need a separate current-state review/CAS, especially if destination plans have since changed. No such reversal or new historical correction is implemented here. Additions before UK today still fail atomically; historical timetable protection is not weakened.

## Migration and authority review

The sole uncommitted additive migration remains `20261208120000_add_saved_calendar_closures.sql`. All 57 committed migration files byte-match the exact base. It adds:

- Owner-only private `plannix_calendar_requests` and `plannix_calendar_transfer_history`, both with RLS enabled and no browser/anon/service table grants. Receipts, transaction context and all before/after payload mapping are confined here.
- Nullable `plannix_schedule_versions.phase_closures`, frozen on first application so closing a whole week cannot shift the already-published A/B pattern.
- Paired nullable `plannix_lesson_exceptions.closure_transfer_request_id` and `closure_transfer_content_revision`, writable only in the scoped private application context, with exact source-history and content-revision checks.
- Four authenticated, confirmed marked personal-owner RPCs: `plannix_apply_saved_calendar`, `plannix_saved_calendar_state`, `plannix_saved_calendar_status`, `plannix_closure_plan_history`.
- Four owner-only private helpers: `plannix_calendar_context`, `plannix_calendar_additions`, `plannix_calendar_transfer_plan`, `plannix_calendar_write_payload`.

Exactly five existing bodies change: `private.plannix_schedule_guard()`, `private.plannix_schedule_week_code(uuid,date)`, `private.plannix_p33_week_code(uuid,date,date,jsonb)`, `public.plannix_read_lesson_week(uuid,date,uuid)` and its private P3.5 worker reader copy. Existing signatures, owners, security modes, search paths and execution ACLs match. The v3 reader exposes only completion/request/revision metadata; it never reads the private history table as an invoker. The separate owner-only history RPC enforces scope before returning originals. The worker gets no history access or new grants.

The same organisation lock used by lesson edits/publication, year/draft/timeline/occurrence locks, exact saved draft revision and original receipt binding protect application. A FIFO plan and capacity check are completed before mutation. All content writes increment existing revisions; stale lesson previews reject instead of overwriting shifted planning. Timeline revision invalidates outstanding timetable/lesson previews. The transaction retains existing occupancy and historical guards. Existing manual push/delete-and-pull functions and their limits are unchanged.

Final catalog comparison covers **99 existing public/private tables** in the captured scope. Existing table/old-column permissions, ownership/RLS and all existing routine security/ACLs match; zero policy changes. Two new private tables, three new nullable columns and eight new routine signatures are explicitly inventoried. This is disposable evidence, not a claim of production certification or the historical all-schema 123-table inventory. Migration SHA-256: **`962e295bd99e7e55e59aeb00112a0298ce075b0d0a0ecea049ba00bc843ff773`**.

## Final verification

Authoritative evidence: `/private/tmp/plannix-closure-transfer-final/`; machine summary: [automatic-school-closures-validation.json](automatic-school-closures-validation.json).

- Exact frozen migration replay into a fresh isolated synthetic clone passed. Existing databases and prior evidence were preserved.
- Expanded real-SQL rollback-only transfer regression: 12 cancelled sources, followed by three populated destinations, yield exactly **15 active ordered bundles**, including a resource-only source and sparse link ordering. It verifies original history, manual cancellation exclusion, immutable placements/rooms/go-live, both capacity blockers, overlapping/removal saves, retry idempotency, stale lesson rejection, private history denial and stale-marker visibility.
- **9 retained calendar scenarios** cover split versions, moved lessons, A/B full-week closures, worker/public reader parity, draft CAS, status, retrospective blocking and private ACL bounds. Their preservation assertions now distinguish archived/transferred content from immutable placement fields, rather than asserting that moved planning remains active on its source.
- **142 client/route tests** and both production authentication-mode build audits passed. These include retained year-date/setup/Help/lesson recovery, transfer receipt validation, status reads and clear blockers.
- **32 rendered desktop/mobile checks**, 1365px/390px, passed with zero runtime errors. They cover FIFO A/B/C through populated D/E, complete bundles, unchanged dates/rooms, completed-source hiding, original history during uncertainty, status after reload without replay, and a genuine capacity blocker with byte-identical dated readbacks. Seven explicit applications (three rejected); no duplicate request/application. Desktop/mobile screenshots were inspected.
- Before/after **713 execution input hashes** match: **`de634a6e8bbcf85c6832c37a47418989a9880b671d81f323c011ca7e899140f1`**. Documentation and generated dist are excluded. No execution source changed after the final run. The SQL/browser transport is synthetic HTTP through shipped middleware and real disposable SQL; actual PostgREST/schema-cache remains a separate rollout check.

Original/cancellation-only results and superseded guards are historical. The old guard at `/private/tmp/plannix-calendar-commit-review/commit-automatic-school-closures.py` is explicitly retired and cannot stage or commit. Earlier transfer development failures were browser control-label and reload-timing assumptions; they are retained separately and excluded from final totals. The final run is not a rerun/claim of the historical full 881-assertion P3.5 gate.

## Clean local demonstration

**http://127.0.0.1:54711/settings/academic-year**. Synthetic Teacher A and Teacher B (A/B) each start with **Unexpected school closure, 7–9 December**, saved to the draft but unapplied. Plans A/B/C are on those dates; following 16/23 December lessons already contain D/E. No calendar application has consumed this clean preview.

1. Optionally open **Timetable** in the banner first to see A/B/C. Return to **Academic year** and click **Save academic year** once.
2. The closure week shows the holiday labels; completed A/B/C sources no longer appear below the grid.
3. Advance through Wednesdays 16, 23, 30 December, 6 and 13 January. Planning is A, B, C, D, E with its matching notes/links and each destination's own room/time. Opening the lesson shows its resource link.
4. For an uncertain result, enable **Lose holiday reply** under **Local holiday test controls** before a different future closure Save. Use the original status action; do not save again. The source remains reachable with its original planning until confirmed.
5. **Prepare synthetic eight-week blocker** fills only this disposable example's future plans; adding a closure in early January then demonstrates a clear blocker. It is intentionally a consumed synthetic scenario; use the untouched other account for another demonstration. No reset of real or existing test data is part of this flow.

Read-only clean-preview verification is `/private/tmp/plannix-closure-transfer-preview/clean-preview-verification.json`. Both accounts have the expected A/B/C/D/E sequence and saved/unapplied state, zero calendar requests/history, a false synthetic release gate, zero active selectors and disabled notifications. The test preview is separate from this clean review instance. Existing P3 and earlier previews/records are untouched.

## Backup, rollout and rollback boundaries

The agreed risk-based approach remains: the existing verified backup is accepted as an older recovery point, with later-data-loss limits understood. No fresh production backup, NAS operation or restore drill was started. No new risk requiring one was found for local implementation/review. Migration installation adds nullable metadata/empty private tables and reviewed functions; it performs no migration-time cancellation or planning transfer. Later Save is atomic, capacity-checked and archives each changed bundle before mutation.

Keep actions separate: local commit; production read-only preflight/dry run for 57 installed + exactly this migration pending; separately authorized migration and 58-migration/permission/RLS/PostgREST/tenant-denial postchecks; separate push and deployed-SHA verification; finally the operator's own live Academic year Save. There is no automatic application of already-saved holidays on deployment or page load.

Code rollback must preserve receipts, archives, markers, phase snapshots and all dated records. Do not drop columns/functions still used by readers, automatically reverse transfers, reopen dates, or restore the older database as a routine rollback. Active planning remains on destination lessons; old application code may show cleared cancelled sources. Retained originals permit a separately guarded recovery only after reviewing subsequent edits. Go-live and delivery controls are unchanged. P3.3 teacher acceptance and the prototype audit remain open. No live 16–18 December correction/application ran.
