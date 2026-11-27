# P3.4 first slice disposable gate

From the isolated P3.4 worktree:

```sh
python3 scripts/test-timetable-p3-part4-db.py --output /private/tmp/plannix-p34-final
node --test src/utils/datedTimetable.test.js
node scripts/test-server-auth-bundle.js
```

The runner creates a uniquely labelled database from the pinned local CLI, disconnects it from networks, replays migrations and checks the exact P3.3 base/catalog. It accepts no database URL or existing target. Cleanup validates process/container identity and removes only its own resources. No production credentials or notification services are used.

The standard gate retains all 684 P3.3 assertions, including the checked 172-case mapping, and adds 22 authenticated dated-reader assertions. It retains publication/date races, both HTTP auth paths, 71 P3.3 rendered checks and 14 Settings route checks, then adds dated content HTTP/rollback/receipt checks in both auth modes and desktop/mobile/keyboard dated UI checks.

`--date-backend` skips browser checks. `--dated-browser-only` is a focused development run, not the full SQL gate. `--serve-preview` keeps a separate loopback-only fixture open after checks; Ctrl-C cleans that runner's resources. `scripts/serve-dated-timetable-preview.js` is started by this disposable runner only. Its explicit timeline preview never arms a selector. `?localTest=1` exposes local synthetic account/failure controls; they are absent by default and from production builds.

Automated identities/sessions and SQL HTTP transport are synthetic; shipped middleware and disposable SQL/RLS/functions are real. Actual signup/email and PostgREST/schema-cache tests remain P4. P3.3 teacher acceptance remains pending before release. No assertion counts from successive runs are added.
