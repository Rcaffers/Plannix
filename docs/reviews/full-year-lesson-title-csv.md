# Full-year lesson-title CSV — local review

Base `83927e088a6bfbcc74986fde951e5838f6834d4c`, separate worktree `/private/tmp/plannix-lesson-title-csv`, branch `feature/full-year-lesson-title-csv`. The original worktrees and their records were preserved. Changes remain unstaged/uncommitted. No production access, migration rollout, push, activation or notification send/configuration change.

## Smallest implementation and data contract

Class Monitor retains its existing card, filters, lesson ordering, Excel workbook, print layout and styling. One **Lesson-title CSV** entry beside the Class Monitor tab opens the new dialog for a selected dated class. It is not an import into legacy repeating sessions. Failed/incomplete/wrong-scope dated reads do not select legacy CSV data.

The CSV contains the six established report columns, in order: **Date, Period, Class, Lesson title, Notes, Entry type**, followed by **Lesson ID** and **Download ID**. Only Lesson title is editable. These two additional read-only identifiers are necessary: dates, class labels, period labels and row positions are not stable lesson identities. No matching by title, date or placement is used.

Download covers the selected saved academic year's whole published dated schedule for that class, including past active lessons, independently of the report's From/To or Hide past lessons filters. Manual and school-holiday/INSET cancellations and calendar heading rows are excluded. Rows follow resolved date, start time and occurrence UUID, with frozen class/period labels across schedule boundaries, moves and swaps. Existing titles are included; Notes is a read-only report column. Links remain internal and are not added as new columns.

Files use UTF-8 CSV with a BOM, quoted fields and CRLF records. Quoted multiline notes, commas, quotes, Unicode and literal leading apostrophes round-trip. Spreadsheet formula-like exported text is prefixed with a reversible apostrophe. The importer accepts only the original eight headers and full row set, permits reordering rows by stable identity, and rejects malformed/binary/non-UTF8 files, missing/duplicate/foreign IDs, mixed downloads, altered read-only fields and titles over 200 characters. Do not let a spreadsheet reformat the read-only date/ID columns. Limits are explicit: 2,000 rows, a bounded 60-week-style year, an 8 MiB server snapshot and 12 MiB CSV/upload rows; an oversized export is blocked rather than truncated. Only the preview endpoint gets a 16 MiB JSON parser; all existing application endpoints retain their 100 KiB parser limit.

## Preview, atomic application and recovery

The server stores the full downloaded baseline under a random Download ID bound to the existing confirmed marked personal owner, organisation, academic year and class. The browser never chooses another actor or organisation for SQL. A file expires after 30 days; a sealed review expires after 15 minutes. Expiry blocks new application, not original receipt reads.

Uploading previews only title differences and gives unchanged/blank-preserved counts. Blank or Unicode-whitespace-only titles keep the saved title; this first version deliberately offers no CSV clear-title option. Clear an intentional title through the normal dated lesson editor. A replacement upload retires the old sealed review before parsing, so an invalid replacement cannot accidentally apply an earlier proposal.

Any change to the exported class since download—including a title, notes, active resource association/revision, cancellation, move, schedule publication or year boundary—rejects the file. The whole exported class is compared, not only the changed rows. The teacher must download a fresh baseline and review their title edits again. This deliberately favours an explicit stale-file blocker over merging concurrent saved planning.

Apply reauthorizes and locks the existing organisation/year/timeline/occurrences in the reviewed lock order, then rechecks the complete baseline. It calls the existing lesson content preview/commit functions for each title **inside one outer SQL transaction**. Commands carry the full expected revisions, retain the current notes verbatim and omit resource mutations. Placements, occurrence IDs, rooms and resource association IDs/values remain unchanged. A later-row failure rolls back earlier title updates and all inner receipts.

The sealed preview binds the original request ID and candidate hash before application. One file can be consumed once. A repeated identical commit returns its durable receipt; another preview/request cannot reapply a consumed file. The client disables Apply while processing and never automatically replays a write. An uncertain response retains **Check original import status**, including after closing, navigation or reload. Not confirmed does not permit another Apply. Status validates the original year/class/timeline/file/preview/request/hash/count before clearing recovery. A server confirmation followed by local-storage failure retains the pending request until storage and original status are recovered. Known rejections with local cleanup failure can recover without another write; progress labels clear on every completion/error path.

