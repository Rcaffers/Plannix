# P3.6 personal setup integration

Exact base: `9aa7768cc0cbd13c6e70530e6af15c4ee88e9078`. The runner accepts only a fresh, uniquely labelled, network-isolated disposable database, not a database URL. All 55 committed migrations must byte-match that base. No new migration is expected. Catalog comparison preserves all routine definitions/security/ACLs, table/column permissions, ownership and RLS.

```sh
python3 scripts/test-timetable-p3-part6-db.py --output /private/tmp/plannix-p36-review
```

The standard gate retains P3.5's 881 SQL assertions, all mapped P3.3 regressions, held races, SQL-backed HTTP authentication modes, dated editor/actions, sizing and consumer comparison journeys. It also runs 20 new provisioning/inventory assertions, the existing 40 onboarding assertions and 78 academic-year save assertions. New fresh-account browser journeys exercise the actual personal setup wrapper, academic-year provider and existing forms, with shipped middleware and real SQL/RLS/RPCs behind synthetic authenticated transport.

`--setup-only` is focused development evidence, not the full gate. `--preview-only --serve-preview` starts a new local synthetic fixture; no activation or delivery occurs. Each server creates new synthetic users rather than resetting existing accounts. The runner cleans only its own labelled database/project resources. Other previews/test records are untouched.

The local auth shim supplies already-confirmed synthetic identities; it does not perform signup or email confirmation. Academic-year writes use the real academic-year route/RPC. The local empty legacy contexts reflect empty fresh catalogues; existing legacy readers are covered separately by retained suites. Home inspection mounts the same DatedTimetable component used by Home/Timetable, not the complete authenticated App shell. An explicit local timeline checkbox inspects publication while the default source remains not activated. This is not production activation certification. Public signup adapters/router are tested separately with SDK/identity transport mocked; actual auth/PostgREST remain P4.

The prototype audit remains open after the existing scoped 403/42501 response. P3.3 teacher acceptance is pending before release. The release gate and real notifications stay disabled.
