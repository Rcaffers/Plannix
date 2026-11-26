begin;
-- Read-only discovery; a GET must never prepare/select a timeline or copy data.
create function public.plannix_schedule_workspace(target_year uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare org uuid;today date;r jsonb;begin
 org:=private.plannix_p2_authorize(target_year);today:=private.plannix_schedule_london_date(clock_timestamp());
 if (select count(*) from public.plannix_schedule_timelines where academic_year_id=target_year and organisation_id=org)>50 then raise exception using errcode='54000',message='P33_WORKSPACE_LIMIT';end if;
 select jsonb_build_object('academicYearId',y.id,'organisationId',org,'today',today,'horizonStart',y.start_date,'horizonEnd',y.end_date,
 'releaseReady',coalesce((select ready from private.plannix_schedule_release_gate where singleton),false),
 'selection',(select jsonb_build_object('timelineId',s.timeline_id,'revision',s.revision,'cutoverDate',s.effective_from,'state',case when not s.active then 'unselected' when s.effective_from>today then 'scheduled' else 'effective' end) from public.plannix_schedule_selection s where s.organisation_id=org and s.academic_year_id=y.id),
 'savedCalendar',(select coalesce(jsonb_agg(jsonb_build_object('id',h.id,'start',h.start_date,'end',h.end_date,'label',h.name,'holidayType',h.holiday_type,'closureType',null) order by h.start_date,h.id),'[]') from public.plannix_holidays h where h.academic_year_id=y.id),
 'timelines',(select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'revision',t.revision,'horizonStart',t.horizon_start,'horizonEnd',t.horizon_end,
 'firstEffective',(select min(v.effective_from) from public.plannix_schedule_versions v where v.timeline_id=t.id and v.sealed),
 'lastEffective',(select max(v.effective_from) from public.plannix_schedule_versions v where v.timeline_id=t.id and v.sealed),
 'drafts',(select coalesce(jsonb_agg(jsonb_build_object('draftId',d.id,'revision',d.revision,'document',dr.document,'documentHash',dr.document_hash) order by dr.saved_at desc,d.id),'[]') from private.plannix_schedule_drafts d join private.plannix_schedule_draft_revisions dr on dr.draft_id=d.id and dr.revision=d.revision where d.timeline_id=t.id)) order by t.created_at desc,t.id),'[]') from public.plannix_schedule_timelines t where t.academic_year_id=y.id and t.organisation_id=org)) into r
 from public.plannix_academic_years y where y.id=target_year and y.organisation_id=org;
 if r is null then raise exception using errcode='42501',message='P2_YEAR_SCOPE';end if;return r;
end$$;
revoke all on function public.plannix_schedule_workspace(uuid) from public,anon,authenticated,service_role;
grant execute on function public.plannix_schedule_workspace(uuid) to authenticated;
-- A per-lesson opaque token lets the UI preserve only unchanged decisions. No
-- plan body or URL is exposed in this token or the existing preview response.
create function private.plannix_p33_review_token(oid uuid) returns text language sql stable set search_path='' as $$
 select encode(sha256(convert_to(jsonb_build_array(to_jsonb(o),to_jsonb(x),to_jsonb(p),to_jsonb(cr),(select jsonb_agg(to_jsonb(r) order by r.id) from public.plannix_lesson_resources r where r.occurrence_id=o.id))::text,'UTF8')),'hex')
 from public.plannix_lesson_occurrences o left join public.plannix_lesson_exceptions x on x.occurrence_id=o.id left join public.plannix_lesson_plans p on p.occurrence_id=o.id left join public.plannix_lesson_content_revisions cr on cr.occurrence_id=o.id where o.id=oid
$$;
create function private.plannix_p33_content_hash(tid uuid) returns text language sql stable set search_path='' as $$
 select encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_array(o.id,to_jsonb(p),to_jsonb(cr),(select jsonb_agg(to_jsonb(r) order by r.id) from public.plannix_lesson_resources r where r.occurrence_id=o.id)) order by o.id),'[]')::text,'UTF8')),'hex')
 from public.plannix_lesson_occurrences o left join public.plannix_lesson_plans p on p.occurrence_id=o.id left join public.plannix_lesson_content_revisions cr on cr.occurrence_id=o.id where o.timeline_id=tid and (p.occurrence_id is not null or coalesce(cr.revision,0)>0 or exists(select 1 from public.plannix_lesson_resources rr where rr.occurrence_id=o.id))
$$;
revoke all on function private.plannix_p33_review_token(uuid),private.plannix_p33_content_hash(uuid) from public,anon,authenticated,service_role;
do $patch$declare s text;p text;begin
 s:=pg_get_functiondef('private.plannix_p32_review(uuid,jsonb,jsonb)'::regprocedure);
 p:=replace(s,$txt$'occurrenceId',lesson.id,'classId',lesson.class_id$txt$,$txt$'occurrenceId',lesson.id,'reviewToken',private.plannix_p33_review_token(lesson.id),'className',(select class_name from public.plannix_schedule_lines where version_id=lesson.version_id and series_id=lesson.series_id),'cancelled',coalesce(lesson.cancelled,false),'classId',lesson.class_id$txt$);
 p:=replace(p,$txt$'stateHash',fingerprint,'londonDate',today$txt$,$txt$'stateHash',fingerprint,'contentHash',private.plannix_p33_content_hash(tid),'londonDate',today$txt$);
 if p=s or position('private.plannix_p33_review_token' in p)=0 or position('private.plannix_p33_content_hash' in p)=0 then raise exception 'P33 token patch mismatch';end if;execute p;
 s:=pg_get_functiondef('public.plannix_commit_schedule(uuid,uuid,uuid,text)'::regprocedure);
 p:=replace(s,$txt$if b.reconciliation is distinct from private.plannix_p32_review($txt$,$txt$if b.reconciliation->>'contentHash' is distinct from private.plannix_p33_content_hash(p.timeline_id) then raise exception using errcode='40001',message='P33_PLANS_CHANGED';end if; if b.reconciliation is distinct from private.plannix_p32_review($txt$);
 if p=s then raise exception 'P33 stale classification patch mismatch';end if;execute p;
end$patch$;
commit;
