# P3.3 Settings and publishing wording — approved with operator edits

Reference: committed P3 plan at **9084623e29a8ecceae636fc874044debc152b35e**. Verified the reviewed twelve files (hashes/modes/message) and exact parent **8bf0697e12c79f8937144d007b46018bec648982**; no mismatch.

Approved by the operator with the edits below. P3.3 screen implementation is authorized in its isolated worktree; review and teacher acceptance remain pending; lesson editor stays P3.4. Launch date unset, release gate closed. `{date}` means a selected real date under server Europe/London rules.

## Settings and timetable states

| State | Exact teacher-facing wording |
|---|---|
| Changes under review | **Preview** — “Check your timetable changes and lesson planning before publishing.” |
| Draft | **Draft** — “Changes you’re preparing. Saving this draft won’t change the timetable in use.” |
| Published, not selected for use | **Published, not yet in use** — “This timetable has been published, but isn’t in use. Publishing it has not switched your planner.” |
| Future changes to a timetable already in use | **Scheduled changes from {date}** — “These changes apply from {date}. Lesson details before that date stay unchanged.” |
| Scheduled cutover | **Planner goes live on {date}** — “Your current timetable stays in use until then. The switch happens on this date in UK time.” |
| Effective selection | **Timetable in use** — “This is the timetable your planner is using.” |

Where a start is scheduled: “Changing a scheduled start date is currently unavailable.” Cancellation/rescheduling stays outside P3.3.

“Timetable published” confirms publication, not activation. Use “Timetable in use” only for the server-confirmed effective selection. Previewing and drafting leave the current planner unchanged. No scheduling or activation is authorized here.

## Plans and decisions

| Situation/control | Exact wording |
|---|---|
| Continuing lessons | **Lesson plans kept** — “These lessons keep their plans, notes and resource links. Check their dates and periods in the preview.” |
| Removed or replaced lessons with content | **Lessons needing a decision** — “These lessons are being removed or replaced. Choose Keep as cancelled to keep their plans, notes and resource links for reference, or go back and revise the draft. A replacement lesson starts with blank planning.” |
| Retention control | **Keep as cancelled** — “Keep this lesson’s plan and resource links for reference. The lesson will be marked as cancelled.” |
| Retention explanation | “Its notes and resource links stay with the original lesson. It won’t count as a teaching lesson. They won’t be moved to a replacement lesson.” |
| Return control | **Back to draft** — “Revise your timetable before publishing.” |
| Return explanation | “Going back won’t publish changes or delete lesson notes or resource links. Your draft is kept.” |

Show exception conflicts separately. Blank retained plans need no deletion. If choices are missing: “Choose an option for each lesson that needs a decision before publishing.” Keep **Publish timetable** disabled. Enable **Publish timetable** only for a publishable preview with all required choices reviewed.

## Changes, errors and progress

| Situation | Exact message and action |
|---|---|
| A plan changed after preview | “A lesson plan changed since this preview. Refresh the preview to check which lessons are affected.” **Refresh preview** |
| Cross-tab rule, shown with the preview | “Editing any lesson plan in another tab after previewing means you must refresh the preview before publishing, even if that lesson is outside the changes you’re reviewing.” |
| Refresh preserved choices | “Your choices for unchanged lessons are kept.” |
| A choice needs review | “This lesson changed since you made your choice. Check the updated details and review your choice again.” **Review choice** |
| Moved lesson conflicts with the proposed timetable | “This moved lesson no longer fits the proposed timetable. Review the lesson and its destination period before publishing.” **Back to draft** |
| Destination unavailable | “This lesson’s destination period is no longer available in the proposed timetable. Review the lesson and its destination period before publishing.” **Back to draft** |
| Preview in progress | “Checking your timetable and lesson plans…” |
| Preview failed, timed out or reply was lost | “We couldn’t finish the preview. Your draft and choices are still here. Try preview again.” **Try preview again** |
| Publishing result uncertain | “We couldn’t confirm whether your timetable was published.” **Check publishing status** |
| Original receipt not yet confirmed | “Publishing status isn’t confirmed yet. Check again before trying to publish.” **Check publishing status** |

