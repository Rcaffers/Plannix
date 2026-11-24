# P1 final policy and grant sign-off

Base: `76906fb2daf259a8feff8eeb5e9664e338083b07`. Compared independent fresh disposable databases built from the 45 base migrations and from the same chain plus the final P1 migration (46). No production access.

**PASS: 12 added policies, 0 changed, 0 removed.** Policy count: 144 → 156. All additions are `p1_read`, permissive SELECT for authenticated, on the twelve new P1 tables. No existing policy definition changed.

**Existing-table permissions unchanged:** all 100 existing non-system tables matched across 15 database roles. Compared raw ACLs (including grantability), effective table grants including TRUNCATE/MAINTAIN and inherited/PUBLIC access, effective column privileges, schema USAGE, owners and RLS flags. No table was removed. The only added tables are P1's twelve tables. This comparison confirms preservation; it does not certify old platform default grants as safe or replace the pre-activation production review.

Added policies:

- `public.plannix_lesson_exceptions.p1_read`.
- `public.plannix_lesson_occurrences.p1_read`.
- `public.plannix_lesson_plans.p1_read`.
- `public.plannix_lesson_resources.p1_read`.
- `public.plannix_schedule_audit.p1_read`.
- `public.plannix_schedule_closures.p1_read`.
- `public.plannix_schedule_lines.p1_read`.
- `public.plannix_schedule_periods.p1_read`.
- `public.plannix_schedule_selection.p1_read`.
- `public.plannix_schedule_series.p1_read`.
- `public.plannix_schedule_timelines.p1_read`.
- `public.plannix_schedule_versions.p1_read`.

[Machine-readable comparison and snapshot hashes](p1-policy-signoff.json) identify the exact metadata captures. Full captures are local review artifacts outside Git because they are large. Both disposable databases/volumes/networks were removed; cleanup verified.

The existing P1 verification remains applicable: 367 default SQL assertions, passing standalone 9-assertion A/B gate, 54 Node checks and two supported-layout compatibility checks. No migration/runtime source changed during this sign-off.

P1 is ready for the operator's local commit. Production migration, active selection, live move/swap collision handling and P2 implementation have not started. The commit created by the operator must be verified and used as the exact P2 starting commit, rather than rebasing P2 solely on GitHub main.
