# P3 implementation plan and launch ownership

Plan baseline: exact local commit `6b6457823651c4900bc14283c26f450516f15089`, parent `68a0f8e95065560a5394adc791c04c8f16e63525`. Updated 25 November 2026. P3.1 is committed at `8bf0697e12c79f8937144d007b46018bec648982`. P3.2 reconciliation contracts are authorized only in the isolated `feature/timetable-p3-part2` worktree from that exact commit. No launch date, production migration, activation, cleanup, commit or push is authorized. Existing permissions/personal-organisation authority remain unchanged.

## Separately reviewable parts

| Part | Delivery and dependencies | Engineering days |
|---|---|---:|
| P3.1 | Saved revisioned server draft, immutable revision history, draft-bound preview/publication and authoritative closures; isolated draft catalogue labels. First implementation slice; no UI or reconciliation. | 3–5 |
| P3.2 | Planned-future reconciliation backend using persisted series/class lineage; blank rows do not require deletion; explicit removed/replaced-lesson decisions; transactional identity/content/exception/occupancy preservation. Depends on P3.1. | 4–6 |
| P3.3 | Settings, preview and publication UI, reconciliation choices, common request/draft/status recovery, plus teacher comprehension test below. Depends on P3.1 and P3.2; no release-gate bypass. | 3–5 |
| P3.4 | Timetable/editor v3 integration, independent plans/URLs, personal dated cancel/move/swap controls and eight-week push/pull. Two reviews: reads/content, then dated actions/bulk transfers. Assigned rooms remain visible; repeating room assignments use Input classes. One-off room changes are outside the authorized personal-planner scope. Shared unsaved-draft and uncertain-save handling is counted once. | 4–6 |
| P3.5 | Monitor/Excel/print and existing morning-summary consumers on the canonical resolver. Include exact worker read/permission inventory and cross-organisation tests below. | 3–5 |
| P3.6 | First-time personal planner setup and integration acceptance; explicit owner below. Empty new-account planner, setup/publication readiness, onboarding reachability and prototype preflight. No actual release activation. | 2–4 |

Revised P3 allowance: **19–31 engineering person-days**, including focused tests/review. P4 remains **3–5**, giving **22–36** for the originally planned P3-to-release work. Review/operator time is additional. This increases the previous 18–28 P3 allowance for explicit first-time setup ownership and worker-security evidence. Reconciliation UI is counted in P3.3, backend tests in P3.2, and shared operation recovery once; do not add the old 8–14 reconciliation estimate again. Implementation findings may refine the remaining scope rather than silently expand a part.

Cutover cancellation/rescheduling remains a separate **3–5 backend/API/test + 1–2 UI day** option, unimplemented. No receipt purge or test-data cleanup is included. Retention choices remain proposed P4 policy, with committed request identity retained so an expired preview can never make an old request executable again.

## P3.1 boundary and review gates

- Saving a timetable draft must not mutate the live academic year, classes, rooms, legacy sessions/default, selection or release gate. Calendar source is the saved draft, with explicit school/public and known holiday/closure classification. Labels do not imply INSET intent.
- Publication names a saved draft ID and exact revision. Canonical periods/lines/closures come from that revision; raw candidates or closure overrides reject in HTTP and direct RPCs. Closure removal is a saved revision and appears in the preview comparison/history.
- Preserve London future-Monday publication, immutable earlier scheduling, A/B full-closure pause and partial closure behaviour. Bind class/room draft names to frozen effective versions without renaming the planner currently in use.
- Test save/reload, stale revisions and previews, duplicate IDs/status recovery, competing saves/publications, current-planner preservation, new catalogue identities, RLS/effective grants and deliberate account erasure in disposable databases.
- Reconciliation, visible Settings/editor controls, onboarding changes and summary/consumer integration remain later parts. New-year creation/horizon changes are not silently implemented through draft saves; a timeline keeps its frozen year horizon.

## P3.3 teacher comprehension test — required before general launch

