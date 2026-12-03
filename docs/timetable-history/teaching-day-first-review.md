# Teaching-day-first setup — local review

Base `d8ea314ec383f1a55ad5bd9c1ee414ce7a03231c`, verified before edits. Worktree `/private/tmp/plannix-teaching-day-first-setup`, branch `feature/teaching-day-first-setup`. The [database proposal](teaching-day-first-proposal.md) was approved on 3 December 2026. Implementation and review use disposable synthetic data only. No production connection, migration, reset, activation, push, staging or commit is performed.

## Behaviour

The Setup checklist and Help Assistant now start with **Teaching day**, then **Academic year**, Classes/Rooms and Input classes. Timetable settings uses its existing fields, styles and **Save timetable layout** button before a year exists. Saving persists periods, registration, breaks, lunch, visibility and the week cycle without creating a placeholder year or sample timetable.

**Create academic year** stays clickable. Without a valid saved teaching day, it retains entered fields and shows **“Set up and save your teaching day before creating an academic year.”** **Set up teaching day** links to Timetable settings. A failed prerequisite read shows an error and retry instead of claiming settings are missing. Creation is checked again in the HTTP request and SQL; a client completion flag is insufficient. Existing valid legacy layouts, revisioned drafts and sealed publications in that same authorised workspace count without resaving. Irregular saved period structures count but cannot be silently reinterpreted by the uniform-period form.

A new year copies only the saved teaching-day structure through the existing layout save function, atomically with year creation. New period identities are generated. First draft preparation retains those settings and uses the saved academic-year start, including past/midweek dates. Classes, assigned rooms, repeating placements, publication and dated planning use the existing screens. Publication does not select or activate a timetable; go-live remains separate.

Scoped reads reject late responses after account/year switches. A pre-year unknown save keeps edits, blocks another save and requires **Reload saved layout** to read authoritative settings; it never retries the write automatically. A lost prepare receipt retains the teaching-day seed with the original request across local recovery. Existing year-bound draft/status recovery remains in place.

## Additive migration and preservation

`20261203120000_add_teaching_day_first_setup.sql` adds one private RLS-enabled template table, five owner-only private helpers, two authenticated-only public read/save RPCs, and one INSERT trigger on academic years. Exactly one existing function body changes: `public.plannix_save_academic_year(uuid,uuid,text,date,date,jsonb)`, only for new-year prerequisite checking and atomic seeding. Its signature, owner, security mode, settings and execution ACL stay unchanged. Existing-year updates keep their existing protected-date behaviour. Confirmed marked personal-owner authority is checked independently; no school workflow/authority or service-role RPC grant is added. Direct authenticated personal-year INSERTs cannot bypass setup; privileged restore/maintenance paths are preserved.

There is no migration backfill, UPDATE or DELETE of existing application rows. The disposable comparison hashes every existing real table in public/private/auth before and after migration. It also compares all existing routine metadata, table/column ACLs (including effective grants across roles), ownership, RLS and policies. These are disposable preservation checks, not production certification. Apply-time production checks remain a separate operator action.

## Backup assessment and rollback limits

A fresh backup or restore drill is **not required for implementation or local review**. The existing verified recovery set is `/Users/caffers/Documents/Plannix-backups/date-correction-20261201T103331Z-d98766/`; its encrypted archive remains locally available and its SHA-256 readback matches the saved checksum. This check reads encrypted bytes only and does not decrypt data or access the unavailable NAS.

Evidence reviewed: that directory's `backup-nas-verification.json`; `final-restore-signoff.json` and `restore-signoff-nas-verification.json` in `/Users/caffers/Documents/Source/Plannix-worktrees/academic-year-date-production-24bfbbf/`. The completed sign-off records real local Auth/PostgREST, restored-owner private sign-in, five planning-row comparisons, cross-account denial and schema-cache checks, matched permissions/constraints/Auth triggers and zero unknown Storage timestamps. The NAS readback and recovery supplements were previously verified; current NAS availability is not inferred.

That recovery set contains **55 migrations**, before the academic-year date-correction migration and subsequent live records. It is a verified older recovery baseline, **not a lossless as-of-deployment backup**. Do not restore it over production to reverse this feature: doing so could lose later users, corrected year dates and saved planning. This additive migration does not rewrite existing data or permissions, and its enforcement rollback does not require a database restore. No specific destructive change in this migration requires a fresh backup; the older backup's recovery-point limitation remains explicit. A production preflight must independently confirm current migration history, target identity, new-object grants/owners and existing permission/data preservation before application.

