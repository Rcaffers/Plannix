# P3.4 slice 1 — everyday dated timetable, plans and resource links

Exact base: `504e34f3d2dbf99a8e3119eab5f749785638472b`; direct parent `9084623e29a8ecceae636fc874044debc152b35e`. Before implementation the local P3.3 guard verified the reviewed commit's 63-file list, file hashes and modes. Isolated worktree `/private/tmp/plannix-timetable-p3-part4-slice1`, branch `feature/timetable-p3-part4-slice1`. Changes remain unstaged and uncommitted. Release gate closed, launch unset, notifications disabled. Reference: committed [P3 plan](p3-plan.md).

**Current authoritative review:** [Final P3.4 slice 1 review](#p34-sizing-review). Earlier verification and preview details below are historical; the updated review URL is **http://127.0.0.1:60134/timetable**.
## Delivered boundary

Home and Timetable use the v3 reader to choose the effective source. An explicit server `not_activated` or `scheduled` response preserves the legacy journey until go-live; failed, incomplete or wrong-scope reads block rather than falling back to legacy planning. No selector or activation is enabled. The synthetic preview reads an explicit timeline only and labels itself as unactivated; its entry and controls are excluded from production bundles.

The existing ProjectCard supplies the grid, week chooser/arrows, responsive single-day view and keyboard lesson buttons. Per-date frozen class, period and assigned-room labels come from the resolved lesson, with a union of frozen period ranges across a mixed week. Registration, break and lunch rows retain their per-date labels/times. Saved closures label the affected dates. Cancelled retained lessons are listed separately for access to their original content. Live class/room catalogues do not rename the dated grid.

Lesson details reuse the familiar dialog styling, Lesson title, Notes and Save lesson controls, adding resource-link fields. Saves target the occurrence UUID and full expected revisions, never a rendered class/range/slot key. Unchanged plan fields are omitted from resource-only mutations; unchanged resources (including sparse ordering) are omitted from plan-only mutations. Resource update/remove operations retain association IDs and use resource revision checks. Empty notes do not prevent saving a resource link.

Local recovery is scoped by verified account, organisation, academic year, timeline and occurrence. Navigation and closing the dialog retain work; session storage supports reload recovery, and a shared scoped model retains in-flight operations and edits across SPA navigation when storage fails. Storage failure blocks further mutations until recovery succeeds. Browser/tab closure can lose session storage; this is not durable cross-device storage. Account erasure clears the affected organisation's local lesson recovery only.

Every save reads the current lesson first, then uses the existing preview/commit protocol. Confirmed success closes the modal, refreshes the dated card and returns keyboard focus to the same occurrence button; failures leave the modal and edits in place. A late completion cannot close a newer editor or steal its focus. Intervening edits reject without overwriting saved content. The teacher can display the current saved lesson and explicitly keep their local edits after reviewing it. A lost/unknown commit retains the original request and offers Check saving status; not-confirmed never authorizes replay or a new mutation ID. Closing the dialog retains that status action on the timetable.

## Backend and authority

Additive migration `20261126120000_add_dated_week_presentation.sql` extends only `public.plannix_read_lesson_week(uuid,date,uuid)` with server UK date, frozen horizon start, per-date period/closure presentation and authoritative calendar-counted A/B phase. It uses the reader's invoker RLS over published versions and closures; owner-only draft helpers are not granted to readers. The v2 reader and all mutation contracts stay unchanged. Existing public workspace authorization determines whether editing controls are available; all writes still enforce the existing confirmed marked personal-owner authority in SQL.

The exact-base catalog comparison byte-checks all 53 committed migrations. It pins the new migration SHA-256, expects exactly the one changed existing body and preserves its signature, owner, security mode, search path and execution ACL. Existing table/column grants, owners and RLS across 123 tables and 31 roles are compared; no new policy/table/column/grant is intended. Production certification remains P4.

## Historical verification and local review

**Historical first-slice gate (superseded by the save-and-close follow-up below).** [Machine summary](p3-part4-slice1-validation.json). Authoritative evidence: `/private/tmp/plannix-p34-review-complete/`. From this worktree:

```sh
python3 scripts/test-timetable-p3-part4-db.py --output /private/tmp/plannix-p34-review-complete
node --test src/utils/datedTimetable.test.js src/utils/plannerDates.test.js src/utils/plannerWorkspace.test.js src/utils/personalDraftAdapters.test.js src/utils/plannerApi.test.js src/utils/academicYear.test.js src/utils/academicYearApi.test.js src/utils/setupProgress.test.js src/utils/setupGuidance.test.js src/utils/classPersistence.test.js src/utils/timetableLayoutPersistence.test.js src/utils/accountDeletion.test.js src/utils/serverAuthTransport.test.js
node scripts/test-server-auth-bundle.js
```

All three commands exited 0. **706 SQL assertions** = 684 retained + 22 dated-reader assertions, with the complete 172-entry P3.3 mapping still executed. **132 client tests** include 20 new dated projection/editor/recovery tests. **31 new rendered desktop/mobile checks**, **71 retained P3.3 checks** and **14 Settings routing checks** pass. Counts are from one run, not added across retries. Both bearer and server-session HTTP suites pass for dates and dated content, including real rollback, lost-reply receipt recovery, stale CAS and resource-only update/remove without changing the plan revision. Held transaction/date/publication races, account erasure and unique disposable cleanup pass. Both production authentication-mode builds/audits exclude synthetic accounts, local failure controls, facilitator markers and fixture endpoints.

The Wednesday tests preserve earlier Monday/Tuesday rows, occurrence IDs, plan rows and resource association IDs/values; Wednesday uses the newer frozen schedule. The dated reader's phase matches the authoritative allocator after partial/full closures, and the rendered A/B label advances without restarting at the version boundary. Dated saves are read back against the intended Tuesday UUID, with Monday/Wednesday unchanged. Desktop Enter/Shift-Tab/Escape and focus return, mobile day navigation, failed save/reopen, page/week navigation and reload recovery pass. Uncertain saves read the original request after closing/reloading and after an initially unconfirmed status, with exactly one mutation. Incomplete reads never fall back to legacy planning; editing-access failure preserves read-only dated content.

Screenshot review found and fixed a class-name width problem caused by three competing heading columns. Frozen period/room details now share the existing metadata column, with a rendered width/height regression check. The local harness imports the shipped accessibility stylesheet. Final desktop/mobile screenshots are in `dated-browser/`; these are synthetic screenshots, not teacher acceptance.

The catalog comparison verifies all 53 committed migration bytes against the exact base and exactly one changed existing signature: `public.plannix_read_lesson_week(uuid,date,uuid)`. Its signature, owner, SECURITY INVOKER mode, empty search path, volatility and ACL remain unchanged. No routine/table/column/policy/grant is added or removed. Existing grants/owners/RLS match for 123 tables across 31 roles. The new migration SHA-256 is **`fb464f9b8e69bf85f5f5a358383e7ef70bc206b290049eaa2b21f2c562996500`**; see `exact-base-comparison.json`, `base-permissions.json`, `final-permissions.json` and the pinned test manifest. This is disposable comparison evidence, not production certification.

Before/after manifests cover **622 execution inputs**, excluding documentation and generated dist output. Both have SHA-256 **`2e714fb801c033d63f2390723cb1c16a4a66d938cc485d243f64cd88b4859a9f`**. `exact-input-verification.json` records the command, exit 0 and matching inputs. No execution source changed after this run. The test database/container, volumes and network were cleaned up and verified.

Development history remains in `development-history.json` with its original logs: the first migration patch had a quoting error; early browser checks had viewport/keyboard/navigation/busy-wait assumptions; screenshot inspection caught the heading layout problem. These were corrected. Earlier passing and superseded refinement runs are historical and excluded from these totals; they do not substitute for the exact-input run.

Automated identities/sessions and SQL HTTP transport are synthetic. **Shipped middleware and real disposable SQL/RLS/functions are exercised. Actual signup/email and PostgREST/schema-cache remain P4.** No live/default selector is armed: the preview uses explicit timeline reads and the safety check confirms a false release gate, zero active selections and disabled notifications. Actual release activation is not certified by these displays.

### Historical clean local review

**[Local synthetic preview](http://127.0.0.1:59155/timetable)**. Teacher A is the default; controls are hidden. This instance shows Monday 7/Tuesday 8 December on the earlier schedule, Wednesday 9 December on the newer period/room, and saved Thursday/Friday INSET closures. Click Tuesday's lesson to edit its dated notes and resource link. Dates in the guide/tests derive from the fixture's Wednesday, so a later restart does not depend on those literal dates.

For Teacher B's A/B example and explicit failure controls, open `http://127.0.0.1:59155/timetable?localTest=1`. Close lesson details before changing a local failure switch. Fail next lesson previews tests retained edits; Restore lesson saves clears failure/reply-loss switches. Lose lesson save replies commits only to this disposable database and loses the reply; use Check saving status for the original request. The local status-not-confirmed switch is restored separately. Change Tuesday notes in another tab simulates a saved content change without using production data.

Read-only clean-preview verification is in `/private/tmp/plannix-p34-local-preview-final/clean-preview-verification.json`, including hidden controls, frozen labels/notes, accessibility CSS and safety state. The earlier styling preview at port 58966 is retired and its own cleanup verified. The existing P3.3 teacher preview is independent and untouched.

The final full test run is complete and cleaned up. **This separate local review preview remains running and cleans only its own resources when stopped** with `python3 /private/tmp/stop-plannix-p34-slice1-preview.py`; its process identity was checked without signalling it. Do not stop during an unresolved save. Restart from this worktree with `python3 scripts/test-timetable-p3-part4-db.py --dated-browser-only --serve-preview --output /private/tmp/plannix-p34-next-preview`; that focused startup is not a new full SQL gate. Hosted previews/tunnels require separate approval.

P3.4 slice 2 still owns one-off room changes (including draft-created room eligibility), cancellation, move/swap and push/pull. They are not exposed in this slice. P3.5 Monitor/Excel/print/summary consumers and worker scopes, P3.6 onboarding/provisioning/prototype audit, and P4 real signup/email/PostgREST/schema-cache and release rehearsals remain open. **P3.3 local teacher acceptance is deferred and pending before release**, including the unprompted Tuesday Year 9 notes question. No human outcome is inferred from automation.

No production connection/change, hosted preview, push, activation, staging or commit.

<a id="p34-save-close-review"></a>

## Historical P3.4 slice 1 review — confirmed save and focus

**Automated review passed on the exact reviewed inputs; no blocking finding remains for this slice.** Base remains `504e34f3d2dbf99a8e3119eab5f749785638472b`, direct parent `9084623e29a8ecceae636fc874044debc152b35e`, branch `feature/timetable-p3-part4-slice1`. Index empty, changes unstaged/uncommitted. Authoritative evidence: **`/private/tmp/plannix-p34-save-close-reviewed/`**; [current machine summary](p3-part4-slice1-validation.json). The earlier 31-check/132-test handoff is historical and does not stand in for this run.

### Changes and findings

- Confirmed Save lesson closes lesson details. The timetable reloads saved content and restores keyboard focus by the occurrence UUID, after the refreshed week renders. Frozen-label or row-position changes cannot redirect the save/focus to another lesson. Save with no changes also closes after the current lesson is verified.
- The existing Saving lesson… state remains while the request runs. Failed saves keep the editor open and retain notes/resource edits. An uncertain outcome retains Check saving status and its original request; not-confirmed keeps the dialog open and never permits a new submission. Confirmation closes the still-open matching editor and focuses its lesson. If already closed, status remains available on the timetable. Late completion leaves a newer editor and its focus alone.
- Review found and fixed a local recovery-cleanup edge case: a storage write failure after server confirmation could clear the displayed draft before recovery finished. Confirmation cleanup now retains both edits and the original pending request if that local write fails. A targeted test restores storage and confirms the original receipt, with one commit and no replay.
- Legacy-source validation is stricter: only explicit `not_activated` or `scheduled`, `active: false`, an empty lesson list and the requested academic year/week can select legacy. Wrong scope/week, unknown statuses, malformed/incomplete reads and request errors block; they never select legacy planning.

### Source, identity and preservation review

Home (`App.jsx`) and Timetable (`pages/Timetable.jsx`) both use `DatedTimetable`, with the verified user/organisation and selected academic year. Production calls omit a timeline override. The unchanged SQL `plannix_read_schedule_week` chooses an active selector only when its effective date is at or before the server's UK business date; a future selector returns scheduled. Explicit timeline reads are confined to this unactivated local synthetic preview. No default/live selector is armed by these tests, and actual release activation is not certified.

Saves use the real occurrence UUID plus occurrence/exception/content, timeline and selection revisions. Render-only class/time keys never enter a write. A fresh read precedes preview/commit; intervening edits reject without an overwrite. Resource-only mutations leave plan revisions alone, while plan-only changes preserve resource association IDs/order. The original request status is read after uncertainty without another mutation. Existing scope isolation, account erasure, browser recovery, navigation/reload and storage-error protections remain covered.

The Wednesday publication fixtures retain the earlier Monday/Tuesday schedule, frozen labels, occurrence IDs, notes and resource associations. The rendered week uses the later Wednesday period/room, respects saved closures and keeps the A/B phase running. A later explicit Tuesday plan edit targets only that dated UUID: Monday's full readback (including its schedule and resource links) and Wednesday's planning stay unchanged. Intentional subsequent background-save tests edit their own named lesson only.

### Final commands and results

Run from `/private/tmp/plannix-timetable-p3-part4-slice1`:

```sh
python3 scripts/test-timetable-p3-part4-db.py --output /private/tmp/plannix-p34-save-close-reviewed
node --test src/utils/datedTimetable.test.js src/utils/plannerDates.test.js src/utils/plannerWorkspace.test.js src/utils/personalDraftAdapters.test.js src/utils/plannerApi.test.js src/utils/academicYear.test.js src/utils/academicYearApi.test.js src/utils/setupProgress.test.js src/utils/setupGuidance.test.js src/utils/classPersistence.test.js src/utils/timetableLayoutPersistence.test.js src/utils/accountDeletion.test.js src/utils/serverAuthTransport.test.js
node scripts/test-server-auth-bundle.js
```

All commands exited **0**. This single full run passed **706 SQL assertions** (684 retained + 22 dated-reader checks), the complete 172-entry P3.3 accounting, **52 dated desktop/mobile rendered checks**, **71 retained P3.3 checks**, **14 routing checks**, held transaction/date races, both bearer/server-session HTTP suites, account erasure and unique disposable cleanup. Separately invoked client/build commands on the same inputs passed **135 client tests** (23 dated tests) and both production authentication-mode bundle audits. No successive-run counts are added.

Desktop and mobile checks cover keyboard Save, saving state, success closing with saved content visible and exact lesson focus, failure keeping the dialog/edits, uncertain and initially unconfirmed outcomes keeping it open, confirmation closing/focusing, and status recovery after closing. Mutation counts remain one per original uncertain request. A background save finishing after another editor opens neither dismisses that editor nor steals focus. Existing page/week navigation/reload, stale-plan review, A/B, closures, room labels, links and fail-closed reads pass. Desktop/mobile screenshots were inspected in `dated-browser/`.

No migration or backend mutation contract changed in this follow-up. The current full comparison again byte-matches **53 committed migrations** to the exact base and preserves the same one P3.4 reader-body extension and SHA-256 **`fb464f9b8e69bf85f5f5a358383e7ef70bc206b290049eaa2b21f2c562996500`**. Existing signatures/owners/security/search paths/ACLs and table/column permissions/RLS across 123 tables/31 roles match; no policy or grant change. See `exact-base-comparison.json` and both catalogs. Production permission certification remains P4.

Before/after manifests cover **622 execution inputs**, excluding documentation and generated dist. Both have SHA-256 **`88c69ff2a1562063bd745bd65ff5d4246a6c6fea056f70dea6288a9a1ed678cc`**; `exact-input-verification.json` records exit 0 and unchanged inputs. This matches the reviewed source/fixtures, not a new Git commit. Full-run disposable resources were cleaned up and verified. `development-history.json` keeps the earlier failed wording assertion, focused pass and superseded pre-cleanup-fix run separate, excluded from these totals.

### Refreshed local preview and remaining gates

**[Current local preview](http://127.0.0.1:59674/timetable)** — fresh synthetic Teacher A data, controls hidden by default. Open Tuesday's lesson, edit notes or a resource link, and Save lesson: after confirmation the modal closes and focus returns to its updated card. **[Teacher B and local failure controls](http://127.0.0.1:59674/timetable?localTest=1)** provide A/B and failed/lost-reply examples. Close the editor before changing a facilitator switch. A lost reply must use Check saving status, not another Save. Real delivery stays off.

Clean-preview read-only verification, screenshot and safety checks are in **`/private/tmp/plannix-p34-save-close-preview/clean-preview-verification.json`**. The check confirms hidden controls, frozen labels/notes, shipped accessibility styling, false release gate, zero active selectors and notifications disabled. This separate preview remains running and will clean only its own disposable resources when stopped with **`python3 /private/tmp/stop-plannix-p34-save-close-preview.py`**; the guard's identity was checked without signalling it. Do not stop it during an unresolved save.

The previous preview at `http://127.0.0.1:59155/timetable` is left available for existing unsaved work/original-request recovery and is not the updated review target. Its old guarded stop command remains unchanged. The independent P3.3 teacher preview is untouched. No hosted preview or tunnel is used.

**P3.3 teacher acceptance remains deferred and pending before release.** Automated sessions/identities and SQL HTTP transport are synthetic; shipped middleware and real disposable SQL/RLS/functions are exercised. Actual signup/email and PostgREST/schema-cache remain P4. One-off timetable changes and push/pull stay in P3.4 slice 2; P3.5/P3.6 and other release gates remain open. No production change, commit, staging, push or activation. Release gate closed, launch unset, notifications disabled.

<a id="p34-sizing-review"></a>

## Final P3.4 slice 1 sizing review — 26 November 2026

Restored the familiar centered `.projects-grid` wrapper around the dated ProjectCard: maximum 1,200px, with the existing 16px margins on narrow screens. Class headings again use their original full width and wrapping. Period, assigned room and resource count occupy the existing time line, using ellipsis instead of creating rows or affecting intrinsic width/height. Full frozen details remain in accessible lesson labels, hover titles and the lesson dialog. A/B phase uses the existing subtitle line. Existing card padding, grid columns, row rules, notes clamp and mobile day controls are unchanged. The local preview now also imports the shipped App spacing stylesheet.

### Matched comparison

The read-only comparison uses existing layout source at local commit `4e47ea5d83b6cf34a9a27c2bb6a36c00803daec8`, with recorded ProjectCard/CSS hashes, and the current dated renderer in separate CSS-isolated frames. It does not access a production site or account. Both receive identical synthetic rows, class headings and planning, at the same browser width, 100% zoom and device pixel ratio 1. Shared base/App/grid styles match the reference. Twenty pairs cover widths 1365, 1024, 768, 767, 390 and 320px, normal and long labels/notes, a Wednesday change, and Home/Timetable spacing. Mobile checks compare the single-day view before and after day navigation. Grid/card bounds, time/day columns, every lesson/slot height and width, header bounds, padding and overflow match within 0.5 CSS px. Additional checks prevent period/room details overlapping the original time range.

| Normal synthetic example | Existing layout | Before correction | Reviewed dated layout |
|---|---:|---:|---:|
| Desktop grid outer width (1365px window) | 1200px | 1365px | 1200px |
| Desktop day-column width | 225.19px | 258.19px | 225.19px |
| Desktop lesson height | 91px | 123.5px | 91px |
| Mobile grid outer width (390px window) | 358px | 390px | 358px |
| Mobile day-column width | 284px | 316px | 284px |
| Mobile lesson height | 93.41px | 125.91px | 93.41px |

These are matched-content measurements, not fixed card heights: the existing layout still grows for longer headings/notes. The mixed-week fixture supplies the same union of frozen clock ranges to both renderers; genuinely different schedule rows are retained. Metadata adds no extra rows. Before evidence is `/private/tmp/plannix-p34-sizing-before/`. Intermediate adjustments exposed a line-height increase, long-label intrinsic overflow and an A/B header wrap; these were corrected and those failed comparison runs remain separate from passing totals. Desktop/mobile normal and long-label screenshots were inspected.

### Final verification and preview

Authoritative evidence: `/private/tmp/plannix-p34-sizing-reviewed/`. Ran `python3 scripts/test-timetable-p3-part4-db.py --output /private/tmp/plannix-p34-sizing-reviewed` from this worktree; exit 0. The standard runner now includes the sizing comparison. All **706 SQL assertions, 52 dated desktop/mobile checks, 71 retained P3.3 checks, 14 Settings routing checks and 20 sizing pairs** passed, together with held races, both SQL-backed authentication-mode HTTP suites, account erasure and unique disposable cleanup. The retained client command listed above passed **135 tests** on these inputs; `node scripts/test-server-auth-bundle.js` passed both production modes, explicitly excluding the local comparison routes/markers. No successive-run counts are added.

`inputs-before.json` and `inputs-after.json` cover **633 execution inputs** and both hash to **`06e9eb1c5a2d2b6301a761369a630e9ab538a53f1b45fcc9be541f8a4331db3f`**. `exact-input-verification.json` confirms that the reviewed uncommitted source/fixtures passed unchanged; documentation and generated dist output are excluded. The exact-base catalog comparison again verifies base `504e34f3d2dbf99a8e3119eab5f749785638472b`, 53 committed migrations, the same single reader-body extension/hash and unchanged permissions/security. No migration or backend contract changed in this sizing follow-up. Full-run database/container, volumes and network were cleaned up and verified. Synthetic sessions/transport exercise shipped middleware and real disposable SQL/RLS; this is not actual signup/PostgREST evidence.

**[Refreshed editable preview](http://127.0.0.1:60134/timetable)** · **[Compare existing and dated layout](http://127.0.0.1:60134/__local-timetable-comparison)**. Set browser zoom to 100%; resize the window or use mobile device emulation. The comparison shows the existing source above the dated version with identical full-width viewports; choose Normal timetable, Long labels and notes, or Wednesday change. It is read-only; use the editable preview for lesson saves. Full measurements and matched screenshots are in `sizing/` beside the results.

Read-only preview checks in `/private/tmp/plannix-p34-sizing-preview/clean-preview-verification.json` confirm both frames are 1,200px wide in a 1365px window and 358px wide at 390px, controls are hidden by default, frozen details remain visible, release gate is false, active selections are zero and notifications are disabled. This independent synthetic preview remains running and cleans only its own resources when stopped using `python3 /private/tmp/stop-plannix-p34-sizing-preview.py`; its guard identity was verified without signalling. Do not stop during an unresolved save. Previous P3.4/P3.3 previews are left available for existing work/request recovery; they are not the updated review target.

P3.3 teacher acceptance remains deferred and pending before release. Signup/email and actual PostgREST/schema-cache remain P4. One-off timetable changes and push/pull stay in slice 2. No production site/account was accessed or changed. Changes remain unstaged/uncommitted; release gate closed, launch unset and notifications disabled. No commit, push or activation.