Delivery owner: P3.3 implementation engineer (Codex); participant/acceptance owner: operator acting as the teacher, with synthetic lesson plans/resources. Test the rendered screen rather than explaining its intended meaning first.

Use continuing lessons, a removed planned lesson, a replacement class, a blank retained plan and URL-only planning. Ask the teacher to identify which plans/links keep their existing lesson, explain what retaining a removed lesson as cancelled means (content/identity remain, teaching slot is not an active lesson, no automatic transfer), and return to revise the timetable without committing. Then check the preview again and cancel publication. Record observed answers, ambiguity and any mistaken expectation that cancellation deletes or reassigns planning. Correct critical misunderstandings before sign-off; screenshots must contain synthetic content only. Keyboard/mobile and uncertain-save recovery remain P3.3/P3.4 gates. This test is documented now, not run without the interface.

## P3.5 morning-summary worker read contract — required evidence

Delivery owner: P3.5 implementation engineer (Codex); security/release acceptance: operator. Inventory every worker RPC and read path, including claims, owner/day snapshot, notification-reference snapshot and delivery/consent/binding checks. For each, document exact function signature, execution role/grants, SECURITY DEFINER/INVOKER context/search path, directly/indirectly read tables and fields, scope arguments, and the database checks binding them to the claimed owner/organisation/year/date/reference. Specify whether title, notes or URL resources are returned and why; do not describe the worker as generally read-only when it also claims/delivers jobs.

Use a common resolved timetable path through narrow existing authorized wrappers. Do not expose service-role reads to the UI or grant broad timetable-table access as a shortcut. Test valid owner A with another organisation's year/timeline, forged reference, mismatched claim/owner, stale/revoked membership/consent and changed binding. No path may retrieve organisation B's timetable or planning by substituting an ID. Test allowed reads separately from job mutations, retain generic-payload safeguards and keep actual sending disabled. No new notifications, queues, workers, realtime or polling features are included. The exact inventory and tests are P3.5 deliverables, not already certified by P3.1.

## P3.6 first-time personal planner setup — named ownership and findings

**Implementation owner: Codex delivering P3.6. Acceptance/release owner: the operator.** P3.6 owns the complete new-personal-account entry into the new model after release: an empty planner, idempotent prepare/setup, saved year/calendar/layout/classes/rooms, preview and first publication from the saved academic-year start, with go-live separate. No sample/legacy import, automatic activation or fictitious academic year. P4 owns the full fresh-account rehearsal; P3.6 must first make that journey possible and test its component integration with disposable users.

Source findings at the baseline:

- Both signup implementations pass first/last-name metadata, not a school-organisation choice (`server/auth/serverSupabaseIdentity.js:180`, `src/utils/supabaseAuth.js:128`). `plannix_ensure_personal_organisation` uses a private personal marker and hardcodes personal organisation type. The disposable catalogue has organisation SELECT/UPDATE policies but no ordinary INSERT policy; the personal marker also fixes the organisation type. This is source/catalogue evidence, not a fresh signup/provisioning certification.
- `/organisation-controls` is reachable as an authenticated route; the header link is shown for administered school memberships. `OrganisationControls.jsx` currently displays authorised school memberships and a placeholder, not a school-creation wizard. Do not infer that no alternate school-provisioning path exists from this one page. P3.6 must inventory backend/RPC grants, routes and metadata handling, and ensure public signup can provision personal accounts only, including forged school-type/role/organisation metadata. Preserve existing authorised membership reads; do not invent HOD or teacher-ownership permissions.
- The requested existing test-account read-only prototype audit was attempted through the configured hosted API, scoped to the previously confirmed operator Auth UUID. The membership GET returned **403 / 42501**. No exceptions or lesson bodies were retrieved and no mutations were made. Findings are **unknown**, not zero invalid records. Sanitised evidence: `/private/tmp/plannix-p3-prototype-readonly-audit.json`. A separately reviewed read-only SQL/authorized scoped audit must complete before activation; no privilege bypass, repair, reset or inferred destination is authorized.

