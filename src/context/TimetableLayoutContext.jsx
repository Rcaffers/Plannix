import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { safeRequestReference } from '../utils/requestReference';
import { buildDayColumnLabels, buildRowSegments, normalizeLayout } from '../utils/timetableLayout';
import { createDefaultLayoutDraft, editableLayout, layoutDraftEqual, safeLayoutError } from '../utils/timetableLayoutPersistence';
import { fetchTimetableLayout, saveTimetableLayout,fetchTeachingDay,saveTeachingDay } from '../utils/api';
import { useAcademicYear } from './AcademicYearContext';
import { beginSetupGuidanceSave, finishSetupGuidanceSave } from '../utils/setupGuidance';

const TimetableLayoutContext = createContext(null);

export function TimetableLayoutProvider({ children, user }) {
  const organisationId = user?.organisationId || null;
  const { selectedAcademicYearId, registerAcademicYearChangeGuard,teachingDay,refreshTeachingDay } = useAcademicYear();
  const [authoritativeLayout, setAuthoritativeLayout] = useState(null);
  const [draft, setDraftState] = useState(createDefaultLayoutDraft);
  const [isPersisted, setIsPersisted] = useState(false);
  const [loadedAcademicYearId, setLoadedAcademicYearId] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [requestReference, setRequestReference] = useState('');
  const scopeKey=`${user?.id||''}:${organisationId||''}:${selectedAcademicYearId||'teaching-day'}`;
  const currentScope=useRef(scopeKey);currentScope.current=scopeKey;
  const [viewScope,setViewScope]=useState(scopeKey);
  const [uncertain,setUncertain]=useState(false);
  const draftVersion=useRef(0);
  const generation = useRef(0);
  const saving = useRef(false);
  const saveFlight=useRef(null);
  const dirty = isPersisted ? !layoutDraftEqual(draft, authoritativeLayout) : !layoutDraftEqual(draft, createDefaultLayoutDraft());

  const confirmDiscard = useCallback((message) => !dirty || window.confirm(message), [dirty]);
  useEffect(() => registerAcademicYearChangeGuard(() => confirmDiscard('Discard unsaved timetable layout changes and switch academic years?')), [confirmDiscard, registerAcademicYearChangeGuard]);
  useEffect(() => {
    window.__plannixConfirmLayoutDiscard = () => confirmDiscard('Discard unsaved timetable layout changes and continue?');
    return () => { delete window.__plannixConfirmLayoutDiscard; };
  }, [confirmDiscard]);
  useEffect(() => {
    const warn = (event) => { if (dirty) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const clearUserLayout = useCallback(() => {
    generation.current += 1; saving.current = false;saveFlight.current=null;setViewScope(currentScope.current);setUncertain(false);
    setAuthoritativeLayout(null); setDraftState(createDefaultLayoutDraft()); setIsPersisted(false);
    setLoadedAcademicYearId(null);
    setIsLoading(false); setIsSaving(false); setError(''); setRequestReference(''); setSuccess('');
  }, []);

  const load = useCallback(async ({ confirmDirty = false } = {}) => {
    if (!user?.id || !organisationId) return false;
    if (confirmDirty && !confirmDiscard('Discard unsaved timetable layout changes and reload?')) return false;
    const expectedGeneration = ++generation.current;
    setIsLoading(true); setError(''); setRequestReference(''); setSuccess('');
    try {
      const result = selectedAcademicYearId?await fetchTimetableLayout(organisationId, selectedAcademicYearId):await fetchTeachingDay(organisationId);
      if (expectedGeneration !== generation.current || currentScope.current !== scopeKey) return false;
      if (result.layout === null) {
        setAuthoritativeLayout(null); setDraftState(createDefaultLayoutDraft()); setIsPersisted(false);
      } else {
        setAuthoritativeLayout(result.layout); setDraftState(editableLayout(result.layout)); setIsPersisted(true);
      }
      setLoadedAcademicYearId(selectedAcademicYearId);setViewScope(scopeKey);setUncertain(false);
      setRequestReference('');
      return true;
    } catch (loadError) {
      if (expectedGeneration === generation.current) {
        setError(safeLayoutError(loadError, 'Could not load timetable layout.'));
        setRequestReference(safeRequestReference(loadError));
      }
      return false;
    } finally { if (expectedGeneration === generation.current) setIsLoading(false); }
  }, [confirmDiscard, organisationId, selectedAcademicYearId, user?.id,scopeKey]);

  useEffect(() => {
    clearUserLayout();
    if (!user?.id || !organisationId) return undefined;
    load();
    return () => { generation.current += 1; };
  }, [user?.id, organisationId, selectedAcademicYearId, clearUserLayout]);

  const setDraft = useCallback((next) => {
    draftVersion.current++;setSuccess(''); setError(''); setRequestReference('');
    setDraftState((current) => editableLayout(typeof next === 'function' ? next(current) : { ...current, ...next }));
  }, []);
  const resetLayout = useCallback(() => setDraft(createDefaultLayoutDraft()), [setDraft]);

  const save = useCallback(async () => {
    if (saving.current || isLoading || uncertain || viewScope!==scopeKey || !user?.id || !organisationId || (!selectedAcademicYearId&&teachingDay?.applicable!==true)
      || loadedAcademicYearId !== selectedAcademicYearId) return null;
    if (!draft.name.trim()) {
      setError('Enter a timetable name before saving.'); setRequestReference(''); setSuccess('');
      return null;
    }
    const flight={};saveFlight.current=flight;saving.current = true; setIsSaving(true); setError(''); setRequestReference(''); setSuccess('');
    const expectedGeneration = generation.current,version=draftVersion.current;
    const guidanceSave = beginSetupGuidanceSave(user.id, 'layout');
    try {
      const result = selectedAcademicYearId?await saveTimetableLayout(organisationId, selectedAcademicYearId,
        authoritativeLayout?.timetableId || null, authoritativeLayout?.revision || 0, draft):await saveTeachingDay(organisationId,authoritativeLayout?.revision||0,draft);
      if (expectedGeneration !== generation.current || currentScope.current !== scopeKey) return null;
      setAuthoritativeLayout(result.layout); if(version===draftVersion.current)setDraftState(editableLayout(result.layout)); setIsPersisted(true);
      setLoadedAcademicYearId(selectedAcademicYearId);setViewScope(scopeKey);setUncertain(false);
      setRequestReference(''); setSuccess('Timetable layout saved.');
      finishSetupGuidanceSave(guidanceSave);void refreshTeachingDay?.();
      return result.layout;
    } catch (saveError) {
      if (expectedGeneration === generation.current && currentScope.current === scopeKey) {
        if(!selectedAcademicYearId&&!([400,403,409,422].includes(saveError?.status)))setUncertain(true);
        setError(safeLayoutError(saveError)); setRequestReference(safeRequestReference(saveError));
      }
      return null;
    } finally { if(saveFlight.current===flight){saveFlight.current=null;saving.current=false;if(expectedGeneration===generation.current&&currentScope.current===scopeKey)setIsSaving(false);} }
  }, [authoritativeLayout, draft, isLoading, loadedAcademicYearId, organisationId, selectedAcademicYearId, user?.id,scopeKey,viewScope,uncertain,teachingDay?.applicable,refreshTeachingDay]);

  const layout = normalizeLayout(authoritativeLayout || createDefaultLayoutDraft());
  const value = useMemo(() => ({
    teachingDayReadOnly:!selectedAcademicYearId&&authoritativeLayout?.editable===false,
    teachingDayMode:!selectedAcademicYearId&&teachingDay?.applicable===true,uncertain,
    layout, authoritativeLayout, draft, setDraft, setLayout: setDraft, resetLayout, clearUserLayout,
    save, reload: () => load({ confirmDirty: true }), dirty, isPersisted, loadedAcademicYearId, isLoading, isSaving,
    error, success, requestReference, timetableId: authoritativeLayout?.timetableId || null,
    revision: authoritativeLayout?.revision ?? 0, weeks: authoritativeLayout?.weeks || [],
    periods: authoritativeLayout?.periods || [], dayLabels: buildDayColumnLabels(layout), rowSegments: buildRowSegments(layout),
  }), [teachingDay?.applicable,selectedAcademicYearId,uncertain,layout, authoritativeLayout, draft, setDraft, resetLayout, clearUserLayout, save, load,
    dirty, isPersisted, loadedAcademicYearId, isLoading, isSaving, error, success, requestReference]);
  const visible=viewScope===scopeKey?value:{...value,layout:createDefaultLayoutDraft(),draft:createDefaultLayoutDraft(),authoritativeLayout:null,isPersisted:false,loadedAcademicYearId:null,isLoading:!!user?.id&&!!organisationId,error:'',success:''};
  return <TimetableLayoutContext.Provider value={visible}>{children}</TimetableLayoutContext.Provider>;
}

export function useTimetableLayout() {
  const ctx = useContext(TimetableLayoutContext);
  if (!ctx) throw new Error('useTimetableLayout must be used within TimetableLayoutProvider');
  return ctx;
}

// Scoped draft adapters reuse the current screens without changing global live readers.
export function TimetableLayoutContextValue({ value, children }) { return <TimetableLayoutContext.Provider value={value}>{children}</TimetableLayoutContext.Provider>; }
