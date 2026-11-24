# P1 corrected schema and validation

Base: **76906fb2daf259a8feff8eeb5e9664e338083b07**, worktree `/private/tmp/plannix-timetable-p1`, branch `feature/timetable-prospective-foundation`. This is the authorized correction to the uncommitted, unapplied P1 migration; existing production/test records and provisioning are untouched. The previous pre-correction review is retained at `/private/tmp/plannix-p1-schema-review-before-corrections.md`.

**P1 corrections are ready for review.** No active timeline, live publication/write API, move/swap collision handling, file upload or live historical-protection claim is included.

## 1. Confirmed A/B rule now implemented

The allocator counts school weeks with at least one open Monday–Friday day within the frozen academic-year horizon. A fully closed school week consumes no phase. It uses the version's own immutable closures and A anchor, not today's saved holidays or this teacher's remaining lesson count. One materialized week-code calculation is performed per week during allocation; reads allocate nothing.

| Week | State | New P1 and current Plannix |
|---|---|---|
| 1 | Teaching | A |
| 2 | Half-term, would-be B | No lessons; B not consumed |
| 3 | First teaching week back | B |
| 4 | Following teaching week | A |

Partial closures still count once when any school day is open. A union of closure rows covering Monday–Friday pauses the cycle too. An initial partial academic week with open Friday counts even if this teacher has no Friday lessons. Date arithmetic and protection remain server-side Europe/London; no per-lesson-end locking or job.

`--cycle-acceptance` passed independently: nine assertions, successful exit and verified cleanup. It is also included in the **default** database suite, so the normal suite cannot stay green while ignoring this rule.

## 2. Separate URLs linked directly to occurrences

`plannix_lesson_resources` has its own UUID and a composite FK `(occurrence_id,timeline_id,organisation_id)` to the dated occurrence. It has **no plan FK**. A resource exists without a plan/notes row. A move keeps the occurrence ID, hence resource IDs/URLs remain attached. Changing a resource's identity or occurrence on UPDATE is rejected. A replacement lesson has a new occurrence ID and does not receive old resources automatically.

Fields: resource ID, occurrence/timeline/org scope, HTTP(S) URL, optional label, sort order, removed flag and revision. URL validation bounds length, requires HTTP/HTTPS and rejects unencoded whitespace; it does not fetch/validate destinations or canonicalize/deduplicate URLs. Soft removal hides a URL while retaining its record. P1 exposes no app write operation.

**URLs already written in notes are preserved verbatim.** No extraction, migration, rewriting or deduplication of notes occurs. Creating/removing separate resources does not alter those URLs.

### Future files, deliberately outside P1

Each resource already has its own stable ID, separate from the occurrence ID. A future reviewed migration can add a `file_id` FK to a stored-file row's **own** ID (including matching-org scope), with a resource-kind/exclusivity rule for URL versus file. This does not require changing occurrence IDs or using a URL as a file identity. P1 does **not** create a dangling, unenforceable file UUID column or claim file references work now. It contains no upload, MIME/blob processing, storage permissions, file-copy behaviour or storage erasure.

Moving a lesson will continue to preserve its resource associations through occurrence ID. Replacing it keeps the new lesson separate. Whether copying a resource shares or duplicates a file, and how account erasure removes stored objects safely, belong to the future upload design. Current account erasure removes **URL rows**, not external files at those URLs.

## 3. Frozen metadata follows actual consumers

Sources checked: `TimetableLayoutContext.jsx`, `ProjectCard.jsx`, `timetableLayout.js`, `classMonitor.js`, `Reports.jsx`, `classMonitorWorkbook.js`, the saved layout RPC and academic-year route. Print uses the same rendered timetable/monitor rows.

### Calendar

The saved academic-year/API model currently persists only `holidayType: school|public`, dates and label. It does **not** have a dedicated INSET field. The monitor's `holidayReportKind` uses public holidays directly, an explicit `closureType: holiday|closure` when provided, and otherwise `school-unknown` (“School holiday or closure”). Labels such as “INSET” are not evidence from which to invent a kind.

The frozen closure rows now retain `holiday_type` and nullable `closure_type` alongside exact label/range. A missing explicit closure classification remains null. These values are returned in version bundles, so future timetable/report/print adapters do not consult today's settings. They support the current distinction without pretending old saved school holidays have known INSET semantics.

### Periods

The main timetable uses teaching identity/number and layout-generated rows; the monitor sorts teaching periods by order/number/ID and uses their times. Layout/printing also use registration/break/lunch types, enabled state and visibility. Hidden fixed blocks can still affect teaching times.

