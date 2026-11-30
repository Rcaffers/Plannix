# Shared loading spinner and synchronized timetable week changes

Base `e5d9cb8543a28590a30115563a6fe627c8261766`, isolated worktree `/private/tmp/plannix-timetable-week-loading`, branch `fix/timetable-week-loading`. The reviewed welcome/automatic-publication checkout is untouched. Changes here remain unstaged/uncommitted.

`LoadingSpinner` is a shared component with `active`, `delayMs` (default 200), `label` and `className` props. Its 20px slot remains reserved while idle; fast requests do not flash an icon. It cancels its delay on completion/unmount, exposes a polite screen-reader status, and uses a static indicator under reduced motion. It inherits colour and includes its own visually-hidden status styles so other pages can reuse it.

Timetable week loading uses the spinner beside the existing desktop week/mobile day controls, replacing the extra visible Loading timetable paragraph. Navigation requests can advance ahead of the displayed document, while the visible heading, dates, frozen labels, rooms and lessons stay on the committed week until replacement data arrives. A requested mobile weekday is committed with its week. The newest request wins; late superseded responses do not replace it. Loading status sits outside the busy data region, and confirmed heading changes have polite announcements. Existing control labels, grid sizing, save/recovery behavior and keyboard navigation remain.

A failed read retains the previously loaded aligned week read-only, shows the existing error and Reload timetable controls and stops the spinner. Retry reads the intended requested week rather than reverting to the prior week. This also preserves the pending mobile day choice. Legacy date collections do not render a previous week's sessions beneath a newly requested date.

## Local review

http://127.0.0.1:60296/timetable . This is synthetic data only, with no production connection and notifications disabled. Local week loading → Fast uses 20ms reads; Slow uses 650ms reads. Change the week on desktop or choose a date in another week on mobile. The old heading and lessons remain together, the delayed spinner appears, then the new week replaces them together. Same-week mobile days use already-loaded data and need no loading indicator. Fail next week read demonstrates the original retry control. No real records are read or changed.

Desktop/mobile loading screenshots and primary results: `/private/tmp/plannix-week-loading-final-review/`. Final timing observations: about 208ms at 1365px and 206ms at 390px. **24 rendered loading checks passed**, covering fast-no-flash, delayed visibility, reserved control geometry, header/lesson synchronization, accessible status outside the busy region, reduced motion, stale responses, errors and retry to the intended date/day. DOM observation found no mismatched headings/lesson dates.

Retained checks: **32 desktop/mobile planning/save/focus/recovery checks** in `/private/tmp/plannix-week-loading-planning-reviewed/`, **84 client tests** in `/private/tmp/plannix-week-spinner-client-final.log`, the existing responsive/native keyboard/calendar/focus-trapping harness in `/private/tmp/plannix-week-spinner-responsive-final.log`, and both production auth-mode build audits in `/private/tmp/plannix-week-loading-build-reviewed.log`. Desktop/mobile screenshots inspected. These are synthetic browser checks, not a claim of human screen-reader acceptance.

The legacy responsive harness initially reached the now-dated Timetable page without its scope providers. Its test-only data boundary now supplies the actual ProjectCard inside the real page wrapper, keeping that legacy harness focused on responsive controls/spacing; the dedicated loading and retained planning harnesses exercise actual DatedTimetable. That earlier harness failure and a test-selector quoting typo are excluded from passing results.

No backend, mutation contract, schema, migration, grant, notification or activation change. Existing publications, placements, room assignments, notes, links and go-live dates are untouched. No database test was necessary for this client-only change. No stage, commit, push or production action performed.

Reproduce from this worktree:

```sh
node scripts/serve-published-planning-preview.js
# Use the printed loopback origin:
PLANNIX_WEEK_LOADING_PREVIEW=http://127.0.0.1:PORT node scripts/test-timetable-week-loading-browser.js
PLANNIX_PUBLISHED_PLANNING_PREVIEW=http://127.0.0.1:PORT node scripts/test-published-planning-browser.js
node scripts/test-timetable-responsive-browser.js
node scripts/test-server-auth-bundle.js
```

Stop the launching preview with Ctrl-C when finished; it has no database resources to remove. Earlier preview instances and their records remain intact.
