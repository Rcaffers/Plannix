# Settings navigation loading review

Base `f227635281a7a0685e3005e49cd0183d005e4a00` (verified GitHub main when this worktree was created). Separate worktree `/private/tmp/plannix-settings-navigation-loading`, branch `fix/settings-navigation-loading`. Changes remain unstaged/uncommitted.

Timetable settings, Academic year/Holidays, Classes/Rooms, Input classes, Events and Notifications retain their destination heading/navigation while scoped reads resolve. The existing shared LoadingSpinner appears in the content area after 200 ms, with its existing polite screen-reader status and reduced-motion behavior. Fast reads do not flash a spinner. Generic “Loading saved timetable draft” screens are removed. Input classes now uses its own heading rather than “Classes”. Existing loaded forms, layouts, controls, errors and retry actions remain. Empty/unrepresentable drafts retain the destination heading/navigation. Unprepared legacy input does not wait indefinitely for a nonexistent timetable read.

Review found a real mobile transition issue: closing the menu synchronously could reveal the previous Settings page after the URL changed but before React Router committed the destination. Settings menu links now close through the existing pathname effect after the page renders; selecting the current page still closes immediately. Mobile keeps its existing layout: Settings pills remain hidden, and the existing menu → Planner settings contains the selected destination. The preview and final tests use the actual shipped Header and visible mobile links.

The final browser command passed **196 checks** at desktop 1365px and mobile 390px: fast/slow direct links and switches across all six destinations, delayed/announced spinners, visible mobile selection, every committed navigation frame, rapid switches/late reads, retries for drafts/events/notifications/rooms, empty workspaces, unprepared input and reduced motion. Screenshots were inspected. **54 client/model tests**, retained Settings/Classes saving and guidance, Input classes room/default/archive/recovery/keyboard flows, Notifications at eight widths, and both server/bearer production build audits passed. Existing save/recovery protections remain tested. Only a UI/test/documentation change; all 56 migrations byte-match the base, with no API route, database, permission, gate or notification-setting change.

Authoritative browser evidence: `/private/tmp/plannix-settings-navigation-evidence/final-navigation/`. Supporting logs and input verification are in the parent directory. The 688-file execution snapshot confirms all UI/runtime inputs match the pre-run capture. The browser harness alone gained bounded DevTools transport requests and progress logging before the final successful command; its final hash is recorded separately, without relabelling an older snapshot. No runtime code changed after the passing build/browser checks. Earlier fixture failures, the reproduced pre-fix mobile flash and an interrupted test-transport run remain separate; historical passing runs are not added to the final count. No full SQL suite was needed for these UI-only changes.

Commands run from this worktree:

```sh
PLANNIX_SETTINGS_PREVIEW=http://127.0.0.1:56066 PLANNIX_SETTINGS_OUTPUT=/private/tmp/plannix-settings-navigation-evidence/final-navigation node scripts/test-settings-navigation-browser.js
node --test src/utils/plannerWorkspace.test.js src/utils/academicYearDates.test.js src/utils/academicYear.test.js src/utils/setupGuidance.test.js src/utils/setupProgress.test.js
node scripts/test-settings-name-browser.js
node scripts/test-classes-guidance-browser.js
node scripts/test-input-rooms-browser.js
node scripts/test-notifications-browser.js
node scripts/test-server-auth-bundle.js
```

Local synthetic preview: http://127.0.0.1:56066/settings?delay=800 . Use Fast, Slow (800 ms) or Very slow (2 s), then switch tabs; Events/Notifications also exercise leaving and re-entering the personal draft screens. On mobile use menu → Planner settings. Fail-read controls exercise the existing retry actions. Reads and identities are synthetic; the real shipped components/draft model render them. Writes, authentication actions and notification delivery are not part of this preview. No production connection or live record edit occurred. The preview remains running; its guarded stop command is `python3 /private/tmp/plannix-settings-navigation-evidence/stop-preview.py`.

No staging, commit, push, production migration or activation. Existing drafts and records are untouched. P3.3 teacher acceptance and the prototype audit remain open.