Frozen period rows now include **type, number, enabled and visible** as well as ID, label, order and times. The resolver returns all period metadata for the applicable bundle, including disabled or hidden fixed rows. Only enabled, visible teaching periods can receive lesson lines. No current settings join is needed to interpret historical rows. Bundles are restricted to versions applicable to the requested week or referenced by its moved occurrences, so appending a future version does not change an earlier week's metadata response.

## 4. Constraint decisions and what each prevents

| Rule | Reason / compatibility evidence |
|---|---|
| Nonnegative selector and audit revisions | Rejects invalid initial negative state. Existing timeline/occurrence/plan/exception rules retained; resources also use nonnegative revision. |
| UPDATE revision increments exactly one | Prevents unversioned mutations within guarded SQL. **Not** a substitute for expected-revision CAS in future public APIs. Allocator/preview selector still check expected revisions; all app DML remains denied. |
| Unique `(version_id,sort_order)` | Gives deterministic period order; supported layout RPC emits unique array positions. No chronological-order restriction beyond stored source order. |
| Unique teaching number per version; one registration/lunch | Preserves identities used for lesson mapping and matches existing supported saved-layout restrictions. Multiple breaks and repeated labels remain permitted. |
| Teaching number 1–12 and enabled/visible | Matches supported UI teaching counts and prevents placing lessons on disabled/hidden/non-teaching rows. |
| Enabled rows require positive duration | Prevents empty/backwards teaching or enabled fixed blocks. |
| Disabled non-teaching rows permit zero duration | Matches existing disabled registration/lunch placeholders; avoids rejecting valid zero-length lunch. |
| Reject teaching/teaching overlap | Prevents two teaching periods representing overlapping timetable slots. Adjacent intervals are allowed. |
| **No blanket overlap exclusion** | Existing registration/break/lunch intervals can overlap and are merged for teaching placement. Rejecting all overlaps would break supported layouts. Actual overlapping/hidden/zero-duration payloads from the shipped validator pass P1 allocation. |
| Resource scope FK and immutable occurrence link | Stops cross-org association and retargeting old resources to a replacement lesson. |

Period-number input preserves explicit `number` or source `periodNumber`; explicit invalid null teaching numbers do not silently become a guessed number. Existing minimal P1 fixture inputs without number/type retain the documented teaching defaults. No new general live API or revision protocol was shipped.

## 5. Grants, identity, erasure and rollover

All **12** new tables are RLS-enabled. authenticated has SELECT only, scoped by existing organisation/class roles; audit read remains admin-only. anon/service_role/PUBLIC have no direct table privileges. No app role has INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER, including resources; the audit sequence is revoked too. Trigger guards still reject ordinary deletes/truncation. Allocation/setup/preview-selection and cycle calculation are internal controlled database functions, not app-executable publication paths.

The resource read policy follows the occurrence, not the presence of a plan. Functional tests cover resources before planning, Student's enrolled class and cross-personal-org denial. No teacher ownership, HOD access or shared-school permission change.

Deliberate account erasure through the existing personal-organisation cleanup removes immutable versions, occurrences, planning, URL resources and scoped audit. Ordinary row deletion remains blocked. Account authentication/reset/retirement protections are untouched.

New-year setup creates a distinct frozen horizon, does not allocate automatically or activate a timeline, and does not extend the previous year's occurrences. Reads beyond horizon fail explicitly. New personal provisioning stays unchanged; fixtures use existing onboarding, explicit saved year/configuration, controlled prepare/allocation and **preview-only** selection.

Active=true is still forbidden. Existing test/default timetables are unchanged. P2 owns active selection/routing, public write/CAS/idempotency contracts and live move/swap collision handling. Template teaching-period validation is not a claim of live effective-slot collision protection.

## 6. Validation and measurements

Fresh disposable replay uses all 46 migrations, including the corrected unapplied migration. No production target/credentials or linked command is used.

- Default SQL suite: **367 passed**, no skips — 71 foundation, 9 cycle acceptance, 31 URL/metadata/constraints, 172 existing rooms and 84 existing session checks.
- **54 existing Node tests** passed for layout, year, monitor/workbook and session helpers.
- **2 additional source compatibility checks** passed. They use actual `validateTimetableLayoutBody`, `buildRowSegments` and `holidayReportKind`; stored supported fixture output is checked against those functions, not only hand-written assumptions.
- Concurrency workload still passes stale CAS, bounded lock timeout/full rollback, explicit retry after release and rechecking date after a held lock across a controlled clock boundary.
- **1,464 occurrences over 340 days / 30 weekly lesson slots:** allocation about **570 ms**; owner week-read mean **4.10 ms**; authenticated mean **11.53 ms** over 20 reads. Occurrence relation including indexes about **1.61 MiB**. Synthetic local measurements, not a production SLO; no real phone/new-model UI was exercised.
- Current erasure/rollover/grant evidence was rerun. Unaffected existing authentication and inactive-selector implementation remain as previously reviewed; live browser authentication/cutover are not newly certified.
- Disposable resources removed after each run. No production migration, activation, commit, push or deploy.

