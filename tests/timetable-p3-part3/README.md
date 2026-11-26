# P3.3 disposable Settings/publishing checks

Full gate (fresh network-isolated database, 53 migrations; no project URL or .env):

```sh
python3 scripts/test-timetable-p3-part3-db.py --output /private/tmp/plannix-p33-review
```

Requires local Docker, Chrome and pinned npm dependencies. The runner removes only its own labelled database resources. It compares existing grants/policies, runs retained SQL, replacement date contracts, race/HTTP gates and desktop/mobile screens. Restored copies of the P3.1, P3.2 and workspace/editor contracts are required by the standard runner. All 172 original cases have a checked disposition; no case is silently omitted. Auth provider/session and SQL HTTP transport are synthetic; SQL/RLS/functions and shipped middleware are real. Actual PostgREST and signup remain P4.

Local screen-share:

```sh
python3 scripts/test-timetable-p3-part3-db.py --browser-only --serve-preview --output /private/tmp/plannix-p33-teacher-preview
```

The printed URL binds 127.0.0.1 only. Ctrl-C stops the server and cleans its own database. Never tunnel or host it without separate approval. Browser-only mode is a development check, not full SQL sign-off. Scheduled/effective states are rendering simulations; no gate is opened. Facilitator controls are synthetic-only and never imported by the production application.

Ask before explaining: “What do you think will happen to your Tuesday Year 9 notes?” Follow `docs/timetable-history/p3-part3-wording.md`. Human teacher acceptance is pending.

The familiar personal screens use `PersonalDraftSetup` adapters around the existing components. The restored 22-assertion workspace file includes the five editor-preference persistence/validation checks; client adapter tests cover period/series identities, class defaults and rejection of planning attached to repeating placements. The rendered fixture also saves a school INSET through the actual Holidays form and shows it in publishing review. Date rules are implemented; see the section below.

`test-planner-preview-routes.js` is also run by the disposable runner. It checks Events, Notifications and Timetable settings through actual SettingsSubnav clicks, direct HTTP URLs and reloads, including selected tabs and unknown-route rejection. Local-only build substitutions mount the existing pages with empty/read-only synthetic event data and disabled notification services. The application router and production notification code are untouched.

## Date-rule gate

Run `--date-backend` to check both date rules, occupancy/rollback/receipts and held transactions before UI work. The normal run adds both shipped HTTP auth modes, first-setup/split-week browser checks and Settings routing. The original contract files remain unchanged. Restored copies use an academic-year start equal to their first publication, and `date-contracts.sql` independently covers past/midweek starts and later split weeks. One obsolete in-year-before-first-publication expectation is replaced by explicit out-of-horizon rejection; no obsolete initial-date assertion is claimed to pass. Native foundation/lesson/closure/resource/legacy suites remain. New date helpers have no app execution or RLS/grant expansion.

The server copies no legacy lessons/plans. Empty first coverage is the saved Settings start; only new authorized initialization can insert past occurrences. Later changes are strictly future, and the context-bound review rejects same-week lineage crossings. First initialization uses Week A in its first calendar week; full school-week closures pause the cycle.

## Restored regression accounting

`retired-contract-inventory.json` preserves all 172 original assertions. `restored-contract-map.json` names each original file/line/description/hash and its executable target file/line/description/hash. `scripts/p33_regression_coverage.py` validates completeness, uniqueness, original assertion bytes and target hashes before database setup. The runner also asserts that every mapped target suite is scheduled. Browser-only runs validate the map but report zero SQL assertions.

- `restored-drafts.sql`: 85 assertions, including account isolation, immutable draft/revision binding, raw/old-preview denial, labels, strict types, expiry, rollback, receipts and erasure.
- `restored-reconciliation.sql`: 65 assertions, including blank Unicode plans, explicit retention, continuing/replacement IDs/plans/links, compatible moves, archived rooms, incompatible destinations and full rollback.
- `restored-workspace.sql`: 22 assertions, including workspace isolation/read-only behaviour, review tokens and editor validation.
- `isolation-contracts.sql`: 18 additional authenticated-role checks across workspace/save/preview for Staff, Read Only, Student, other-owner and unconfirmed callers, plus positive scoped reads and no records from denied calls.
- `date-contracts.sql`: 59 date-specific assertions; the 435 original compatible foundation/lesson/calendar/resource/legacy checks remain.

Accounting: 171 original checks restored, one obsolete-rule check replaced, zero unexplained exclusions. The exact replacement for P3.1 `contracts.sql:45` is `restored-drafts.sql:48`, **before the saved year start is outside the horizon, never a legacy fallback**, expecting `22023/P1_OUTSIDE_ALLOCATED_HORIZON`. First publication now equals year start, so the old in-year `before_effective` empty state cannot occur in this saved-draft contract.

Fixtures alone change their saved year/Week A start, an in-year legacy probe and a controlled-clock protected-today scenario. Existing stale-plan commits expect P3.3's specific PLANS_CHANGED feedback. No authority, history guard or other runtime rule is weakened. Original P3.1/P3.2 and workspace files remain untouched.

The standard SQL target is **684 = 494 + 172 + 18**. Count reconciliation retains historical 602/607/494 results; browser-only reruns are not added. Behavioural coverage, not count, is the gate.

`migration-review-manifest.json` pins the P3.2 comparison commit, three reviewed migration hashes and nine existing-function signatures. The runner byte-compares all 50 committed migrations to that exact base, checks all three new hashes and compares live before/after catalogs. `exact-base-comparison.json`, `base-permissions.json` and `final-permissions.json` provide the result and detailed evidence.

Automation uses synthetic sessions/identities and SQL HTTP transport with real middleware and SQL/RLS/functions. Actual PostgREST and signup/email remain P4; unprompted Tuesday Year 9 notes teacher acceptance is separate and pending. No production access, real activation or notification sending is enabled by this runner.
