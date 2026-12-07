# Immediate dated delete-and-pull

Base `371ebcc940b4e0a8e32d938dda9344506b2938fa`, isolated worktree `/private/tmp/plannix-immediate-dated-delete-pull`, branch `fix/immediate-dated-delete-pull`. Changes are unstaged and uncommitted.

The existing × planning button now seals the existing authoritative server preview and immediately submits one commit. No visible planning preview, checkbox or separate Apply step remains. The existing right arrow uses the same guarded action path. Both controls disable during processing and while an original request is unresolved. Unsaved planning anywhere in the scoped editor blocks the action with “Save your lesson changes first”; nothing is silently saved or discarded.

Failures and original-request Check saving status appear beside the arrows. Closing/reloading retains pending status recovery on the timetable. A not-confirmed result never allows replay. Confirmation refreshes the timetable, closes the matching editor and restores lesson-button focus. Existing content save behaviour is retained.

The existing SQL, API and transfer algorithms are unchanged: same class identity, pivot calendar week plus seven, pull through blank gaps to the last populated lesson, then clear that tail. Resource-only planning counts as populated. No later planning means no deletion. Titles, notes and active resource links transfer together; placements, occurrence UUIDs and rooms stay fixed. Destination resource associations receive new IDs under the existing transfer contract.

No CSS, migration, backend mutation, permission or notification configuration change. No production access, backup, activation, commit or push is part of this review.

## Verification

Evidence: `/private/tmp/plannix-immediate-delete-pull-reviewed/`. Final results and preview are recorded below when checks finish. Tests use fresh synthetic identities, shipped middleware and real isolated SQL/RLS/functions; they do not exercise production, real Auth or PostgREST. The Docker fixture has no network and no published database port. The local web preview binds loopback. Existing databases and earlier previews are untouched.

The initial action run passed the desktop/mobile journeys but failed its final safety assertion because the fresh schema-only fixture lacked the release-gate singleton. Missing means closed in the application; the fixture now explicitly contains `ready=false`. That first run is retained as historical evidence and is not counted as passing.

The expanded SQL readbacks verify two active links preserve their displayed sequence when transferred. Existing SQL renumbers destination positions from zero; sparse source position numbers are not retained. An intermediate assertion incorrectly expected sparse numbers to survive. That assertion was corrected to match the unchanged reviewed SQL contract, with both URL/label order and new destination association IDs checked. No runtime fix was needed.

The retained editor test driver also needed its loading selectors updated: loading state belongs to the inner schedule element, and the first header is the Time column. Those failed driver runs remain separate from passing evidence. Application loading, focus and save behaviour were not changed to accommodate the tests.

## Local review

[Fresh synthetic preview](http://127.0.0.1:51225/timetable). Open Teacher A's Tuesday 8 December lesson, then click × below Notes. The selected lesson receives Wednesday's planning; the following lesson receives the next lesson's planning, including blank gaps. A resource-only tail in the eighth week tests transfer of links without notes. The tail clears, while the ninth-week lesson, other class, cancelled lessons and Monday stay unchanged. Teacher B provides the A/B example at [local test controls](http://127.0.0.1:51225/timetable?localTest=1).

The independent preview was inspected without applying mutations. Desktop 1365px and mobile 390px screenshots are in `preview-check/` under the evidence directory. At DPR 1, both fit without horizontal overflow; saved notes and editable links remain in lesson details, the original controls retain their styling and there is no visible action review. Safety readback: `releaseReady=false`, zero active selections and `notificationsEnabled=false`.

Failure and lost-reply switches affect only this synthetic database. Close lesson details before changing a switch. A lost reply must use Check saving status, never another submission. The original request remains available after closing/reloading. The guarded preview stop command is `python3 /private/tmp/plannix-immediate-delete-pull-reviewed/stop-preview.py`; it validates process identity, stops only this preview and retains the separate synthetic database. Do not stop during an unresolved request.

## Final results

All final commands exited 0: **36 desktop/mobile action checks**, **53 retained dated-editor checks**, **51 client tests**, both production authentication-mode build/audits and **four clean-preview checks**. Counts are from the named final runs, not added across retries. See `actions-final/browser-results.json`, `editor-reviewed/browser-results.json`, `client-final.log`, `build-final.log` and `preview-check/preview-verification.json`. The action snapshots in `actions-final/*-planning-sequence.json` preserve exact before/after SQL readbacks.

The action checks exercise desktop/mobile keyboard activation and focus, simultaneous duplicate/competing clicks, unsaved-edit rejection, failed preview, stale server revision, real full-sequence transfer and original-request recovery after a lost reply, not-confirmed status, close and reload. Retained editor checks cover content-save close/focus, failures, stale review, resource edits and navigation/reload recovery. Both sets use independent synthetic timelines. Desktop/mobile screenshots were inspected. Styling, timetable sizing, backend SQL, mutation routes and permissions are unchanged.

`inputs-final-before.json` and `inputs-final-after.json` capture 596 source/build/migration files and have matching SHA-256 `ba4d7e27a6a91110a2f89909bca4f4f597c6fa5b8482bcce813d3f972ef5fa6a`. Documentation and generated build output are excluded. The action run began before the last retained-driver selector correction; its own driver, application, middleware and SQL inputs were unchanged. The retained editor run used the corrected final driver. No runtime source changed during these passing runs. All 57 committed migrations byte-match the exact base. `results.json` records commands, counts and boundaries; the final reviewed file list/hashes are in `reviewed-files.json`.

No fresh SQL assertion gate or production test is claimed for this UI change. Existing release acceptance gates, including deferred P3.3 teacher acceptance, remain unchanged. The preview and synthetic database are retained for local review. All ten reviewed files remain unstaged/uncommitted; no commit or push was performed.