Run `python3 scripts/test-timetable-p1-db.py --output /private/tmp/plannix-p1-check` for default suite, `--cycle-acceptance` for just the confirmed cycle gate, and `node scripts/test-timetable-p1-metadata.mjs` for source-layout compatibility. These require pinned local dependencies/CLI 2.114.0 and Docker. [Verification](p1-verification.json) and [full catalog](p1-schema-catalog.json) record the actual final definitions/grants.


## Appendix: updated complete catalog

12 tables, 102 columns and 19 foreign keys. All FKs are immediate/non-deferrable, ON UPDATE NO ACTION. `—` means no explicit default. PK columns are NOT NULL.

### plannix_lesson_exceptions

| Column | PostgreSQL type | Nullable | Default / generation |
|---|---|---|---|
| `occurrence_id` | `uuid` | No | `—` |
| `timeline_id` | `uuid` | No | `—` |
| `organisation_id` | `uuid` | No | `—` |
| `date_override` | `date` | Yes | `—` |
| `start_time` | `time without time zone` | Yes | `—` |
| `end_time` | `time without time zone` | Yes | `—` |
| `period_label` | `text` | Yes | `—` |
| `room_overridden` | `boolean` | No | `false` |
| `room_id` | `uuid` | Yes | `—` |
| `room_name` | `text` | Yes | `—` |
| `cancelled` | `boolean` | No | `false` |
| `revision` | `bigint` | No | `0` |

Constraints:

- `plannix_lesson_exceptions_check`: `CHECK ((((start_time IS NULL) AND (end_time IS NULL) AND (period_label IS NULL)) OR ((start_time IS NOT NULL) AND (end_time IS NOT NULL) AND (end_time > start_time) AND (period_label IS NOT NULL))))`.
- `plannix_lesson_exceptions_check1`: `CHECK ((((NOT room_overridden) AND (room_id IS NULL) AND (room_name IS NULL)) OR (room_overridden AND (((room_id IS NULL) AND (room_name IS NULL)) OR ((room_id IS NOT NULL) AND (room_name IS NOT NULL) AND ((length(btrim(room_name)) >= 1) AND (length(btrim(room_name)) <= 200)))))))`.
- `plannix_lesson_exceptions_period_label_check`: `CHECK (((length(btrim(period_label)) >= 1) AND (length(btrim(period_label)) <= 100)))`.
- `plannix_lesson_exceptions_revision_check`: `CHECK ((revision >= 0))`.
- `plannix_lesson_exceptions_occurrence_id_timeline_id_organi_fkey`: `FOREIGN KEY (occurrence_id, timeline_id, organisation_id) REFERENCES plannix_lesson_occurrences(id, timeline_id, organisation_id) ON DELETE CASCADE`; DELETE **CASCADE**, UPDATE **NO ACTION**.
- `plannix_lesson_exceptions_pkey`: `PRIMARY KEY (occurrence_id)`.

Indexes:

- `CREATE INDEX plannix_exceptions_date ON public.plannix_lesson_exceptions USING btree (timeline_id, date_override) WHERE (date_override IS NOT NULL)`.
- `CREATE UNIQUE INDEX plannix_lesson_exceptions_pkey ON public.plannix_lesson_exceptions USING btree (occurrence_id)`.

Every table has enabled `p1_guard` row and `p1_no_truncate` statement triggers. SELECT policy `p1_read` restricts authenticated scope. Exact trigger/policy expressions and effective grants are in the catalog JSON.

### plannix_lesson_occurrences

| Column | PostgreSQL type | Nullable | Default / generation |
|---|---|---|---|
| `id` | `uuid` | No | `gen_random_uuid()` |
| `timeline_id` | `uuid` | No | `—` |
| `organisation_id` | `uuid` | No | `—` |
| `series_id` | `uuid` | No | `—` |
| `nominal_week` | `date` | No | `—` |
| `version_id` | `uuid` | No | `—` |
| `class_id` | `uuid` | No | `—` |
| `base_date` | `date` | No | `—` |
| `period_id` | `uuid` | No | `—` |
| `superseded` | `boolean` | No | `false` |
| `revision` | `bigint` | No | `0` |

Constraints:

