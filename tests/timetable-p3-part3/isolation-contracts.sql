-- Authenticated-role authority matrix, independent of HTTP session synthesis.
insert into p1_state values('timeline',private.plannix_p1_prepare('21000000-0000-4000-8000-000000000001'));
create function pg_temp.isolation_command(action text) returns text language sql as $$
 select case action
 when 'workspace' then 'select public.plannix_schedule_workspace(''21000000-0000-4000-8000-000000000001'')'
 when 'save' then format('select public.plannix_save_schedule_draft(%L,%L,%L,null,%L,%L::jsonb)',
 '21000000-0000-4000-8000-000000000001',pg_temp.t(),pg_temp.uid(290001),pg_temp.uid(290002),
 '{"effectiveFrom":null,"anchorMonday":null,"cadence":1,"periods":[],"lines":[],"closures":[],"classes":[],"rooms":[]}')
 when 'preview' then format('select public.plannix_preview_schedule(%L,%L,%L,''publish'',0,null,%L::jsonb)',
 '21000000-0000-4000-8000-000000000001',pg_temp.t(),pg_temp.uid(290003),
 jsonb_build_object('draftId',pg_temp.uid(290001),'draftRevision',0)) end
$$;
select extensions.throws_ok(format('select pg_temp.run_role(%s,%L)',caller.n,pg_temp.isolation_command(action.name)),
 '42501','P2_PERSONAL_ADMIN_REQUIRED',caller.label||' cannot '||action.name||' personal planner drafts')
 from (values(2,'Staff'),(3,'Read Only'),(4,'Student'),(5,'Other organisation owner'),(6,'Unconfirmed identity'))caller(n,label)
 cross join (values('workspace'),('save'),('preview'))action(name);
select extensions.is(pg_temp.run_role(1,pg_temp.isolation_command('workspace'))->>'academicYearId',
 '21000000-0000-4000-8000-000000000001','authenticated personal owner can read own workspace');
select extensions.is(pg_temp.run_role(5,'select public.plannix_schedule_workspace(''21000000-0000-4000-8000-000000000002'')')->>'academicYearId',
 '21000000-0000-4000-8000-000000000002','other owner sees only their own authorised academic year');
select extensions.ok(not exists(select 1 from private.plannix_schedule_drafts) and not exists(select 1 from private.plannix_schedule_previews),
 'denied draft/preview calls create no private records');
select * from extensions.finish();rollback;
