begin;
-- Extend only the v3 lesson DTO. Keep the v2 contract, invoker RLS, signature,
-- owner and ACLs intact. No owner-only draft helpers are exposed to readers.
do $patch$declare original text;updated text;begin
 original:=pg_get_functiondef('public.plannix_read_lesson_week(uuid,date,uuid)'::regprocedure);
 updated:=replace(original,'declare doc jsonb;ls jsonb;begin','declare doc jsonb;ls jsonb;presentation jsonb;begin');
 updated:=replace(updated,$needle$ return doc||jsonb_build_object('contractVersion',3,$needle$,$body$
 select jsonb_build_object('today',private.plannix_p2_london_today(),'horizonStart',t.horizon_start,
 'cadence',v.cadence,'weekCode',case when v.id is null then null else
 (with weeks as(select w::date monday from generate_series(least(v.anchor_monday,target_monday)::timestamp,(greatest(v.anchor_monday,target_monday)-7)::timestamp,interval '7 days')w),
 open_weeks as(select monday from weeks where exists(select 1 from generate_series(0,4)d where monday+d between t.horizon_start and t.horizon_end
 and exists(select 1 from public.plannix_schedule_versions owned where owned.timeline_id=t.id and owned.sealed
 and owned.id=(select id from public.plannix_schedule_versions where timeline_id=t.id and sealed and effective_from<=monday+d order by effective_from desc limit 1)
 and not exists(select 1 from public.plannix_schedule_closures c where c.version_id=owned.id and monday+d between c.start_date and c.end_date))))
 select mod(mod(count(*)::integer*case when target_monday<v.anchor_monday then -1 else 1 end,v.cadence)+v.cadence,v.cadence) from open_weeks) end,
 'days',(select jsonb_agg(jsonb_build_object('date',d.local_date,'versionId',owned.id,
 'closed',d.local_date not between t.horizon_start and t.horizon_end or owned.id is null or exists(select 1 from public.plannix_schedule_closures c where c.version_id=owned.id and d.local_date between c.start_date and c.end_date),
 'closureLabel',case when d.local_date not between t.horizon_start and t.horizon_end then 'Outside academic year' when owned.id is null then 'Before timetable start' else (select label from public.plannix_schedule_closures c where c.version_id=owned.id and d.local_date between c.start_date and c.end_date order by c.id limit 1) end,
 'periods',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'label',p.label,'type',p.period_type,'number',p.period_number,'order',p.sort_order,'startTime',p.start_time,'endTime',p.end_time) order by p.sort_order,p.id) from public.plannix_schedule_periods p where p.version_id=owned.id and p.is_enabled and p.is_visible),'[]'::jsonb)) order by d.local_date)
 from (select target_monday+n local_date from generate_series(0,4)n)d left join lateral(select * from public.plannix_schedule_versions where timeline_id=t.id and sealed and effective_from<=d.local_date order by effective_from desc limit 1)owned on true)) into presentation
 from public.plannix_schedule_timelines t left join lateral(select * from public.plannix_schedule_versions where timeline_id=t.id and sealed order by effective_from limit 1)v on true
 where t.id=(doc->>'timelineId')::uuid and t.academic_year_id=target_year and t.organisation_id=(doc->>'organisationId')::uuid;
 return doc||coalesce(presentation,jsonb_build_object('today',private.plannix_p2_london_today()))||jsonb_build_object('contractVersion',3,$body$);
 if updated=original or position('into presentation' in updated)=0 or position('presentation jsonb' in updated)=0 then raise exception 'P34 reader patch mismatch';end if;
 execute updated;
end$patch$;
commit;