The SQL transaction rolls back all new objects/body changes if migration application fails. After successful application, an application rollback alone leaves the new-year prerequisite enforced. To withdraw enforcement, separately review restoring the exact previous academic-year function body and removing the new INSERT trigger. Keep the new private template table and its data, newly seeded years, period identities and all subsequent drafts/publications/plans. Never delete these to emulate a rollback. The disposable rehearsal restores only enforcement inside a transaction and rolls the rehearsal back; no production rollback is performed.

Coordinate migration and application deployment: the old app cannot save a pre-year template, so applying the guard before deploying the new UI briefly blocks setup for fresh personal accounts with no saved layout. Existing saved layouts satisfy the guard, and existing-year editing is unchanged. Use a short coordinated setup window. Backup freshness does not solve this UI/database compatibility interval. User-run migration, push and any activation remain separate actions; no command is executed on the operator's behalf.

**Current authoritative commit review:** [Final commit evidence](#final-commit-evidence). Earlier counts/evidence below remain historical.

## Review evidence and local preview

Final evidence and the clean preview URL are recorded below after the frozen-input run. Automated sessions are synthetic, with shipped middleware and real disposable SQL/RLS/functions. Real signup/email/PostgREST deployment checks are not claimed by this focused test. Notifications and activation remain disabled in the synthetic accounts; no production gate or notification settings change. Existing test records and earlier independent previews are preserved.

P3.3 teacher acceptance and the prototype audit remain open. Changes remain unstaged and uncommitted for review.

### Historical first implementation evidence — 3 December 2026

Authoritative evidence: `/private/tmp/plannix-teaching-day-first-reviewed/`.

```sh
python3 scripts/test-teaching-day-first-review.py \
  --source-state /private/tmp/plannix-year-date-buttons-human-review/preview-state.json \
  --output /private/tmp/plannix-teaching-day-first-reviewed
```

Exit 0. One final run passed **34 SQL assertions, 619 client/route tests, 28 rendered desktop/mobile checks**, and production builds/audits in both bearer and server-cookie modes. All commands/exit codes are in `commands.json`; counts from development reruns are not added. Browser widths are 1365px and 390px, with mobile emulation for the latter. Desktop/mobile screenshots were inspected in `browser/`.

Browser coverage includes the exact blocked-creation message/link with typed fields retained, no discard prompt, saved periods/break/lunch reload before a year exists, checklist completion/order, retained failed-save edits, lost committed reply plus authoritative reload without replay, past-start and future-Wednesday first years, saved-day seeding into first drafts, classes/default rooms/placements, first publication from the saved start and title/notes/resource save-and-reopen against an exact future occurrence UUID before activation. Account switching restores only the corresponding year inventory. SQL additionally checks RPC/direct INSERT bypass rejection, malformed saved structures, stale revision rejection, wrong owner/unconfirmed/missing-admin denial, existing-year updates, valid legacy/draft/published sources without resaving, independent period identities, new-year seed rollback and template erasure cascade. A client test recovers the original uncertain prepare receipt and its seed after reload without another mutation.

Migration comparison: **56 committed migration files byte-match the exact base**. The new migration SHA-256 is **`3666e1ffaf65a43926f80f301a5d7b9d78674cdeaa7f1334ddb3d24c91b796e3`**. All **97 existing data tables** in the clone's public/private/auth schemas retain identical row counts/content hashes during migration. The catalog covers **100 existing non-system tables across 31 roles**, including column grants and TRUNCATE/MAINTAIN privileges; owners, existing grants/RLS and all **157 policies** match. All **207 existing routine signatures/security/ACLs** remain unchanged, with exactly the documented year-save body modified. The seven new routines and sole new table are explicitly inventoried. This focused fixture has a different managed-table inventory from earlier 123-table full-stack gates; those earlier counts are not reused.

See `database/migration-comparison.json`, `base-catalog.json`, `final-catalog.json`, `contracts.log` and `rollback-rehearsal.json`. Rollback rehearsal restores the former year-save body and drops only the new trigger inside a disposable transaction, retains the new table, then rolls back and verifies the entire final catalog/data. The completed final run's server and own database were removed; `cleanup.json` confirms this. The source fixture and unrelated previews/records remain intact. One inherited synthetic active selector remains in that source/clone; migration leaves it untouched. The two fresh tested accounts have **zero active selectors**, a false local release gate and notifications disabled. No live state is inferred from these displays.

Before/after manifests cover **695 execution inputs**, excluding documentation and generated dist. Both SHA-256 values are **`40fea1cb740e4d7ce9abac0e22de837a0ef9a93fd0d70ee4fc74f2be51f84276`**. `exact-input-verification.json` records matching inputs and passed=true. Documentation is completed after execution without changing these inputs. Development browser failures were test-driver assumptions about readiness, selectors, formatted dates/month navigation and inherited fixture safety counts; their logs remain under `/private/tmp/plannix-teaching-day-development/`. An initial retained-client run exposed stale test extraction/guard expectations; those tests were updated and all 619 pass in the final run. Development evidence is not substituted for this frozen-input gate.

### Clean first-time preview

**[Local preview — Setup checklist](http://127.0.0.1:58679/setup)**. Use **Fresh personal A** (default); **Fresh personal B** is a separate untouched account. No real sign-in is needed. Both have no academic year, teaching-day template, draft, publication or lesson planning saved. Browser provisioning creates only each synthetic personal workspace. Earlier test accounts/records are not reset.

1. On the checklist, **Teaching day** comes first. For the blocked path, open **Academic year** and click **Create academic year** before saving a day. The red prerequisite message and **Set up teaching day** link appear, without clearing entered fields.
2. Follow the link, adjust the existing periods/breaks/lunch/cycle controls and choose **Save timetable layout**. Reload to verify persistence without a placeholder year.
3. Return to **Academic year**, create/save the year, then continue through Classes/Rooms and Input classes. **Create empty timetable draft** carries the saved teaching day forward. First **Finish timetable setup** uses the saved academic-year start. The published normal Timetable can be planned immediately; go-live is still a separate action and the local gate stays false.

Read-only first-time inspection passed six desktop/mobile checks, with screenshots in `/private/tmp/plannix-teaching-day-first-clean-preview/read-only-review/` and `clean-preview-verification.json`. It made no teaching-day, year, publication or lesson writes. The separate clean preview remains running. Its own database/template clone is independent of the completed test run, and its guarded stop command is `python3 /private/tmp/stop-plannix-teaching-day-first-preview.py` (identity verified without signalling). Do not stop during an unresolved save. That command stops only this server and drops only its own clone; it never removes the shared source container/database or earlier preview records.

All execution inputs still match the final run. No production setting, account/year record, notification delivery or activation changed. Index remains empty; all implementation/documentation changes are unstaged/uncommitted.

## Final commit review and operator backup acceptance — 3 December 2026

The operator accepted the local teaching-day-first journey and explicitly accepts the existing verified production backup as an older recovery point, understanding that restoring it loses later data. The NAS is unavailable. **No fresh backup or restore drill is required for this release.** This does not turn the older backup into a current recovery point or authorize destructive rollback. New template settings, newly seeded years and all later publications/plans must remain if application code is rolled back.

Final review found a first-draft loading race: the workspace read could finish before the year-layout read, allowing draft preparation to use defaults. Preparation now waits for a successful read of the selected year's saved layout, with existing loading/error/retry controls. The seed copies concrete active saved period identities, labels, times and flags; inactive legacy registration/zero-length lunch placeholders are omitted from the new draft while their form preferences remain saved, and existing rows stay untouched. Irregular active structures remain intact and the existing uniform-form guard blocks reinterpretation. Five added client tests cover loading/error/wrong-year reads, confirmed absence versus incomplete saved data, independent exact period copies, irregular structures and inactive legacy placeholders. The desktop/mobile journey now explicitly delays the saved-layout read and checks that draft preparation cannot bypass it. No additional schema/body/permission change was needed for this correction.

The final commit evidence supersedes the earlier 695-input gate above; that earlier pass remains historical. Updated counts/hashes and the guarded commit manifest are recorded after the final rerun. Documentation-only acceptance and commit notes are excluded from execution manifests and included in the guard's complete changed-file list.

Production order remains separate from this local commit:

1. Commit only the reviewed local files. Record the full SHA printed by the guard.
2. Run a guarded read-only production preflight and migration dry run against the intended project and exact candidate: expect **56 installed migrations and exactly one pending**, `20261203120000_add_teaching_day_first_setup.sql`, SHA-256 `3666e1ffaf65a43926f80f301a5d7b9d78674cdeaa7f1334ddb3d24c91b796e3`. Check current catalog/body fingerprints, existing policies/grants/RLS and the operator's accepted older-backup receipt. Stop on unexpected drift; no migration repair/reset or grant correction is implied. This production dry run is not claimed to have run during local review.
3. After the operator reviews that dry run, separately apply the single reviewed migration transaction. Read back **57 installed migrations**, the one-body/seven-new-routine/one-table/one-trigger inventory, exact new RPC/private-helper ACLs/owners/search paths and unchanged existing permissions/RLS/policies. Verify PostgREST schema-cache visibility and authenticated scope denial using read-only calls. Do not create a production year or save settings as an automatic verification side effect.
4. Only after migration postchecks pass, prepare the separately guarded fast-forward push/deployment of the exact commit. Coordinate the short new-account setup interval: the previous app cannot save pre-year templates, while existing valid layouts still satisfy the new guard. Confirm the deployed SHA and use the normal setup screens for the live pilot. No new notification enablement or planner activation is part of this rollout.

If application rollback is needed after anyone has saved new settings/years, preserve their data and keep the database additions. Separately review restoring the former year-save body/removing the INSERT trigger only if prerequisite enforcement must be withdrawn. Never drop the template table, delete seeded years, or restore the old database backup as an application rollback. P3.3 teacher acceptance and the prototype audit remain open.

<a id="final-commit-evidence"></a>

### Final commit evidence — 3 December 2026

**Final application/migration review passed.** The exact base/branch remain unchanged, the index is empty, and all **31 reviewed application, migration, test and documentation files** remain unstaged/uncommitted. Authoritative evidence is `/private/tmp/plannix-teaching-day-first-commit-final/`; the earlier 695-input gate and two intermediate commit-review attempts do not substitute for this result.

```sh
python3 scripts/test-teaching-day-first-review.py \
  --source-state /private/tmp/plannix-year-date-buttons-human-review/preview-state.json \
  --output /private/tmp/plannix-teaching-day-first-commit-final
```

Exit **0**. **34 SQL assertions, 624 client/route tests, 30 desktop/mobile rendered checks**, and both production authentication-mode builds/audits pass. The slow-read checks cover draft-preparation readiness on desktop/mobile; exact saved active periods and inactive legacy placeholders are covered by five new client cases. Full first-time setup, A/B cycle, first publication and dated lesson title/notes/resource save-and-reopen still pass. Screenshots in `browser/` were inspected. The two intermediate failures caught inactive legacy placeholder handling while exercising exact-period copying; their original logs remain in `/private/tmp/plannix-teaching-day-first-commit-reviewed/` and `/private/tmp/plannix-teaching-day-first-commit-review2/`, with their own cleanup verified. They are excluded from passing totals.

Before/after manifests contain **697 execution inputs**, SHA-256 **`7ffb78935624311e0a918331e2a6a8f9ac2a36a0ed66feaabf527d2d96011986`**, unchanged throughout the final run. Documentation is excluded from these execution manifests and included in the commit guard's full changed-file hashes/modes. `commands.json`, `exact-input-verification.json`, browser results/screenshots, client/route/build logs, SQL contracts, catalog comparisons and rollback evidence are pinned by the guard.

The migration remains byte-identical to the approved additive file: SHA-256 **`3666e1ffaf65a43926f80f301a5d7b9d78674cdeaa7f1334ddb3d24c91b796e3`**. The fresh comparison again byte-matches 56 committed migrations and verifies exactly one modified existing routine body, seven new routines, one private table and one INSERT trigger. All 97 existing data-table readbacks, existing routine metadata/security/ACLs, 100 existing table/column permission/owner/RLS entries across 31 roles, and 157 policies match. No existing year, timetable, room, occurrence, plan or resource row is rewritten. New RPC/table permissions are explicitly narrow additions, not a claim that the migration adds no grants at all.

The enforcement-only rollback rehearsal passed with new storage retained. The final run's own server/database were removed and the shared source/earlier records preserved (`cleanup.json`). No production read or write was needed. No notification or activation settings changed. P3.3 teacher acceptance and the prototype audit remain open.

The operator-run local command is:

```sh
python3 /private/tmp/plannix-teaching-day-first-commit/commit-reviewed.py --commit
```

The guard checks branch/base, empty index, all 31 file hashes/modes, all 697 execution hashes, evidence hashes, original migration bytes plus the one additive migration, and normal secret-check hooks before staging. It verifies the staged bytes/tree, commits locally through the existing hook, and prints `TEACHING_DAY_FIRST_COMMIT_SHA` and `PRODUCTION_CANDIDATE_SHA` as full SHAs. Without `--commit` it checks only. No stage/commit is performed during preparation. It cannot run a migration, push or activate a planner. The read-only production dry run and postchecks above remain separate, future operator steps; this local SQL rehearsal is not represented as production verification.
