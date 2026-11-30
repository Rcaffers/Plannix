# Timetable save success announcement

Base `7b267056bf0b5ccb343393bcbd7f637b1dcd3305`, worktree `/private/tmp/plannix-timetable-save-announcement`, branch `fix/timetable-save-announcement`. Changes unstaged and uncommitted; the spinner release checkout is untouched.

The main dated Timetable no longer displays Saved beneath the grid. Saved and No changes to save remain in a persistent polite, atomic live region using the existing visually-hidden style. That region occupies no layout space. The card refresh and exact-occurrence keyboard focus are unchanged. Failure alerts, uncertain-request Check saving status, unsaved-edit recovery and other actionable messages remain visible.

Preview: http://127.0.0.1:60974/timetable . Synthetic data only; no production connection or delivery. Save a title, notes or resource link and observe the updated card without a success line/gap beneath it.

Passed 40 desktop/mobile rendered planning checks at 1365px and 390px, including success announcement semantics, zero extra grid-bottom height, unchanged-success saves, immediate card readback/focus, visible failure/retained edits, visible uncertain-save recovery and original-request status without replay. Both production auth-mode build audits passed. Evidence: `/private/tmp/plannix-save-announcement-reviewed/results.json`, its screenshots, and `/private/tmp/plannix-save-announcement-build.log`. These are automated accessibility semantics, not human screen-reader acceptance.

No API, schema, migration, permission, publication, plan-storage, placement, room, scheduled-start, activation or notification change. No commit or push performed.
