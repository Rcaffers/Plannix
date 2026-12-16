# Teaching-day duration picker — local review

Exact base `acafea1d9793d2ff76216972d0280da4c9a44a44`, verified against GitHub main before editing. Isolated worktree `/private/tmp/plannix-teaching-day-duration-picker`, branch `fix/teaching-day-duration-picker`. Changes remain unstaged and uncommitted. No production access/change, backup, migration, push or notification changes.

## Registration investigation

The exact committed Settings component was rendered with the real TimetableLayoutProvider and synthetic persistence before replacing its controls. Clearing registration immediately restored 15 through `parseInt(value) || 15`. Entering the intermediate first digit 1 then became 5 through `editableLayout` normalization. This was immediate controlled-input coercion, not a server error. The old native `step=5` also made an existing valid 17-minute registration fail browser step validation. Baseline reproduction: `/private/tmp/plannix-duration-picker-baseline/baseline-reproduction.json` (three passing checks).

Server validation already accepts integers in the established ranges, without a five-minute step. The picker offers each of those whole-minute values and never requires temporarily empty/invalid numeric input. Registration/breaks remain 5–120 minutes, teaching periods 20–120, lunch 0–180. No schema, grant, policy, RPC, API contract or database migration is required. Existing range validation, layout provider, normalizer, persistence, start-time inputs and timetable calculations are unchanged; the obsolete native five-minute step restriction is removed with the old numeric duration fields.

## Delivered UI

A reusable DurationPicker displays the exact saved duration in a compact Settings-style control. It opens a centered desktop dialog or mobile bottom dialog, with a scroll-snapping five-row roller, clearly selected minute, 44px touch rows, and one-minute decrement/increment controls. All integers in range are present; existing values such as 17, 57, 13 and 43 stay selectable without rounding or resetting. Zero-minute lunch remains supported.

Use duration changes only the existing draft; Save timetable layout retains responsibility for persistence. Cancel/Escape leaves the duration unchanged. Native dialog focus containment, named listbox/options, selected state, live selection feedback and focus return are provided. Keyboard users can use arrows, Home/End, Page Up/Down, digit selection, Tab, Escape and Enter. Reduced-motion styling is respected. Start times, period count and other settings retain their existing controls.

The local harness uses shipped Settings, the real layout provider and calculations, and scoped session-storage synthetic API responses. It does not connect to Supabase. The retained teaching-day browser driver was adapted to the new duration controls; its full SQL-backed onboarding suite was not rerun for this UI-only change. Production bundle audits explicitly reject the new fixture markers.

## Final verification

Authoritative evidence: `/private/tmp/plannix-duration-picker-review/final/`.

- **96 browser checks** pass at desktop 1365px, Android Chrome touch emulation 412px and iPhone-sized touch emulation 390px. These cover exact existing values; every whole minute/range; touch and wheel scrolling; keyboard/digit navigation; accessibility-tree listbox/selected names; Tab focus; Cancel/Escape/focus return; one-minute increment/decrement; draft-only selection; zero lunch; failed saves; save/reload; independent multiple breaks; first teaching day without a year; existing-year editing; name validation; unchanged minute-based calculation results; viewport fit and reduced motion.
- **33 retained client tests** pass for layout persistence, teaching-day seeding, personal draft adapters and setup guidance/progress.
- **17 retained local HTTP route tests** pass for teaching-day/layout authorization, bounds, validation, revision and mapping contracts.
- Both production authentication-mode build audits pass and exclude local fixtures/controls. `git diff --check` passes. All 59 committed migrations byte-match the exact base. Before/after manifests cover 739 execution inputs, excluding documentation, generated dist and the dependency symlink; they match exactly.

Desktop, Android-emulated and iPhone-sized screenshots were inspected. Tests use desktop Chrome with mobile/touch/user-agent emulation: **physical Android/iPhone, actual Safari, TalkBack and spoken VoiceOver checks are not certified** by these runs. Synthetic save/reload exercises the real client provider and separate local route tests, not a new database rehearsal.

Earlier 50/72/87-check development runs are historical and not summed. One build-audit invocation failed before starting because its output directory had not yet been created; it was rerun after creating the directory. Final commands and exit codes are recorded in `exact-input-verification.json`.

## Local preview

[Review teaching-day settings](http://127.0.0.1:49531/settings). Existing synthetic values are 57-minute periods, 17-minute registration, 13-minute break and 43-minute lunch. Open any duration, scroll or use the keyboard, choose Use duration, then Save timetable layout. Reload saved layout or reload the browser to check persistence. The banner links provide a first teaching day without an academic year and an existing-year variant, with independently scoped synthetic state. Real delivery stays disabled.

The preview is a separate persistent loopback-only server serving the exact tested bundle. It preserves other previews and records. No staging, commit or push has occurred. No fresh backup is required for this UI-only change.
