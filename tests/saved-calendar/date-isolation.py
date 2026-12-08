"""Exact 16–18 December cancellation and preservation rehearsal; rollback-only.
Accepts only the isolated synthetic fixture state, never a database URL.
"""
import json,pathlib,subprocess,sys,uuid,re,hashlib
state=json.loads(pathlib.Path(sys.argv[1]).read_text());out=pathlib.Path(sys.argv[2]);out.mkdir(parents=True,exist_ok=False)
assert state['syntheticOnly'] and re.fullmatch('lesson_ui_[a-f0-9]{10}',state['database'])
c=state['container'];i=json.loads(subprocess.check_output(['docker','inspect',c]))[0];assert i['HostConfig']['NetworkMode']=='none' and not i['HostConfig']['PortBindings'] and i['Config']['Labels'].get('plannix.timetable.p1')=='true'
uid=lambda:str(uuid.uuid4());year,draft,cls,room,req=uid(),uid(),uid(),uid(),uid();owner='01000000-0000-4000-8000-000000000001'
periods=[{'id':uid(),'label':f'Period {n+1}','type':'teaching','number':n+1,'order':n,'startTime':f'{9+n:02}:00','endTime':f'{10+n:02}:00','enabled':True,'visible':True} for n in range(5)]
lines=[{'seriesId':uid(),'classId':cls,'week':0,'day':day,'periodId':periods[n]['id'],'roomId':room} for day,count in enumerate([2,2,4,5,3]) for n in range(count)]
doc={'effectiveFrom':'2026-09-01','anchorMonday':'2026-08-31','cadence':1,'classes':[{'id':cls,'name':'Synthetic 9A'}],'rooms':[{'id':room,'name':'22','active':True}],'periods':periods,'lines':lines,'closures':[{'id':uid(),'start':'2026-12-22','end':'2026-12-22','label':'Saved INSET','holidayType':'school','closureType':None},{'id':uid(),'start':'2026-12-25','end':'2026-12-25','label':'Public holiday','holidayType':'public','closureType':None}]}
next_doc={**doc,'classes':[{'id':cls,'name':'Unpublished class rename'}],'rooms':[{'id':room,'name':'Unpublished room rename','active':True}],'closures':doc['closures']+[{'id':uid(),'start':'2026-12-16','end':'2026-12-18','label':'School closure','holidayType':'school','closureType':None}]}
lit=lambda x:"'"+json.dumps(x).replace("'","''")+"'::jsonb"
overlap_doc={**next_doc,'closures':next_doc['closures']+[{'id':uid(),'start':'2026-12-17','end':'2026-12-18','label':'Overlapping INSET','holidayType':'school','closureType':None}]}
eight_doc={**doc,'closures':doc['closures']+[{'id':uid(),'start':'2027-01-06','end':'2027-01-07','label':'Blocked eight-week closure','holidayType':'school','closureType':None}]}
end_doc={**doc,'closures':doc['closures']+[{'id':uid(),'start':'2027-08-30','end':'2027-08-31','label':'Blocked year-end closure','holidayType':'school','closureType':None}]}
q=f"""begin;
set local request.jwt.claim.sub='{owner}';
select organisation_id as org from private.plannix_personal_organisations where user_id='{owner}' \gset
insert into public.plannix_academic_years(id,organisation_id,name,start_date,end_date) values('{year}',:'org','Synthetic transfer regression','2026-09-01','2027-08-31');
select (public.plannix_prepare_schedule('{year}',gen_random_uuid())->>'timelineId') as tid \gset
select public.plannix_save_schedule_draft('{year}',:'tid','{draft}',null,gen_random_uuid(),{lit(doc)});
select public.plannix_preview_schedule('{year}',:'tid',gen_random_uuid(),'publish',0,null,jsonb_build_object('draftId','{draft}','draftRevision',0)) as p \gset
select public.plannix_commit_schedule('{year}',(:'p'::jsonb->>'previewId')::uuid,gen_random_uuid(),:'p'::jsonb->>'candidateHash');
-- A manual cancellation must stay accessible and must not consume a destination.
insert into public.plannix_lesson_exceptions(occurrence_id,timeline_id,organisation_id,cancelled)
 select id,timeline_id,organisation_id,true from public.plannix_lesson_occurrences where timeline_id=:'tid' and base_date='2026-12-21' order by period_id limit 1;
create temp table sources as select * from private.plannix_edit_lessons where timeline_id=:'tid' and lesson_date between '2026-12-16' and '2026-12-18' order by lesson_date,start_time,id;
create temp table destinations as select *,row_number() over(order by lesson_date,start_time,id) n from private.plannix_edit_lessons where timeline_id=:'tid' and lesson_date>'2026-12-18' and not cancelled order by lesson_date,start_time,id;
insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title,notes)
 select id,timeline_id,organisation_id,'Closed plan '||row_number() over(order by lesson_date,start_time,id),'Original notes '||id from sources;
insert into public.plannix_lesson_resources(occurrence_id,timeline_id,organisation_id,url,label,sort_order)
 select id,timeline_id,organisation_id,'https://example.test/source/'||id,'Original source link',7 from sources;
insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title,notes)
 select id,timeline_id,organisation_id,'Existing plan '||n,'Existing notes '||id from destinations where n<=3;
insert into public.plannix_lesson_resources(occurrence_id,timeline_id,organisation_id,url,label,sort_order)
 select id,timeline_id,organisation_id,'https://example.test/destination/'||id,'Existing destination link',11 from destinations where n<=3;
-- A resource-only source is populated; Unicode whitespace alone is an empty destination.
update public.plannix_lesson_plans set title='',notes='',revision=revision+1 where occurrence_id=(select id from sources order by lesson_date,start_time,id limit 1);
insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title,notes)
 select id,timeline_id,organisation_id,chr(8195),chr(160) from destinations where n=4;
insert into public.plannix_schedule_selection(organisation_id,academic_year_id,timeline_id,active,effective_from) values(:'org','{year}',:'tid',false,'2026-11-30');
create temp table before_lessons as select id,to_jsonb(l) doc from private.plannix_edit_lessons l where timeline_id=:'tid';
create temp table before_rows as select 'occurrences' kind,to_jsonb(o) doc from public.plannix_lesson_occurrences o where timeline_id=:'tid'
 union all select 'lines',to_jsonb(o) from public.plannix_schedule_lines o where timeline_id=:'tid'
 union all select 'periods',to_jsonb(o) from public.plannix_schedule_periods o where timeline_id=:'tid'
 union all select 'selection',to_jsonb(o) from public.plannix_schedule_selection o where academic_year_id='{year}';
create temp table before_packets as select row_number() over(order by l.lesson_date,l.start_time,l.id) n,l.id,private.plannix_edit_payload(l) payload from private.plannix_edit_lessons l
 where l.timeline_id=:'tid' and not l.cancelled and private.plannix_edit_populated(l);
create temp table stale_preview as select public.plannix_preview_lesson_edit('{year}',:'tid',gen_random_uuid(),jsonb_build_object('action','content','occurrenceId',l.id,'expected',private.plannix_edit_expected(l),'expectedTimelineRevision',(select revision from public.plannix_schedule_timelines where id=l.timeline_id),'expectedSelectionRevision',0,'plan',jsonb_build_object('title','Stale overwrite','notes','Must reject'))) doc from private.plannix_edit_lessons l where l.id=(select id from destinations where n=1);
select public.plannix_save_schedule_draft('{year}',:'tid','{draft}',0,gen_random_uuid(),{lit(next_doc)});
create temp table receipt as select public.plannix_apply_saved_calendar('{year}','{draft}',1,'{req}') doc;
create temp table after_rows as select 'occurrences' kind,to_jsonb(o) doc from public.plannix_lesson_occurrences o where timeline_id=:'tid'
 union all select 'lines',to_jsonb(o) from public.plannix_schedule_lines o where timeline_id=:'tid'
 union all select 'periods',to_jsonb(o) from public.plannix_schedule_periods o where timeline_id=:'tid'
 union all select 'selection',to_jsonb(o) from public.plannix_schedule_selection o where academic_year_id='{year}';
create temp table after_lessons as select id,to_jsonb(l) doc from private.plannix_edit_lessons l where timeline_id=:'tid';
create temp table after_packets as select row_number() over(order by l.lesson_date,l.start_time,l.id) n,l.id,private.plannix_edit_payload(l) payload from private.plannix_edit_lessons l
 where l.timeline_id=:'tid' and not l.cancelled and private.plannix_edit_populated(l);
do $$declare item record;a jsonb;b jsonb;history jsonb;begin
 if (select (doc->>'cancelledLessonCount')::int from receipt)<>12 or (select (doc->>'transferredPlanCount')::int from receipt)<>12 or (select (doc->>'shiftedLessonCount')::int from receipt)<>15 then raise exception 'Expected 12 sources followed by 3 populated destinations';end if;
 if exists((select * from before_rows except all select * from after_rows) union all (select * from after_rows except all select * from before_rows)) then raise exception 'Lesson placements, rooms or go-live changed';end if;
 if (select count(*) from before_packets)<>15 or (select count(*) from after_packets)<>15 then raise exception 'Planning lost or duplicated';end if;
 for item in select x.payload before,y.payload after from before_packets x join after_packets y using(n) loop
  a:=item.before;b:=item.after;
  if a->>'title' is distinct from b->>'title' or a->>'notes' is distinct from b->>'notes' or
   (select jsonb_agg(r-array['id','revision'] order by r->>'order',r->>'url') from jsonb_array_elements(a->'resources')r) is distinct from
   (select jsonb_agg(r-array['id','revision'] order by r->>'order',r->>'url') from jsonb_array_elements(b->'resources')r) then raise exception 'FIFO packet text/link ordering changed';end if;
 end loop;
 if exists(select 1 from before_lessons x join after_lessons y using(id) where
 (x.doc-array['title','notes','resources','content_revision','plan_exists','cancelled','exception_revision']) is distinct from
 (y.doc-array['title','notes','resources','content_revision','plan_exists','cancelled','exception_revision'])) then raise exception 'Resolved lesson identity, date, time or room changed';end if;
 if exists(select 1 from before_lessons x join after_lessons y using(id) where x.doc<>y.doc and not exists(select 1 from private.plannix_calendar_transfer_history h where h.request_id='{req}' and h.occurrence_id=x.id and h.before_lesson=x.doc)) then raise exception 'Changed content missing exact retained history';end if;
 if exists(select 1 from private.plannix_edit_lessons l join sources s using(id) where private.plannix_edit_populated(l) or not l.cancelled) then raise exception 'Source remains active/populated';end if;
 if exists(select 1 from after_lessons where doc->>'cancelled'='true' and (doc->>'lesson_date')::date not between '2026-12-16' and '2026-12-18' and (doc->>'lesson_date')::date<>'2026-12-21') then raise exception 'Unrelated cancellation';end if;
 for item in select * from sources loop
  history:=public.plannix_closure_plan_history('{year}',item.id,'{req}');
  if history->'original'<>(select doc from before_lessons where id=item.id) then raise exception 'History mismatch';end if;
 end loop;
 end$$;
-- Completion is authoritative and revision-bound; manual cancellations never acquire it.
create temp table readback as select public.plannix_read_lesson_week('{year}','2026-12-14',:'tid') doc;
do $$begin
 if (select count(*) from readback cross join jsonb_array_elements(doc->'lessons')l where (l->>'closurePlanningTransferred')::boolean)<>12 then raise exception 'Completed sources not marked';end if;
 if (select count(*) from public.plannix_lesson_resources r join sources s on s.id=r.occurrence_id where not r.removed)<>0 then raise exception 'Active source resources duplicated';end if;
 end$$;
do $$begin begin perform public.plannix_commit_lesson_edit('{year}',(select (doc->>'previewId')::uuid from stale_preview),gen_random_uuid(),(select doc->>'candidateHash' from stale_preview));raise exception 'Stale edit overwrote transfer';exception when serialization_failure then null;end;end$$;
-- Same request, then a new Save of the same overlapping closure, cannot repeat the transfer.
select public.plannix_apply_saved_calendar('{year}','{draft}',1,'{req}');
select public.plannix_apply_saved_calendar('{year}','{draft}',1,gen_random_uuid());
do $$begin
 if exists(select 1 from after_lessons x join private.plannix_edit_lessons y using(id) where x.doc<>to_jsonb(y)) then raise exception 'Retry replayed planning';end if;
 end$$;
-- Overlap adds a calendar label but must never transfer the same source twice.
select public.plannix_save_schedule_draft('{year}',:'tid','{draft}',1,gen_random_uuid(),{lit(overlap_doc)});
select public.plannix_apply_saved_calendar('{year}','{draft}',2,gen_random_uuid());
-- Removing saved closures is not a reversal of already-applied history.
select public.plannix_save_schedule_draft('{year}',:'tid','{draft}',2,gen_random_uuid(),{lit(doc)});
select public.plannix_apply_saved_calendar('{year}','{draft}',3,gen_random_uuid());
do $$begin if exists(select 1 from after_lessons x join private.plannix_edit_lessons y using(id) where x.doc<>to_jsonb(y)) then raise exception 'Overlap or removal moved planning again/reopened dates';end if;end$$;
-- A busy future chain has no blank capacity within the eight-week limit.
insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title,notes)
 select id,timeline_id,organisation_id,'Busy future plan '||id,'Must remain saved' from private.plannix_edit_lessons where timeline_id=:'tid' and lesson_date>='2027-01-01' and not cancelled
 on conflict(occurrence_id) do update set title=excluded.title,notes=excluded.notes,revision=plannix_lesson_plans.revision+1;
select public.plannix_save_schedule_draft('{year}',:'tid','{draft}',3,gen_random_uuid(),{lit(eight_doc)});
create temp table blocked_before as select to_jsonb(l) doc from private.plannix_edit_lessons l where timeline_id=:'tid';
create temp table closed_before as select to_jsonb(c) doc from public.plannix_schedule_closures c where timeline_id=:'tid';
do $$begin
 begin perform public.plannix_apply_saved_calendar('{year}','{draft}',4,'00000000-0000-4000-8000-000000000041');raise exception 'Insufficient capacity accepted';exception when check_violation then if SQLERRM<>'CALENDAR_TRANSFER_EIGHT_WEEKS' then raise;end if;end;
 if exists(select 1 from blocked_before b join private.plannix_edit_lessons l on l.id=(b.doc->>'id')::uuid where b.doc<>to_jsonb(l)) then raise exception 'Blocked chain changed planning';end if;
 if exists((select doc from closed_before except all select to_jsonb(c) from public.plannix_schedule_closures c where c.timeline_id=(select (doc->>'timelineId')::uuid from receipt)) union all (select to_jsonb(c) from public.plannix_schedule_closures c where c.timeline_id=(select (doc->>'timelineId')::uuid from receipt) except all select doc from closed_before)) then raise exception 'Blocked calendar changed';end if;
 end$$;
-- End of year is a separate, clear blocker, with the same atomic preservation.
select public.plannix_save_schedule_draft('{year}',:'tid','{draft}',4,gen_random_uuid(),{lit(end_doc)});
do $$begin
 begin perform public.plannix_apply_saved_calendar('{year}','{draft}',5,'00000000-0000-4000-8000-000000000042');raise exception 'Year-end shortage accepted';exception when check_violation then if SQLERRM<>'CALENDAR_TRANSFER_YEAR_END' then raise;end if;end;
 if exists(select 1 from blocked_before b join private.plannix_edit_lessons l on l.id=(b.doc->>'id')::uuid where b.doc<>to_jsonb(l)) then raise exception 'Year-end blocker changed planning';end if;
 if exists(select 1 from private.plannix_calendar_requests where request_id in ('00000000-0000-4000-8000-000000000041','00000000-0000-4000-8000-000000000042')) then raise exception 'Blocked request left a receipt';end if;
 if has_table_privilege('authenticated','private.plannix_calendar_transfer_history','SELECT') or has_function_privilege('service_role','private.plannix_calendar_transfer_plan(uuid,jsonb)','EXECUTE') then raise exception 'Private history exposed';end if;
 perform set_config('request.jwt.claim.sub','01000000-0000-4000-8000-000000000005',true);
 begin perform public.plannix_closure_plan_history('{year}',(select id from sources limit 1),'{req}');raise exception 'Other owner read history';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','{owner}',true);
 end$$;
-- A later edit invalidates the completion marker instead of hiding new planning.
select private.plannix_edit_write_plan((select id from sources limit 1),jsonb_build_object('title','New unresolved source planning','notes','Keep accessible'));
do $$declare r jsonb;begin
 r:=public.plannix_read_lesson_week('{year}','2026-12-14',(select (doc->>'timelineId')::uuid from receipt));
 if exists(select 1 from jsonb_array_elements(r->'lessons')l where l->>'title'='New unresolved source planning' and (l->>'closurePlanningTransferred')::boolean) then raise exception 'Unresolved planning hidden';end if;
 end$$;
select jsonb_build_object('passed',true,'cancelledLessons',12,'transferredPlanCount',12,'shiftedLessonCount',15,'orderedActivePackets',15,'manualCancellationsPreserved',true,'allOriginalHistoryRetained',true,'placementsRoomsAndGoLiveUnchanged',true,'retriesNoReplay',true,'overlapAndRemovalSafe',true,'eightWeekAndYearEndBlockers',true,'privateHistoryScoped',true,'staleMarkerKeepsUnresolvedPlanning',true,'staleEditsRejected',true,'rollbackOnly',true);
rollback;
"""
(out/'rehearsal.sql').write_text(q)
p=subprocess.run(['docker','exec','-i',c,'psql','-XqAt','-U','postgres','-d',state['database'],'-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],input=q,text=True,capture_output=True);(out/'sql.log').write_text(p.stdout+p.stderr)
if p.returncode:raise RuntimeError('Synthetic transfer regression failed; see retained SQL log')
r=json.loads(p.stdout.strip().splitlines()[-1]);r['sqlSha256']=hashlib.sha256(q.encode()).hexdigest();(out/'results.json').write_text(json.dumps(r,indent=2)+'\n');print(json.dumps(r))