That audit must count typed date/time exceptions with missing targets, invalid period/version/org scope, inconsistent pinned times/labels, or a target not effective/open/eligible on its date. Report identifiers/counts only as needed for separate review; do not modify them. The current v3 reader's fail-closed prototype rule remains in place.

## P4 handoff additions

Extend the existing fresh unlinked database + real new signup/mail-confirmation/sign-in rehearsal in `release-plan.md` to verify:

1. Personal-only public provisioning, including hostile metadata, no accidental school/HOD rights, exactly one personal organisation and an initially empty new-model planner. Test direct school-onboarding route/API/RPC attempts separately from link visibility.
2. Complete first setup, saved school INSET → reload → draft-bound publication, closure omission rejection and explicit removal comparison; labels/periods/calendar are frozen and current legacy use before cutover remains intact.
3. The teacher reconciliation comprehension tasks, retained planning/URLs for continuing lessons, explicit cancelled-retention decisions and return-to-edit without accidental publication.
4. Documented worker read scopes/permissions and cross-organisation denial using the actual release transport, with no real notification sending.
5. Completion/review of the existing test-account prototype audit and actual production read-only permission preflight after separately authorized migration but before activation. A blocked audit is not a passing gate.
6. Existing stale/uncertain-save, London/DST boundary, horizon/rollover, auth-retirement backup/restore and version-aware rollback checks.

No real user invitation, launch date or activation until all applicable gates are reviewed. This document updates later-stage requirements only; later parts require separate implementation authorization.

## P3.2 handoff

P3.2 implements draft-bound continuing-lesson preservation and explicit cancelled retention for removed content. P3.3 owns the screen, teacher comprehension and return-to-edit journey. Its candidate sends the exact saved draft ID/revision and optional `decisions: [{occurrenceId, choice: "retain_cancelled"}]`; do not manufacture replacement IDs or infer a continuation from a matching slot/name. A decision must address an occurrence flagged by that preview; use a new preview ID after deciding or editing. A blocked report is not a publishable candidate. Recheck/review after any stale response; recover uncertain writes with the original receipt ID. The raw diagnostic `/conflicts` endpoint is not the authoritative publishability result.

P3.3–P3.6 allowance: 12–20 days; P4 remains 3–5, total 15–25 plus review/operator time. No extra reconciliation backend allowance is added. Cutover management, prototype audit completion, P3.4 draft-created room eligibility, P3.5 worker access inventory and P3.6 personal onboarding remain as above. The release gate stays closed.

## P3.3 slow preview and lock-timeout contract

The observed P3.2 preview is about three seconds for roughly 1,440 personal occurrences, plus browser/network overhead; the database two-second limit is lock waiting, not a two-second total preview deadline. Use an in-progress state and prevent duplicate clicks. No polling, mutation retry or short client timer may turn waiting into a second publication. Record reviewed timings in the P3.2 review evidence.

Preserve the scoped saved draft ID/revision, unsaved local edits and occurrence-ID choice map across busy/stale/error responses. Never replace them with an empty form, clear them on timeout, or display them under another account/year. A preview lock timeout requests no publication and has no durable write request ID: retain inputs, then offer an explicit fresh preview once contention clears. The API distinguishes this from commit timeout; do not ask the teacher to check a nonexistent preview receipt.

Once commit has been sent, retain its original request ID, preview ID, hash and exact reviewed choices. A timeout/lost response is uncertain: check that original receipt explicitly after access recovers. `not_confirmed` can mean the original transaction is still running; do not infer failure, resend, create another request ID, clear choices, or report success. A committed receipt confirms the original operation; reload current server state without overwriting newer unsaved edits. A definite stale/rejected response requires a fresh review. Keep prior choices as provisional local input, show what changed, and reconcile them against the new occurrence list; never transfer a choice to a replacement lesson or silently accept an obsolete selection. P3.3 implements and tests this UI contract; P3.2 supplies SQL/HTTP proofs only.

## P3.3 teacher-facing wording and short acceptance test

