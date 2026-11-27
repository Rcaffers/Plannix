# P3.5 — effective dated sources for existing consumers

Exact base `23857f9f4e02630746b5727c3aaa6d4c429a56a7`, direct parent `b2c6592523aa379d06d070d7bbb32cc55cc9cdb8`. Separate worktree `/private/tmp/plannix-timetable-p3-part5`, branch `feature/timetable-p3-part5`. Before editing, the slice 2 commit guard verified all 21 committed file hashes/modes and the new worktree was clean at that exact base. Initial proof: `/private/tmp/plannix-p35-base-verification.json`. Changes remain unstaged/uncommitted. Release gate closed, launch unset, notifications disabled.

## Data-source boundary and presentation

Class Monitor, its existing Excel export/printing, and the morning summary preview now resolve the same v3 dated source used by Home/Timetable. Production calls omit an explicit timeline. Only an explicit scoped `not_activated` or `scheduled`, `active: false`, empty-lessons response permits the existing legacy journey. Errors, incomplete/unknown states, wrong year/week/organisation, malformed days/planning and mixed timeline/revision results fail closed. Weekend-only ranges still confirm their containing week before choosing a source. Report export/print are disabled on failure; filters remain available for Retry report. Account/year changes reject late responses. Empty inactive years retain the original setup guidance, without a new load-error flow.

Rows use each occurrence's resolved date, frozen class/period/room, title, notes and active links. Repeating placement keys and current class/room labels cannot rename or relocate those lessons. Class choices retain saved identities and add discovered published identities; row/export class names use per-date frozen values. Wednesday split weeks preserve Monday/Tuesday's earlier schedule and planning; moves/swaps follow resolved dates and identities. Cancelled lessons retain planning/links in the data and use the existing Lesson not held row style; the workbook keeps their title/notes in the existing columns. Saved closure dates use dated source labels rather than today's editable holiday list. School/public calendar separators retain their existing grouped-range wording and Excel categories, including weekend portions; ranges clip at published version boundaries. No repeating phantom lesson or planning is invented for a closed date. The server's calendar-counted A/B phase drives summaries.

This is a data-source change. Stylesheets, timetable cards, lesson editor, button labels, navigation and responsive/print rules are unchanged. The six workbook columns, two sheets, literal-text/date cells, widths and filenames remain. Monitor/Excel did not previously display time/room columns and morning summaries did not show notes/links/rooms; no such fields are added. Underlying time/room/planning values are checked against dated readbacks. The summary retains P1/P2 ordering, class/title/PPA and events; cancellation removes teaching occupancy without transferring planning.

The sole approved wording correction replaces Class Monitor's obsolete archive-limit note with: “Read-only lessons from the saved dated timetable. Published lessons use the schedule and labels saved for each date.” The operator explicitly approved this correction before implementation. Exact-base/current visual comparisons normalize only this approved note and use identical synthetic values. No other visible wording or control change was approved or introduced.

## Worker and detail access

The existing service-role-only `public.plannix_morning_summary_snapshot(uuid,uuid,date)` remains the worker entry. It confirms the target account and verifies its authoritative personal organisation/membership and the exact year boundary before reading anything. There is no caller-supplied organisation selector. The legacy result carries the explicit inactive/scheduled decision; JavaScript rejects absent, unknown or malformed source discriminators on worker and detail paths. It uses the same effective-selection decision and dated projection, including frozen closures, cancellations, moves and swaps. The existing reference snapshot resolves only a job belonging to that target user, then calls the same daily snapshot. Unknown/foreign references fail. The detail service still authorizes the verified server session, installation, policy versions, original reference and current per-field consent before and after resolving the snapshot; its output shape/limits are unchanged.

Exact worker RPC access remains:

- `plannix_claim_morning_summary_pilot_jobs`: configured pilot, bounded jobs, saved personal year, current bound session/device and eligible delivery window.
- `plannix_morning_summary_snapshot`: confirmed target owner's personal year; resolves one complete dated week plus only that date's owned events. The existing legacy snapshot also resolves a complete week. The summary transformation selects the requested date and excludes cancelled teaching; notes/links never enter the generic push or consent-filtered detail format.
- `plannix_morning_summary_device_hashes`, `plannix_claim_morning_summary_device`, `plannix_morning_summary_dispatch_seconds`: existing user/date/lease/device/version and fresh session/preference/window checks.
- `plannix_finish_morning_summary_device`, `plannix_finish_morning_summary_job`, `plannix_push_remove_expired_device`: existing claim/attempt and subscription-version bounds.
- `plannix_morning_summary_notification_snapshot`: only the requested user's saved job reference. The separate detail authorization RPC still gates authenticated detail display.

The application worker retains its existing **trusted service credential**. It is not an organisation-isolated credential: a trusted server can request another confirmed owner's valid owner/year pair through the existing service RPC. The tested tenant boundary denies mixing the intended owner with another organisation's year/timeline or using another owner's real notification reference. Browser/anon roles cannot execute worker snapshots; service/browser roles cannot execute the new private week helpers. No general timetable-reader EXECUTE grant is added to the worker. This distinguishes RPC scope enforcement from the broader trust of the service credential; production credential/transport certification remains P4.

