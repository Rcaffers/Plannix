# Academic year calendar-status and stale draft recovery

Base `ce93a9a5ceebbc3892da269b7197213e78b40e48`, branch `fix/calendar-editor-recovery`, isolated worktree `/private/tmp/plannix-calendar-editor-recovery/worktree`. Changes remain unstaged and uncommitted. No migration, live correction, push, activation or notification change.

## Read-only live diagnosis

The signed-in Academic year page was inspected without changing its fields or submitting a save. Its calendar-state request returned HTTP 200 with saved draft revision 45, published=true and one unapplied addition. Local scoped recovery still held revision 37 and an unresolved draft_save request. The client validated that successful state response against its old local revision and displayed a misleading state-check error. The unresolved original draft save, rather than the read failure alone, disabled Add holiday and other save controls. Reading its original request status returned HTTP 200, state=not_confirmed. The original save's initial network outcome is not established by the retained read-only evidence; it was not retried.

Saved draft revision 45 still includes School closure, 16–18 December 2026 inclusive. The local editor no longer includes it. The selected published version does not close those dates: 4, 5 and 3 teaching lessons remain, respectively, with zero cancelled lessons and no title/notes/active links on those 12 lessons. This closure has not transferred planning. The selected timetable is active; go-live remains 30 November 2026. These are observations, not authorisation to change live data.

Raw scoped evidence is private in `/private/tmp/plannix-calendar-editor-recovery/`. No credentials, confirmation links or planning text are in this handoff. Public metadata is limited to the affected dates/counts and revision state. An offline comparison against the captured live documents verifies that recovery retains the local closure removal and every other field of the latest saved draft unchanged. No live session storage was modified.

## Fix

Calendar status now validates against the saved workspace draft revision, separately from local unsaved edits. Read failures have a working Retry holiday status button; they do not set mutation-busy state or disable editing. A successful retry clears read-error feedback. Genuine pending writes and storage failures still block further writes. Feedback distinguishes saved additions from unsaved local edits.

For this older pending draft-save case, Recover holiday editor reads the original request, reads the newer saved draft, then reads the original request again. It never submits a write. Only a newer committed revision plus a still-missing original receipt can retire this obsolete expected-revision request; a lone not-confirmed result is insufficient. A real original receipt follows the existing confirmation path. Unavailable status, wrong scope, malformed revision and conflicts retain the pending request and edits.

Recovery archives the original request, old confirmed document, local edits and choices in scoped session recovery. It merges holiday edits with the latest saved draft and preserves newer rooms, placement/layout and date fields. Exact unique non-ID holiday matching handles the observed re-created holiday ID; ambiguous or conflicting holidays remain blocked for review. Object-key ordering is ignored. The operator must explicitly Save academic year to persist recovered edits. No automatic save/replay is introduced. Session storage is tab-local recovery, not durable cross-device storage.

Removing a draft holiday does not reopen a published closure or reverse planning transfers. The existing addition-only backend remains unchanged. Browser tests explicitly save removal of an applied closure and compare complete dated lesson readbacks, including cancellations, identities, rooms, titles, notes and resource associations: those readbacks must remain unchanged.

## Local review and verification

Final counts, matching source manifests and the fresh clean-preview URL are recorded in `/private/tmp/plannix-calendar-editor-recovery/review-results.json`. The final browser suite covers desktop 1365px and mobile 390px. It deletes an unapplied closure, forces calendar-state failures, retries successfully without losing the deletion, recovers an obsolete pending save without any mutation, reloads recovery, saves the draft, and removes a genuinely applied closure without reopening or reversing transfers. Full dated lesson readbacks verify preservation. Screenshots and RPC observations are retained in `browser/`.

Local review uses only synthetic data in a new isolated database clone; earlier databases/previews are preserved. The banner states notifications disabled and gate closed. Local controls can fail/restore holiday-state reads and reproduce an interrupted holiday removal. The reproduction control writes only synthetic local recovery, never an HTTP save. No real delivery is enabled.

No SQL migration or production route changes are required. Existing permissions and RLS are unchanged. Both production auth-mode build audits must pass. P3.3 teacher acceptance and the prototype audit remain open; no human acceptance is inferred from automated checks.

Final verified local preview: http://127.0.0.1:56063/settings/academic-year . Teacher A is fresh; Teacher B provides the mobile/A/B example. Open Local holiday test controls. Fail holiday status read, visit Timetable and return to Academic year, restore the read and use Retry holiday status. Reproduce interrupted holiday removal simulates the stale local request without any server write; then Recover holiday editor retains the removal and unlocks Add holiday. Save remains a separate explicit action, in this disposable preview only.

Final checks passed: 83 client/route tests, 26 rendered desktop/mobile checks (zero runtime exceptions), six clean-preview read-only checks and both production authentication-mode build audits. Source manifests contain 715 execution inputs and match before/after, SHA-256 `c0da686e9190e7627c7531f2f57c223bcfb0d9d9573c239c232522c040c79caa`. Documentation and generated dist are excluded from this execution manifest. No SQL or production route changed; production was inspected read-only. Exact-final evidence supersedes the separately retained development checks.

## Busy-state follow-up — 9 December 2026

The earlier local preview is superseded by http://127.0.0.1:56405/settings/academic-year . The live page still has the deployed code; this follow-up has not been committed or pushed. A second read-only browser inspection again found HTTP 200 for workspace/calendar-state/original-request status. The old pending request still prevents Save; it was not replayed or cleared in the live tab.

The Academic year form now separates editable holiday fields from write/scope controls. Once a request has settled into uncertainty, teachers can continue adding/removing/editing holidays in local recovery. Save academic year, Create academic year, year switching and date corrections remain protected while that write is unresolved. The submit handler and context save function enforce that protection as well as the button. Check save status and Recover holiday editor continue to address the original request. Other Settings screens keep their existing safeguards.

A pure calendar-state read never marks the form as saving. Failed/malformed read responses release readBusy and show Retry holiday status. A failed original write-status request releases busy in finally but preserves the pending request, the submitted document and newer local edits. A storage failure before sending now also clears an earlier read indicator; it sends no write. If a confirmed calendar write is followed by display-refresh failure, the UI reports that the write was applied and offers a read retry instead of falsely describing the confirmed write as uncertain.

The final local tests include 89 client/route checks and 30 desktop/mobile recovery checks with zero runtime exceptions. Browser tests force HTTP 503 on the original request-status read, then verify that Add holiday is enabled, Save is disabled, the pending request is unchanged and additional local edits survive recovery/reload. Six fresh-preview read-only checks verify responsive fit, a usable editor and disabled notifications. Both production auth-mode build audits pass. Retained closure-transfer tests and exact final hashes are recorded in the updated external review-results.json. Earlier 83-test/26-check evidence is historical and is not substituted for this follow-up.

All changes remain unstaged and uncommitted. No database or production route change, reset, live Save, migration, notification change or push was performed. Published-closure removal remains addition-only and cannot reopen dates or reverse transfers.
