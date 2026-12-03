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
    try { storage?.setItem(key, JSON.stringify(Object.fromEntries(['timelineId','draftId','revision','document','savedDocument','choices','pending','backup','vault','goLiveDate'].map(k => [k, state[k]])))); state.storageError=false; } catch { state.storageError = true; }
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