- `plannix_lesson_occurrences_nominal_week_check`: `CHECK ((EXTRACT(isodow FROM nominal_week) = (1)::numeric))`.
- `plannix_lesson_occurrences_revision_check`: `CHECK ((revision >= 0))`.
- `plannix_lesson_occurrences_version_id_period_id_fkey`: `FOREIGN KEY (version_id, period_id) REFERENCES plannix_schedule_periods(version_id, id)`; DELETE **NO ACTION**, UPDATE **NO ACTION**.
- `plannix_lesson_occurrences_version_id_series_id_class_id_fkey`: `FOREIGN KEY (version_id, series_id, class_id) REFERENCES plannix_schedule_lines(version_id, series_id, class_id)`; DELETE **NO ACTION**, UPDATE **NO ACTION**.
- `plannix_lesson_occurrences_version_id_timeline_id_organisa_fkey`: `FOREIGN KEY (version_id, timeline_id, organisation_id) REFERENCES plannix_schedule_versions(id, timeline_id, organisation_id) ON DELETE CASCADE`; DELETE **CASCADE**, UPDATE **NO ACTION**.
- `plannix_lesson_occurrences_pkey`: `PRIMARY KEY (id)`.
- `plannix_lesson_occurrences_id_timeline_id_organisation_id_key`: `UNIQUE (id, timeline_id, organisation_id)`.
- `plannix_lesson_occurrences_timeline_id_series_id_nominal_we_key`: `UNIQUE (timeline_id, series_id, nominal_week)`.

Indexes:

- `CREATE UNIQUE INDEX plannix_lesson_occurrences_id_timeline_id_organisation_id_key ON public.plannix_lesson_occurrences USING btree (id, timeline_id, organisation_id)`.
- `CREATE UNIQUE INDEX plannix_lesson_occurrences_pkey ON public.plannix_lesson_occurrences USING btree (id)`.
- `CREATE UNIQUE INDEX plannix_lesson_occurrences_timeline_id_series_id_nominal_we_key ON public.plannix_lesson_occurrences USING btree (timeline_id, series_id, nominal_week)`.
- `CREATE INDEX plannix_occurrences_date ON public.plannix_lesson_occurrences USING btree (timeline_id, base_date, id)`.

Every table has enabled `p1_guard` row and `p1_no_truncate` statement triggers. SELECT policy `p1_read` restricts authenticated scope. Exact trigger/policy expressions and effective grants are in the catalog JSON.

### plannix_lesson_plans

| Column | PostgreSQL type | Nullable | Default / generation |
|---|---|---|---|
| `occurrence_id` | `uuid` | No | `—` |
| `timeline_id` | `uuid` | No | `—` |
| `organisation_id` | `uuid` | No | `—` |
| `title` | `text` | No | `''::text` |
| `notes` | `text` | No | `''::text` |
| `revision` | `bigint` | No | `0` |

Constraints:

- `plannix_lesson_plans_notes_check`: `CHECK ((length(notes) <= 5000))`.
- `plannix_lesson_plans_revision_check`: `CHECK ((revision >= 0))`.
- `plannix_lesson_plans_title_check`: `CHECK ((length(title) <= 200))`.
- `plannix_lesson_plans_occurrence_id_timeline_id_organisatio_fkey`: `FOREIGN KEY (occurrence_id, timeline_id, organisation_id) REFERENCES plannix_lesson_occurrences(id, timeline_id, organisation_id) ON DELETE CASCADE`; DELETE **CASCADE**, UPDATE **NO ACTION**.
- `plannix_lesson_plans_pkey`: `PRIMARY KEY (occurrence_id)`.

Indexes:

- `CREATE UNIQUE INDEX plannix_lesson_plans_pkey ON public.plannix_lesson_plans USING btree (occurrence_id)`.

Every table has enabled `p1_guard` row and `p1_no_truncate` statement triggers. SELECT policy `p1_read` restricts authenticated scope. Exact trigger/policy expressions and effective grants are in the catalog JSON.

### plannix_lesson_resources

| Column | PostgreSQL type | Nullable | Default / generation |
|---|---|---|---|
| `id` | `uuid` | No | `gen_random_uuid()` |
| `occurrence_id` | `uuid` | No | `—` |
| `timeline_id` | `uuid` | No | `—` |
| `organisation_id` | `uuid` | No | `—` |
| `url` | `text` | No | `—` |
| `label` | `text` | No | `''::text` |
| `sort_order` | `integer` | No | `0` |
| `removed` | `boolean` | No | `false` |
| `revision` | `bigint` | No | `0` |

Constraints:

- `plannix_lesson_resources_label_check`: `CHECK ((length(label) <= 200))`.
- `plannix_lesson_resources_revision_check`: `CHECK ((revision >= 0))`.
- `plannix_lesson_resources_sort_order_check`: `CHECK ((sort_order >= 0))`.
- `plannix_lesson_resources_url_check`: `CHECK ((((length(url) >= 1) AND (length(url) <= 4096)) AND (url ~* '^https?://[^[:space:]]+$'::text)))`.
- `plannix_lesson_resources_occurrence_id_timeline_id_organis_fkey`: `FOREIGN KEY (occurrence_id, timeline_id, organisation_id) REFERENCES plannix_lesson_occurrences(id, timeline_id, organisation_id) ON DELETE CASCADE`; DELETE **CASCADE**, UPDATE **NO ACTION**.
- `plannix_lesson_resources_pkey`: `PRIMARY KEY (id)`.

