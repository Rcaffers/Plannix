# P3.6 — first personal setup and integration

Exact base `9aa7768cc0cbd13c6e70530e6af15c4ee88e9078`, direct parent `23857f9f4e02630746b5727c3aaa6d4c429a56a7`. Separate worktree `/private/tmp/plannix-timetable-p3-part6`, branch `feature/timetable-p3-part6`. Before editing, the P3.5 guard verified the committed 26-file hashes/modes; the new worktree was clean. Initial proof: `/private/tmp/plannix-p36-base-verification.json`. Changes remain unstaged/uncommitted. Release gate closed, launch unset, notifications disabled.

**Current follow-up:** [Events and Input classes guidance](#p36-guidance-follow-up). Refreshed preview: **http://127.0.0.1:51648/settings/events**. The earlier full SQL run remains historical backend evidence; this follow-up does not claim a new SQL run.

## Journey and implementation boundary

Fresh synthetic confirmed accounts run the existing no-argument `plannix_ensure_personal_organisation` RPC. Profile creation uses the real auth-user trigger; no sample year, live catalogue, schedule, planning or selector is invented. The existing academic-year provider and actual Academic year/Holidays, Settings, Classes/Rooms, Input classes and publication screens are exercised. Draft preferences, default rooms and placements save through the existing revisioned contracts. First publication uses the saved academic-year start, including past/future Wednesdays; coverage does not set go-live or select the new planner.

One runtime correction enables the existing Create academic year button beside a prepared draft. Previously draft mode disabled this separate creation action as well as the protected date fields. Creation now uses the existing provider path; the current prepared horizon remains fixed. No wording, layout, styling, button, navigation or Help Assistant step is added. Fresh-account review also found legacy-layout save guidance displayed beside valid dated Monitor/summary results when no legacy catalogue exists. Those existing hints now require a confirmed legacy source; dated content no longer asks for an irrelevant legacy layout. In-flight/pending saves still disable the action. New-year creation and switching retain the original scoped draft rather than copying its classes/placements.

The existing provider selects only a year containing today on reload. A future-only year must be explicitly selected again; tests preserve this behaviour rather than inventing a current year or switching silently to a different scope. Draft recovery stays scoped to account/organisation/year. Default consumer reads remain legacy only after an explicit scoped inactive/scheduled response. Local inspection uses an explicit published timeline with no activation. Fresh lesson notes and links are edited through the existing occurrence-bound editor, then read through Home's dated component, Timetable, Monitor, Excel, print and summary preview. Retained suites cover Wednesday split weeks, A/B, closures, cancellations, moves/swaps, stale edits and original-request recovery.

## Public signup and authority review

Both signup adapters accept named credentials/name fields and forward only first/last-name metadata. The server signup route rejects extra organisation/type/role/metadata fields before calling the identity service. Tests attempt forged school choices at both adapter and router boundaries. Database tests also insert hostile user metadata naming an existing synthetic school, then exercise the real confirmed personal-owner provisioning path. They verify separate personal markers, one personal membership/role, idempotency, no invented year/catalogue/schedule, and denial of arbitrary school creation/join/read.

The installed function inventory identifies the personal provisioning RPC as the only authenticated client-executable routine containing an organisation/membership/role INSERT. No anonymous organisation-provisioning writer is executable. Source review includes browser/server auth bootstrap, signup metadata, provisioning, authenticated organisation-controls reachability, membership filtering and table RLS. Organisation controls remains an authenticated route showing only existing authorised school memberships; its current implementation is a placeholder, not a school creation wizard. No existing school membership read is removed and no new school authority is granted.

No migration, production API contract, database function, table, column, policy or grant is changed. All 55 migrations must byte-match the exact P3.5 base. The disposable catalog comparison covers existing routine definitions/security/ACLs and table/column grants/ownership/RLS across the retained 123 tables and 31 roles. This is local evidence, not production permission certification.

## Prototype audit — open

Existing sanitised evidence `/private/tmp/plannix-p3-prototype-readonly-audit.json` records a scoped membership GET denied with HTTP 403 / SQLSTATE 42501. SHA-256 `b5e0fe8959ff067492845d639e01466e3d336aed5f50b829bc4e1127224d2da6`. No exception targets or lesson bodies were retrieved; invalid-target counts remain unknown. No new hosted query, privilege bypass, repair or reset was attempted. A separately authorised read-only scoped audit must still verify missing targets, date/period/version/organisation scope, pinned labels/times and date eligibility before activation. Existing test records and other local previews are left intact.

## Final P3.6 review

**Historical full-gate snapshot; the guidance follow-up below is the current source review.** The full automated gate passed on its recorded inputs. Authoritative evidence: `/private/tmp/plannix-p36-fresh-source-reviewed/`; [machine summary](p3-part6-validation.json). Human review, prototype audit and P4 certification remain separate. Runtime corrections enable separate academic-year creation and limit legacy-layout guidance to a confirmed legacy source; no wording or layout is added.

Run from `/private/tmp/plannix-timetable-p3-part6`:

```sh
/usr/bin/caffeinate -i python3 scripts/test-timetable-p3-part6-db.py --output /private/tmp/plannix-p36-fresh-source-reviewed
node scripts/test-reports-browser.js
node scripts/test-notifications-browser.js
node scripts/test-server-auth-bundle.js
```

The three additional `node --test` commands are recorded verbatim with all six supplementary exit codes in `additional-commands.json` and `exact-input-verification.json`. Every command exited **0**. The full runner passed **1,019 SQL assertions** = 881 retained P3.5 + 20 new provisioning/inventory + 40 retained onboarding + 78 academic-year save checks. The complete 172-entry P3.3 accounting remains executed. Held transaction/date/publication races, both bearer/server-session SQL-backed HTTP suites, account erasure and unique disposable cleanup passed. Counts from earlier runs are not added.

**58 fresh personal setup/readback checks** passed at desktop 1365px and mobile 390px. Independent fresh accounts create/save a year and INSET, prepare an empty draft, save layout/classes/default rooms/frequency, place a real repeating lesson and publish once from a saved past/future Wednesday. Reloads preserve saved preferences. A second year stays empty; switching back restores the original draft. Account switches expose only that personal account's years. Future-only years require explicit reselection after reload; no year is invented. First lessons contain no imported planning/links or legacy class writes. Publishing does not activate or select the planner, and go-live remains independently gated.

Fresh notes and a resource link save to the intended occurrence UUID with its assigned room. Home's dated component and Timetable, Monitor, the existing Excel/print output and morning preview read that saved content for its date. Mobile checks select the actual lesson date using the existing day chooser. The public default reader and worker snapshot return identical complete dated content under a **rollback-only synthetic effective selector and business-date fixture**. No activation API is called, no selection is committed and the gate never opens. Outside that transaction, default consumers receive explicit not-activated responses. Local explicit-timeline inspection does not replace production source-selection evidence.

Retained browser checks passed: **71 P3.3, 14 routing, 53 dated-editor, 32 dated-action, 26 timetable sizing pairs, 45 P3.5 consumers and 16 same-data presentation pairs**. These retain Wednesday split schedules/planning/links, A/B weeks, holidays, cancellations/moves/swaps, scope rejection and unknown-result recovery. The separate commands passed **179 client tests, 80 auth/membership/navigation tests and 33 summary-server tests**; the existing Reports harness passed 37 assertions at 13 widths with 10 A4 pages, and Notifications passed at eight widths. Both production authentication-mode build/audits exclude P3.6 session/fixture/inspection markers as well as earlier local controls. Desktop/mobile screenshots were inspected.

The fresh catalog comparison verifies **55 committed migration files byte-match the exact P3.5 base**, zero new migrations, zero changed existing function bodies/signatures and no added private/public routines. Existing routine security/search paths/ACLs and table/column permissions/ownership/RLS match across **123 tables and 31 roles**; zero policies added/changed/removed. See `exact-base-comparison.json`, both permission catalogs, `permission-comparison.json` and `provisioning-rpc-inventory.json`. These checks do not certify the production catalog.

Before/after manifests cover **661 execution inputs**, excluding documentation, generated dist and CLI temporary files. Both have SHA-256 **`d4b917f0939354a76ae5b68834698b7d187cd7065f46a6a8b7bd9aae9e5012ca`**. `exact-input-verification.json` records exit 0 and unchanged inputs. This identifies tested uncommitted sources, not a commit. The full test run's database/container, volumes and network were cleaned up and verified; the review preview below remains separate. Whitespace and changed-file secret checks pass.

`development-history.json` keeps original failures, focused passes and the interrupted preliminary final run separate. Corrections include local transport UUID serialization, loading/reload observations, initial editing state, resource-flag readback, local inspection scoping/account changes, download capture, mobile date selection, empty-event substitution and source-gated legacy layout guidance. A retained navigation assertion had a stale pre-P3.3 route shape; it now verifies the existing authenticated PersonalDraftSetup wrapper. No App/router change was made. The historical 52-check focused pass and the 54-check full pass preceded the screenshot finding; neither substitutes for this corrected final run. Failed/interrupted evidence contributes no passing totals; owned-resource cleanup status is retained.

## Remaining release checks

- **Prototype audit remains open**, with unknown invalid-target counts after the existing 403/42501 evidence. No new hosted query, reset or repair.
- **P3.3 teacher acceptance remains deferred and pending before release**, including the unprompted Tuesday Year 9 notes question. No human outcome is inferred from these tests or earlier preview approval.
- **P4:** real fresh signup, email confirmation and complete authenticated App-shell setup; forged metadata and personal-only provisioning through actual auth/PostgREST; schema-cache/RPC/grant exposure in both authentication modes; production read-only grant/scope preflight after approved migrations; actual worker credential/transport and detail-consent rehearsal with delivery controls preserved; encrypted backup/restore/rollback and final operator release acceptance. These require their separately scoped authorisation. No production access or activation is performed here.

Existing worker service-credential trust is unchanged from P3.5: scope-denial tests do not turn an application-wide service credential into a tenant-isolated credential. Source selection still permits legacy only after an explicit scoped inactive/scheduled response; failure or incomplete/wrong-scope reads cannot authorise fallback. Notifications and the release gate remain disabled.

## Fresh local review preview

[Current local synthetic preview](http://127.0.0.1:50941/settings/academic-year). Fresh personal A and B have independently provisioned personal organisations and **no academic years or lessons**. The bootstrap/form verification created only those synthetic personal organisations; it did not save a year, lesson or notification preference. Evidence: `/private/tmp/plannix-p36-fresh-source-preview-check/clean-preview-verification.json`, with desktop/mobile screenshots, two personal markers, zero school memberships, zero years, false release readiness, zero active selectors and notifications disabled.

Use the existing screens in this order:

1. Academic year: save a named year, start/end and optional school holidays/INSET. A past or future Wednesday is valid; the end must follow the start. Future-only years must be selected explicitly again after reload, as in the existing flow.
2. Timetable settings: Create empty timetable draft, configure the familiar layout and Save timetable layout.
3. Classes: Add room, add a class, select its default room/frequency, then Save classes.
4. Input classes: choose Edit classes if needed, select the class and then a slot, and Finish editing.
5. Finish timetable setup → Preview changes → Finish timetable setup. The first coverage date is the saved year start. Published, not yet in use is expected; do not attempt go-live.
6. For this unactivated local fixture only, check Inspect published timeline (local only). Use Home/Timetable and the existing date/week chooser to inspect a teaching date. Save a lesson title, notes or synthetic `https://example.test/` resource link. Compare that date/class in Reports, Export Excel, Print and Morning summaries. No live selector is armed. Clear the local inspection checkbox to see the default unactivated boundary again.

The banner and synthetic selector are local harness controls, excluded from production bundles. Existing screens and Help Assistant/setup guidance remain. The harness mounts the same DatedTimetable component used by Home and Timetable rather than the full authentication/App shell; empty legacy contexts reflect the checked empty synthetic catalogues. Retained source/consumer and auth tests cover those separate boundaries. External holiday/AI services are not exercised; local event reads are empty. Actual signup/confirmation/PostgREST and the complete real-account App-shell rehearsal remain P4.

The full gate's disposable resources are separate from this preview. This preview stays running and cleans only its own resources when stopped with `python3 /private/tmp/stop-plannix-p36-fresh-source-preview.py`; the guard was identity-checked without signalling it. Do not stop during an unresolved save/publication. Earlier previews and existing test records are untouched; no reset or hosted connection was used.

<a id="p36-guidance-follow-up"></a>

## P3.6 guidance follow-up — Events and Input classes

**The requested guidance correction passed on the final recorded inputs.** Evidence: `/private/tmp/plannix-p36-guidance-reviewed/`. This is a browser/client/build follow-up, not a rerun of the earlier 1,019 SQL assertions. All 55 migration files still byte-match the exact base; no schema, policy, grant, production API or notification control changed.

The source was the local preview dispatch: `/settings/events` was absent from the local HTTP allowlist and UI dispatch, so tab navigation fell through to Academic year and its guidance; direct refresh returned 404. `/classes/input` was tagged as classes in the pre-draft fallback. The shipped draft-backed PersonalDraftSetup already selected placements correctly. The preview now mounts the actual Events component on its own route and chooses placement guidance for Input classes before and after draft preparation. App's production Events route, Events markup, layouts, CSS and controls are unchanged.

Contextual Events help uses the existing guide renderer and scoped Hide/Show preferences, separate from checklist completion. It explains the actual Add event, Save event, Edit event, Delete event, Cancel, Show/Hide events, Export events and Show weekend events in timetable controls. It is mounted by the local preview, not added as a production setup step. The local transport now registers the existing event routes/RPCs with real disposable SQL/RLS so those controls work on synthetic data. No new authority is granted. The local synthetic getUser result reflects those accounts' existing confirmed status.

Shared placement wording now follows the real sequence: Edit classes when editing is paused → select a class from the palette and a repeating slot → automatic save → Finish editing. It then names Finish timetable setup for the first publication, or Apply timetable changes for an existing publication, with When should these changes start? and Preview changes. Existing saved-start/whole-draft timing guidance remains. No lesson-action or page-control label changed.

Passing checks on this follow-up:

- **26 guidance browser checks** at 1365px and 390px: direct Events/Input loads, native Settings-tab switches with guidance open, Classes → Input switches, first and published timetable actions, and actual event editor/list control labels. A synthetic event was saved and its Edit/Cancel controls exercised in a new test scope; no existing record was reset.
- **58 retained fresh-account setup/readback checks**, including publication/go-live separation, scope/reload recovery and consumers.
- **181 client tests**, including contextual-help visibility/restoration and separation from checklist completion; **80 auth tests**, **33 summary-server tests**, both production bundle audits, and existing Reports/Notifications responsive/print checks.
- **168 existing Events browser assertions**, native keyboard controls/import-source switching and recovery unmount checks; the existing rendered Classes unchanged-save/duplicate/failure/navigation/reload/restoration suite also passed.

Exact commands and exit codes are in `additional-commands.json` and `browser-commands.json`; the new browser commands are `node scripts/test-personal-guidance-browser.js` and `node scripts/test-personal-setup-browser.js`, with explicit `PLANNIX_P2_TEST_CONTAINER` and output-directory variables pointing only to the already verified runner-owned isolated development fixture. The individual browser servers cleaned their own build/Chrome resources; the shared database and its earlier synthetic records stay intact. Earlier selector/loading-observation failures are retained in `development-history.json`, excluded from the passing counts. The standard P3.6 runner now schedules the guidance browser suite as well.

Before/after manifests cover **662 execution inputs**, excluding docs/generated output; both SHA-256 values are `273499cfad2ae63fcf97d0df90c260d3cf44d4250a0213702da6b75744788841`. `exact-input-verification.json` records the tested scope and matching files. No execution source changed after these checks. The previous full SQL/race run remains at `/private/tmp/plannix-p36-fresh-source-reviewed/`, on its earlier 661-input snapshot; its totals are not added to or described as rerun by this follow-up.

### Refreshed preview with existing records

[Events and its guidance](http://127.0.0.1:51648/settings/events) · [Input classes and its guidance](http://127.0.0.1:51648/classes/input).

The refreshed frontend reuses the verified synthetic account IDs and isolated database owned by the original preview at `http://127.0.0.1:50941`. Saved years, drafts, publications and events are preserved. `preview/verification.json` verifies the account match, both direct pages on desktop/mobile and the false release gate/zero active selectors/disabled notifications, without saving a year, event or lesson. Current screenshots are in `preview/` and `guidance-browser/`.

The original preview stays running for unsaved work and original-request recovery. Do not close an old tab with unresolved work or stop the original database-owning preview while the refreshed frontend is in use. `python3 /private/tmp/stop-plannix-p36-guidance-preview.py` closes only the refreshed frontend and temporary assets; it does not remove the shared database. Its process/listener identity was checked without signalling it.

Changes remain unstaged/uncommitted. Release gate closed, launch unset, notifications disabled. P3.3 teacher acceptance and the prototype audit remain pending before release; real signup/email/PostgREST remain P4. No push, production access, activation or reset.
