# P1 foundation — corrected status

The current implementation and full schema report is [P1 corrected schema and validation](p1-schema-review.md). The confirmed teaching-week correction and independent occurrence-linked URL resources are now in the uncommitted P1 migration.

The older foundation narrative below describes the original delivery. Its calendar-week limitation, missing resource model, 11-table/71-only counts and failed-cycle status are superseded by the current report and [verification](p1-verification.json).

> Review update: the A/B rule is now confirmed: fully closed school weeks must not advance the cycle. Current P1 does advance it and requires correction before P2. Resource URLs are notes text, not separate resource-link rows. See [schema review](p1-schema-review.md). No implementation correction is included.

# P1 prospective timetable foundation

P1 implementation base: `76906fb2daf259a8feff8eeb5e9664e338083b07` (fresh GitHub main, 24 November 2026). This checkout is separate from `docs/timetable-history-m0`; planning documents there are preserved.

**Preview foundation only. No live historical-protection claim. Launch date unset; production provisioning, legacy records and default timetable unchanged.**

## Delivered boundary

The additive migration introduces a separate personal-organisation timeline with frozen academic-year horizon, immutable schedule bundles (version/period/line/closure rows), persistent series and occurrence identities, independent planning, sparse dated exceptions, preview selection and scoped audit.

The public SQL resolver `plannix_resolve_schedule_week(year, monday, timeline default null)` is the single new-model resolution path. It is read-only and user-scoped. It returns contract v2 with `mode: preview`, `active: false`, completeness, stable lesson IDs, frozen labels/times/rooms, resolved exceptions, title/notes, and separate schedule/plan revisions. No HTTP/UI consumer is switched. Existing old validators are untouched.

Allocation is an **internal database-only primitive** `private.plannix_p1_allocate`: no PUBLIC, anon, authenticated or service-role execution. It validates the current confirmed personal-organisation admin marker, locks the timeline, checks the expected revision, appends/seals a future version and allocates the bounded horizon transactionally. It is for disposable fixtures and later P2 review, not an enabled production publication API. `prepare` and `select_preview` share that restriction. Every browser role is denied direct DML and non-DML writes on all new tables, including TRUNCATE/REFERENCES/TRIGGER; new identity-sequence access is also denied. A TRUNCATE trigger additionally rejects controlled SQL truncation.

## Identity and conflict policy

Series identity belongs permanently to one class within one timeline. Reusing it for another class fails. Occurrences are unique by timeline/series/nominal Monday, get UUIDs at allocation, and retain those UUIDs when a future version moves the same teaching occurrence. Replacement uses a new series and new IDs; old occurrences remain superseded, and old plans are not copied. Planning references occurrence identity, never an implicit current grid position.

The P1 primitive deliberately blocks any affected planned future occurrence or exception. It does not implement P2's plan-conflict UI or an automatic merge. Empty templates are possible, but cannot silently erase planned data. All supersession is retained, not DELETE.

Room fields in new publication input must be explicit: room UUID or JSON null. No class-default/null inference. Names are frozen from same-scope catalog rows; new archived assignment fails, while the same series retaining its latest archived assignment is allowed. Old test nulls are never read or migrated. Existing class/default changes cannot rewrite frozen bundles.

## Reviewable protection boundary

All boundary calculations use the server clock in Europe/London after scope-lock acquisition. No per-lesson-end locking or scheduled freeze job.

- Initial allocation starts no earlier than server London today and within the frozen year horizon; the actual launch date remains unset because nothing is prepared/allocated in production.
- Later versions append from a future Monday. Ordinary occurrence rescheduling cannot alter baseline or currently resolved dates on/before today.
- Explicit dated exception foundation allows today; dates before today, moves into a past date, and out-of-horizon moves fail. Source and destination date protection applies. P2 must review these boundaries before activation.
- Plans have independent revisions and can represent authorized past-note editing without changing scheduling. No new teacher ownership/grants are introduced; live write paths are absent.
- Reads beyond horizon return an explicit error, never a recurring fallback or allocation. Rollover requires an explicit new year/timeline and publication; no job silently extends the horizon.

## Active selection and default timetable

`plannix_schedule_selection` has one candidate per org/year and a P1 constraint requiring `active=false`. Selection points only to a matching timeline/year/org; the old `is_default` timetable and unique-default index are not updated or duplicated. Explicit timeline reads can inspect an unselected candidate. This validates candidate selection/coexistence; **active runtime switching is blocked**, and needs P2/P3/P4 approval/code. No production activation endpoint exists.

## Personal onboarding and erasure

Production `plannix_ensure_personal_organisation` stays unchanged. Disposable fixtures exercise the proposed release sequence: existing onboarding → saved academic year/classes → controlled prepare → allocation → preview selection. After release, app/server integration may invoke reviewed successor APIs only after explicit publication. It must not enable a timetable merely because account creation succeeded.

New data cascades from the personal organisation. Immutable DELETE guards allow only a genuine organisation-root cascade (the root no longer exists), so the existing password-confirmed account-deletion route and `private.plannix_cleanup_deleted_auth_user` can remove versions, occurrences, plans, exceptions and scoped audit. Ordinary year/timeline/plan deletion is rejected while the organisation still exists. Actor IDs in scoped audit do not create an FK blocking erasure. No new deletion API or permissions are introduced. A database superuser can still disable triggers; this is not a defence against privileged operational tampering.