Indexes:

- `CREATE INDEX plannix_lesson_resources_occurrence ON public.plannix_lesson_resources USING btree (occurrence_id, sort_order, id)`.
- `CREATE UNIQUE INDEX plannix_lesson_resources_pkey ON public.plannix_lesson_resources USING btree (id)`.

Every table has enabled `p1_guard` row and `p1_no_truncate` statement triggers. SELECT policy `p1_read` restricts authenticated scope. Exact trigger/policy expressions and effective grants are in the catalog JSON.

### plannix_schedule_audit

| Column | PostgreSQL type | Nullable | Default / generation |
|---|---|---|---|
| `id` | `bigint` | No | `GENERATED ALWAYS AS IDENTITY` |
| `organisation_id` | `uuid` | No | `—` |
| `timeline_id` | `uuid` | No | `—` |
| `actor_id` | `uuid` | No | `—` |
| `operation` | `text` | No | `—` |
| `occurred_at` | `timestamp with time zone` | No | `clock_timestamp()` |
| `revision` | `bigint` | No | `—` |

Constraints:

- `plannix_schedule_audit_operation_check`: `CHECK ((operation = ANY (ARRAY['allocate'::text, 'select_preview'::text])))`.
- `plannix_schedule_audit_revision_check`: `CHECK ((revision >= 0))`.
- `plannix_schedule_audit_organisation_id_fkey`: `FOREIGN KEY (organisation_id) REFERENCES plannix_organisations(id) ON DELETE CASCADE`; DELETE **CASCADE**, UPDATE **NO ACTION**.
- `plannix_schedule_audit_timeline_id_organisation_id_fkey`: `FOREIGN KEY (timeline_id, organisation_id) REFERENCES plannix_schedule_timelines(id, organisation_id) ON DELETE CASCADE`; DELETE **CASCADE**, UPDATE **NO ACTION**.
- `plannix_schedule_audit_pkey`: `PRIMARY KEY (id)`.

Indexes:

- `CREATE UNIQUE INDEX plannix_schedule_audit_pkey ON public.plannix_schedule_audit USING btree (id)`.

Every table has enabled `p1_guard` row and `p1_no_truncate` statement triggers. SELECT policy `p1_read` restricts authenticated scope. Exact trigger/policy expressions and effective grants are in the catalog JSON.

### plannix_schedule_closures

| Column | PostgreSQL type | Nullable | Default / generation |
|---|---|---|---|
| `version_id` | `uuid` | No | `—` |
| `timeline_id` | `uuid` | No | `—` |
| `organisation_id` | `uuid` | No | `—` |
| `id` | `uuid` | No | `gen_random_uuid()` |
| `start_date` | `date` | No | `—` |
| `end_date` | `date` | No | `—` |
| `label` | `text` | No | `—` |
| `holiday_type` | `text` | No | `'school'::text` |
| `closure_type` | `text` | Yes | `—` |

Constraints:

- `plannix_schedule_closures_check`: `CHECK ((end_date >= start_date))`.
- `plannix_schedule_closures_closure_type_check`: `CHECK ((closure_type = ANY (ARRAY['holiday'::text, 'closure'::text])))`.
- `plannix_schedule_closures_holiday_type_check`: `CHECK ((holiday_type = ANY (ARRAY['school'::text, 'public'::text])))`.
- `plannix_schedule_closures_label_check`: `CHECK (((length(btrim(label)) >= 1) AND (length(btrim(label)) <= 200)))`.
- `plannix_schedule_closures_version_id_timeline_id_organisat_fkey`: `FOREIGN KEY (version_id, timeline_id, organisation_id) REFERENCES plannix_schedule_versions(id, timeline_id, organisation_id) ON DELETE CASCADE`; DELETE **CASCADE**, UPDATE **NO ACTION**.
- `plannix_schedule_closures_pkey`: `PRIMARY KEY (id)`.

Indexes:

- `CREATE UNIQUE INDEX plannix_schedule_closures_pkey ON public.plannix_schedule_closures USING btree (id)`.

Every table has enabled `p1_guard` row and `p1_no_truncate` statement triggers. SELECT policy `p1_read` restricts authenticated scope. Exact trigger/policy expressions and effective grants are in the catalog JSON.

### plannix_schedule_lines