Use this wording in P3.3; recorded for handoff only, with no interface implementation in P3.2:

- **Keep as cancelled** — Keep this lesson’s plan and links for reference. The lesson will be marked as cancelled.
- **Back to draft** — Revise your timetable before publishing.
- A lesson plan changed since this preview. Refresh the preview to check which lessons are affected.
- This moved lesson no longer fits the proposed timetable. Review the lesson and its destination period before publishing.
- Checking your timetable and lesson plans…
- We couldn’t finish the preview. Your draft and choices are still here. Try preview again.
- We couldn’t confirm whether your timetable was published. Check publishing status.

Delivery owner: P3.3 implementation engineer; acceptance owner: operator. Invite one or two teachers for a short 20–30-minute session once the interface exists, using only disposable accounts and synthetic plans/URLs. No real invitations or session are performed by this handoff. Let each teacher try the tasks before explaining the intended answers:

1. Preview a change containing a continuing planned lesson, a removed lesson with a plan and links, a URL-only lesson and a moved lesson with an invalid destination. Ask what **Keep as cancelled** will do. Pass when they understand that content remains available for reference, teaching is cancelled, and nothing is deleted or attached to a replacement. Ask them to use **Back to draft**, revise the timetable and return to preview without publishing accidentally.
2. Keep two explicit retention choices, then use a second disposable session to change one affected lesson’s plan. Show the stale message and ask the teacher to refresh. Preserve the unchanged lesson’s valid choice. Keep the changed choice as provisional input, identify what changed and require review before accepting it again; never transfer a choice to a replacement ID. Verify the teacher can identify the affected lesson and complete the new review.
3. Delay a preview beyond two seconds and separately inject a lock timeout/lost preview reply. Show **Checking your timetable and lesson plans…** while work continues; the two-second database lock-wait limit is not a preview deadline. After failure, preserve the saved draft reference, unsaved edits and choices, show the supplied preview wording and offer an explicit retry. Ask the teacher to resume without rebuilding their choices. Do not silently retry or clear the form.
4. Drop a committed publication response. Show the supplied uncertain-publish wording and **Check publishing status**. Check the original request ID before allowing another attempt; an initially `not_confirmed` status is not proof of failure. Resolve the original receipt without replaying the write, creating a new mutation ID or reporting false success. Retain draft/choice state throughout and reload confirmed server state without overwriting newer unsaved edits.

Record completion, the teachers’ explanations, misinterpretations and recovery errors; keep screenshots free of personal content. Correct and retest critical misunderstandings before acceptance. These are P3.3 browser/teacher checks, not checks already satisfied by the P3.2 SQL/HTTP suite. Repeat the accepted journey in P4’s fresh-account rehearsal. P3.3 remains unstarted until separately authorized; the launch date stays unset and release gate closed.

## P3.3 implementation handoff — 25 November 2026

The Settings/Input classes/saved-draft/publication journey is implemented for review in `p3-part3.md`; approved wording is in `p3-part3-wording.md`. This supersedes the earlier unstarted status. The human acceptance session remains pending: one or two teachers on the operator's Mac, local disposable synthetic preview only. Ask first: “What do you think will happen to your Tuesday Year 9 notes?” Compare “Cancel and keep plan” if “Keep as cancelled” is unclear. Record unprompted interpretation before explaining. Hosted previews require separate approval.

Automated coverage does not replace that session. The new explicit workspace leaves default current-planner source selection unchanged. P3.4 owns the lesson editor, draft-created dated rooms and effective timetable handover; P3.5 owns Monitor/print/summary/worker scope, P3.6 owns empty personal setup/provisioning. None may be considered complete because a draft can now publish. Prototype audit remains unknown after 403. Release gate closed, launch date unset.

Remaining P3.4–P3.6 allowance: 9–15 engineering days, plus outstanding P3.3 teacher acceptance/review. P4 3–5, total 12–20 plus operator/review time. This replaces, rather than adds to, the earlier P3.3–P3.6 allowance. Cutover cancellation/rescheduling remains separately scoped and estimated.

