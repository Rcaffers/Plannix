# P3.5 effective consumers disposable gate

Exact base: `23857f9f4e02630746b5727c3aaa6d4c429a56a7`. Run:

```sh
python3 scripts/test-timetable-p3-part5-db.py --output /private/tmp/plannix-p35-review
node --test src/utils/effectiveSchedule.test.js src/utils/classMonitor.test.js src/utils/classMonitorWorkbook.test.js src/utils/morningSummary.test.js server/morningSummary/*.test.js server/routes/morning-summary*.test.js
node scripts/test-reports-browser.js
node scripts/test-notifications-browser.js
node scripts/test-server-auth-bundle.js
```

The full standard runner retains 706 SQL assertions and the 172-case P3.3 map, adds 33 worker/date/action/access assertions and 142 existing summary preference/delivery/pilot/current-session/detail-consent assertions (881 total). It retains both HTTP auth modes, races, dated editor/actions, P3.3/routing and layout checks. The consumer browser journey compares Monitor/Excel/print and summary values with real disposable SQL, verifies fail-closed recovery including weekend-only ranges and A/B phase, and compares identical data through frozen exact-base/current report and summary renderers at desktop/mobile sizes, including empty years with the original setup guidance and grouped school/public holiday ranges. Only the operator-approved explanatory note is normalized in the baseline comparison. Workbook columns/sheets and CSS/print structure stay unchanged.

The catalog gate pins the additive migration and compares the base before applying it: five existing snapshot/claim/dispatch/detail bodies change, six private owner-only helpers are added, and existing routine signatures/security/ACLs plus all table/column/policy/ownership/RLS settings remain unchanged. Reader copies are captured from the verified base during migration; parity assertions detect projection drift. Future reader-body updates must review/update these copies as well.

Service-role snapshot access is checked against the target user's authoritative personal organisation and selected year. The worker credential remains the application's trusted service credential, not an organisation-isolated credential. Tests deny mismatched owner/year pairs, another owner's real notification reference, unconfirmed targets and direct helper execution. Only calendar eligibility in the live pilot claim/device/dispatch/detail gates changes to the effective source; existing job/session/device/consent checks remain unchanged. A real bound-session/device fixture exercises claiming, final dispatch and v2 detail authorization when legacy/frozen calendars disagree. Synthetic selection injection exists only inside a rollback-only SQL fixture to exercise effective/default reads; it never invokes activation or changes the release gate. The persistent local preview uses explicit timeline reads, zero active selections, disabled preferences/delivery and a false release gate.

`--p35-sql-only` and `--consumers-only` are focused development modes, not full passing gates. `--preview-only --serve-preview` creates an independent disposable local review instance. No existing database URL is accepted. Teacher acceptance remains pending; signup/email/PostgREST are P4. No production access, commit or activation.
