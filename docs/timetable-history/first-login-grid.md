# Confirmed personal first login — empty timetable

Current approved checklist-only welcome preview: http://127.0.0.1:59831/timetable . Earlier Help Assistant card wording and preview URLs below are historical. The adjacent [automatic published timetable review](published-planning-before-go-live.md) preserves this welcome refinement.

Base `51547bdbfb579885692bf87142c96f718bcac43d`, branch `fix/personal-first-login-grid`, isolated worktree `/private/tmp/plannix-personal-first-login-grid`. Changes unstaged and uncommitted.

Home and Timetable now render the existing responsive ProjectCard grid when no academic year is selected. With no saved years, the prompt reads “New to Plannix? Open the Help Assistant to set up your timetable.” Help Assistant opens the existing account-scoped SetupGuide at Add your academic year, with its existing Save academic year instructions and a Create academic year link to the existing form. Hiding/reopening guidance uses the existing preference. Other setup screens retain their normal guidance behaviour.

The empty grid uses in-memory default rows and isolated empty classes/sessions. These are display defaults, not saved sample years, classes, lessons or timetable layouts. It cannot load previous scope lessons or issue timetable writes. While year discovery loads, the same empty grid remains visible with loading status; a failed year read displays its error. Selected-year effective-source validation and dated editing remain unchanged. No schema, API, permission or notification change.

Local synthetic preview: http://127.0.0.1:58752/timetable . It opens as a confirmed synthetic account with no years. Click Help Assistant, then Create academic year. The form is real; saving is deliberately disabled in this preview. To rehearse the first-login transition, open /?signedOut=1 and use teacher@example.test with any nonempty dummy password. No real password, email, Supabase or production connection is involved. The preview transport blocks network requests and delivery.

Final evidence: `/private/tmp/plannix-first-login-grid-final/`. Passed 23 rendered checks at 1365px desktop and 390px mobile, including the real App/Header login transition with delayed academic-year discovery, absence of the old message throughout DOM changes, direct navigation/reload, viewport fit, no sample lessons, keyboard opening of guidance, the existing academic-year form, hide/reopen preferences and failed-year-read handling. No unexpected runtime exceptions or network/data-creation calls. Desktop/mobile screenshots were inspected. Both production authentication-mode build/bundle audits and 43 academic-year, dated-reader/editor and setup-guidance client tests passed. This is a synthetic browser rehearsal, not a new real Auth/PostgREST certification.

`reviewed-files.json` hashes the six tested execution files. Documentation was completed afterward. Earlier harness failures involved disabled login selection, hidden dialog markup, navigation context changes and incomplete synthetic Enter key events; these do not contribute passing totals. No runtime defect was exposed by those harness failures.

Restart: `node scripts/serve-first-login-grid-preview.js` (prints its loopback URL). Browser check: `PLANNIX_FIRST_LOGIN_PREVIEW=http://127.0.0.1:PORT node scripts/test-first-login-grid-browser.js`. Stop the preview with Ctrl-C in its launching terminal; it has no database resources to remove. Existing previews and records are untouched. No commit, staging, push, activation, production access or notification-setting change.

## Welcome card refinement

The message and existing Setup checklist link now share a card using `settings-timetable-form` and the existing secondary button style. Help Assistant remains a keyboard-operable inline button. The parent stack supplies a 48px external gap, matching the app's standard `.section` separation, without padding either component or changing timetable widths. The welcome card and timetable share the same container edges on desktop and mobile. Entry-mode guidance no longer duplicates the checklist button below its instructions.

Current evidence: `/private/tmp/plannix-first-login-card-final/`. All 29 desktop/mobile rendered checks pass, including measured left/right alignment, the external 48px gap, checklist placement below the message, guidance keyboard activation, the existing year form, login/reload and no old-message flash. Both screenshots inspected. Eleven setup-guidance/progress client tests and whitespace checks pass. The same preview URL is refreshed in place. No staging, commit, push or production change.

## Checklist-only welcome — current refinement

The current message is “New to Plannix? Use the setup checklist to set up your timetable.” The welcome card contains only this message and the existing Setup checklist button beneath it. It no longer links to or opens Help Assistant. Existing guidance on the academic-year and other setup pages is unchanged. Card styling, aligned edges, the 48px parent gap and blank timetable are preserved.

Current desktop/mobile evidence: `/private/tmp/plannix-first-login-checklist-final/` (29 rendered checks passed). These checks verify the exact wording, absent Help Assistant link, checklist placement, unchanged edges/gap, no old-message flash and guidance still present on the academic-year page. The preview remains http://127.0.0.1:58752/timetable . No staging, commit, push or production change.