## Proposed start/effective-date revision — assessment pending approval

The latest request replaces later future-Monday-only publication with any strictly future calendar date, including midweek; empty first publication must use the saved academic-year start even if past. See `p3-date-rule-assessment.md` for verified backend blockers, separate coverage/go-live validation, continuous A/B phase, split-week identity restriction and disposable tests. This is not implemented. Review the backend slice before a date picker; mixed-week rendering remains mandatory in P3.4/P3.5, first setup in P3.6 and full rehearsal in P4. Provisional incremental 5–8 days replaces the remaining estimate with 17–28 days rather than double-counting existing consumer work. Gate closed, launch date unset; armed cutover cancellation/rescheduling still separate.

## P3.3 familiar personal setup revision

The operator requested the existing Plannix setup UI instead of a separate draft workspace. Reuse actual Settings, Academic year/Holidays, Classes/Rooms, Input classes/ProjectCard and setup guidance through scoped draft adapters; the added publication review reuses ProjectCard. Persist bounded draft-only layout/class preferences so timetable name/frequency/default rooms reload correctly. School workflows are outside scope. See `p3-part3.md`, `p3-part3-help-walkthrough.md` and the retained administrator design note. The proposed date rule remains unimplemented pending its backend assessment; this UI revision does not approve it. Human teacher acceptance, P3.4–P3.6 and P4 gates remain open. No double-counted new date/consumer allowance is added here.

## Approved date contract implemented in P3.3

The follow-up implementation now supplies saved-year first coverage (including past/midweek starts), strictly future midweek updates, mixed-calendar A/B continuity, protected earlier rows and explicit split-week identity blocking. Coverage/go-live are separate; no armed-cutover management is added. See `p3-date-rules.md` for scope/security/evidence. This supersedes the assessment-only status and the old future-Monday rule for this API.

P3.4/P3.5 must still integrate all dated consumers and phase/layout selection per date; publication's reused grid alone does not complete that work. P3.6/P4 must repeat the actual first-account journey and public-personal provisioning checks. Teacher acceptance/prototype audit remain pending; release gate closed, launch date unset. Remaining allowance: existing P3.4–P3.6 9–15 days plus 1–2 mixed-week consumer days; P4 3–5: 13–22 total plus review/operator/teacher time. This replaces the earlier remaining estimate; backend/date UI work is not counted again. Optional cutover management remains separate.

P3.3 review refinement: the personal repeating-timetable action belongs on Input classes, labelled Apply timetable changes (Finish timetable setup initially). A When should these changes start? dialog owns date selection and the existing whole-draft comparison/decision flow. Settings keeps its familiar save controls. Pending Settings/holiday edits are included explicitly; applying remains distinct from planner go-live. Existing revision/receipt/lock rules remain unchanged. No school workflow is added.

Final P3.3 review follow-up (26 November): current selected gates pass, but 172 historical P3.1/P3.2/workspace SQL assertions are omitted after the date change. Their non-date guarantees need a P3.3 port or explicit replacement map before regression sign-off; do not move this gap to P4 or count old passing evidence as a current run. Teacher acceptance remains P3.3, and the real-account rehearsal remains P4. Details and reconciled counts: `p3-part3.md`.

P3.3 regression-follow-up documentation checks: verify the three migration filenames/hashes and nine distinct changed existing signatures against the exact P3.2 base, explaining 3 + 7 − 1 = 9; preserve compatible moves while overlaps/duplicate same-week series block; state synthetic sessions with real middleware/SQL/RLS and P4 actual PostgREST/signup; retain the pending unprompted Tuesday Year 9 notes teacher check; verify the report exists and recompute its final-review line before linking. The authoritative inventory/checklist is in `p3-part3.md`. No runtime or security change is authorized by this documentation check.

