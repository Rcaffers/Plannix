import { registerSavedCalendarRoutes } from '../routes/saved-calendar-routes.js';
// Local disposable harness only. Never imported by server/app.js or shipped UI.
import express from 'express';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import {buildConsumerPresentationPreview} from './consumerPresentationPreview.js';
import {buildTimetableSizingPreview} from './timetableSizingPreview.js';
import { registerScheduleRoutes } from '../routes/schedule-routes.js';
import { registerLessonEditRoutes } from '../routes/lesson-edit-routes.js';
import { registerScheduleDraftRoutes } from '../routes/schedule-draft-routes.js';
import { createRequireSupabaseAuth } from '../middleware/requireSupabaseAuth.js';
import { errorHandler } from '../middleware/errorHandler.js';
const lit = x => x == null ? 'null' : "'"+String(typeof x === 'object' ? JSON.stringify(x) : x).replaceAll("'","''")+"'";
const owner=n=>'01000000-0000-4000-8000-'+String(n).padStart(12,'0');
const year=n=>'21000000-0000-4000-8000-'+String(n===5?2:1).padStart(12,'0');
const sigs={plannix_closure_plan_history:['target_year:uuid','target_occurrence:uuid','target_request:uuid'],plannix_saved_calendar_state:['target_year:uuid','draft_id:uuid'],plannix_apply_saved_calendar:['target_year:uuid','draft_id:uuid','expected_revision:bigint','request_id:uuid'],plannix_saved_calendar_status:['target_year:uuid','request_id:uuid'],plannix_lesson_destination_periods:['target_year:uuid','target_timeline:uuid','target_date:date'],plannix_read_lesson_week:['target_year:uuid','target_monday:date','target_timeline:uuid'],plannix_preview_lesson_edit:['target_year:uuid','target_timeline:uuid','preview_id:uuid','command:jsonb'],plannix_commit_lesson_edit:['target_year:uuid','preview_id:uuid','request_id:uuid','candidate_hash:text'],plannix_schedule_workspace:['target_year:uuid'],plannix_prepare_schedule:['target_year:uuid','request_id:uuid'],plannix_save_schedule_draft:['target_year:uuid','target_timeline:uuid','draft_id:uuid','expected_revision:bigint','request_id:uuid','document:jsonb'],plannix_read_schedule_draft:['target_year:uuid','draft_id:uuid'],plannix_preview_schedule:['target_year:uuid','target_timeline:uuid','preview_id:uuid','action:text','expected_revision:bigint','expected_selection_revision:bigint','candidate:jsonb'],plannix_commit_schedule:['target_year:uuid','preview_id:uuid','request_id:uuid','candidate_hash:text'],plannix_schedule_request_status:['target_year:uuid','request_id:uuid'],plannix_read_schedule_week:['target_year:uuid','target_monday:date','target_timeline:uuid']};
export async function createPlannerPreviewServer(container, {dated = false,calendar = false,consumers = false,planningSequence = false,database = 'postgres'} = {}) {
  if(database!=='postgres'&&!/^lesson_ui_[a-f0-9]{10}$/.test(database))throw new Error('Only a fresh lesson UI clone is accepted.');
  if (!/^plannix-timetable-p1-[a-f0-9]+$/.test(container || '')) throw new Error('Only runner-owned disposable containers are accepted.');
  const checked=spawnSync('docker',['inspect',container],{encoding:'utf8'});if(checked.status!==0)throw new Error('Disposable container unavailable.');
  const c=JSON.parse(checked.stdout)[0];if(c.Config.Labels['plannix.timetable.p1']!=='true'||c.HostConfig.NetworkMode!=='none'||Object.keys(c.HostConfig.PortBindings||{}).length)throw new Error('Database must be isolated and labelled.');
  async function sql(source) {
    return new Promise((resolve,reject)=>{
      const child=spawn('docker',['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d',database,'-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],{stdio:['pipe','pipe','pipe']});let stdout='',stderr='';
      const timer=setTimeout(()=>{child.kill();reject(new Error('Disposable SQL timed out.'));},120000);
      child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);child.on('error',reject);child.on('close',status=>{clearTimeout(timer);resolve({status,stdout:stdout.trim(),stderr});});child.stdin.end(source);
    });
  }
  async function query(source){const r=await sql(source);if(r.status!==0)throw new Error(r.stderr);return r.stdout;}
  if(await query("select to_regclass('p1_fixture.clock_offset') is not null;")!=='t')throw new Error('Synthetic fixture database is required.');
  const calls=[];const scenes={};let delay=0,lessonDelay=0,failPreview=false,dropCommit=false,failLesson=false,dropLesson=false,unconfirmedLesson=false,failEditingAccess=false,incompleteRead=false,failActivation=false,scheduled=false,displayState=null,staleLessonCommit=false,failCalendarState=false,failCalendar=false,dropCalendar=false,unconfirmedCalendar=false;
  const addDays=(d,n)=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10);};
  for(const n of [1,5]){
    const m=await query('select p1_fixture.monday();');
    await query(`insert into public.plannix_holidays(academic_year_id,name,start_date,end_date,holiday_type) select ${lit(year(n))},'Saved school INSET',${lit(addDays(m,18))}::date,${lit(addDays(m,18))}::date,'school' where not exists(select 1 from public.plannix_holidays where academic_year_id=${lit(year(n))} and name='Saved school INSET' and start_date=${lit(addDays(m,18))}::date and end_date=${lit(addDays(m,18))}::date);`);const cls=randomUUID(),otherClass=randomUUID(),room=randomUUID(),period=randomUUID(),sids=Array.from({length:n===5?6:3},()=>randomUUID()),did=randomUUID();
    const auth=`set local request.jwt.claim.sub=${lit(owner(n))};set local role authenticated;`;
    const run=async(fn,args)=>JSON.parse(await query('begin;'+auth+`select public.${fn}(${args});commit;`));
    const prep=await run('plannix_prepare_schedule',`${lit(year(n))},${lit(randomUUID())}`);const tid=prep.timelineId;
    const saved=await run('plannix_schedule_workspace',lit(year(n)));const start=saved.horizonStart;const startDay=new Date(start+'T12:00:00Z');const anchor=addDays(start,-((startDay.getUTCDay()+6)%7));
    const doc={effectiveFrom:start,anchorMonday:anchor,cadence:n===5?2:1,periods:[{id:period,label:'Period 1',order:0,startTime:'09:00',endTime:'10:00',type:'teaching',number:1,enabled:true,visible:true}],classes:[{id:cls,name:'Year 9 English'}],rooms:[{id:room,name:'Draft room',active:true}],closures:[{id:randomUUID(),label:'INSET day',start:addDays(m,17),end:addDays(m,17),holidayType:'school',closureType:'closure'},...saved.savedCalendar],lines:sids.map((seriesId,index)=>({seriesId,classId:cls,week:Math.floor(index/3),day:index%3,periodId:period,roomId:room}))};
    if(planningSequence){doc.classes.push({id:otherClass,name:'Synthetic other class'});for(let week=0;week<doc.cadence;week++)doc.lines.push({seriesId:randomUUID(),classId:otherClass,week,day:3,periodId:period,roomId:room});}
    await run('plannix_save_schedule_draft',`${lit(year(n))},${lit(tid)},${lit(did)},null,${lit(randomUUID())},${lit(doc)}::jsonb`);
    const sr=await query(`select revision from public.plannix_schedule_selection where academic_year_id=${lit(year(n))};`)||'null';
    const p=await run('plannix_preview_schedule',`${lit(year(n))},${lit(tid)},${lit(randomUUID())},'publish',0,${sr},${lit({draftId:did,draftRevision:0})}::jsonb`);
    await run('plannix_commit_schedule',`${lit(year(n))},${lit(p.previewId)},${lit(randomUUID())},${lit(p.candidateHash)}`);
    const chosen=JSON.parse(await query(`select jsonb_agg(id order by base_date) from public.plannix_lesson_occurrences where timeline_id=${lit(tid)} and nominal_week=${lit(addDays(m,21))}::date and base_date in (${lit(addDays(m,21))},${lit(addDays(m,22))});`));
    for(const oid of chosen){await query(`insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title,notes) select id,timeline_id,organisation_id,'Synthetic Year 9 plan','Synthetic Tuesday Year 9 notes' from public.plannix_lesson_occurrences where id=${lit(oid)};insert into public.plannix_lesson_resources(occurrence_id,timeline_id,organisation_id,url,label) select id,timeline_id,organisation_id,'https://example.test/year9','Synthetic resource link' from public.plannix_lesson_occurrences where id=${lit(oid)};`);}
    await query(`insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title,notes) select id,timeline_id,organisation_id,'Synthetic continuing plan','Synthetic Wednesday notes' from public.plannix_lesson_occurrences where timeline_id=${lit(tid)} and nominal_week=${lit(addDays(m,14))}::date and base_date=${lit(addDays(m,16))};`);
    await query(`insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title,notes) select id,timeline_id,organisation_id,'Earlier planning kept','Synthetic earlier Tuesday notes' from public.plannix_lesson_occurrences where timeline_id=${lit(tid)} and base_date between ${lit(addDays(m,14))} and ${lit(addDays(m,15))};insert into public.plannix_lesson_resources(occurrence_id,timeline_id,organisation_id,url,label) select id,timeline_id,organisation_id,'https://example.test/earlier','Earlier resource link' from public.plannix_lesson_occurrences where timeline_id=${lit(tid)} and base_date between ${lit(addDays(m,14))} and ${lit(addDays(m,15))};`);
    const later={...doc,effectiveFrom:addDays(m,16),lines:doc.lines.filter(l=>l.day===2||(planningSequence&&l.classId===otherClass)),...(dated?{classes:[{id:cls,name:'Year 9 English — new schedule'},...(planningSequence?[{id:otherClass,name:'Synthetic other class'}]:[])],rooms:[{id:room,name:'Published room — Wednesday',active:true}],periods:[{...doc.periods[0],label:'Later period 1',startTime:'10:00',endTime:'11:00'}]}:{})};await run('plannix_save_schedule_draft',`${lit(year(n))},${lit(tid)},${lit(did)},0,${lit(randomUUID())},${lit(later)}::jsonb`);
    if(dated){
      const decisions=chosen.map(occurrenceId=>({occurrenceId,choice:'retain_cancelled'}));
      const review=await run('plannix_preview_schedule',`${lit(year(n))},${lit(tid)},${lit(randomUUID())},'publish',1,${sr},${lit({draftId:did,draftRevision:1,decisions})}::jsonb`);
      await run('plannix_commit_schedule',`${lit(year(n))},${lit(review.previewId)},${lit(randomUUID())},${lit(review.candidateHash)}`);
    }
    if(planningSequence){
      // A resource-only tail in week eight, a ninth-week boundary and another
      // class make the transfer sequence visible without changing placements.
      const tail=addDays(m,65),ninth=addDays(m,72),gap=addDays(m,23),other=addDays(m,24);
      await query(`insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title,notes) select id,timeline_id,organisation_id,E'\\t',U&' \\2003' from public.plannix_lesson_occurrences where timeline_id=${lit(tid)} and base_date=${lit(gap)}::date and class_id=${lit(cls)};
       insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title,notes) select id,timeline_id,organisation_id,'Other class stays','Do not transfer this class' from public.plannix_lesson_occurrences where timeline_id=${lit(tid)} and base_date=${lit(other)}::date and class_id=${lit(otherClass)};
       insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title,notes) select id,timeline_id,organisation_id,'Ninth week stays','Outside the original eight-week window' from public.plannix_lesson_occurrences where timeline_id=${lit(tid)} and base_date=${lit(ninth)}::date and class_id=${lit(cls)};
       insert into public.plannix_lesson_resources(occurrence_id,timeline_id,organisation_id,url,label,sort_order) select id,timeline_id,organisation_id,'https://example.test/eighth-week','Resource-only last week',7 from public.plannix_lesson_occurrences where timeline_id=${lit(tid)} and base_date=${lit(tail)}::date and class_id=${lit(cls)};
       insert into public.plannix_lesson_resources(occurrence_id,timeline_id,organisation_id,url,label,sort_order) select id,timeline_id,organisation_id,'https://example.test/eighth-week-second','Resource-only second link',11 from public.plannix_lesson_occurrences where timeline_id=${lit(tid)} and base_date=${lit(tail)}::date and class_id=${lit(cls)};
       insert into public.plannix_lesson_resources(occurrence_id,timeline_id,organisation_id,url,label,sort_order) select id,timeline_id,organisation_id,'https://example.test/ninth-week','Ninth week stays',3 from public.plannix_lesson_occurrences where timeline_id=${lit(tid)} and base_date=${lit(ninth)}::date and class_id=${lit(cls)};`);
    }
    scenes[n]={userId:owner(n),organisationId:await query(`select organisation_id from public.plannix_academic_years where id=${lit(year(n))};`),academicYearId:year(n),draftId:did,timelineId:tid,occurrenceIds:chosen,date:addDays(m,16)};
  }
  if(calendar){
   // A/B/C are closed; populated D/E must shift rather than be overwritten.
   for(const n of [1,5]){
    const scene=scenes[n];const days=[addDays(scene.date,-2),addDays(scene.date,-1),scene.date,addDays(scene.date,7),addDays(scene.date,14)];
    for(let i=0;i<days.length;i++){
     const letter=String.fromCharCode(65+i),title=i<3?'Closure plan '+letter:'Existing plan '+letter;
     await query(`insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title,notes) select id,timeline_id,organisation_id,${lit(title)},${lit('Synthetic notes '+letter)} from public.plannix_lesson_occurrences where timeline_id=${lit(scene.timelineId)} and base_date=${lit(days[i])}::date and not superseded on conflict(occurrence_id) do update set title=excluded.title,notes=excluded.notes,revision=plannix_lesson_plans.revision+1;
      update public.plannix_lesson_resources set removed=true,revision=revision+1 where occurrence_id in(select id from public.plannix_lesson_occurrences where timeline_id=${lit(scene.timelineId)} and base_date=${lit(days[i])}::date) and not removed;
      insert into public.plannix_lesson_resources(occurrence_id,timeline_id,organisation_id,url,label,sort_order) select id,timeline_id,organisation_id,${lit('https://example.test/plan-'+letter)},${lit('Resource '+letter)},7 from public.plannix_lesson_occurrences where timeline_id=${lit(scene.timelineId)} and base_date=${lit(days[i])}::date and not superseded;`);
    }
   }
  }
  const otherYear=randomUUID();await query(`insert into public.plannix_academic_years(id,organisation_id,name,start_date,end_date) values(${lit(otherYear)},${lit(scenes[1].organisationId)},${lit('New future Wednesday '+otherYear.slice(0,8))},${lit(addDays(await query('select p1_fixture.monday();'),37))},${lit(addDays(await query('select p1_fixture.monday();'),377))});`);
  scenes[1].otherYear=otherYear;
  const pastYear=randomUUID();await query(`insert into public.plannix_academic_years(id,organisation_id,name,start_date,end_date) values(${lit(pastYear)},${lit(scenes[1].organisationId)},${lit('Past Wednesday '+pastYear.slice(0,8))},${lit(addDays(await query('select p1_fixture.monday();'),-61))},current_date+280);insert into public.plannix_holidays(academic_year_id,name,start_date,end_date,holiday_type) values(${lit(pastYear)},'Saved first-year INSET',current_date+6,current_date+6,'school');`);scenes[1].pastYear=pastYear;
  const directory=await mkdtemp(path.join(tmpdir(),'plannix-planner-local-'));
  await build({configFile:false,envFile:false,envDir:false,plugins:[react(),{name:'local-settings-services',enforce:'pre',resolveId(source,importer){const page=importer?.split('/').at(-1);if(calendar&&page==='SchoolHolidayAiImport.jsx'&&source==='../utils/aiConnectionApi.js')return path.resolve('server/testing/savedCalendarPreviewServices.js');if((page==='Events.jsx'&&['../utils/eventApi.js','../utils/api.js'].includes(source))||(page==='TimetableEvents.jsx'&&source==='../utils/eventApi.js')||(page==='Notifications.jsx'&&source==='../utils/pushNotifications')||(page==='MorningSummaryPanel.jsx'&&['../utils/morningSummaryApi.js','../utils/eventApi.js','../utils/timetableSessionApi.js'].includes(source)))return path.resolve('server/testing/plannerPreviewServices.js');}}],logLevel:'error',define:{'process.env.NODE_ENV':'"production"','import.meta.env.VITE_API_BASE_URL':'""'},build:{outDir:directory,emptyOutDir:false,lib:{entry:calendar?'src/pages/SavedCalendar.preview.jsx':consumers?'src/pages/EffectiveConsumers.preview.jsx':dated?'src/pages/DatedTimetable.preview.jsx':'src/pages/PlannerWorkspace.preview.jsx',formats:['iife'],name:'PlannerPreview',fileName:()=>'preview.js',cssFileName:'preview'}}});
  await writeFile(path.join(directory,'index.html'),'<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/preview.css"><title>Local disposable planner preview</title></head><body><div id="root"></div><script src="/preview.js"></script></body></html>');
  const app=express();app.use(express.json({limit:'1mb'}));app.use((req,res,next)=>{res.set('Cache-Control','no-store');res.set('Content-Security-Policy',"default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'");next();});
  const sizing=dated?await buildTimetableSizingPreview():null;sizing?.register(app);
  const presentation=consumers?await buildConsumerPresentationPreview():null;presentation?.register(app);if(presentation)app.use('/__p35/assets',express.static(presentation.directory));
  const guard=createRequireSupabaseAuth({getClient:()=>({auth:{getUser:async token=>{const n=Number(String(token).replace('synthetic-',''));return [1,5].includes(n)?{data:{user:{id:owner(n),email_confirmed_at:'2026-01-01'}},error:null}:{data:{user:null},error:new Error('Synthetic accounts only')};}}})});
  const client=auth=>({async rpc(name,input){
    if(!sigs[name])throw new Error('Unknown fixture RPC');calls.push({name,userId:auth.userId,...(input.request_id?{requestId:input.request_id}:{})});
    if(name==='plannix_saved_calendar_state'&&failCalendarState)return {error:{code:'08006'}};
    if(name==='plannix_apply_saved_calendar'&&failCalendar)return {error:{code:'40001'}};
    if(name==='plannix_saved_calendar_status'&&unconfirmedCalendar)return {data:{state:'not_confirmed',academicYearId:input.target_year,requestId:input.request_id},error:null};
    if(name==='plannix_schedule_workspace'&&failEditingAccess)return {error:{code:'55P03'}};
    if(name==='plannix_read_lesson_week'&&incompleteRead)return {data:{contractVersion:3,state:'ready',academicYearId:input.target_year,lessons:[]},error:null};
    if(name==='plannix_schedule_request_status'&&unconfirmedLesson)return {data:{requestId:input.request_id,state:'not_confirmed',result:null},error:null};
    if(name==='plannix_preview_lesson_edit'&&lessonDelay)await new Promise(r=>setTimeout(r,lessonDelay));
    if(name==='plannix_preview_lesson_edit'&&failLesson)return {error:{code:'55P03'}};
    if(name==='plannix_preview_schedule'&&delay)await new Promise(r=>setTimeout(r,delay));
    if(name==='plannix_preview_schedule'&&failPreview)return {error:{code:'55P03'}};
    if(name==='plannix_commit_lesson_edit'&&staleLessonCommit){staleLessonCommit=false;const target=scenes[[1,5].find(n=>owner(n)===auth.userId)];await query(`update public.plannix_lesson_plans set notes=notes||' changed before commit',revision=revision+1 where occurrence_id=(select id from public.plannix_lesson_occurrences where timeline_id=${lit(target.timelineId)} and base_date=${lit(addDays(target.date,-1))}::date and not superseded limit 1);`);}
    const args=sigs[name].map(v=>{const[k,t]=v.split(':');return lit(input[k])+'::'+t;});
    const r=await sql(`begin;set local request.jwt.claim.sub=${lit(auth.userId)};set local role authenticated;select public.${name}(${args.join(',')});commit;`);
    if(r.status!==0)return {error:{code:r.stderr.match(/ERROR:\s+([A-Z0-9]{5})/)?.[1],message:r.stderr.match(/ERROR:\s+[A-Z0-9]{5}:\s*([^\n]+)/)?.[1]}};
    let data=JSON.parse(r.stdout.split('\n').at(-1));const currentScene=scenes[[1,5].find(n=>owner(n)===auth.userId)];
    // Rendering-only fixture states; never arm the selector or open the gate.
    if(name==='plannix_schedule_workspace'&&scheduled)data={...data,selection:{timelineId:currentScene.timelineId,revision:0,state:'scheduled',cutoverDate:currentScene.date}};
    if(name==='plannix_schedule_workspace'&&displayState){const t=data.timelines.find(t=>t.id===currentScene.timelineId);data={...data,today:addDays(displayState==='in-use'?t.lastEffective:t.firstEffective,1),selection:{timelineId:t.id,revision:0,state:'effective',cutoverDate:t.firstEffective}};}
    if(name==='plannix_schedule_workspace'&&failActivation)data={...data,releaseReady:true};
    if(name==='plannix_apply_saved_calendar'&&dropCalendar)throw Error('Synthetic calendar reply loss');
    if(name==='plannix_commit_lesson_edit'&&dropLesson)throw new Error('Synthetic lesson response loss');
    if(name==='plannix_commit_schedule'&&dropCommit)throw new Error('Synthetic committed response loss');return {data,error:null};
  }});
  registerSavedCalendarRoutes({app,requireAuth:guard,createRequestClient:client});
  registerScheduleRoutes({app,requireAuth:guard,createRequestClient:client});registerScheduleDraftRoutes({app,requireAuth:guard,createRequestClient:client});registerLessonEditRoutes({app,requireAuth:guard,createRequestClient:client});
  if(calendar)app.get('/holidays/countries',(_req,res)=>res.json({countries:[]}));
  app.get('/__fixture/safety',async(_req,res,next)=>{try{res.json(JSON.parse(await query("select jsonb_build_object('releaseReady',(select ready from private.plannix_schedule_release_gate where singleton),'activeSelections',(select count(*) from public.plannix_schedule_selection where active),'notificationsEnabled',false);")));}catch(e){next(e);}});
  app.get('/__fixture/scopes',(_req,res)=>res.json(scenes));
  app.post('/__fixture/control',async(req,res,next)=>{try{
    const b=req.body||{};failCalendarState=b.failCalendarState??failCalendarState;failCalendar=b.failCalendar??failCalendar;dropCalendar=b.dropCalendar??dropCalendar;unconfirmedCalendar=b.unconfirmedCalendar??unconfirmedCalendar;staleLessonCommit=b.staleLessonCommit??staleLessonCommit;lessonDelay=b.lessonDelay??lessonDelay;failEditingAccess=b.failEditingAccess??failEditingAccess;incompleteRead=b.incompleteRead??incompleteRead;unconfirmedLesson=b.unconfirmedLesson??unconfirmedLesson;failLesson=b.failLesson??failLesson;dropLesson=b.dropLesson??dropLesson;delay=b.delay??delay;failPreview=b.failPreview??failPreview;dropCommit=b.dropCommit??dropCommit;failActivation=b.failActivation??failActivation;scheduled=b.scheduled??scheduled;if(Object.hasOwn(b,'displayState'))displayState=b.displayState;
    if(calendar&&b.fillCalendarCapacity){const scene=scenes[[1,5].includes(Number(b.account))?Number(b.account):1];await query(`insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title,notes) select id,timeline_id,organisation_id,'Busy synthetic future plan','Kept by blocked transfer' from private.plannix_edit_lessons where timeline_id=${lit(scene.timelineId)} and lesson_date>=${lit(addDays(scene.date,23))}::date and not superseded and not cancelled on conflict(occurrence_id) do update set title=excluded.title,notes=excluded.notes,revision=plannix_lesson_plans.revision+1;`);}
    if(b.changeDatedPlan){const scene=scenes[[1,5].includes(Number(b.account))?Number(b.account):1];await query(`update public.plannix_lesson_plans set notes=notes||' changed in another dated tab',revision=revision+1 where occurrence_id=(select id from public.plannix_lesson_occurrences where timeline_id=${lit(scene.timelineId)} and base_date=${lit(addDays(scene.date,-1))}::date and not superseded);`);}
    if(b.changePlan){const oid=scenes[[1,5].includes(Number(b.account))?Number(b.account):1].occurrenceIds[b.changePlan==='first'?0:1];await query(`update public.plannix_lesson_plans set notes=notes||' changed in another tab',revision=revision+1 where occurrence_id=${lit(oid)};`);}
    res.json({calls});
  }catch(e){next(e);}});
  app.use(express.static(directory));app.get(['/reports','/__local-guide','/timetable','/settings','/settings/events','/settings/notifications','/setup','/settings/academic-year','/classes','/classes/input','/settings/planner/:section'],(_req,res)=>res.sendFile(path.join(directory,'index.html')));app.use(errorHandler);
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const url='http://127.0.0.1:'+server.address().port;
  return {url,scenes,calls,close:async()=>{await new Promise(r=>server.close(r));await rm(directory,{recursive:true,force:true});await sizing?.close();await presentation?.close();}};
}