| Column | PostgreSQL type | Nullable | Default / generation |
|---|---|---|---|
| `version_id` | `uuid` | No | `—` |
| `timeline_id` | `uuid` | No | `—` |
| `organisation_id` | `uuid` | No | `—` |
| `series_id` | `uuid` | No | `—` |
| `class_id` | `uuid` | No | `—` |
| `class_name` | `text` | No | `—` |
| `week_code` | `smallint` | No | `—` |
| `day_number` | `smallint` | No | `—` |
| `period_id` | `uuid` | No | `—` |
| `room_id` | `uuid` | Yes | `—` |
| `room_name` | `text` | Yes | `—` |

Constraints:

- `plannix_schedule_lines_check`: `CHECK ((((room_id IS NULL) AND (room_name IS NULL)) OR ((room_id IS NOT NULL) AND (room_name IS NOT NULL) AND ((length(btrim(room_name)) >= 1) AND (length(btrim(room_name)) <= 200)))))`.
- `plannix_schedule_lines_class_name_check`: `CHECK (((length(btrim(class_name)) >= 1) AND (length(btrim(class_name)) <= 200)))`.
- `plannix_schedule_lines_day_number_check`: `CHECK (((day_number >= 0) AND (day_number <= 4)))`.
- `plannix_schedule_lines_week_code_check`: `CHECK ((week_code = ANY (ARRAY[0, 1])))`.
- `plannix_schedule_lines_timeline_id_series_id_class_id_fkey`: `FOREIGN KEY (timeline_id, series_id, class_id) REFERENCES plannix_schedule_series(timeline_id, id, class_id)`; DELETE **NO ACTION**, UPDATE **NO ACTION**.
- `plannix_schedule_lines_version_id_period_id_fkey`: `FOREIGN KEY (version_id, period_id) REFERENCES plannix_schedule_periods(version_id, id)`; DELETE **NO ACTION**, UPDATE **NO ACTION**.
- `plannix_schedule_lines_version_id_timeline_id_organisation_fkey`: `FOREIGN KEY (version_id, timeline_id, organisation_id) REFERENCES plannix_schedule_versions(id, timeline_id, organisation_id) ON DELETE CASCADE`; DELETE **CASCADE**, UPDATE **NO ACTION**.
- `plannix_schedule_lines_pkey`: `PRIMARY KEY (version_id, series_id)`.
- `plannix_schedule_lines_version_id_series_id_class_id_key`: `UNIQUE (version_id, series_id, class_id)`.
- `plannix_schedule_lines_version_id_week_code_day_number_peri_key`: `UNIQUE (version_id, week_code, day_number, period_id)`.

Indexes:

- `CREATE UNIQUE INDEX plannix_schedule_lines_pkey ON public.plannix_schedule_lines USING btree (version_id, series_id)`.
- `CREATE UNIQUE INDEX plannix_schedule_lines_version_id_series_id_class_id_key ON public.plannix_schedule_lines USING btree (version_id, series_id, class_id)`.
- `CREATE UNIQUE INDEX plannix_schedule_lines_version_id_week_code_day_number_peri_key ON public.plannix_schedule_lines USING btree (version_id, week_code, day_number, period_id)`.

Every table has enabled `p1_guard` row and `p1_no_truncate` statement triggers. SELECT policy `p1_read` restricts authenticated scope. Exact trigger/policy expressions and effective grants are in the catalog JSON.

### plannix_schedule_periods

| Column | PostgreSQL type | Nullable | Default / generation |
|---|---|---|---|
| `version_id` | `uuid` | No | `—` |
| `timeline_id` | `uuid` | No | `—` |
| `organisation_id` | `uuid` | No | `—` |
| `id` | `uuid` | No | `—` |
| `label` | `text` | No | `—` |
| `sort_order` | `integer` | No | `—` |
| `start_time` | `time without time zone` | No | `—` |
| `end_time` | `time without time zone` | No | `—` |
| `period_type` | `text` | No | `'teaching'::text` |
| `period_number` | `integer` | Yes | `—` |
| `is_enabled` | `boolean` | No | `true` |
| `is_visible` | `boolean` | No | `true` |

Constraints:

- `plannix_schedule_periods_check`: `CHECK ((((period_type = 'teaching'::text) AND (period_number IS NOT NULL) AND ((period_number >= 1) AND (period_number <= 12)) AND is_enabled AND is_visible) OR ((period_type <> 'teaching'::text) AND (period_number IS NULL))))`.
- `plannix_schedule_periods_check1`: `CHECK (((is_enabled AND (end_time > start_time)) OR ((NOT is_enabled) AND (period_type <> 'teaching'::text) AND (end_time >= start_time))))`.
- `plannix_schedule_periods_label_check`: `CHECK (((length(btrim(label)) >= 1) AND (length(btrim(label)) <= 100)))`.
- `plannix_schedule_periods_period_type_check`: `CHECK ((period_type = ANY (ARRAY['teaching'::text, 'registration'::text, 'break'::text, 'lunch'::text])))`.
- `plannix_schedule_periods_sort_order_check`: `CHECK (((sort_order >= 0) AND (sort_order <= 30)))`.
- `plannix_schedule_periods_version_id_timeline_id_organisati_fkey`: `FOREIGN KEY (version_id, timeline_id, organisation_id) REFERENCES plannix_schedule_versions(id, timeline_id, organisation_id) ON DELETE CASCADE`; DELETE **CASCADE**, UPDATE **NO ACTION**.
- `plannix_schedule_periods_pkey`: `PRIMARY KEY (version_id, id)`.
- `plannix_schedule_periods_version_id_sort_order_key`: `UNIQUE (version_id, sort_order)`.

