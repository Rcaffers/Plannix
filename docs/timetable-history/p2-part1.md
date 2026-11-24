# P2 Part 1: activation and publication contracts

Implementation base: `ee4c40ec01165d9f946fd520439a91657b0f6860`, isolated branch `feature/timetable-p2-part1`. P1 migration and planning documents are unchanged. This stage does not activate the application or establish live historical protection.

## Delivery boundary

The new timeline starts empty. Preparation does not select it, modify a legacy default, copy sessions or reinterpret nulls. Initial publication uses a future Monday and allocates only from that date through the frozen horizon. A new read before the first effective week returns `before_effective` with no lessons; an unpublished timeline returns `empty`. Missing activation returns `not_activated`; an armed future cutover returns `scheduled` on default reads until its London effective date. Explicit timeline reads remain previews before cutover. None falls back to test data. Out-of-horizon and unauthorized/incomplete reads fail explicitly. A later version preserves earlier dates, metadata, IDs and plans through the P1 allocator.

Initial publication is deliberately future-Monday-only in this API. Supporting a midweek initial launch is deferred for explicit review, rather than inferred from a browser date. No launch date is set here. Dates use server Europe/London after waiting for locks. Same-day dated mutations, plan/resource writes, moves/swaps/cancellations and collision handling remain Part 2. Existing UI/read consumers remain unchanged until P3.

Activation requires a sealed publication, an explicit cutover matching its first effective date, scope/revision/dependency checks, and the database release gate. The gate is inserted **false**, has no app-role privileges and has no HTTP setter. It must remain closed until Part 2, P3 and P4 pass separate review. A successful activation transaction atomically arms one selection with its persisted `effective_from` date. The default new-reader selection and scoped legacy fences become effective together when the server London date reaches that boundary, without a job. Before then, ordinary legacy saves and the existing legacy GET/display path continue unchanged. The new API supplies `scheduled`, not a silent legacy fallback; P3 must keep the existing planner selected until the boundary. It does not create or change a legacy `is_default`. Active timelines cannot be silently switched or deactivated by the P1 preview helper.

## Migration and storage

`20261124130000_add_schedule_activation_publication.sql` is additive. It adds four private RLS-enabled tables:

- `plannix_schedule_release_gate`: singleton boolean PK/check, ready boolean NOT NULL default false. Operator-controlled release prerequisite, not a client feature flag.
- `plannix_schedule_epochs`: organisation UUID PK/FK CASCADE; nonnegative bigint revision. Transactional handover dependency for legacy/catalog writes, including direct table paths.
- `plannix_schedule_previews`: UUID PK; scoped org/year/timeline FKs CASCADE; verified actor UUID; action; candidate JSON and validated allocation/affected counts; SHA-256; timeline/selection revisions; source digest; 15-minute expiry; consumed operation ID. Contains no copied legacy lessons.
- `plannix_schedule_requests`: PK organisation/actor/request UUID; scoped org/year/timeline FKs CASCADE; action/payload identity, transaction xid8, timestamp and committed JSON result. Actor has no Auth-user FK; personal-org erasure removes associated records through scope FKs.

All four revoke ALL, including TRUNCATE, from PUBLIC, anon, authenticated and service_role. They have no client read policies. Narrow empty-search-path SECURITY DEFINER entry points recheck confirmed personal-owner/admin authority. Authenticated can execute these entry points; anon/service_role/PUBLIC cannot. Ordinary callers cannot enable the gate, forge a preview/receipt, edit its candidate, truncate the ledger, or directly write P1 scheduling rows. Existing table ACLs and RLS policies are preserved. The new selector date inherits existing SELECT/RLS scope; it grants no new table access. Authenticated receives execution of the two narrow legacy lock/fence hooks and a read-only London-date helper; other private P2 helpers remain owner-only. The date helper is needed by the invoker reader and reveals only the current business date. Privileged owner/superuser maintenance is outside the ordinary app-role guarantee.

The migration adds `effective_from date` to the existing selector, requires a date when armed, and replaces the P1 selection `active=false` CHECK with its guarded activation contract. The stored `active` bit means authorized/armed; runtime effectiveness additionally requires the cutover date to have arrived. It changes only the selection branch of the existing P1 guard; all other P1 guards remain. Existing invoker legacy RPC definitions are patched to acquire the common entry lock before their existing row locks; signatures, invoker mode, search paths and ACLs remain intact. The migration fails if the expected function body/guard is absent.

## HTTP and RPC contracts

