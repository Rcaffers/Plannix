# P3 implementation plan and launch ownership

Plan baseline: exact local commit `6b6457823651c4900bc14283c26f450516f15089`, parent `68a0f8e95065560a5394adc791c04c8f16e63525`. Updated 25 November 2026. Only P3.1 is authorized for implementation in the isolated `feature/timetable-p3-part1` worktree. No launch date, production migration, activation, cleanup, commit or push is authorized. Existing permissions/personal-organisation authority remain unchanged.

## Separately reviewable parts

| Part | Delivery and dependencies | Engineering days |
|---|---|---:|
| P3.1 | Saved revisioned server draft, immutable revision history, draft-bound preview/publication and authoritative closures; isolated draft catalogue labels. First implementation slice; no UI or reconciliation. | 3–5 |
| P3.2 | Planned-future reconciliation backend using persisted series/class lineage; blank rows do not require deletion; explicit removed/replaced-lesson decisions; transactional identity/content/exception/occupancy preservation. Depends on P3.1. | 4–6 |
| P3.3 | Settings, preview and publication UI, reconciliation choices, common request/draft/status recovery, plus teacher comprehension test below. Depends on P3.1 and P3.2; no release-gate bypass. | 3–5 |
| P3.4 | Timetable/editor v3 integration, independent plans/URLs, dated room/cancel/move/swap controls and eight-week push/pull. Two reviews: reads/content, then dated actions/bulk transfers. Explicitly adapt new dated room selection to scoped draft-created/published room identities; the current live-catalogue lookup is insufficient. Shared unsaved-draft and uncertain-save handling is counted once. | 4–6 |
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

**Implementation owner: Codex delivering P3.6. Acceptance/release owner: the operator.** P3.6 owns the complete new-personal-account entry into the new model after release: an empty planner, idempotent prepare/setup, saved year/calendar/layout/classes/rooms, preview and first future-Monday publication. No sample/legacy import, automatic activation or fictitious academic year. P4 owns the full fresh-account rehearsal; P3.6 must first make that journey possible and test its component integration with disposable users.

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

No real user invitation, launch date or activation until all applicable gates are reviewed. This document updates later-stage requirements only; it does not authorize implementation beyond P3.1.