These conflict messages do not add lesson-editor controls; those remain P3.4. For staleness not specifically known to be a plan edit, use: “Your timetable or planning changed since this preview. Refresh the preview before publishing.”

Refresh invalidates the old preview, not necessarily every choice. Preserve a choice only when the same lesson still needs it and its relevant details/content are unchanged. Keep changed choices as provisional input, highlight them and require review again. Never silently transfer a choice to a replacement or changed identity. Preserve state within its original account/year/draft scope.

Show progress and prevent duplicate submissions. The full-year preview took about **3.08 seconds locally for 1,440 occurrences**. The **two-second database lock-wait limit is not a two-second preview deadline**. After failed preview, retain the draft, unsaved edits and choices and offer an explicit fresh preview; no automatic retry or empty-form reset. Show the retention message only when the interface actually preserves that state.

After publishing is sent, retain the original request ID, preview/hash and choices. Check that receipt before another attempt. “Not confirmed” may mean the transaction is still running. Do not replay the write, create a new mutation ID or announce success. After confirmation, reload server state without overwriting newer unsaved work.

## Later teacher test — local screen-share from the operator’s Mac

Later, screen-share from the operator’s Mac with one or two teachers for 20–30 minutes. Use a loopback-only disposable preview and synthetic accounts, notes and example.test resource links; verify local endpoints, disable real deliveries and hide private windows. **Any hosted preview, tunnel or remote environment requires separate approval.** No session now.

Before explaining choices, ask each teacher: **“What do you think will happen to your Tuesday Year 9 notes?”** If **Keep as cancelled** is unclear, compare it with **Cancel and keep plan**, record their interpretation and preference, then explain the unchanged retention behaviour. Keep the production label **Keep as cancelled** pending that review.

1. **Understand and return:** Show the four states, continuing plans, removed/URL-only lessons and a replacement. Ask which timetable is in use and what Keep as cancelled means. Check they understand cancellation preserves the original notes/resource links and replacements start blank. Ask them to go Back to draft and return without publishing.
2. **Stale preview:** Make two retention choices, then edit one relevant plan in another disposable tab. Also demonstrate an unrelated plan edit invalidating the preview. Ask the teacher to refresh; preserve the unchanged valid choice, highlight the changed lesson and require its choice to be reviewed. No replacement may inherit it.
3. **Waiting and failure:** Delay beyond two seconds, then simulate a lock timeout/lost preview reply. Verify progress, no duplicate submission, and explicit Try preview again with draft, unsaved edits and choices intact.
4. **Uncertain publishing:** Drop a disposable publication reply. Ask what to do next. Check publishing status must read the original request, including an initially unconfirmed result followed by confirmation. Verify one publication, no replay/new mutation ID and no false success.

Record explanations, completion and mistakes; retest critical misunderstandings. Use synthetic-only screenshots. This does not replace P4’s fresh-account/PostgREST rehearsal. Screen implementation must stop for review before committing; no commit, push, migration, production access or activation.

Date-rule implementation: the first timetable coverage date is the saved academic-year start; later changes may use any strictly future academic-year date. Coverage and go-live are separate. A split-week identity conflict says: “This change crosses the same repeating lesson within one week. It could duplicate or overwrite that lesson. Choose another date or go back and revise the draft before publishing.”

## Input classes apply flow

Personal planners begin the repeating-timetable action on Input classes, with **Apply timetable changes** for an existing timetable and **Finish timetable setup** for a new timetable. The dialog title is **When should these changes start?** First setup shows the saved academic-year start. Later changes choose a future UK date, including midweek. Explain: “This applies the whole timetable draft from the start date inclusive, including pending Settings, class, room and holiday edits. It does not change when the planner goes live.” **Preview changes** saves pending draft edits before reviewing the exact saved revision. Show the published comparison, saved closures, dated grid and existing planning decisions. Only the reviewed, publishable candidate enables the final action. **Back to draft** returns to Input classes without discarding work.
