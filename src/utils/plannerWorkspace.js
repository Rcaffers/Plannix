import { firstDraftDates, minimumGoLiveDate } from './plannerDates.js';
export const plannerWords = Object.freeze({
  progress: 'Checking your timetable and lesson plans…',
  failed: 'We couldn’t finish the preview. Your draft and choices are still here. Try preview again.',
  uncertain: 'We couldn’t confirm whether your timetable was published.',
  stale: 'A lesson plan changed since this preview. Refresh the preview to check which lessons are affected.',
  missing: 'Choose an option for each lesson that needs a decision before publishing.',
  moved: 'This moved lesson no longer fits the proposed timetable. Review the lesson and its destination period before publishing.',
  destination: 'This lesson’s destination period is no longer available in the proposed timetable. Review the lesson and its destination period before publishing.',
});
const sameDecisions = (a,b) => { const canonical = values => values.map(v=>[v.occurrenceId,v.choice]).sort((x,y)=>x[0].localeCompare(y[0]));return JSON.stringify(canonical(a))===JSON.stringify(canonical(b)); };
const clone = v => JSON.parse(JSON.stringify(v));
export const emptyPlannerDraft = () => ({ effectiveFrom: null, anchorMonday: null, cadence: 1, classes: [], rooms: [], periods: [], lines: [], closures: [] });
export function preservePlannerChoices(choices, items) {
  return Object.fromEntries(items.filter(i => i.requiresDecision && choices[i.occurrenceId]).map(i => {
    const prior = choices[i.occurrenceId];
    return [i.occurrenceId, { choice: 'retain_cancelled', token: i.reviewToken, confirmed: prior.confirmed && prior.token === i.reviewToken }];
  }));
}
export function plannerStateLabel(workspace, timeline) {
  const selected = workspace?.selection;
  if (timeline && selected && timeline.id === selected.timelineId && selected.state === 'scheduled') return ['Planner goes live on ' + selected.cutoverDate, 'Your current timetable stays in use until then. The switch happens on this date in UK time.'];
  if (timeline && selected && timeline.id === selected.timelineId && selected.state === 'effective') return timeline.lastEffective > workspace.today ? ['Scheduled changes from ' + timeline.lastEffective, 'Earlier lesson details stay unchanged.'] : ['Timetable in use', 'This is the timetable your planner is using.'];
  return timeline?.firstEffective ? ['Published, not yet in use', 'Publishing this timetable has not switched your planner.'] : ['Draft', 'Changes you’re preparing. Saving this draft won’t change the timetable in use.'];
}
export function createPlannerWorkspace({ scope, api, storage, uuid = () => crypto.randomUUID() }) {
  const key = 'plannix-planner-draft-v1:' + [scope.userId, scope.organisationId, scope.academicYearId].join(':');
  let restored; try { restored = JSON.parse(storage?.getItem(key) || 'null'); } catch { /* Keep read failure visible below if a write also fails. */ }
  let state = { timelineId: null, draftId: null, revision: null, document: null, savedDocument: null, choices: {}, pending: null, vault: {}, ...restored, preview: null, stale: false, busy: '', error: '', message: '', workspace: null, loaded: false, storageError: false };
  const listeners = new Set(); let disposed = false, generation = 0;
  const emit = patch => {
    if (disposed) return;
    state = { ...state, ...patch };
    try { storage?.setItem(key, JSON.stringify(Object.fromEntries(['timelineId','draftId','revision','document','savedDocument','choices','pending','backup','vault','goLiveDate','recoveredDraftRequests'].map(k => [k, state[k]])))); state.storageError=false; } catch { state.storageError = true; }
    for (const l of listeners) l();
  };
  const call = (path, body) => api(scope, '/api/planner' + path, body);
  const dirty = () => JSON.stringify(state.document) !== JSON.stringify(state.savedDocument);
  const active = () => state.loaded && !state.busy && !state.pending && !state.storageError;
  async function load(preserveFeedback = false) {
    if (state.busy) return;
    const seq = ++generation; emit({ errorStatus: null, busy: 'load', error: preserveFeedback ? state.error : '' });
    try {
      const w = await call('/workspace?academicYearId=' + scope.academicYearId);
      if (seq !== generation || disposed) return;
      if (w.academicYearId !== scope.academicYearId || w.organisationId !== scope.organisationId || !Array.isArray(w.timelines)) throw new Error('The planner scope changed.');
      const d = w.timelines.flatMap(t => t.drafts.map(d => ({ ...d, timelineId: t.id }))).find(d => d.draftId === state.draftId);
      const first = w.timelines.flatMap(t => t.drafts.map(d => ({ ...d, timelineId: t.id })))[0];
      emit({ workspace: w, loaded: true, ...(state.document || state.pending ? {} : first ? { timelineId: first.timelineId, draftId: first.draftId, revision: first.revision, document: clone(first.document), savedDocument: clone(first.document) } : {}), ...(d && state.revision !== d.revision ? { message: 'The saved draft changed in another tab. Your local edits are still here. Review the saved draft before saving.' } : {}) });
      if (state.document && !state.pending) { const t=w.timelines.find(t=>t.id===state.timelineId); const normalized=firstDraftDates(state.document,w,t); if(JSON.stringify(normalized)!==JSON.stringify(state.document))emit({document:normalized,preview:null,message:'The first timetable uses the saved academic-year start. Save the draft before previewing.'}); }
    } catch (e) { emit({ errorStatus: e.status, loaded: false, error: e.message || 'The saved drafts are unavailable.' }); }
    finally { if (seq === generation) emit({ busy: '' }); }
  }
  async function finish(receipt, pending) {
    if (disposed) return;
    if (!receipt || receipt.requestId !== pending.body.requestId || !receipt.timelineId || receipt.action !== pending.action || !Number.isSafeInteger(receipt.revision) || receipt.revision < 0 || (pending.action !== 'prepare' && receipt.timelineId !== state.timelineId)) throw new Error('The original request could not be confirmed.');
    if (pending.action === 'prepare') emit({ timelineId: receipt.timelineId, draftId: uuid(), revision: null, document: {...firstDraftDates(pending.seedDocument||emptyPlannerDraft(),state.workspace,null),closures:clone(state.workspace?.savedCalendar||[])}, savedDocument: null, choices: {}, preview: null });
    if (pending.action === 'draft_save') {
      if (receipt.draftId !== pending.body.draftId) throw new Error('Draft confirmation does not match.');
      emit({ revision: receipt.revision, savedDocument: clone(pending.body.document), preview: null, message: 'Draft saved.' });
    }
    if (['publish','activate'].includes(pending.action)) emit({ preview: null, message: pending.action === 'publish' ? 'Timetable published.' : 'Timetable start scheduled.', stale: false });
    emit({ pending: null });
  }
  const stash = () => state.document ? { timelineId:state.timelineId,draftId:state.draftId,revision:state.revision,document:clone(state.document),savedDocument:state.savedDocument,choices:state.choices } : null;
  async function mutate(action, path, body, recovery={}) {
    if (!active()) return;
    const pending = { ...recovery, action, path, body: { academicYearId: scope.academicYearId, ...body, requestId: uuid() } };
    emit({ pending, busy: action, error: '', message: '' });
    if (state.storageError) { emit({ pending: null, busy: '', error: 'Browser storage is unavailable. Keep this page open; publishing is disabled.' });return; }
    try { await finish(await call(path, pending.body), pending); }
    catch (e) {
      if ([400,403,404,409,422].includes(e.status)) emit({ pending: null, error: e.code === 'PLANS_CHANGED' ? plannerWords.stale : e.message, stale: action === 'publish', preview: action === 'publish' ? null : state.preview });
      else emit({ error: action === 'publish' || action === 'activate' ? plannerWords.uncertain : 'We couldn’t confirm this save. Check its original request status.' });
    } finally { emit({ busy: '' }); }
    if (!state.pending) await load(true);
  }
  async function preview(includeChoices = false, action = 'publish') {
    if (!active()) return;
    if (action === 'publish' && (dirty() || state.revision === null)) { emit({ error: 'Save your draft before previewing.' }); return; }
    const timeline = state.workspace.timelines.find(t => t.id === state.timelineId);
    const candidate = action === 'publish' ? { draftId: state.draftId, draftRevision: state.revision, decisions: includeChoices ? Object.entries(state.choices).filter(([,c]) => c.confirmed).map(([occurrenceId,c]) => ({ occurrenceId, choice: c.choice })) : [] } : { cutoverDate: state.goLiveDate || minimumGoLiveDate(state.workspace,timeline) };
    emit({ busy: 'preview', error: '', message: '', preview: null });
    try {
      const previewId = uuid();
      const result = await call('/preview', { academicYearId: scope.academicYearId, timelineId: state.timelineId, previewId, action, expectedRevision: timeline?.revision, expectedSelectionRevision: state.workspace.selection?.revision ?? null, candidate });
      if (result.previewId !== previewId || result.action !== action || !/^[a-f0-9]{64}$/.test(result.candidateHash || '') || (action === 'publish' && (result.draftId !== state.draftId || result.draftRevision !== state.revision || !Array.isArray(result.reconciliation?.items)))) throw new Error('Incomplete preview response.');
      const items = result.reconciliation?.items || [];
      if (items.some(i => !i.occurrenceId || !/^[a-f0-9]{64}$/.test(i.reviewToken || '') || typeof i.requiresDecision !== 'boolean')) throw new Error('Incomplete lesson review.');
      emit({ preview: result, choices: action === 'publish' ? preservePlannerChoices(state.choices, items) : state.choices, stale: false });
    } catch (e) { emit({ error: e.status === 422 ? e.message : plannerWords.failed }); }
    finally { emit({ busy: '' }); }
  }
  return {
    setGoLiveDate(date) { if(active())emit({goLiveDate:date,preview:state.preview?.action==='activate'?null:state.preview}); },
    retryStorage() { emit({}); },
    getSnapshot: () => state, subscribe: l => { listeners.add(l); return () => listeners.delete(l); }, load, dirty,
    edit(document) { if (JSON.stringify(document) === JSON.stringify(state.document)) return; if (!state.busy || state.busy === 'draft_save') emit({ document: clone(document), preview: null, error: '', stale: false }); },
    choose(id, checked = true) { const item = state.preview?.reconciliation?.items.find(i => i.occurrenceId === id && i.requiresDecision); if (item && !state.pending && !state.busy && !checked) { const next={...state.choices};delete next[id];emit({choices:next});return; } if (item && !state.pending && !state.busy) emit({ choices: { ...state.choices, [id]: { choice: 'retain_cancelled', token: item.reviewToken, confirmed: true } } }); },
    focus() { if (state.preview && !state.pending && !state.busy) emit({ stale: true, message: 'Refresh the preview after editing any lesson plan in another tab.' }); },
    prepare: seedDocument => { if (state.document && active()) { const copy=stash();emit({backup:copy,vault:{...state.vault,[copy.draftId]:copy}}); } return mutate('prepare', '/prepare', {},seedDocument?{seedDocument}:{}); },
    save: () => {const doc=firstDraftDates(state.document,state.workspace,state.workspace?.timelines.find(t=>t.id===state.timelineId));if(JSON.stringify(doc)!==JSON.stringify(state.document))emit({document:doc});return mutate('draft_save','/drafts/save',{timelineId:state.timelineId,draftId:state.draftId,expectedRevision:state.revision,document:clone(doc)});},
    preview,
    canPublish() { const p = state.preview; return active() && !dirty() && !state.stale && p?.publishable === true && (p.reconciliation?.items || []).filter(i => i.requiresDecision).every(i => state.choices[i.occurrenceId]?.confirmed && state.choices[i.occurrenceId]?.token === i.reviewToken) && sameDecisions(p.reconciliation?.decisions || [], Object.entries(state.choices).filter(([,c]) => c.confirmed).map(([occurrenceId,c]) => ({ occurrenceId, choice: c.choice }))); },
    async publish() { if (this.canPublish()) await mutate('publish', '/commit', { previewId: state.preview.previewId, candidateHash: state.preview.candidateHash }); },
    async activate() { if (state.preview?.action === 'activate' && !state.stale) await mutate('activate','/commit',{ previewId: state.preview.previewId, candidateHash: state.preview.candidateHash }); },
    async status() {
      if (!state.pending || state.busy) return;
      const p = state.pending; emit({ busy: 'status', error: '' });
      try { const s = await call('/requests/' + p.body.requestId + '?academicYearId=' + scope.academicYearId); if (s.state === 'committed') await finish(s.result, p); else emit({ message: 'Publishing status isn’t confirmed yet. Check again before trying to publish.' }); }
      catch { emit({ error: 'Status is unavailable. Your original request, draft and choices are still here.' }); }
      finally { emit({ busy: '' }); }
      if (!state.pending) await load(true);
    },
    async recoverDraftSave() {
      if (state.busy || state.storageError || state.pending?.action !== 'draft_save') return;
      const pending = clone(state.pending);
      if(!Number.isSafeInteger(pending.body.expectedRevision)||pending.body.expectedRevision<0||pending.body.academicYearId!==scope.academicYearId||pending.body.timelineId!==state.timelineId||pending.body.draftId!==state.draftId){emit({error:'The original save scope or revision cannot be verified. Your request and edits are kept.'});return;}
      const localDocument = clone(state.document);const savedDocument = clone(state.savedDocument);
      emit({busy:'status',error:''});
      try {
        const path='/requests/'+pending.body.requestId+'?academicYearId='+scope.academicYearId;
        const first=await call(path);
        if(first.state==='committed'){await finish(first.result,pending);emit({busy:''});await load(true);return;}
        if(first.state!=='not_confirmed'||first.requestId!==pending.body.requestId)throw Error('The original request is still unconfirmed. Check save status again; do not submit another save.');
        const workspace=await call('/workspace?academicYearId='+scope.academicYearId);
        if(workspace.academicYearId!==scope.academicYearId||workspace.organisationId!==scope.organisationId)throw Error('The account or academic year changed.');
        const timeline=workspace.timelines.find(t=>t.id===state.timelineId);const latest=timeline?.drafts.find(d=>d.draftId===pending.body.draftId);
        if(!latest||!Number.isSafeInteger(latest.revision)||latest.revision<=pending.body.expectedRevision)throw Error('The original save is still unconfirmed. Check save status again; your edits are kept.');
        // A newer committed revision makes this expected-revision write unable
        // to commit later. Recheck its receipt AFTER that observation: never
        // treat a lone not-confirmed status as permission to replay a write.
        const second=await call(path);
        if(second.state==='committed'){await finish(second.result,pending);emit({busy:''});await load(true);return;}
        if(second.state!=='not_confirmed'||second.requestId!==pending.body.requestId)throw Error('The original save cannot yet be resolved. Your edits are kept.');
        const document=recoverHolidayDraft(savedDocument,pending.body.document,localDocument,latest.document);
        const archive={request:pending,document:localDocument,savedDocument,choices:clone(state.choices),observedRevision:latest.revision,reason:'not-confirmed-after-newer-committed-revision'};
        emit({pending:null,revision:latest.revision,savedDocument:clone(latest.document),document,workspace,preview:null,choices:{},recoveredDraftRequests:[...(state.recoveredDraftRequests||[]),archive],message:'The older save did not commit. Your holiday edits are kept alongside the latest saved draft. Use Save academic year to save them.'});
      } catch(e){emit({error:e.message||'Recovery is unavailable. Your original request and edits are kept.'});}
      finally{emit({busy:''});}
    },
    select(draftId, savedOnly = false) {
      if (!active()) return;
      const next = state.workspace.timelines.flatMap(t => t.drafts.map(d => ({ ...d, timelineId: t.id }))).find(d => d.draftId === draftId);
      if (!next) return;
      const copy=stash();const vault={...state.vault,...(copy?{[copy.draftId]:copy}:{})};const local=!savedOnly?vault[draftId]:null;
      emit({ backup:copy||state.backup,vault,timelineId:next.timelineId,draftId:next.draftId,revision:next.revision,document:clone(next.document),savedDocument:clone(next.document),choices:{},...(local||{}),preview:null,stale:false,message:local?'Restored local work. Review the saved revision before saving.':'' });
    },
    restore(draftId = state.backup?.draftId) { const old=state.vault[draftId]||state.backup; if(active() && old) {const copy=stash();emit({...old,backup:copy,vault:{...state.vault,...(copy?{[copy.draftId]:copy}:{})},preview:null,stale:true});} },
    resume() { disposed=false;generation++;state={...state,busy:'',loaded:false}; },
    dispose() { disposed = true; generation++; },
  };
}

