# Class Monitor: active teaching lessons only

Reviewed base: `c76a581a360a10130eba22bc60d1d177e674bb7c`. Isolated worktree `/private/tmp/plannix-class-monitor-active-lessons`, branch `fix/class-monitor-active-lessons`. Changes remain unstaged and uncommitted. The original worktree and its existing work were left untouched.

## Behaviour and boundaries

Class Monitor now excludes cancelled dated occurrences before constructing lesson rows, regardless of whether cancellation was manual or caused by a school holiday/INSET closure. Frozen per-date class, period, time, room and planning remain authoritative for active lessons, including either side of a timetable change. Legacy closed dates no longer reconstruct missed lessons from repeating placements. Calendar range headings remain the existing nonlesson separators; they are not counted as teaching lessons.

Excel uses exactly the displayed row set, including the current Show all lessons / Hide past lessons choice. Its exporter also defensively rejects cancelled lesson and old closure-slot rows. Printing uses the same rendered report. Existing layout, wording, styles, navigation and responsive/print rules are unchanged. Excel retains its two sheets, six columns, widths, dates, literal text and formatting.

The existing report/workbook contains no total or completion calculation/widgets. No new calculation or UI was invented. `isActiveClassMonitorLesson` defines the active teaching population for any such calculations; tests verify active/populated counts without cancelled lessons or calendar headings contributing.

Cancelled lesson records, dates, identities, rooms, titles, notes and resource associations remain untouched in reader results and storage. No cancellation, planning transfer, timetable save or other write is issued by this change. Complete-source validation still runs before projection, so an incomplete cancelled DTO does not mask a broken read. Source-selection failures still block export/print and retain Retry report.

**Planned full-year lesson-title CSV contract:** use the same active lesson eligibility across the entire selected academic year, including past active lessons. Do not apply Monitor's current/future display toggle to that full-year CSV. Exclude manual, school-holiday and INSET cancellations, and exclude calendar heading rows from lesson counts and completion calculations. No full-year lesson-title CSV implementation exists in this reviewed base; this task records and tests the shared eligibility rule rather than adding a CSV screen or format.

## Migration assessment

No migration, schema, RPC, permission or RLS change is required. All **58 migration files byte-match the exact base**. Only client reporting projection/export code changes; the dated reader and mutation protocols remain unchanged. No production access/change, backup, data reset, activation or notification change occurred. Existing records and delivery settings were not touched.

## Final verification

Authoritative evidence: `/private/tmp/plannix-class-monitor-active-review/`.

All four commands exited 0 on matching before/after manifests:

```sh
node --test src/utils/datedTimetable.test.js src/utils/datedLessonActions.test.js src/utils/morningSummary.test.js src/utils/classMonitor.test.js src/utils/classMonitorWorkbook.test.js src/utils/effectiveSchedule.test.js
node scripts/test-reports-browser.js
node scripts/test-active-class-monitor-browser.js --output=/private/tmp/plannix-class-monitor-active-review/final-dated-reviewed
node scripts/test-server-auth-bundle.js
```

- **82 client tests**: active-only projection/export, cancellation preservation, past active eligibility, source validation, A/B, Wednesday frozen labels/rooms, and retained lesson-editor/action/summary regressions.
- **37 retained browser assertions**, 13 screen sizes and 10 A4 pages: report layout, period numbering, filters, printing, error/retry, late responses and account/year/class scope protection.
- **32 dated desktop/mobile checks**, including two same-data exact-base layout/style comparisons at 1365px and 390px (DPR 1, 100% zoom). Six cancellations cover manual, school-holiday and INSET causes before/after Wednesday 9 December; only four active lessons appear. Downloaded XLSX and extracted A4 PDF text match the report. Hide-past Excel matches its filtered view. Raw source records retain notes/links; preview makes no writes. Desktop/mobile screenshots inspected.
- Both production auth-mode builds/audits pass. No stylesheet changes. Whitespace check passes.

`inputs-before.json` and `inputs-after.json` cover **653 execution inputs**, excluding documentation, generated bundles and local dependency tooling. Both aggregate hashes are **`c54d009989e529bf27b3f89c09ca620f1d5ab415fc3afa63cea6ec9b72ce6599`**. `exact-input-verification.json` records commands, all exit codes and matching hashes. `scope-checks.json` records unchanged migrations/styles and an empty index. This is tested uncommitted source evidence, not a commit.

Early comparison-harness runs exposed external baseline dependency resolution and Chrome startup/navigation races. Those harness issues were fixed. Earlier/failed runs are excluded from the totals above; the frozen-input rerun is authoritative. No runtime issue was found in the final report paths. This is synthetic local verification, not a production API or database rehearsal.

## Local review

Open **http://127.0.0.1:49489/reports**, select **Year 9 English**, and use From **30/11/2026**, To **18/12/2026**. Click **Show all lessons** to include the two past active lessons along with Wednesday 9 December and Monday 14 December. The synthetic clock is Wednesday 9 December. Cancelled lesson titles/notes are absent; the existing gold calendar headings remain. Try **Export Excel** and **Print**, then **Hide past lessons** and export again to compare the filtered rows.

Desktop/mobile examples: `/private/tmp/plannix-class-monitor-active-review/final-dated-reviewed/1365-after.png` and `390-after.png`; corresponding before screenshots, workbooks and A4 PDFs are alongside them. `browser-results.json` contains geometry/style measurements. `running-preview-verification.json` confirms that the running preview's JS/CSS byte-match the final tested bundle. The preview is loopback-only, synthetic, has no production connection and cannot send notifications. Production code does not import this standalone review entry.

Stop for human review. No staging, commit or push has been performed. P3.3 teacher acceptance and other previously open release checks are not completed by this reporting change.
