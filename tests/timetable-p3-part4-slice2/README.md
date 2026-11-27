# P3.4 slice 2 disposable gate

Base: `b2c6592523aa379d06d070d7bbb32cc55cc9cdb8`. Run from this isolated worktree:

```sh
python3 scripts/test-timetable-p3-part4-slice2-db.py --output /private/tmp/plannix-p34-slice2-review
node --test src/utils/datedLessonActions.test.js src/utils/datedTimetable.test.js
node scripts/test-server-auth-bundle.js
```

The standard runner retains all 706 SQL assertions (including the complete 172-case P3.3 map), held publication/date races, both SQL HTTP authentication modes, 71 P3.3/14 routing/52 dated browser checks and the 20-pair sizing comparison. It adds the action browser journey and expands the real-SQL HTTP checks to cancel/move/swap, planning push/pull, stale previews, rollback, content/link preservation and original-request recovery. No successive-run counts are summed.

All 54 installed migration files byte-match the exact committed base: no new migration, SQL body, policy or grant changes. The installed catalog is the exact-base replay catalog, with the retained role/RLS/permission checks. All fixtures are synthetic; the real shipped middleware and disposable SQL/RLS/functions are exercised. Actual signup/email and PostgREST remain P4. No default/live selector is enabled.

`--dated-browser-only` is a development run, not a full SQL gate. Add `--serve-preview` to keep a fresh independent loopback fixture after the checks; cleanup runs on guarded shutdown and only removes that runner's resources. Teacher A shows the Wednesday boundary; Teacher B adds A/B. Test controls require `?localTest=1`, are hidden by default, and are excluded from production bundles. Close the lesson dialog before changing a failure switch. A lost committed reply must use Check saving status, not another apply.

P3.3 teacher acceptance remains pending before release. Assigned rooms stay visible and repeating room assignments stay in Input classes. One-off room changes are outside personal-planner scope.
