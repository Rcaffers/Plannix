import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAcademicYear } from '../context/AcademicYearContext';
import { plannerApi } from '../utils/plannerApi';
import { createPlannerWorkspace, plannerStateLabel, plannerWords } from '../utils/plannerWorkspace';
import './PlannerWorkspace.css';
import { minimumChangeDate, minimumGoLiveDate } from '../utils/plannerDates';
const days = ['Monday','Tuesday','Wednesday','Thursday','Friday'];
const id = () => crypto.randomUUID();
const browserStorage = () => { try { return window.sessionStorage; } catch { return {getItem(){throw new Error('Storage blocked');},setItem(){throw new Error('Storage blocked');}}; } };
function Field({ label, children }) { return <label className="planner-field settings-field"><span>{label}</span>{children}</label>; }
export function PlannerWorkspaceView({ model, section = 'settings', yearLabel = '', years, changeYear, personalSetup = false, applyFlow = false, onBack }) {
  const navigate = useNavigate();
  const s = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const d = s.document;
  const disabled = !!s.busy || !!s.pending || !s.loaded || s.storageError;
  const timeline = s.workspace?.timelines.find(t => t.id === s.timelineId);
  const [stateTitle, stateText] = plannerStateLabel(s.workspace, timeline);
  const patch = change => model.edit({ ...d, ...change });
  const update = (list, index, fields) => patch({ [list]: d[list].map((v,i) => i === index ? { ...v,...fields } : v) });
  const remove = (list, index) => patch({ [list]: d[list].filter((_,i) => i !== index) });
  const add = (list, value) => patch({ [list]: [...d[list],value] });
  const items = [...(s.preview?.reconciliation?.items || [])].sort((a,b)=>a.date.localeCompare(b.date)||a.occurrenceId.localeCompare(b.occurrenceId));
  const first = !timeline?.firstEffective;
  const applyLabel=first?'Finish timetable setup':'Apply timetable changes';
  const describeChange = (key,value,side) => {
    if(!value)return 'Not present';
    if(key==='periods')return `${value.label} · ${value.startTime}–${value.endTime} · ${value.type||'teaching'} · ${value.enabled===false?'disabled':'enabled'} · ${value.visible===false?'hidden':'visible'}`;
    if(key==='placements'){
      const name=(list,id)=>s.preview?.comparison?.[list]?.find(c=>c[side]?.id===id)?.[side]?.name || s.preview?.comparison?.[list]?.find(c=>c[side]?.id===id)?.[side]?.label || d[list]?.find(v=>v.id===id)?.name || d[list]?.find(v=>v.id===id)?.label || 'Unavailable';
      return `Week ${value.week===1?'B':'A'} · ${days[value.day]} · ${name('classes',value.classId)} · ${name('periods',value.periodId)} · ${value.roomId?name('rooms',value.roomId):'No room'}`;
    }
    return value.name+(key==='rooms'?(value.active===false?' (unavailable)':' (available)'):'');
  };
  const missing = items.some(i => i.requiresDecision && !s.choices[i.occurrenceId]?.confirmed);
  const date = value => value ? new Date(value + 'T12:00:00Z').toLocaleDateString('en-GB', { timeZone: 'Europe/London', weekday:'long',day:'numeric',month:'long',year:'numeric' }) : '';
  useEffect(() => {
    const unload = e => { if (model.dirty() || model.getSnapshot().pending || model.getSnapshot().storageError) { e.preventDefault();e.returnValue=''; } };
    const focus = () => model.focus();
    window.addEventListener('beforeunload',unload);window.addEventListener('focus',focus);
    return () => { window.removeEventListener('beforeunload',unload);window.removeEventListener('focus',focus); };
  }, [model]);
  return <main className={personalSetup ? "planner-publication settings-page container" : "planner-workspace"}><header>{!applyFlow&&<h1>{personalSetup ? "Preview and publish" : "Timetable draft"}</h1>}<p>Prepare future changes in Settings and Input classes. Your current planner stays unchanged.</p>{!applyFlow&&<Link to="/settings">Back to Settings</Link>}</header>
    {!personalSetup && <nav aria-label="Timetable draft sections">{[['settings','Settings'],['input','Input classes'],['publish','Preview and publish']].map(([path,label]) => <NavLink key={path} to={'/settings/planner/'+path}>{label}</NavLink>)}</nav>}
    {years && <Field label="Academic year"><select value={s.workspace?.academicYearId || ''} onChange={e => changeYear(e.target.value)} disabled={!!s.busy || !!s.pending}>{years.map(y => <option key={y.id} value={y.id}>{y.label}</option>)}</select></Field>}
    <p>{yearLabel}</p>
    {s.error && <div role="alert" className="planner-error">{s.error}</div>}
    <p role="status" aria-live="polite">{s.busy === 'preview' ? plannerWords.progress : s.busy === 'publish' ? 'Publishing timetable…' : s.busy ? 'Checking saved timetable data…' : s.message}</p>
    {s.storageError && <p role="alert">Browser storage is unavailable. Keep this page open. Publishing is disabled to protect recovery of your draft and choices. <button className={personalSetup ? "settings-save" : undefined} onClick={()=>model.retryStorage()}>Retry local draft recovery</button></p>}
    {!s.loaded && !s.busy && <button onClick={() => model.load()}>Load saved drafts</button>}
    {s.loaded && <>
      <section aria-label="Timetable status"><h2>{stateTitle.replace(/\d{4}-\d{2}-\d{2}/,v => date(v))}</h2><p>{stateText}</p>
        {s.workspace.selection?.state === 'scheduled' && <p>Changing a scheduled start date is currently unavailable.</p>}
      </section>
      {!personalSetup && <div className="planner-actions settings-actions">
        <button className={personalSetup ? "settings-save" : undefined} disabled={disabled || s.storageError} onClick={() => model.prepare()}>Create empty timetable draft</button>
        <Field label="Saved draft"><select disabled={disabled} value={s.draftId || ''} onChange={e => model.select(e.target.value)}><option value="">Choose a draft</option>{s.workspace.timelines.flatMap(t => t.drafts.map(v => <option key={v.draftId} value={v.draftId}>{v.document.effectiveFrom ? date(v.document.effectiveFrom) : 'Incomplete draft'} · revision {v.revision}</option>))}</select></Field>
        {!!Object.keys(s.vault || {}).length && <Field label="Recovery copies"><select value="" disabled={disabled} onChange={e=>model.restore(e.target.value)}><option value="">Restore unsaved work</option>{Object.values(s.vault).map(v=><option key={v.draftId} value={v.draftId}>{v.document.effectiveFrom || 'Incomplete draft'} · local work</option>)}</select></Field>}
        {s.draftId && <button className={personalSetup ? "settings-save" : undefined} disabled={disabled} onClick={()=>model.select(s.draftId,true)}>Load saved version (keep recovery copy)</button>}
        {s.backup && <button className={personalSetup ? "settings-save" : undefined} disabled={disabled} onClick={() => model.restore()}>Restore previous unsaved work</button>}
      </div>}
    </>}
    {s.loaded && d && <>
      <p><strong>Draft</strong> — Changes you’re preparing. Saving this draft won’t change the timetable in use. {model.dirty() ? 'Unsaved changes.' : 'Saved draft.'}</p>
      {!personalSetup && section === 'settings' && <fieldset disabled={disabled}><legend>Timetable settings</legend>
        {timeline?.lastEffective && <p>Last published start: {date(timeline.lastEffective)}. Choose a later future date for new changes.</p>}
        <div className="planner-fields"><Field label="Changes start (UK date)"><input type="date" value={d.effectiveFrom || ''} min={timeline?.firstEffective?minimumChangeDate(s.workspace,timeline):s.workspace.horizonStart} onChange={e => patch({effectiveFrom:e.target.value || null})}/></Field>
        <Field label="Week A Monday"><input type="date" value={d.anchorMonday || ''} onChange={e => patch({anchorMonday:e.target.value || null})}/></Field>
        <Field label="Week cycle"><select value={d.cadence} onChange={e => patch({cadence:Number(e.target.value)})}><option value={1}>One week</option><option value={2}>A / B</option></select></Field></div>
        <h2>Periods</h2><p>Periods and their labels are saved with the timetable. Full school-closure weeks pause the A/B cycle; partial closures close only those dates.</p>
        {d.periods.map((p,i) => <div className="planner-row" key={p.id}>
          <Field label="Period label"><input value={p.label} maxLength={100} onChange={e => update('periods',i,{label:e.target.value})}/></Field>
          <Field label="Period type"><select value={p.type || 'teaching'} onChange={e => update('periods',i,{type:e.target.value,number:e.target.value === 'teaching' ? i+1 : null})}>{['teaching','registration','break','lunch'].map(v => <option key={v}>{v}</option>)}</select></Field>
          <Field label="Start"><input type="time" step="1" value={p.startTime} onChange={e => update('periods',i,{startTime:e.target.value})}/></Field><Field label="End"><input type="time" step="1" value={p.endTime} onChange={e => update('periods',i,{endTime:e.target.value})}/></Field>
          <Field label="Order"><input type="number" min="0" max="30" value={p.order} onChange={e => update('periods',i,{order:Number(e.target.value)})}/></Field>
          {(p.type || 'teaching') === 'teaching' && <Field label="Period number"><input type="number" min="1" max="30" value={p.number ?? ''} onChange={e => update('periods',i,{number:e.target.value === '' ? null : Number(e.target.value)})}/></Field>}
          <label><input type="checkbox" checked={p.enabled !== false} onChange={e => update('periods',i,{enabled:e.target.checked})}/>Enabled</label><label><input type="checkbox" checked={p.visible !== false} onChange={e => update('periods',i,{visible:e.target.checked})}/>Visible</label>
          <button onClick={() => remove('periods',i)}>Remove period</button>
        </div>)}
        <button onClick={() => add('periods',{id:id(),label:'Period '+(d.periods.length+1),order:d.periods.length,startTime:'09:00',endTime:'10:00',type:'teaching',number:d.periods.length+1,enabled:true,visible:true})}>Add period</button>
        <h2>Holidays and INSET closures</h2>
        <p>These saved draft dates determine publication. Removing a closure here is a draft edit and appears in the comparison.</p>
        <button onClick={() => patch({closures:[...d.closures,...s.workspace.savedCalendar.filter(c => !d.closures.some(v => v.id === c.id))]})}>Use saved holidays and INSET closures</button>
        {d.closures.map((c,i) => <div className="planner-row" key={c.id}>
          <Field label="Closure label"><input value={c.label} maxLength={200} onChange={e => update('closures',i,{label:e.target.value})}/></Field>
          <Field label="Closure category"><select value={c.holidayType+':'+(c.closureType || '')} onChange={e => { const [holidayType,closureType]=e.target.value.split(':');update('closures',i,{holidayType,closureType:closureType || null}); }}><option value="school:">School closure (type not specified)</option><option value="school:holiday">School holiday</option><option value="school:closure">INSET / school closure</option><option value="public:">Public holiday</option></select></Field>
          <Field label="Closure start"><input type="date" value={c.start} onChange={e => update('closures',i,{start:e.target.value})}/></Field><Field label="Closure end"><input type="date" value={c.end} onChange={e => update('closures',i,{end:e.target.value})}/></Field>
          <button onClick={() => remove('closures',i)}>Remove closure</button>
        </div>)}
        <button onClick={() => add('closures',{id:id(),label:'',start:d.effectiveFrom || s.workspace.today,end:d.effectiveFrom || s.workspace.today,holidayType:'school',closureType:'closure'})}>Add INSET or school closure</button>
        <h2>Classes</h2>{d.classes.map((c,i) => <div className="planner-row" key={c.id}><Field label="Class name"><input value={c.name} maxLength={200} onChange={e => update('classes',i,{name:e.target.value})}/></Field><span>{d.lines.filter(l => l.classId === c.id).length} lessons per cycle</span><button onClick={() => { if (!d.lines.some(l => l.classId === c.id)) remove('classes',i); else model.edit({...d,lines:d.lines.filter(l => l.classId !== c.id),classes:d.classes.filter(v => v.id !== c.id)}); }}>Remove class from draft</button></div>)}
        <button onClick={() => add('classes',{id:id(),name:''})}>Add class</button>
        <h2>Rooms</h2>{d.rooms.map((r,i) => <div className="planner-row" key={r.id}><Field label="Room name"><input value={r.name} maxLength={200} onChange={e => update('rooms',i,{name:e.target.value})}/></Field><label><input type="checkbox" checked={r.active} onChange={e => update('rooms',i,{active:e.target.checked})}/>Available</label></div>)}<button onClick={() => add('rooms',{id:id(),name:'',active:true})}>Add room</button>
      </fieldset>}
      {!personalSetup && section === 'input' && <fieldset disabled={disabled}><legend>Input classes</legend><p>Each row is one repeating lesson. Changing its day, period or room keeps that lesson’s identity. Choosing a different class creates a replacement with blank planning.</p>
        {d.lines.map((l,i) => <div className="planner-row" key={l.seriesId}>
          <Field label="Class"><select value={l.classId} onChange={e => update('lines',i,{classId:e.target.value,seriesId:id()})}>{d.classes.map(c => <option key={c.id} value={c.id}>{c.name || 'Unnamed class'}</option>)}</select></Field>
          <Field label="Week"><select value={l.week} onChange={e => update('lines',i,{week:Number(e.target.value)})}>{Array.from({length:d.cadence},(_,w)=><option value={w} key={w}>{w ? 'B' : 'A'}</option>)}</select></Field>
          <Field label="Day"><select value={l.day} onChange={e => update('lines',i,{day:Number(e.target.value)})}>{days.map((v,j)=><option value={j} key={j}>{v}</option>)}</select></Field>
          <Field label="Teaching period"><select value={l.periodId} onChange={e => update('lines',i,{periodId:e.target.value})}>{!d.periods.some(p=>p.id===l.periodId && (p.type||'teaching')==='teaching' && p.enabled!==false && p.visible!==false) && <option value={l.periodId}>Unavailable — choose a teaching period</option>}{d.periods.filter(p => (p.type || 'teaching') === 'teaching' && p.enabled !== false && p.visible !== false).map(p => <option value={p.id} key={p.id}>{p.label} {p.startTime}–{p.endTime}</option>)}</select></Field>
          <Field label="Room"><select value={l.roomId || ''} onChange={e => update('lines',i,{roomId:e.target.value || null})}><option value="">No room</option>{d.rooms.map(r => <option value={r.id} key={r.id} disabled={!r.active && r.id!==l.roomId}>{r.name}{!r.active ? ' (unavailable)' : ''}</option>)}</select></Field>
          <button onClick={() => remove('lines',i)}>Remove repeating lesson</button>
        </div>)}
        <button className={personalSetup ? "settings-save" : undefined} disabled={!d.classes.length || !d.periods.some(p => (p.type || 'teaching')==='teaching' && p.enabled!==false && p.visible!==false)} onClick={() => add('lines',{seriesId:id(),classId:d.classes[0].id,week:0,day:0,periodId:d.periods.find(p => (p.type || 'teaching')==='teaching' && p.enabled!==false && p.visible!==false).id,roomId:null})}>Add repeating lesson</button>
      </fieldset>}
      <div className="planner-actions settings-actions"><button className={personalSetup ? "settings-save" : undefined} disabled={disabled || s.storageError} onClick={() => model.save()}>Save draft</button><button className={personalSetup ? "settings-save" : undefined} disabled={disabled || s.revision===null || (!applyFlow&&model.dirty())} onClick={() => { if(applyFlow){void (async()=>{if(model.dirty()){await model.save();if(model.getSnapshot().error)return;}const current=model.getSnapshot();if(!current.pending&&!model.dirty())await model.preview(false);})();}else{navigate('/settings/planner/publish');void model.preview(false);} }}>Preview changes</button></div>
      {section === 'publish' && <section aria-label="Publication preview"><h2>Preview</h2>{!timeline?.firstEffective ? <p>First timetable starts on <strong>{date(s.workspace.horizonStart)}</strong>, the academic-year start saved in Settings. Eligible lessons start there with blank planning. This is separate from when the planner goes live.</p> : <Field label="Changes take effect (UK date)"><input type="date" disabled={disabled} min={minimumChangeDate(s.workspace,timeline)} max={s.workspace.horizonEnd} value={d.effectiveFrom||''} onChange={e=>model.edit({...d,effectiveFrom:e.target.value||null})}/></Field>}{timeline?.firstEffective && <p>Choose any date after today and after the last published change, within this academic year. Earlier lessons stay unchanged and the A/B cycle continues.</p>}
        {applyFlow&&<section aria-label="Changes included"><h3>Changes included</h3><p>This applies the whole timetable draft from the start date inclusive, including pending Settings, class, room and holiday edits. It does not change when the planner goes live.</p>{model.dirty()&&<p>Unsaved draft edits will be saved before previewing. Check the saved comparison before applying.</p>}<p>Settings: {d.editor?.layout?.name||'Timetable layout'} · {d.periods.length} periods · {d.cadence===2?'A/B cycle':'One-week cycle'}. Classes: {d.classes.map(c=>c.name).join(', ')||'None'}. Rooms: {d.rooms.map(r=>r.name).join(', ')||'None'}.</p>{s.preview?.comparison&&<><p>Compared with the last published timetable:</p>{[['periods','Settings periods'],['classes','Classes'],['rooms','Rooms'],['placements','Repeating lessons']].map(([key,label])=><div key={key}><h4>{label}</h4>{s.preview.comparison[key]?.length?<ul>{s.preview.comparison[key].map(c=><li key={c.id}>{describeChange(key,c.old,'old')} → {describeChange(key,c.new,'new')}</li>)}</ul>:<p>No changes.</p>}</div>)}</>}</section>}
        <p>Editing any lesson plan in another tab after previewing means you must refresh the preview before publishing, even if that lesson is outside the changes you’re reviewing.</p>
        {s.stale && <p role="alert">Refresh the preview before publishing.</p>}
        <button className={personalSetup ? "settings-save" : undefined} disabled={disabled || model.dirty() || s.revision===null} onClick={() => model.preview(false)}>Refresh preview</button>
        <h3>Saved holidays and INSET closures</h3>{d.closures.length ? <ul>{d.closures.map(c=><li key={c.id}>{c.label} · {date(c.start)}–{date(c.end)} · {c.holidayType === 'school' ? 'School closure' : 'Public holiday'}</li>)}</ul> : <p>No closures in this draft.</p>}
        {!!s.preview?.comparison?.closures?.length && <ul aria-label="Closure changes">{s.preview.comparison.closures.map(c=><li key={c.id}>{c.old?.label || 'New closure'} → {c.new?.label || 'Removed from saved draft'} · {c.new?.start || c.old?.start}</li>)}</ul>}
        <h3>Lesson plans kept</h3><p>These lessons keep their plans, notes and resource links. Check their dates and periods in the preview.</p>
        <ul>{items.filter(i=>i.disposition==='continuing' && i.hasContent).map(i=><li key={i.occurrenceId}>{i.className} · {date(i.date)} — {i.hasPlan ? 'plan and notes kept' : ''}{i.hasPlan && i.hasResources ? '; ' : ''}{i.hasResources ? 'resource links kept' : ''}</li>)}</ul>
        <h3>Lessons needing a decision</h3><p>Keep the original lesson’s notes and resource links for reference, or go back and revise the draft. A replacement starts with blank planning.</p>
        {items.filter(i=>i.requiresDecision).map(i=><div className="planner-decision settings-fieldset" key={i.occurrenceId}><strong>{i.className} · {date(i.date)}</strong>
          <label><input type="checkbox" checked={!!s.choices[i.occurrenceId]?.confirmed} disabled={disabled} onChange={e => model.choose(i.occurrenceId,e.target.checked)}/>Keep as cancelled</label><p>Keep this lesson’s plan and resource links for reference. The lesson will be marked as cancelled.</p><p>Its notes and resource links stay with the original lesson. It won’t count as a teaching lesson. They won’t be moved to a replacement lesson.</p>
          {s.choices[i.occurrenceId] && !s.choices[i.occurrenceId].confirmed && <p role="alert">This lesson changed since you made your choice. Check the updated details and review your choice again.</p>}
        </div>)}
        {items.some(i=>i.conflict) && <div role="alert"><h3>Lessons needing review</h3>{items.filter(i=>i.conflict).map(i=><p key={i.occurrenceId}>{i.className} · {date(i.date)} — {i.conflict==='split_week_identity' ? 'This change crosses the same repeating lesson within one week. It could duplicate or overwrite that lesson. Choose another date or go back and revise the draft before publishing.' : i.conflict==='exception_destination_changed' ? plannerWords.destination : i.conflict==='untyped_destination' ? 'This lesson needs a destination-period review before publication.' : plannerWords.moved}</p>)}</div>}
        {missing && <p role="alert">{plannerWords.missing}</p>}
        {!missing && items.some(i=>i.requiresDecision) && !model.canPublish() && !s.stale && <p>Review your choices before publishing.</p>}
        <div className="planner-actions settings-actions"><button className={personalSetup ? "settings-save" : undefined} disabled={disabled || !s.preview || model.dirty()} onClick={() => model.preview(true)}>Review choices</button><button className={personalSetup ? "settings-save" : undefined} disabled={!model.canPublish()} onClick={() => model.publish()}>{applyFlow?applyLabel:"Publish timetable"}</button>{applyFlow?<button className="settings-reset" onClick={onBack}>Back to draft</button>:<NavLink to={personalSetup ? "/classes/input" : "/settings/planner/settings"}>Back to draft</NavLink>}</div><p>Revise your timetable before publishing. Going back won’t delete notes or resource links.</p>
        {s.error===plannerWords.failed && <button className={personalSetup ? "settings-save" : undefined} disabled={disabled} onClick={() => model.preview(false)}>Try preview again</button>}
        {!!timeline?.firstEffective && !['scheduled','effective'].includes(s.workspace.selection?.state) && <div><h3>When the planner goes live</h3><p>Timetable coverage starts on {date(timeline.firstEffective)}. Choose separately when the new planner will be used (UK time).</p><Field label="Planner goes live (UK date)"><input type="date" disabled={disabled} min={minimumGoLiveDate(s.workspace,timeline)} max={s.workspace.horizonEnd} value={s.goLiveDate||minimumGoLiveDate(s.workspace,timeline)} onChange={e=>model.setGoLiveDate(e.target.value)}/></Field>{!s.workspace.releaseReady && <p>Timetable activation is not yet available. Your current planner stays unchanged.</p>}<button className={personalSetup ? "settings-save" : undefined} disabled={disabled || !s.workspace.releaseReady} onClick={() => model.preview(false,'activate')}>Review start date</button>{s.preview?.action==='activate' && <button className={personalSetup ? "settings-save" : undefined} disabled={disabled || !s.workspace.releaseReady || s.stale} onClick={() => model.activate()}>Schedule timetable start</button>}</div>}
      </section>}
    </>}
    {s.pending && <section aria-label="Unconfirmed request"><p>{s.busy ? 'Waiting for confirmation…' : s.pending.action==='publish' || s.pending.action==='activate' ? plannerWords.uncertain : 'We couldn’t confirm this save.'}</p><button className={personalSetup ? "settings-save" : undefined} disabled={!!s.busy} onClick={() => model.status()}>{['publish','activate'].includes(s.pending.action) ? 'Check publishing status' : 'Check save status'}</button><p>Your draft and choices are kept. Check the original request before another attempt.</p></section>}
  </main>;
}
export default function PlannerWorkspace({ user }) {
  const { selectedAcademicYearId, academicYears, selectAcademicYear } = useAcademicYear();
  const location = useLocation();
  const scope = {userId:user?.id,organisationId:user?.organisationId,academicYearId:selectedAcademicYearId};
  const model = useMemo(() => createPlannerWorkspace({scope,api:plannerApi,storage:browserStorage()}), [scope.userId,scope.organisationId,scope.academicYearId]);
  useEffect(() => { model.resume();if (selectedAcademicYearId) void model.load();return () => model.dispose(); },[model,selectedAcademicYearId]);
  if (!selectedAcademicYearId) return <main className="planner-workspace"><h1>Timetable draft</h1><p>Select a saved academic year before preparing your timetable.</p><Link to="/settings/academic-year">Academic year settings</Link></main>;
  return <PlannerWorkspaceView key={[scope.userId,scope.organisationId,scope.academicYearId].join(':')} model={model} section={location.pathname.split('/').at(-1)} years={academicYears} changeYear={selectAcademicYear}/>;
}