P3.3 automated regression follow-up completed (26 November): 171 original assertions restored and one obsolete rule explicitly replaced, all 172 mapped and scheduled; an additional 18 authenticated-role isolation assertions run with the existing date/legacy suites. Fresh full run: 684 SQL assertions, 71 rendered checks, 14 routing checks and both HTTP auth modes pass, plus 72 client checks/build audits and disposable cleanup. Three hashes, 50 committed migration bytes and nine existing-function signatures verify against exact P3.2 base. This supersedes the earlier omitted-contract finding; local teacher acceptance remains pending separately and actual PostgREST/signup remain P4. Evidence/report: `p3-part3.md`. No commit, production changes, activation or notification delivery.

Final P3.3 evidence handoff complete: the final standard runner/SQL fixtures passed on 597 unchanged before/after execution inputs (`/private/tmp/plannix-p33-handoff-final-20261126/`): 684 SQL assertions, 71 rendered checks, 14 routing checks and both HTTP auth modes, with erasure/cleanup verified. Three migration hashes/nine-function comparison and all 172 dispositions are complete; two earlier fixture failures stay separate and excluded from passing totals. Local teacher acceptance remains pending; real signup/PostgREST remain P4. Unstaged/uncommitted, gate closed, notifications disabled.

Operator decision: defer the P3.3 local teacher walkthrough and retain it as pending, required before release. No teacher outcome is recorded. A guarded local commit may be prepared while the release gate remains closed and notifications disabled; this does not authorize release/activation or replace teacher acceptance. Signup/PostgREST stay P4. Recheck or freshly prepare the disposable example when the deferred session is resumed.

## P3.4 first review slice — 26 November 2026

The operator authorized the reads/content review from exact P3.3 commit `504e34f3d2dbf99a8e3119eab5f749785638472b` in an isolated worktree. [Slice 1 evidence](p3-part4-slice1.md) covers the familiar everyday dated timetable, frozen per-date periods/classes/rooms, A/B/closures, occurrence-bound plans and resource links, and shared unsaved/uncertain-save recovery. Room assignments are displayed, not edited. One-off room/cancel/move/swap and push/pull remain the second P3.4 review; P3.5/P3.6 consumers/onboarding and P4 remain as scoped. P3.3 teacher acceptance is deferred and pending before release. Gate closed, launch unset, no activation or production authorization.

## P3.4 second review slice — 27 November 2026

Authorized from exact local slice 1 commit `b2c6592523aa379d06d070d7bbb32cc55cc9cdb8` in a separate worktree. Personal-only cancel, move, swap and same-class eight-week planning push/delete-and-pull reuse the reviewed P2.2 preview/commit/status contracts. One-off room changes are excluded; this supersedes the earlier room-control assumption for the second review. See [slice 2 evidence](p3-part4-slice2.md). P3.3 teacher acceptance remains pending before release; signup/email and actual PostgREST remain P4. Gate closed and notifications disabled.

## P3.5 effective consumer review — 27 November 2026

Authorized from exact local slice 2 commit `23857f9f4e02630746b5727c3aaa6d4c429a56a7` in a separate worktree. Class Monitor/Excel/print and summary preview/worker/detail use the effective dated source while preserving their existing presentation and permissions. The operator approved only the correction of the obsolete Class Monitor archive note. See [P3.5 evidence](p3-part5.md) for source selection, exact worker trust/access, catalog comparison and local review. P3.3 teacher acceptance remains pending before release; actual signup/email/PostgREST remain P4. No release or activation is authorized; notifications stay disabled.

## P3.6 fresh personal setup review — 27 November 2026

Authorized from exact P3.5 commit `9aa7768cc0cbd13c6e70530e6af15c4ee88e9078` in a separate worktree. See [P3.6 evidence](p3-part6.md) for synthetic fresh personal provisioning/setup, first saved-start publication, consumer integration, school-scope denial and the prototype audit. The existing Create academic year action remains available beside a prepared draft, whose horizon stays fixed. P3.3 teacher acceptance and the 403/42501 prototype audit remain pending before release; actual signup/email/PostgREST and production rehearsal remain P4. Gate closed, notifications disabled; no activation or production authorization.
