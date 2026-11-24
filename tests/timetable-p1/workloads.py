"""Local-only workload tests, called by the disposable runner after pgTAP rollback."""
import json,time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

def run_workloads(sql,repo,out):
    source=(repo/'tests/timetable-p1/foundation.sql').read_text().split('insert into p1_state values')[0]
    source=source.replace('create temp table saved_legacy','create table p1_fixture.saved_legacy').replace('pg_temp.','p1_fixture.').replace('p1_state','p1_fixture.p1_state').replace('create temp table p1_fixture.p1_state','create table p1_fixture.p1_state')
    source=source.replace('begin;','begin;\ncreate schema p1_fixture;',1)
    source+='''
insert into p1_fixture.p1_state values('timeline',private.plannix_p1_prepare('21000000-0000-4000-8000-000000000001'));
create function p1_fixture.big_periods() returns jsonb language sql as $$select jsonb_agg(jsonb_build_object('id',('33000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'label','P'||n,'order',n-1,'startTime',make_time(7+n,0,0)::text,'endTime',make_time(8+n,0,0)::text)) from generate_series(1,6)n$$;
create function p1_fixture.big_lines() returns jsonb language sql as $$select jsonb_agg(jsonb_build_object('seriesId',('71000000-0000-4000-8000-'||lpad((d*6+p)::text,12,'0'))::uuid,'classId','41000000-0000-4000-8000-000000000001','week',0,'day',d,'periodId',('33000000-0000-4000-8000-'||lpad(p::text,12,'0'))::uuid,'roomId',null)) from generate_series(0,4)d cross join generate_series(1,6)p$$;
commit;
'''
    r=sql(source);assert r.returncode==0,'Workload seed failed'
    actor="select set_config('request.jwt.claim.sub','01000000-0000-4000-8000-000000000001',true);"
    allocate="select private.plannix_p1_allocate(p1_fixture.t(),{rev},{day},1,p1_fixture.monday(),p1_fixture.big_periods(),p1_fixture.big_lines());"
    def query(q):
        r=sql(q);assert r.returncode==0,'Workload SQL failed';return r.stdout.strip()
    started=time.monotonic();query('begin;'+actor+allocate.format(rev=0,day='p1_fixture.today()')+'commit;');allocation_ms=(time.monotonic()-started)*1000
    metrics=json.loads(query('''select jsonb_build_object('occurrences',count(*),'days',max(base_date)-min(base_date)+1,'storedBytes',pg_total_relation_size('public.plannix_lesson_occurrences')) from public.plannix_lesson_occurrences;'''))
    timing=json.loads(query('''begin;'''+actor+'''do $$begin for n in 1..10 loop perform public.plannix_resolve_schedule_week('21000000-0000-4000-8000-000000000001',p1_fixture.monday()+7,p1_fixture.t());end loop;end$$;
create temp table p1_timing(ms double precision);
do $$declare started timestamptz:=clock_timestamp();begin for n in 1..100 loop perform public.plannix_resolve_schedule_week('21000000-0000-4000-8000-000000000001',p1_fixture.monday()+7,p1_fixture.t());end loop;insert into p1_timing values(extract(epoch from clock_timestamp()-started)*1000);end$$;
select jsonb_build_object('hundredReadsMs',ms,'meanReadMs',ms/100) from p1_timing;rollback;''').splitlines()[-1])
    # Measure real authenticated RLS, not only the database owner's bypass path.
    # Select a preview with the operator primitive, then time authenticated reads without private fixture function access.
    query('begin;'+actor+'select private.plannix_p1_select_preview(p1_fixture.t(),1);commit;')
    monday=query('select p1_fixture.monday()+7;')
    rls_query="select public.plannix_resolve_schedule_week('21000000-0000-4000-8000-000000000001','"+monday+"'::date);"
    start=time.monotonic();r=sql('begin;'+actor+'set local role authenticated;'+rls_query+'rollback;');assert r.returncode==0,'Authenticated workload read failed'
    metrics.update(timing);metrics['allocationWallMs']=allocation_ms;metrics['authenticatedReadWallMs']=(time.monotonic()-start)*1000
    auth_timing=query('begin;'+actor+"set local role authenticated;create temp table p1_auth_timing(ms double precision);do $b$declare started timestamptz:=clock_timestamp();begin for n in 1..20 loop perform public.plannix_resolve_schedule_week('21000000-0000-4000-8000-000000000001','"+monday+"'::date);end loop;insert into p1_auth_timing values(extract(epoch from clock_timestamp()-started)*1000);end$b$;reset role;select jsonb_build_object('meanAuthenticatedReadMs',ms/20) from p1_auth_timing;rollback;")
    metrics.update(json.loads(auth_timing.splitlines()[-1]))
    # First committer wins; another expected-revision caller sees a conflict after lock release.
    with ThreadPoolExecutor(max_workers=2) as pool:
        holder=pool.submit(sql,"set application_name='p1-fixture-holder';begin;"+actor+allocate.format(rev=1,day='p1_fixture.monday()+7')+'select pg_sleep(1.2);commit;')
        ready=False
        for _ in range(100):
            if query("select exists(select 1 from pg_stat_activity where application_name='p1-fixture-holder' and wait_event='PgSleep');")=='t':ready=True;break
            time.sleep(.02)
        assert ready,'Holder did not reach deterministic lock point'
        waiter=pool.submit(sql,'begin;'+actor+allocate.format(rev=1,day='p1_fixture.monday()+7')+'commit;')
        a=holder.result();b=waiter.result();assert a.returncode==0 and b.returncode!=0 and 'P1_REVISION_CONFLICT' in b.stderr,'Concurrent CAS invariant failed'
    with ThreadPoolExecutor(max_workers=2) as pool:
        holder=pool.submit(sql,"set application_name='p1-fixture-timeout';begin;select 1 from public.plannix_schedule_timelines where id=p1_fixture.t() for update;select pg_sleep(3.5);commit;")
        for _ in range(100):
            if query("select exists(select 1 from pg_stat_activity where application_name='p1-fixture-timeout' and wait_event='PgSleep');")=='t':break
            time.sleep(.02)
        else:raise AssertionError('Timeout holder not ready')
        b=sql('begin;'+actor+allocate.format(rev=2,day='p1_fixture.monday()+14')+'commit;');assert b.returncode!=0 and 'lock timeout' in b.stderr,'Lock timeout failed'
        assert holder.result().returncode==0
    assert query('select revision from public.plannix_schedule_timelines where id=p1_fixture.t();')=='2','Failed allocation changed revision'
    query('begin;'+actor+allocate.format(rev=2,day='p1_fixture.monday()+14')+'commit;')
    assert query('select revision from public.plannix_schedule_timelines where id=p1_fixture.t();')=='3','Lock release/recovery failed'
    # Advance only a disposable fixture clock while an allocator waits on the scope.
    query("create table p1_fixture.clock_offset(days integer);insert into p1_fixture.clock_offset values(0);create or replace function private.plannix_schedule_london_date(instant timestamptz) returns date language sql stable strict set search_path='' as $f$select (instant at time zone 'Europe/London')::date+(select days from p1_fixture.clock_offset)$f$;")
    with ThreadPoolExecutor(max_workers=2) as pool:
        holder=pool.submit(sql,"set application_name='p1-fixture-midnight';begin;select 1 from public.plannix_schedule_timelines where id=p1_fixture.t() for update;select pg_sleep(1.5);commit;")
        for _ in range(100):
            if query("select exists(select 1 from pg_stat_activity where application_name='p1-fixture-midnight' and wait_event='PgSleep');")=='t':break
            time.sleep(.02)
        else:raise AssertionError('Date-boundary holder not ready')
        waiter=pool.submit(sql,"set application_name='p1-fixture-boundary-waiter';begin;"+actor+allocate.format(rev=3,day="'"+query('select p1_fixture.monday()+21;')+"'::date")+'commit;')
        for _ in range(100):
            if query("select exists(select 1 from pg_stat_activity where application_name='p1-fixture-boundary-waiter' and wait_event_type='Lock');")=='t':break
            time.sleep(.01)
        else:raise AssertionError('Boundary waiter did not block on scope lock')
        query('update p1_fixture.clock_offset set days=30;')
        b=waiter.result();assert holder.result().returncode==0 and b.returncode!=0 and 'P1_INVALID_EFFECTIVE_DATE' in b.stderr,'Boundary was not rechecked after lock wait'
    query('update p1_fixture.clock_offset set days=0;')
    assert query('select revision from public.plannix_schedule_timelines where id=p1_fixture.t();')=='3','Boundary failure partially committed'
    metrics['concurrency']={'staleWaiterRejected':True,'lockWaitBounded':True,'noPartialRevisionOnTimeout':True,'explicitFreshAttemptAfterReleasePassed':True,'boundaryRecheckedAfterLockWait':True}
    (out/'workloads.json').write_text(json.dumps(metrics,indent=2)+'\n')
    return metrics