Recovery is scoped session storage plus a shared per-scope in-memory model. It is local-tab recovery, not cross-device durable storage; closing the browser can remove local recovery metadata. The server receipt and consumed-file protection remain. Return to the original account/year/class to check an unresolved import. Account erasure retires and clears only that organisation's title recovery along with the existing lesson recovery.

## Additive migration review

Proposed file: `supabase/migrations/20261214120000_add_lesson_title_csv.sql`.

A migration is required because separate browser lesson-save calls cannot guarantee all-or-nothing application or durable batch recovery. The design was explained before local database implementation/testing. It has not been applied to production.

- Two new private tables, `private.plannix_title_files` and `private.plannix_title_imports`: RLS enabled, no browser/service-role table privileges, organisation/year cascade cleanup via the private file baseline, and durable batch receipts.
- Four new authenticated-only SECURITY DEFINER RPCs: `plannix_download_lesson_titles(uuid,uuid,uuid)`, `plannix_preview_lesson_titles(uuid,uuid,uuid,uuid,jsonb)`, `plannix_commit_lesson_titles(uuid,uuid,uuid,text)` and `plannix_lesson_titles_status(uuid,uuid,uuid,text)`. Each uses the existing confirmed personal-owner authorization; authenticated EXECUTE is not authority to another owner's data. PUBLIC/anon/service-role EXECUTE is revoked.
- One owner-only invoker helper, `private.plannix_title_snapshot(uuid,uuid)`, reuses the shipped dated reader, frozen period ordering and existing locks. No private helper is granted to authenticated/service roles.
- Every new routine has an empty search path. All existing routine bodies/security/ACLs, table/column grants, RLS and policies remain unchanged. No existing routine signature is replaced. The existing 58 migration files byte-match the base.

SHA-256: `d8818f31832e9efe156929dd677f0a4d8e6a7ab30f362d71d297854b60526be5`.

## Backup assessment and rollout separation

No fresh backup/restore process was started. Under the recorded risk-based approach, this migration is additive: it creates private import metadata and RPCs without transforming or deleting existing application rows, weakening existing permissions or altering schedule selection. No specific migration risk requiring a fresh backup was found. The accepted older verified backup remains an older recovery point; restoring it would lose subsequent data and is not an undo mechanism for title imports.

A code rollback must leave the new private tables/receipts and successfully saved titles in place. Do not drop the tables or restore an old database merely to roll back UI code. To correct an unwanted imported title, use the normal editor or a fresh current CSV with an explicit new preview. Reusing the original consumed/stale file is intentionally blocked. This release does not add an automatic undo feature.

Future operator order remains separate: review and guarded local commit; read-only production preflight and dry run (58 installed, one reviewed pending); separately authorized migration application and permission/RLS/schema-cache/RPC postchecks (59 installed); separate guarded push/deployment; then the teacher explicitly downloads, edits, previews and applies a file. Do not deploy the new CSV application code before its RPCs are installed. No production commands or commit/push guard are authorized by this local preview handoff alone.

## Verification and evidence

Authoritative final evidence: `/private/tmp/plannix-title-csv-final-reviewed/`. **All seven commands passed on the final files.** 46 real-SQL assertions, **116 client tests**, **7 HTTP route tests**, **30 desktop/mobile CSV checks**, **37 retained report checks** (13 sizes and 10 A4 pages), **32 active-report checks** (including two exact-base geometry/style comparisons), and both auth-mode builds/audits pass. SQL includes a representative whole-year batch with more than 150 changed titles, injected late-row rollback, altered identities, blank preservation, stale notes/resources/cancellation, foreign owner/year/class denial, original receipt recovery and consumed-file protection. Client/browser checks include invalid replacement files, definite and uncertain failures, local-storage failure/recovery, reload/account/year/class isolation, progress cleanup, keyboard Escape/focus return and title-only report refresh. Screenshots were inspected on desktop and mobile. Counts are from these final runs, not sums of historical attempts.

Before/after manifests cover **686 execution inputs** including the SQL fixtures. Both have aggregate SHA-256 **`42d6bada446a5821c19a7755b55a12fc6c6db9ed9a3049356b0dddaa7f13467f`**. Documentation and generated preview/build output are excluded. The reviewed migration hash is pinned below and in `sql/results.json`; all 58 committed migrations remain unchanged. The full disposable SQL target and its resources were cleaned and verified; only the separate synthetic review preview remains running. Whitespace and changed-source secret checks pass.