The snapshot is read-only and not lease-bound; delivery dates come from the existing bounded job claim. Apply this migration before running the upgraded worker: unannotated legacy snapshots intentionally fail closed. No notification enablement, consent, device registration, polling or dispatch setting changes. All local data and identities are synthetic; real delivery stays disabled. Generic notification title/body and the opaque routing reference are unchanged.

## Migration and catalog comparison

Additive `20261127120000_add_effective_summary_source.sql`, SHA-256 `7e6216ac9a93beb066fb6a6de2d1652691999521e61767f494b74c76e3f56343`.

Five existing bodies change, retaining each signature, owner, security mode, search path, timeout settings and EXECUTE ACL:

- `public.plannix_morning_summary_snapshot(uuid,uuid,date)`.
- `private.plannix_claim_morning_summary_pilot_jobs_at(timestamptz,integer,uuid)`.
- `private.plannix_claim_morning_summary_device_at(uuid,date,uuid,text,bigint,uuid,timestamptz)`.
- `private.plannix_morning_summary_dispatch_seconds_at(uuid,date,uuid,text,uuid,bigint,uuid,timestamptz,interval)`.
- `public.plannix_authorize_morning_summary_detail(uuid,text,uuid,uuid,uuid)`; the v2 entry still delegates to this body and retains its policy-version checks.

Only the legacy holiday predicate changes in the four live claim/device/dispatch/detail gates. All other identity, pilot, lease, subscription/session, preference, consent, policy and delivery-window conditions remain. The retired unrestricted claim entry remains revoked and unchanged. Six owner-only private helpers are added:

1. `private.plannix_p35_check_scope(uuid,uuid)` — confirmed personal-owner/year check.
2. `private.plannix_p35_resolve_schedule_week(uuid,uuid,date,uuid)`.
3. `private.plannix_p35_read_schedule_week(uuid,uuid,date,uuid)`.
4. `private.plannix_p35_read_lesson_week(uuid,uuid,date,uuid)`.
5. `private.plannix_p35_legacy_summary_snapshot(uuid,uuid,date)` — exact prior snapshot, used only after explicit inactive/scheduled selection.
6. `private.plannix_p35_summary_day_open(uuid,uuid,date)` — shared effective-calendar eligibility for all live worker and detail gates; only an explicit inactive/scheduled decision uses legacy holiday rows.

The three reader helpers copy the reviewed installed reader bodies at migration time, replacing ambient authenticated-user checks with the explicit checked owner/year boundary. They are invokers executed only inside the existing owner-definer snapshot. The legacy snapshot copy retains its definer mode; every helper has an empty search path and no PUBLIC/anon/authenticated/service-role EXECUTE. No JWT claims or RLS context are impersonated. Exact reader parity assertions cover the returned labels, plans, links, calendars and revisions. Future reader migrations must review these private copies as well; the pinned manifest/base comparison makes that dependency explicit.

All 54 committed migration files byte-match the exact base before the additive migration. Catalog comparison checks existing routine security/ACLs and table/column grants, ownership/RLS across 123 tables and 31 roles: no policies, tables, columns or existing grants change. No new public routine or public EXECUTE grant. This is disposable evidence, not production certification.

## Final P3.5 review

**The full automated gate passed on the exact reviewed inputs.** Authoritative evidence: `/private/tmp/plannix-p35-handoff-reviewed/`; [machine summary](p3-part5-validation.json). The separate local preview below is ready for human review. No blocking finding remains in the tested consumer paths; teacher/release acceptance is not inferred.

Run from `/private/tmp/plannix-timetable-p3-part5`:

```sh
/usr/bin/caffeinate -i python3 scripts/test-timetable-p3-part5-db.py --output /private/tmp/plannix-p35-handoff-reviewed
node scripts/test-reports-browser.js
node scripts/test-notifications-browser.js
node scripts/test-server-auth-bundle.js
```

The two additional `node --test` commands and all five supplementary exit codes are recorded verbatim in `additional-commands.json` and `exact-input-verification.json`. Every command exited **0**. The single full run passed **881 SQL assertions**: 706 retained dated/draft/lesson assertions, 33 new P3.5 contracts and 142 retained summary preference/delivery/pilot/session/detail assertions. The full 172-entry P3.3 accounting is retained. Both HTTP authentication modes, held transaction/date/publication races, account erasure and unique disposable cleanup passed.

Rendered coverage passed **45 P3.5 checks and 16 same-data before/after comparison pairs** at desktop 1365px/mobile 390px, DPR 1 and 100% zoom. Pairs cover Monitor and summary with ordinary, empty-year, grouped school-closure and public-holiday data. Only the approved Monitor note is normalized. Existing layout, text/control ordering, dimensions and responsive flow match. Workbook checks preserve two sheets/six columns, frozen planning and literal-text cells. PDF checks use the existing print output. Separately, the retained Reports harness passed 37 assertions at 13 widths and inspected 10 A4 pages; the Notifications harness passed its existing flows at eight widths. Screenshots were inspected on desktop and mobile.