All `/api/planner/*` routes use the existing `requireSupabaseAuth` implementation and user-scoped request client: server-managed cookies/Origin/CSRF/expected-session in server mode, verified bearer identity in bearer mode. No service-role proxy.

| Endpoint | Contract |
|---|---|
| POST `/prepare` | academicYearId, requestId → new empty timeline/revision receipt; identical request is idempotent |
| POST `/preview` | academicYearId, timelineId, previewId, action activate/publish, expectedRevision, expectedSelectionRevision (explicit null if absent), candidate → hash, expiry, revisions and validated occurrence/affected counts |
| POST `/commit` | academicYearId, previewId, requestId, candidateHash → durable selection/version/revision/cutover/selectionState receipt, confirmed by a separate status RPC |
| GET `/requests/:id` | academicYearId → committed result or `not_confirmed`; the latter is not proof that a previously uncertain request failed |
| GET `/week` | academicYearId, weekStartDate, optional explicit timelineId → new-model-only v2 resolver result |
| GET `/conflicts` | academicYearId, timelineId, effectiveFrom → owner-only occurrence IDs/dates and plan/resource/exception presence, without plan bodies |

Full paths use the `/api/planner` prefix. Publication candidate: effectiveFrom, cadence, anchorMonday, periods, lines, closures (P1 metadata shapes). Activation candidate: cutoverDate. Preview validates the real P1 allocator in a rolled-back subtransaction. It leaves no version/occurrence rows; PostgreSQL's audit identity sequence may have harmless gaps. It is a POST operation, not a materialising GET. No stable lesson IDs are promised before committed publication.

A new publication requires a Monday strictly after London today, in horizon and after the previous boundary. Affected future plans, nonremoved URL resources or exceptions conservatively block publication; no merge or reassignment occurs. `/conflicts` identifies them for later P3 presentation. Publication rechecks after locks, so a plan added after preview still blocks commit. Continuing lineage keeps UUIDs; replacements require distinct lineage and cannot inherit plans by slot coincidence.

Receipts are keyed by verified actor/organisation/request. Same ID and payload returns the original result; changed payload is rejected. A preview is consumable once. Mutation and receipt commit together. Receipts identify their target timeline, not another selected timeline in that year. `selectionState` is `unselected`, `scheduled` or `effective` at commit; a later status read returns that original result, not a fabricated current-state receipt. Use the current reader for current effectiveness. The HTTP route checks visibility through a second RPC transaction before reporting confirmed success. Loss of response/status produces 503 with readback instructions. Neither route nor transport retries the mutation or creates a replacement operation ID. Status is reauthorized each time. Clients must retain the original operation ID and context; P3 will provide the recovery UI.

Domain invalidation/release errors use HTTP **422**, deliberately separate from the shipped transport's session-mismatch **409** handling. The custom DB `P2001` legacy-fence rejection is also mapped to 422 in the affected existing routes. Lock timeout is 503/unconfirmed and requires status readback, since another identical operation may still be committing. Authentication middleware/statuses are unchanged. Older clients show a save error rather than success; a matched P3 client is required before activation.

## Serialization and legacy fence inventory

Common order for normal personal-owner requests: per-organisation advisory transaction lock → year → timeline/selector → bundle/catalog/occurrence rows. Locks time out after two seconds. Authentication is derived from the existing confirmed personal-organisation marker/admin policy, not client claims about ownership. Preparing another year does not globally disable inactive test scopes.

The lock and date-aware entry fence are acquired before the first row lock in these existing invoker RPCs: save academic year, save classes, save layout, apply session batch, remove dated override and atomic room deletion. SQL recurring/dated wrappers pass through the batch function. Directly callable `private.plannix_reconcile_session_collection` now takes the same entry lock/fence, including empty reconciliation. No-op restore/batch paths are rejected after cutover even if they would change no rows. Room deletion takes the common lock and rejects through the class-default row guard only when it would affect protected defaults. Existing admins who can use legacy saves are serialized even if they are not the personal owner; their marked scopes are locked in deterministic order. Direct DML enters BEFORE STATEMENT triggers first. BEFORE ROW triggers check both old/new scope, not just the destination.

Fenced tables: academic years, terms, holidays, classes, timetables, weeks, periods, session collections, sessions and session teachers. Year-only and timetable/session-only children resolve scope through their parent. Room catalogue writes remain possible because frozen history does not join current names/status; they invalidate dependent previews. Atomic room deletion that would clear defaults in a protected year is rejected/rolled back rather than partly changing defaults. Class-enrolment/current membership reads remain live and unchanged.