Year bounds are copied into the new timeline. A legacy edit to year bounds/labels does not rewrite allocated dates or historical display. Year deletion with a new timeline is blocked by the immutable cascade guard; deliberate whole-account erasure remains possible. Class/room master IDs in bundles are retained logical IDs with frozen names, not cascading catalog references. Current membership/class enrolment still controls student reads; frozen data never restores revoked access.

## Scope left to P2 and integration

Live publish/plan/exception APIs and UI; same-day mutation confirmation/audit contracts; idempotency and uncertain-response handling; plan-conflict decisions; old-client fencing; all timetable/report/print/summary consumers; active selection enablement; actual production grant preflight; launch date and approved cutover. Existing legacy writers are not claimed fenced in P1. No new polling, notifications, cover, realtime, HOD or school ownership model.

New foundational relations are guarded now. Existing authentication functions, rate limits, browser-reset retirement/proof history and issuance fences are untouched.

## Validation

Run `python3 scripts/test-timetable-p1-db.py --output /private/tmp/plannix-p1-evidence` with repository dependencies/pinned CLI 2.114.0 and Docker. It accepts no database URL/linked target and never loads repository `.env`; it builds a fresh temporary Supabase baseline, isolates its DB from networks/ports, applies the committed migration chain, runs synthetic fixtures and removes only its own resources.

Final counts, contention results and volume/query timings are recorded after verification in the accompanying evidence summary. Tests are SQL/RPC-level; no new frontend exists, so no iPhone/rendered P1 journey or production publication was exercised.

## Explicit remaining decisions / limitations

- The confirmed rule requires fully closed school weeks to pause A/B. P1 currently uses calendar Mondays and violates that rule. Correction is mandatory before P2; the new cycle acceptance test fails until corrected. This is no longer an unresolved choice of phase policy. No live consumer changed here.
- Typed local times and date-based protection are implemented; no per-lesson-end locks or conversion of exceptional wall-clock lesson times to UTC instants. P2 must reject/resolve ambiguous/nonexistent local times if it permits exceptional transition-day times.
- Candidate selection is functional and revision-checked, but active=true is intentionally impossible in P1. Activation/default routing is not tested as an enabled production feature.
- Every table is read-only to application roles; plan/exception writes in fixtures are controlled SQL, not a shipped API. P2 must add authorized, version-checked, idempotent write contracts and atomic audit for these operations, and cannot rely on the absence of browser UI for protection.
- The allocator rejects all affected future plans/exceptions, including unambiguous cases; finer preview choices remain P2. It never replays an uncertain operation automatically.
- No PostgREST gateway, actual browser login or phone/UI journey was tested for P1. Existing loopback API regression tests use their current synthetic harness. Production grants/catalog compatibility and all-consumer integration remain activation gates.

## Refined remaining estimate

P2 live publication/planning/dated APIs and UI, conflict/uncertain-result handling and legacy fencing: **7–12 engineering person-days**. P3 all-consumer/application integration: **6–10**. P4 rollout rehearsal/security/activation readiness: **3–5**. Remaining total: **16–27 person-days**, excluding review/operator delays and production execution. This is close to the previous remaining 16–26 estimate; the extra upper-bound day covers phase-policy and full live mutation-contract integration identified during P1. No new school/department ownership, cover, realtime or notification-delivery implementation is included.


## Final verification result

- Fresh disposable replay of all **46 migrations**, including this one; **71 P1 pgTAP assertions**, **172 rooms** and **84 existing timetable-session assertions** passed (327 SQL assertions total).
- **50 existing client/API tests** passed, no skips. No application bundle/frontend changes required a new production build.
- Held-transaction tests: concurrent stale expected revision rejected after first commit; 2-second lock wait timeout rolled back; a fresh explicit attempt succeeded after release; controlled fixture clock advanced while a caller waited, and the date was rechecked after acquiring the lock. Fixture clock substitution exists only inside the disposable database; it is not a client-controlled clock in the migration.
- **1,464 occurrences / 340 calendar days / 30 weekly slots**: initial allocation wall time about **611 ms**, warm owner week-read mean **4.79 ms**, authenticated week-read mean **13.28 ms** (20 reads). Occurrence relation including indexes about **1.18 MiB**. Separate Docker/psql authenticated-call wall time about 308 ms includes process overhead. Synthetic local measurements, not production or school-wide capacity/SLO evidence.
- All new table application-role write privileges, including TRUNCATE/REFERENCES/TRIGGER, denied. anon/service direct SELECT denied. PUBLIC has no table/function authority. Migration-owner allocation/setup remains controlled; authenticated receives only SELECT/read helpers/resolver.
- Functional role checks: Organisation Admin own-scope read; Staff and Read Only own-org read; Student enrolled-class occurrences only, replacement-class metadata and unrelated preview headers excluded; different personal org denied; unconfirmed resolver rejected. These are SQL/RPC role tests, not a newly deployed HTTP auth flow.
- Account erasure, rollover, preview selection CAS, immutable metadata, archived assignments, closure/cycle resolution, null/partial input, replacement identity, read-no-write and explicit horizon boundaries passed.
- All disposable containers/volumes/networks removed. Existing preview/planning worktrees untouched. No production migration/provisioning/data/settings change and no timeline activation.

[Machine-readable results, effective catalog and reviewed source hashes](p1-verification.json). The source is ready for P1 review, **not production activation**. All seven deliverable files remain unstaged and uncommitted.