export function clearPlannerDraftsForOrganisation(organisationId, storage) {
  if (!organisationId || !storage) return;
  for (let i=storage.length-1;i>=0;i--) { const key=storage.key(i);if(key?.startsWith('plannix-planner-draft-v1:') && key.split(':')[2]===organisationId)storage.removeItem(key); }
}

// Explicit recovery only: preserve newer placements/layout and merge holiday
// edits by stable ID. Conflicting edits never pick a winner silently.
export function recoverHolidayDraft(base,pending,local,latest) {
 const canonical=value=>value&&typeof value==='object'?(Array.isArray(value)?value.map(canonical):Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])]))):value;
 const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
 if(!base||!pending||!local||!latest)throw Error('Saved draft comparison is unavailable. Your edits are kept.');
 for(const key of new Set([...Object.keys(base),...Object.keys(local)])){
  if(key!=='closures'&&!same(local[key],base[key])&&!same(local[key],latest[key]))throw Error('Other timetable edits need review before recovery. Your original request and edits are kept.');
 }
 const maps=[base,pending,local,latest].map(d=>new Map(d.closures.map(c=>[c.id,c])));
 const [old,sent,desired,current]=maps;const merged=new Map(current);
 for(const id of new Set([...old.keys(),...sent.keys(),...desired.keys()])){
  const want=desired.get(id);if(same(want,old.get(id))&&same(want,sent.get(id)))continue;
  let currentId=id;
  // A later save can re-create an otherwise identical holiday with a new ID.
  // Match only one exact non-ID payload; ambiguity stays blocked for review.
  const withoutId=value=>{if(!value)return value;const {id,...fields}=value;return fields;};
  if(!want&&!current.has(id)){
   const previous=sent.get(id)||old.get(id);const matches=[...current].filter(([,value])=>same(withoutId(value),withoutId(previous)));
   if(matches.length>1)throw Error('More than one saved holiday matches this removal. Your original request and edits are kept for review.');
   if(matches.length===1){currentId=matches[0][0];merged.delete(currentId);continue;}
  }
  const saved=current.get(currentId);
  if(!same(saved,old.get(id))&&!same(saved,sent.get(id))&&!same(saved,want))throw Error('This holiday was also changed in the saved draft. Your original request and edits are kept for review.');
  if(want)merged.set(id,clone(want));else merged.delete(currentId);
 }
 return {...clone(latest),closures:[...merged.values()]};
}