TRUNCATE has no row scope: its statement trigger locks all affected personal scopes, invalidates previews and rejects it if any date-effective protected scope exists. New-model ordinary TRUNCATE remains denied as in P1. Organisation-root erasure is explicitly allowed to cascade; an ordinary year/settings delete is not an erasure bypass.

A legacy save holding the entry lock blocks activation. After it commits, its epoch/catalogue change invalidates the old activation preview. If future activation wins, the waiting ordinary legacy save still succeeds before cutover. At/on the cutover date it is rejected; a lock wait crossing the date boundary rechecks and rejects without partial writes. The earlier immediate-fence behaviour was a confirmed review defect and is corrected. A readiness/validation/transaction failure leaves both selector and fences unchanged; real legacy saves remain usable. Already committed activation cannot automatically fall back to mutable legacy readers on a read error.

## Limits and next gates

The release flag alone is insufficient authorization to launch. P3 must route every historical consumer to the new resolver and reject/replace legacy editing journeys; this stage deliberately leaves the current planner UI intact. The existing P1 preview resolver remains available, but new consumers must use `plannix_read_schedule_week` for active/empty/before-effective semantics. No activation occurs through provisioning. Authorization is repeated after lock waits; a revoked role cannot use an earlier authorization check. A missing gate row fails closed. Scheduling cancellation/rescheduling of an armed cutover has no ordinary API in Part 1 and must not be simulated by resetting data or editing protected pointers.

Part 2 must supply individual planning/resource CAS, dated exceptions, collision serialization, explicit operation semantics and uncertain-result recovery. P3 must enforce client context/draft handling; this stage's server scope/session checks are not a rendered UI race test. Fresh signup/email confirmation and complete first-time setup are the P4 release gate, not claimed by the synthetic identity transport tests.

Expired previews are rejected but retained. A bounded retention/maintenance policy can be reviewed before sustained real usage; no new scheduled job was introduced. Owner-level operational SQL, including disabling triggers, is not fenced by app-role guarantees. Account erasure remains deliberately destructive; test-planner cleanup is a different, separately authorized operation.

Remaining estimate: Part 2 **5–8 person-days**, P3 **7–12**, P4 **3–5**; **15–25** remaining plus review/operator time. P3 was previously 6–10: the explicit fences mean its Settings/draft integration must include reviewed catalogue write adapters, not just reader/UI switching. Class/year/layout legacy saves remain blocked after activation until those paths are adapted. That work is not quietly added to Part 1. This assumes personal accounts, conservative publication conflicts and no legacy import. Adding rich conflict reconciliation or midweek initial publication requires a revised estimate. Stop/review after this Part 1.

## Review findings and evidence

Review against exact P1 base `ee4c40ec01165d9f946fd520439a91657b0f6860` found and corrected:

1. **High — premature cutover:** an armed future selection previously fenced all legacy saves immediately. Persisted date-aware activation now preserves ordinary saves and the teacher's existing GET response before cutover. Default new reads report `scheduled`; explicit previews remain separate.
2. **High — incomplete entry coverage:** the authenticated private reconciler and no-op restore/helper paths could miss row-based safeguards. Both scope-aware entry guards and existing row/statement fences now participate. Nine ordinary save/restore/helper/room-delete paths are tested before cutover, and eight scope-wide RPC/helper entries plus protected room-default deletion after it.
3. **Medium — stale authorization:** new definer mutations previously checked rights before the advisory wait only. They now reauthorize after waiting/locking. A held-lock role-revocation regression must reject without creating a timeline/receipt.
4. **Defensive security — missing gate:** NULL/missing gate state previously did not fail closed in every check. Explicit false handling now denies it; app roles cannot change or truncate the gate.
5. **Medium — misleading receipt:** publication for an unselected candidate could report another timeline's active state. Target-scoped receipt fields and explicit selectionState now distinguish scheduled/effective/unselected results. Stored receipts remain immutable historical confirmation.

The invoker reader now uses a narrowly granted date-only helper, rather than requiring app access to owner-only clock internals. It grants no access to private table contents or mutation helpers. No Part 2 API was added.

Current validation summary: [p2-part1-validation.json](p2-part1-validation.json). The original 413-assertion sign-off is superseded by this review's expanded run; updated counts, migration hash and artifact path are recorded below. The expected policy result remains zero additions/changes/removals. Existing table and old-column ACLs, function ACLs/security settings and owners are compared; the sole intentional added existing-table column is the selector date, whose SELECT follows the existing policy.