Commands are captured verbatim with exit codes in `exact-input-verification.json`:

```sh
node --test src/utils/lessonTitleCsv.test.js src/utils/lessonTitleImport.test.js src/utils/effectiveSchedule.test.js src/utils/classMonitor.test.js src/utils/classMonitorWorkbook.test.js src/utils/datedTimetable.test.js src/utils/datedLessonActions.test.js src/utils/accountDeletion.test.js
node --test server/routes/lesson-title-routes.test.js
python3 scripts/test-lesson-title-csv-db.py --output /private/tmp/plannix-title-csv-final-reviewed/sql
node scripts/test-lesson-title-csv-browser.js --output=/private/tmp/plannix-title-csv-final-reviewed/csv-browser --serve
node scripts/test-reports-browser.js
node scripts/test-active-class-monitor-browser.js --output=/private/tmp/plannix-title-csv-final-reviewed/active-browser
node scripts/test-server-auth-bundle.js
```

SQL uses a fresh local Supabase database and the real shipped authorization, reader, lock, revision and lesson-write machinery. Its default-active selection fixture is transaction-only, with the release gate still false; everything is rolled back and its unique database/container/volumes/network are cleaned. The catalog comparison covers existing routines and 125 existing tables with effective table/column privileges across all local roles. It checks owner-only private tables/helpers and new authenticated RPC ACLs. The locally installed Supabase CLI is explicitly pinned to verified version 2.115.0 for this new runner; the application dependency files are unchanged. The CLI's generated `cli-latest` version cache was preserved outside the worktree in `/private/tmp/plannix-title-csv-tooling-cache/`, with a receipt, rather than broadly exempting release files.

The standalone browser preview uses an explicitly labelled in-memory synthetic API with session-local persistence. Client and HTTP route tests use injected transport; the SQL contracts exercise the real database independently. These tests do not claim an actual PostgREST/email or production import rehearsal. Production schema-cache/timeout checks remain rollout postchecks. Both auth-mode production builds exclude the synthetic CSV entry, fixture controls and local test markers.

Historical development evidence includes the initial local CLI-version mismatch, a runner missing the per-migration transaction used by Supabase, two corrected SQL name collisions, early modal focus restoration, the extra mobile action-row layout and superseded recovery refinements. A stale-resource test initially selected a cancelled lesson at random, outside the exported active set; its probe was corrected to target an active exported lesson. Failed/superseded runs are not counted as passing. Runs that created databases recorded cleanup in their own results; no existing database or user test record was reset.

## Local walkthrough

**[Current local synthetic preview](http://127.0.0.1:50314/reports)** — no production connection or real notification delivery.

1. Select **Year 9 English**, then **Lesson-title CSV** beside the Class Monitor tab. Download includes past active lessons even though the report initially hides past rows.
2. **Download lesson-title CSV**, edit only Lesson title in a UTF-8 CSV editor/spreadsheet, retain all rows and read-only columns, then choose the edited file. Inspect current/new titles before **Apply title changes**.
3. For a ready-made example, close the modal and open **Local test controls → Download synthetic edited example**. It changes one past and one Wednesday title, leaves another title blank to prove preservation, and excludes all cancelled lessons. Upload that file through the normal dialog.
4. For uncertainty, close the dialog, use **Lose import reply**, then upload/review/apply a fresh edited sample. Use **Check original import status**, including after closing/reloading. **Status not confirmed** demonstrates that no second Apply is offered; **Restore import replies** restores both switches. No real delivery exists in this fixture.
5. To test stale detection, download an edited sample, then use **Change notes elsewhere** before uploading. It must reject the stale file without overwriting the saved notes. Do not clear browser storage to resolve an uncertain request.

Desktop/mobile review screenshots are in `csv-browser/1365-preview.png`, `390-preview.png` and the corresponding report images. The separate active-report comparison retains before/after geometry and workbook/PDF artifacts. The preview remains loopback-only and independent of the completed SQL gate. Earlier local previews are left intact for any session recovery and are superseded review targets.

P3.3 teacher acceptance and the unresolved prototype audit remain open. No human acceptance or production certification is inferred from automation.
