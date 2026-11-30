# Automatic published timetables and planning before go-live

Base `51547bdbfb579885692bf87142c96f718bcac43d`, branch `fix/personal-first-login-grid`, worktree `/private/tmp/plannix-personal-first-login-grid`. The approved first-login welcome card remains in this uncommitted change. This automatic-display refinement supersedes the earlier Open published timetable entry and separate planning banner/back button.

## Current behaviour

The normal Home/Timetable reader now shows a personal owner's published timetable automatically, even before a go-live date is chosen or reached. It reads the normal effective-source response first. For an explicitly inactive/scheduled response, the existing owner-authorized workspace RPC discovers the publication, then the existing explicit-timeline reader supplies the dated lessons in the same ProjectCard and lesson editor. A scheduled selection binds to its exact timeline. An unselected sole publication is displayed automatically; competing publications without an authoritative selection stop with an error rather than guessing. Empty drafts never become published lessons.

First coverage remains the saved academic-year start. Each date uses its own effective sealed version: a future Wednesday publication preserves the earlier Monday/Tuesday classes, times, rooms, plans and links. The normal date/week navigation remains available. A short notice shows the separate scheduled start while it is pending. There is no Open published timetable button, alternate planning screen or Back to timetable in use action.

Titles, notes and active resource links use the existing occurrence UUID and full expected revisions. The editor retains its save/close/focus, failed-save edits, local recovery and original-request status behaviour. The same lessons and content appear through the normal active reader after go-live. Nothing in this path publishes, reschedules, activates, changes placements/rooms or enables delivery.

Scope, completeness and requested-timeline identity are checked. Missing/unknown publication or selection metadata and failed reads cannot silently select legacy data. No publication still permits legacy only after an explicit inactive response; denied personal-workspace access adds no school workflow or authority. An active dated read with unavailable editing access remains read-only. The owner-only workspace RPC and mutation SQL still enforce confirmed personal ownership.

No migration, server API, routine body, policy or grant changed. All 55 committed migration files byte-match the exact base. Worker/report go-live selection and notification controls are unchanged.

## Refreshed previews

- Automatic Timetable: http://127.0.0.1:59823/timetable . Synthetic Sunday shows the published Monday/Tuesday 09:00 lessons in room 22 and Wednesday's later 10:00 schedule in room 24 immediately. Open Monday, save planning and a resource link, then reopen it. Advance local clock to Monday reloads the same lessons through the normal active source.
- First publication with no go-live choice: http://127.0.0.1:59823/timetable?firstPublication=1 . The saved-start publication appears without an Open button or activation step.
- Approved first-login welcome/empty grid: http://127.0.0.1:59831/timetable . This separate synthetic preview has no years or sample lessons and retains the checklist-only card and external 48px gap.

These previews have synthetic transport and local tab storage; they do not access production. The SQL protocol is rehearsed separately against real disposable functions. Old preview URLs are superseded review targets; no existing account or fixture records were reset.

## Final checks

- **84 client tests**: automatic/ambiguous/scheduled publication selection, incomplete discovery and wrong-scope denial, dated editor/actions/recovery, calendar/workspace and guidance/year regressions.
- **24 desktop/mobile rendered checks**, 1365px and 390px: first publication automatically visible from saved start with no go-live choice; no Open/Back controls; future Wednesday frozen class/time/room split; Tuesday's earlier notes/link preserved; Monday title/notes/link saving and reopening before go-live; exact lesson focus; failed-save edit retention; original-request recovery with no replay; same content/UUID/room after simulated Monday go-live. Screenshots inspected.
- **29 retained welcome-card checks** on the final inputs, including the approved message/button, blank grid, aligned edges, 48px gap and no old-message flash.
- Both production authentication-mode builds/bundle audits pass, explicitly excluding the new local clock/control/storage markers from production.
- **Real disposable SQL rehearsal**: fresh synthetic year with saved Monday start; real prepare/save/first-publication RPCs; Tuesday title/notes/resource saved; future Wednesday publication; real Monday scheduling; Monday planning/resource saved and reopened on Sunday; normal active readback on Monday. Tuesday's original identity, frozen class/time/room, notes and resource association match across the change. Wednesday resolves its later frozen schedule. Monday's saved UUID/content/room/resource match before and after go-live. Two intended publications and all placements remain; the scheduled start stays Monday and the original lesson receipt is committed.

Authoritative evidence: `/private/tmp/plannix-automatic-published-final/results.json` and screenshots, `/private/tmp/plannix-automatic-welcome-final-inputs/results.json`, `/private/tmp/plannix-auto-published-sql/results.json`, `/private/tmp/plannix-auto-published-client-final.log` and `/private/tmp/plannix-auto-published-build-final.log`. `reviewed-files.json` in the automatic browser evidence hashes the final execution files; documentation was completed afterward. Historical button-based evidence is superseded, not added to these totals.

The SQL test creates a separate database inside a labelled network-isolated synthetic container. It uses local object ownership and existing grants, omitting future default grants for managed Auth roles; it is not production permission certification. Its scheduling prerequisite is confined to a rolled-back test transaction, with readiness restored false before final readbacks. The test rolls back and drops/verifies removal of only its clone. Existing preview records and real accounts are untouched. Earlier clone/import, revision-assumption, browser navigation and unavailable shared-dependency failures are excluded from passing evidence. Local build dependencies were repointed to intact matching app/build versions without package/lock changes; no CLI or production settings were upgraded.

Reproduce from this worktree:

```sh
node --test src/utils/publishedPlanning.test.js src/utils/datedTimetable.test.js src/utils/datedLessonActions.test.js src/utils/setupGuidance.test.js src/utils/setupProgress.test.js src/utils/academicYear.test.js src/utils/plannerDates.test.js src/utils/plannerWorkspace.test.js
node scripts/serve-published-planning-preview.js
# Use the printed loopback origin:
PLANNIX_PUBLISHED_PLANNING_PREVIEW=http://127.0.0.1:PORT node scripts/test-published-planning-browser.js
python3 scripts/test-published-planning-sql.py --source-container LABELLED_SYNTHETIC_CONTAINER --output /private/tmp/plannix-auto-published-next
node scripts/test-server-auth-bundle.js
```

Changes remain unstaged/uncommitted for review. No production connection/write, push or live activation occurred in this implementation. Existing publications, plans, resource links, rooms, placements, scheduled dates, gate and notification settings are unchanged. P3.3 teacher acceptance and the prototype audit remain separate open items.

## Future-week preview correction

The synthetic preview initially returned lessons only for 30 November's week. Future-week navigation therefore reached a valid but empty fixture response. This was a preview-data limitation missed by the earlier single-week rendered checks, not a production reader change. The fixture now supplies its repeating synthetic placements for every week through the saved horizon, using distinct per-date occurrence identities. The newer time/class/room applies from Wednesday 2 December onward, including subsequent weeks. Saved planning and links stay with their dated occurrence; they are not copied into later weeks. Existing first-week synthetic IDs and recovery keys are retained.

The refreshed URL remains http://127.0.0.1:59823/timetable . Current evidence: `/private/tmp/plannix-future-weeks-preview-final/` — **32 desktop/mobile checks passed**. Added checks navigate to 7 and 14 December, save/reopen a future lesson and link, verify another week's lesson stays blank, return to the saved future lesson and read it again after simulated go-live. Desktop/mobile future-week screenshots inspected. Only local fixture/browser-check sources changed; production application file hashes still match the preceding automatic-display review. The deliberate lost-reply switch was restored before ordinary future-save checks; its earlier failing harness run is excluded. No migration, production data or application-reader change. Unstaged/uncommitted; no push.
