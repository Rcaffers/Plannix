> “What do you think will happen to your Tuesday Year 9 notes?”

# P3.3 local teacher walkthrough — deferred, pending before release

**Operator decision: defer this walkthrough; it remains required and pending before release.** No teacher session is being run in this commit-preparation pass. When resumed, ask the question once the example preview is visible, before explaining the labels or expected result. Keep this facilitator guide and observation sheet off the shared screen; share only the local preview. Use participant codes T1/T2 rather than names. No teacher response or outcome has been recorded.

## Verified local setup

Checked read-only on 26 November 2026. Preview: http://127.0.0.1:53654/settings?localTest=1 . No real sign-in is required. Use only this loopback preview; notifications and the release gate remain off. Do not use go-live/activation controls.

- First teacher: **Synthetic account → Teacher A**, one-week cycle.
- Optional second teacher: **Teacher B**, A/B cycle, with its own untouched example. Run sequentially; facilitator failure/delay switches are shared across the local server. Restore switches between participants.
- **Academic year → Selected academic year → Existing timetable — Wednesday change** (Teacher B's label is **A/B timetable — Wednesday change**). Do not select a new empty year or change periods/classes/holidays.
- Prepared change: **Wednesday 9 December 2026**, inclusive. The draft keeps Wednesday and removes the repeating Monday/Tuesday placements. The decision example is **Tuesday 15 December**, not the preceding Tuesday 8 December, which stays in the earlier schedule.
- Both accounts' Tuesday 15 December **Year 9 English** lessons currently contain **Synthetic Year 9 plan / Synthetic Tuesday Year 9 notes** and one synthetic resource link. Neither is cancelled yet. The lesson editor is P3.4; do not look for editable notes in the repeating grid.

Use a new private browser window to leave existing tabs and unsaved work alone; do not clear browser storage or reset an existing draft. Type the local URL above. The explicit `localTest=1` option exposes the synthetic account selector and facilitator panel for that tab session.

## Exact clicks and short checklist

1. **Prepare the example.** Select Teacher A in the top **Synthetic account** selector. Expand **Facilitator controls — local synthetic data only**. Click **Show normal state**, **Restore normal previews**, then **Restore publishing replies**. Open **Academic year**, confirm the existing-year label, then **Input classes**. Below the grid click **Apply timetable changes**. In **When should these changes start?**, confirm **Changes take effect (UK date) = 09/12/2026**. Click **Preview changes**. Scroll to **Lessons needing a decision** and Tuesday 15 December Year 9 English. The prepared fixture should have two decision lessons: Monday 14 and Tuesday 15 December. If the example differs or a date has already been published, stop and report it; do not reset or overwrite anything.
2. **Ask before explaining.** Ask the opening question exactly. Record the teacher's words, confidence and first intended click before coaching. Then ask: “What does Keep as cancelled mean?” and “Show me how you would go back and revise the timetable.” Let them select **Keep as cancelled** for the two decision lessons and click **Review choices**, then **Back to draft**. Confirm with them whether their draft/choices are still present. Do not apply yet. If the label is unclear, record that first, then compare **Cancel and keep plan** verbally; do not change the interface label.
3. **Stale preview.** With the dialog closed, use facilitator **Change notes as if edited in another tab**. This changes the **Monday 14 December** decision lesson, leaving Tuesday's choice unchanged. Reopen **Apply timetable changes**. Say: “A lesson plan was saved in another tab. What would you do next?” A stale apply attempt must reject without publication; the UI may already require refresh after focus changes. Use **Refresh preview**. Tuesday's valid choice should stay checked; Monday should ask for its choice to be reviewed again. Ask the teacher to review Monday, check **Keep as cancelled** again, then click **Review choices**. Record whether they understood why one choice needed checking. Optional: while the dialog is closed, **Delay preview beyond two seconds** demonstrates progress; use **Restore normal previews** afterwards. Two seconds is not a preview deadline.
4. **Uncertain publishing — last, because this consumes the example.** Close with **Back to draft**. In facilitator controls click **Restore normal previews**, then **Lose the publication reply**. Reopen **Apply timetable changes**, **Refresh preview**, confirm/review any required choices, and **Review choices**. Let the teacher click the enabled final **Apply timetable changes** once. This really publishes only to the disposable database, then loses the reply. On “We couldn’t confirm whether your timetable was published”, ask: “What would you do now?” They should choose **Check publishing status**, which reads the original request; no new Apply/retry is needed. The reply-loss switch affects commit replies, not status reads, so it can stay enabled during this check. An initially unconfirmed status means check again, not replay. After confirmation, close the dialog and click facilitator **Restore publishing replies**. Publication is not go-live; do not activate the planner.

Facilitator controls are outside the native dialog and cannot be clicked while it is open. Close it with **Back to draft** or **Back to Input classes** first. Draft/choices and any original pending publishing request remain available. If the teacher closes an uncertain-result dialog, **Check publishing status** is also available on Input classes. Avoid duplicate submissions.

A successful uncertain-result exercise uses up that account's 9 December change. Use untouched Teacher B for a second participant; do not repeat the same-date publication on Teacher A or clear its records. Stop if you need another fresh fixture.

## Observation sheet — fill only from the operator's observations

Participant code: ______  Date/time (UK): ______  Account: ______  Desktop/mobile: ______

**First unprompted answer, verbatim:**

____________________________________________________________________

**First intended click and explanation, before coaching:**

____________________________________________________________________

| Check | Teacher's words/actions | Prompt or help given | Follow-up needed |
|---|---|---|---|
| What happens to Tuesday's notes and resource links? | | | |
| Meaning of Keep as cancelled | | | |
| Return to draft without applying or losing work | | | |
| Refresh stale preview; unchanged choice kept; changed lesson reviewed | | | |
| Uncertain result: check original request, without another apply | | | |
| Alternate label discussed only after recording confusion? | | | |

Misunderstandings to retest: __________________________________________

Operator observations not yet supplied. **Acceptance outcome: deferred; pending before release.** Do not mark passed/failed or infer teacher understanding from automated checks. Send the first quote and observed actions back before recording an outcome. Use a second copy of this blank sheet for T2.

## Facilitator-only expected behaviour — explain after the first answer

Keep as cancelled retains the original lesson identity, notes and resource links for reference, removes its teaching occupancy and does not transfer content to a replacement. Back to draft preserves work. Refresh keeps choices only for unchanged lesson identities/content that still need them; changed choices need review. An uncertain publish is resolved through the original request status, never an automatic write replay or new request ID. These are acceptance criteria, not observations.

## Boundaries and stopping

Local synthetic data only. No hosted preview/tunnel or real notification delivery. Local teacher acceptance remains pending until observations are reviewed. Automated checks used synthetic sessions with real middleware and SQL/RLS; actual signup/email and PostgREST remain P4.

To hide local controls, use **Hide local test controls** or http://127.0.0.1:53654/settings?localTest=0 . Do not stop the preview during an unresolved request. When the walkthrough and status checks are finished, the guarded stop command is `python3 /private/tmp/stop-plannix-p33-familiar-preview.py`; it validates the process and cleans only this preview's own disposable resources. No staging, commit, push, production change or live activation is authorized here.

When scheduling the deferred session, recheck the loopback fixture, account and dates. If the prepared change is no longer future or an example has been used, prepare a fresh disposable fixture through the reviewed runner and update these instructions; do not reset existing records. The local commit does not satisfy teacher acceptance or authorize release.