Indexes:

- `CREATE UNIQUE INDEX plannix_schedule_lunch ON public.plannix_schedule_periods USING btree (version_id) WHERE (period_type = 'lunch'::text)`.
- `CREATE UNIQUE INDEX plannix_schedule_periods_pkey ON public.plannix_schedule_periods USING btree (version_id, id)`.
- `CREATE UNIQUE INDEX plannix_schedule_periods_version_id_sort_order_key ON public.plannix_schedule_periods USING btree (version_id, sort_order)`.
- `CREATE UNIQUE INDEX plannix_schedule_registration ON public.plannix_schedule_periods USING btree (version_id) WHERE (period_type = 'registration'::text)`.
- `CREATE UNIQUE INDEX plannix_schedule_teaching_number ON public.plannix_schedule_periods USING btree (version_id, period_number) WHERE (period_type = 'teaching'::text)`.

Every table has enabled `p1_guard` row and `p1_no_truncate` statement triggers. SELECT policy `p1_read` restricts authenticated scope. Exact trigger/policy expressions and effective grants are in the catalog JSON.

### plannix_schedule_selection

| Column | PostgreSQL type | Nullable | Default / generation |
|---|---|---|---|
| `organisation_id` | `uuid` | No | `—` |
| `academic_year_id` | `uuid` | No | `—` |
| `timeline_id` | `uuid` | No | `—` |
| `revision` | `bigint` | No | `0` |
| `active` | `boolean` | No | `false` |

Constraints:

- `plannix_schedule_selection_active_check`: `CHECK ((active = false))`.
- `plannix_schedule_selection_revision_check`: `CHECK ((revision >= 0))`.
- `plannix_schedule_selection_organisation_id_fkey`: `FOREIGN KEY (organisation_id) REFERENCES plannix_organisations(id) ON DELETE CASCADE`; DELETE **CASCADE**, UPDATE **NO ACTION**.
- `plannix_schedule_selection_timeline_id_organisation_id_aca_fkey`: `FOREIGN KEY (timeline_id, organisation_id, academic_year_id) REFERENCES plannix_schedule_timelines(id, organisation_id, academic_year_id) ON DELETE CASCADE`; DELETE **CASCADE**, UPDATE **NO ACTION**.
- `plannix_schedule_selection_pkey`: `PRIMARY KEY (organisation_id, academic_year_id)`.

Indexes:

- `CREATE UNIQUE INDEX plannix_schedule_selection_pkey ON public.plannix_schedule_selection USING btree (organisation_id, academic_year_id)`.

Every table has enabled `p1_guard` row and `p1_no_truncate` statement triggers. SELECT policy `p1_read` restricts authenticated scope. Exact trigger/policy expressions and effective grants are in the catalog JSON.

### plannix_schedule_series

| Column | PostgreSQL type | Nullable | Default / generation |
|---|---|---|---|
| `id` | `uuid` | No | `—` |
| `timeline_id` | `uuid` | No | `—` |
| `organisation_id` | `uuid` | No | `—` |
| `class_id` | `uuid` | No | `—` |

Constraints:

- `plannix_schedule_series_timeline_id_organisation_id_fkey`: `FOREIGN KEY (timeline_id, organisation_id) REFERENCES plannix_schedule_timelines(id, organisation_id) ON DELETE CASCADE`; DELETE **CASCADE**, UPDATE **NO ACTION**.
- `plannix_schedule_series_pkey`: `PRIMARY KEY (timeline_id, id)`.
- `plannix_schedule_series_timeline_id_id_class_id_key`: `UNIQUE (timeline_id, id, class_id)`.

Indexes:

- `CREATE UNIQUE INDEX plannix_schedule_series_pkey ON public.plannix_schedule_series USING btree (timeline_id, id)`.
- `CREATE UNIQUE INDEX plannix_schedule_series_timeline_id_id_class_id_key ON public.plannix_schedule_series USING btree (timeline_id, id, class_id)`.

Every table has enabled `p1_guard` row and `p1_no_truncate` statement triggers. SELECT policy `p1_read` restricts authenticated scope. Exact trigger/policy expressions and effective grants are in the catalog JSON.