Retained rendered checks also passed: **71 P3.3, 14 routing, 53 dated editor, 32 dated actions and 26 timetable sizing pairs**. No stylesheet, ProjectCard, DatedTimetable, Home or production router source changed. The same execution inputs passed **179 client tests**, **33 summary-server tests**, and both production authentication-mode build/audits, excluding local preview entries and controls. No repeated historical totals are added.

SQL/readbacks cover earlier Monday/Tuesday schedules, frozen class/time/room, notes and links across Wednesday publication; calendar-counted A/B phase and full/partial holidays; cancellation with retained content; moves/swaps retaining UUIDs, own rooms and resource associations; wrong-owner/year/timeline and foreign real-reference denial; exact authenticated-reader/worker parity; scheduled legacy selection and incomplete active source rejection. A rollback-only synthetic selector fixture exercises the default active source without opening the release gate or activating a real planner. Contradictory saved/live calendar fixtures prove published-open days remain eligible through pilot claim, device claim, final dispatch and v2 detail authorization, while published closures prevent claims. Existing session/device/pilot/consent restrictions remain exercised.

The fresh exact-base comparison byte-matches all **54 committed migrations** to `23857f9f4e02630746b5727c3aaa6d4c429a56a7`, pins the additive migration hash above, and verifies the five existing-body/six owner-only-helper inventory. Existing routine security/ACLs and all existing table/column grants, ownership and RLS match across **123 tables and 31 roles**; zero policies added/changed/removed. See `exact-base-comparison.json`, `base-permissions.json`, `final-permissions.json` and `permission-comparison.json`.

Before/after manifests cover **652 execution inputs**, excluding documentation, generated dist and CLI temporary files. Both have SHA-256 **`5ebce391852073d6b939f135449060855efcd2500f526f876e86dfe9b5baa6bb`**. `exact-input-verification.json` records the command, exit 0 and unchanged inputs. This identifies tested uncommitted sources, not a new commit. The full run's database/container, volumes and network were cleaned up and verified. The independent preview remains running.

`development-history.json` retains original failing, interrupted and focused/superseded evidence separately. These include fixture/driver assumptions, the empty inactive-year guidance fix, explicit worker legacy discriminator, weekend-only source selection, effective calendar checks in all live gates, and grouped closure presentation. Failed/interrupted runs are not counted as passing; historical focused passes do not replace this full run. Their own disposable cleanup status is recorded. Final whitespace and changed-file secret checks pass.

Worker claim/snapshot/detail SQL is exercised against the real disposable database. Summary-server service/route tests use mocked Supabase transport; retained schedule/lesson HTTP tests use loopback SQL transport through shipped middleware. These checks do not exercise actual PostgREST or external push delivery.

P3.3 teacher acceptance remains deferred and pending before release. Signup, email confirmation and actual PostgREST/schema-cache remain P4. Automated identities/sessions and SQL HTTP transport are synthetic; shipped middleware and real disposable SQL/RLS/functions are exercised. No production access/change, staging, commit, push or activation.

## Local synthetic review

[Current local preview](http://127.0.0.1:65050/reports). Teacher A is selected initially. In Class Monitor choose Year 9 English and 7–11 December 2026: Monday/Tuesday retain the earlier labels/planning, Wednesday uses the newer frozen class, and Thursday/Friday show saved INSET closures. Extend to 18 December to see the retained cancellations. Use Export Excel and Print with their existing controls. No time/room columns have been added to the established report format; compare those fields in Timetable through the banner link. Teacher B provides the A/B example.

The banner's Morning summary preview link opens the existing Notifications page. Choose 7, 8 and 9 December to compare the split; 10/11 December are closed. The ordinary notification/preferences UI is present, with local writes and delivery disabled. The local wrapper is labelled synthetic and uses explicit timeline reads without a live selector. Production uses the default effective-selection reader. This local fixture is not a real notification worker or PostgREST rehearsal.

[Same-data before/after comparison](http://127.0.0.1:65050/__p35/compare) renders the exact-base and updated consumers with identical values, including empty setup and grouped school/public closures. Desktop/mobile screenshots and read-only checks are in `/private/tmp/plannix-p35-handoff-preview-check/`; they verify routes, dated planning, unchanged responsive fit, disabled notification controls and cross-owner denial. Safety readback is `releaseReady=false`, zero active selections and `notificationsEnabled=false`. No lesson mutation was applied in that preview check.

This separate preview remains running; its own resources will be cleaned when stopped with `python3 /private/tmp/stop-plannix-p35-handoff-preview.py`. The guard's process identity was checked without signalling it. Do not stop during an unresolved lesson action/save. Earlier P3.5 previews are superseded review targets and left intact for any existing local recovery; P3.3/P3.4 previews are untouched. No hosted preview or tunnel is used.