Actual PostgREST/schema-cache integration, fresh signup/email confirmation and rendered P3 routing remain release checks. In particular P3 must use the explicit scheduled/effective handover contract, keep the legacy planner before cutover, and never treat an unavailable read as permission to fall back. This stage does not implement that UI or claim live historical protection. Pending-cutover cancellation/rescheduling is not supplied as a backdoor; production activation remains closed. Expired preview retention is still a pre-release maintenance decision.

### Final reviewed result

**Pass for Part 1; no remaining Part 1 blocker. Production activation remains closed.** This supersedes the original implementation sign-off.

- **432 SQL assertions** passed: P1 foundation 71, P2 contracts 65, required cycle 9, resource/metadata 31, legacy rooms 172 and legacy sessions 84. All nine pre-cutover legacy paths, unchanged teacher GET response, eight post-cutover entries, protected default deletion, direct cross-org RPC denial and receipt truthfulness passed.
- **108 API/auth/client regressions**, two supported-layout checks and four HTTP test results (both auth modes plus recovery mapping) passed, with no skips in the disposable HTTP run. A deliberately lost committed response is resolved by GET receipt readback with exactly one mutation call. Failed confirmation/rollback cannot announce success. Local inspection of installed `@supabase/postgrest-js` 2.112.4 confirms RPC defaults to POST and its retry logic excludes POST for network and HTTP errors; real PostgREST transport remains a P4 gate.
- All concurrency cases passed: legacy-first invalidates activation preview; future-activation-first permits ordinary pre-cutover saves; a save waiting across cutover rejects; competing activations/publications have one winner; exact duplicates share the receipt; changed IDs/payloads reject; authorization revoked while waiting rejects; lock/date failures leave no partial records. No freezing job is needed.
- **Policies: 0 added, 0 changed, 0 removed.** Raw/effective grants, old column privileges, ownership and RLS flags match for **112 existing tables across 31 roles**. Existing routine ACLs/owners/security mode/search paths also match. The added selector `effective_from` column inherits the existing authorized SELECT/RLS scope. All four private control tables still deny app-role privileges, including TRUNCATE.
- Compared with P1, eight existing definitions change: six public legacy RPCs, private reconciliation, and the P1 selection guard. Their signatures/security/grants are preserved. Compared with the pre-review Part 1 diff, the additional authenticated execution grants are only the scope-aware `private.plannix_p2_before_legacy(uuid,uuid)` and pure date-reader `private.plannix_p2_london_today()`. The existing one-argument lock hook remains granted; every other private P2 helper remains owner-only. The six public P2 RPCs remain authenticated-only and enforce confirmed ownership/scope (or existing read RLS for the invoker reader).
- Disposable account-erasure and cleanup checks passed. Workload reuse: 1,464 occurrences, approximately 0.57 s allocation and 11.4 ms mean authenticated inner-resolver read on this machine; not an HTTP latency promise. No production queries or changes occurred.

Artifacts: `/private/tmp/plannix-p2-review-final/` (base/final permissions, new functions/security catalog, SQL/HTTP/race logs and cleanup result). Migration SHA-256: `91e7c3ff552ae63de5cd9217a9b5b30c35df8e2752d2b360d620684f7c0f0861`. Full machine summary is linked above. P1 migration/planning documents remain unchanged.

Actual PostgREST transport, fresh-account signup/email confirmation and P3 rendered default-source routing remain explicitly unrun release checks. P3 must honour scheduled/effective state before activation is released; merely switching on the stored bit is unsafe. No scheduling/planning exception API, real activation, reset or deletion was introduced. Existing legacy platform grants are preserved, not certified as a complete production security audit.

Changed files (all unstaged/uncommitted):

- `server/app.js`
- `server/routes/academic-year-routes.js`
- `server/routes/class-routes.js`
- `server/routes/class-routes.test.js`
- `server/routes/room-routes.js`
- `server/routes/timetable-layout-routes.js`
- `server/routes/timetable-session-routes.js`
- `docs/timetable-history/p2-part1-validation.json`
- `docs/timetable-history/p2-part1.md`
- `docs/timetable-history/release-plan.md`
- `scripts/test-timetable-p2-db.py`
- `server/routes/schedule-routes.database.test.js`
- `server/routes/schedule-routes.js`
- `supabase/migrations/20261124130000_add_schedule_activation_publication.sql`
- `tests/timetable-p2/README.md`
- `tests/timetable-p2/catalog.sql`
- `tests/timetable-p2/contracts.sql`
- `tests/timetable-p2/races.py`