### plannix_schedule_timelines

| Column | PostgreSQL type | Nullable | Default / generation |
|---|---|---|---|
| `id` | `uuid` | No | `gen_random_uuid()` |
| `organisation_id` | `uuid` | No | `—` |
| `academic_year_id` | `uuid` | No | `—` |
| `horizon_start` | `date` | No | `—` |
| `horizon_end` | `date` | No | `—` |
| `revision` | `bigint` | No | `0` |
| `created_at` | `timestamp with time zone` | No | `clock_timestamp()` |

Constraints:

- `plannix_schedule_timelines_check`: `CHECK (((horizon_end >= horizon_start) AND ((horizon_end - horizon_start) <= 370)))`.
- `plannix_schedule_timelines_revision_check`: `CHECK ((revision >= 0))`.
- `plannix_schedule_timelines_academic_year_id_organisation_i_fkey`: `FOREIGN KEY (academic_year_id, organisation_id) REFERENCES plannix_academic_years(id, organisation_id) ON DELETE CASCADE`; DELETE **CASCADE**, UPDATE **NO ACTION**.
- `plannix_schedule_timelines_organisation_id_fkey`: `FOREIGN KEY (organisation_id) REFERENCES plannix_organisations(id) ON DELETE CASCADE`; DELETE **CASCADE**, UPDATE **NO ACTION**.
- `plannix_schedule_timelines_pkey`: `PRIMARY KEY (id)`.
- `plannix_schedule_timelines_id_organisation_id_academic_year_key`: `UNIQUE (id, organisation_id, academic_year_id)`.
- `plannix_schedule_timelines_id_organisation_id_key`: `UNIQUE (id, organisation_id)`.

Indexes:

- `CREATE UNIQUE INDEX plannix_schedule_timelines_id_organisation_id_academic_year_key ON public.plannix_schedule_timelines USING btree (id, organisation_id, academic_year_id)`.
- `CREATE UNIQUE INDEX plannix_schedule_timelines_id_organisation_id_key ON public.plannix_schedule_timelines USING btree (id, organisation_id)`.
- `CREATE UNIQUE INDEX plannix_schedule_timelines_pkey ON public.plannix_schedule_timelines USING btree (id)`.

Every table has enabled `p1_guard` row and `p1_no_truncate` statement triggers. SELECT policy `p1_read` restricts authenticated scope. Exact trigger/policy expressions and effective grants are in the catalog JSON.

### plannix_schedule_versions

| Column | PostgreSQL type | Nullable | Default / generation |
|---|---|---|---|
| `id` | `uuid` | No | `gen_random_uuid()` |
| `timeline_id` | `uuid` | No | `—` |
| `organisation_id` | `uuid` | No | `—` |
| `effective_from` | `date` | No | `—` |
| `cadence` | `smallint` | No | `—` |
| `anchor_monday` | `date` | No | `—` |
| `sealed` | `boolean` | No | `false` |
| `created_at` | `timestamp with time zone` | No | `clock_timestamp()` |
| `actor_id` | `uuid` | No | `—` |

Constraints:

- `plannix_schedule_versions_anchor_monday_check`: `CHECK ((EXTRACT(isodow FROM anchor_monday) = (1)::numeric))`.
- `plannix_schedule_versions_cadence_check`: `CHECK ((cadence = ANY (ARRAY[1, 2])))`.
- `plannix_schedule_versions_timeline_id_organisation_id_fkey`: `FOREIGN KEY (timeline_id, organisation_id) REFERENCES plannix_schedule_timelines(id, organisation_id) ON DELETE CASCADE`; DELETE **CASCADE**, UPDATE **NO ACTION**.
- `plannix_schedule_versions_pkey`: `PRIMARY KEY (id)`.
- `plannix_schedule_versions_id_timeline_id_organisation_id_key`: `UNIQUE (id, timeline_id, organisation_id)`.
- `plannix_schedule_versions_timeline_id_effective_from_key`: `UNIQUE (timeline_id, effective_from)`.

Indexes:

- `CREATE UNIQUE INDEX plannix_schedule_versions_id_timeline_id_organisation_id_key ON public.plannix_schedule_versions USING btree (id, timeline_id, organisation_id)`.
- `CREATE UNIQUE INDEX plannix_schedule_versions_pkey ON public.plannix_schedule_versions USING btree (id)`.
- `CREATE UNIQUE INDEX plannix_schedule_versions_timeline_id_effective_from_key ON public.plannix_schedule_versions USING btree (timeline_id, effective_from)`.

Every table has enabled `p1_guard` row and `p1_no_truncate` statement triggers. SELECT policy `p1_read` restricts authenticated scope. Exact trigger/policy expressions and effective grants are in the catalog JSON.
