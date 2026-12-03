# Teaching-day-first setup — approved database proposal

Base `d8ea314ec383f1a55ad5bd9c1ee414ce7a03231c`, verified before edits. Separate worktree `/private/tmp/plannix-teaching-day-first-setup`, branch `feature/teaching-day-first-setup`. The operator approved implementation and disposable local tests on 3 December 2026, without a fresh NAS backup or restore drill. The implementation and preservation evidence are recorded in [local review](teaching-day-first-review.md). No production database has been contacted or changed. The proposal below preserves the reviewed design.

## Why a migration is required

The existing teaching-day form cannot persist before a year exists:

- `plannix_timetables.academic_year_id`, `active_from` and `active_to` are NOT NULL. The year/organisation pair has a foreign key to a real academic year.
- `public.plannix_save_timetable_layout(uuid,uuid,uuid,bigint,jsonb)` rejects a null academic-year ID and locks/reads that year's actual dates before creating a timetable.
- Both `/api/timetable/layout` validation and `TimetableLayoutProvider` require a year. Settings disables Save without one.
- Personal schedule drafts also belong to a year/timeline. They cannot provide pre-year persistence.

Sources: `supabase/migrations/20260824205100_rebuild_plannix_schema.sql` (timetable definition), `20260916223000_add_timetable_layout_persistence_rpc.sql` (year validation/date lookup), `server/routes/timetable-layout-routes.js`, `src/context/TimetableLayoutContext.jsx`, and `src/pages/Settings.jsx`.

Browser recovery alone would not satisfy a saved-setting prerequisite checked independently by the create-year request. Placeholder years or relaxing timetable foreign keys/date boundaries would change the existing scheduling model unnecessarily.

## Proposed additive storage

One new private, workspace-scoped teaching-day template. Existing year-bound timetables retain all their constraints and relationships. The proposed schema shape is:

```sql
-- REVIEW ONLY. This is not an executable migration or an apply command.
create table private.plannix_teaching_day_templates (
  organisation_id uuid primary key
    references public.plannix_organisations(id) on delete cascade,
  revision bigint not null check (revision between 1 and 9007199254740991),
  layout jsonb not null check (
    jsonb_typeof(layout) = 'object'
    and octet_length(layout::text) <= 65536
  ),
  saved_at timestamptz not null default clock_timestamp()
);

alter table private.plannix_teaching_day_templates enable row level security;
revoke all on table private.plannix_teaching_day_templates
  from public, anon, authenticated, service_role;
```

`layout` holds the canonical teaching-day controls/periods already supported by Settings: name, week cycle, school-day start, periods, registration, breaks, lunch and visibility. It contains no year dates, class placements, rooms, lesson plans, resource links or go-live selection. A SQL validator must enforce the full existing layout contract; the basic JSON CHECK above is not sufficient on its own. Revision checking prevents one tab silently overwriting another.

## Proposed routine and enforcement inventory

- Add authenticated-only read/save RPCs for the teaching day, scoped to the confirmed personal owner's existing marked workspace. Use SECURITY DEFINER with an empty search path, explicit owner/scope checks, bounded validation and no caller-supplied actor. No direct table access or private-helper EXECUTE is granted to browser/service roles. This does not add a school workflow or school authority.
- The read/check resolves any valid persisted teaching-day source in that same authorised workspace: the new template, an existing saved legacy layout, or saved personal draft/published period definitions. Unsaved browser edits and defaults do not count. It returns a deterministic selected source and its revision so display and creation agree. Existing users do not need to save again or acquire a new template row merely to satisfy the prerequisite.
- Update `public.plannix_save_academic_year(uuid,uuid,text,date,date,jsonb)` only on its new-year branch (`target_academic_year_id IS NULL`). Resolve/check the saved teaching day under the existing workspace lock and reject missing/invalid data. Preserve the function signature, existing authority, security mode, search path and ACL. Existing-year updates retain their present validation/protected-date behavior.
- Guard authenticated personal-year INSERTs as well, so a direct Data API insert cannot bypass the prerequisite. The trigger must preserve privileged backup/restore and existing non-personal maintenance paths, without granting any new client authority. Its exact role/scope checks will be tested explicitly.
- During the normal create-year RPC, seed only that new year's layout from the selected saved teaching day, within the same transaction. Reuse the existing layout save machinery and generate new period identities. A failure rolls the new year/layout back together. First personal draft preparation then starts from those saved periods instead of replacing them with defaults. No old layout, published period, occurrence or plan is rewritten.

The approved RPC/private-helper definitions, trigger and existing-body patch are implemented and compared only in disposable local databases. Expected existing-body change: the academic-year save RPC. No change to existing table grants or RLS policies is proposed; new narrow RPC EXECUTE grants and the private table/trigger are explicit additions. The approved additive migration is `supabase/migrations/20261203120000_add_teaching_day_first_setup.sql`; it has not been applied to production.

## UI and request behavior after approval

1. Setup checklist and Help Assistant begin with **Teaching day**, linking to existing **Timetable settings**, followed by **Academic year**, Classes/Rooms and Input classes. Use the existing controls and **Save timetable layout** label.
2. With no year, saving periods/breaks/lunch persists the scoped teaching-day template. Reload and account switching use authoritative scoped saved state. This does not create a year, sample data, publication or activation.
3. **Create academic year** remains clickable. When no valid saved teaching day exists, clicking it keeps current inputs/state and shows exactly: **“Set up and save your teaching day before creating an academic year.”** Include **Set up teaching day** linking to `/settings`.
4. Enforce the same prerequisite independently in the create-year HTTP request and the database create path; a client completion flag is not trusted. Existing valid saved layouts satisfy it without another Save. Read failures remain errors with retry, rather than being misreported as missing saved settings.
5. Once valid, creation uses the normal year form and **Save academic year**. It takes the actual saved start/end dates, copies only teaching-day structure into the new year and preserves the separate publication/go-live choices.

## Verification and preservation required

Test fresh synthetic personal accounts saving a day before any year, blocked UI/request/RPC/direct inserts, valid existing layouts without resaving, malformed layouts, wrong-owner scopes, unconfirmed/read-only callers, reloads/account switches, concurrent edits and failed saves. Test the complete day → year → classes/rooms → Input classes → first publication journey on desktop/mobile with the existing Help Assistant. Compare all old year/publication/lesson/room/plan/resource rows before/after in disposable fixtures. Rehearse rollback of a failed new-year seed and account-erasure cleanup of the new template.

After approval, provide the requested local first-time journey preview and migration/catalog evidence before any commit or production command. Preserve current styling and existing saved records. Notifications, release/activation settings, production data, commit and push remain untouched. P3.3 teacher acceptance and the prototype audit remain open.
