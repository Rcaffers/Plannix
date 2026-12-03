import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { safeRequestReference } from '../utils/requestReference';
import { DEFAULT_ACADEMIC_YEAR, normalizeAcademicYear, selectCurrentAcademicYear } from '../utils/academicYear';
import { fetchAcademicYears, fetchAcademicYearPlan, saveAcademicYearPlan } from '../utils/api';
import { beginSetupGuidanceSave, finishSetupGuidanceSave } from '../utils/setupGuidance';

const AcademicYearContext = createContext(null);
const emptyPlan = () => normalizeAcademicYear(DEFAULT_ACADEMIC_YEAR);

export function AcademicYearProvider({ children, user }) {
  const organisationId = user?.organisationId || null;
  const [academicYears, setAcademicYears] = useState([]);
  const [selectedAcademicYearId, setSelectedAcademicYearId] = useState(null);
  const [academicYear, setAcademicYear] = useState(emptyPlan);
  const [isLoading, setIsLoading] = useState(Boolean(user?.id && organisationId));
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [requestReference, setRequestReference] = useState('');
  const generation = useRef(0);
  const saving = useRef(false);
  const changeGuards = useRef(new Set());

  const registerAcademicYearChangeGuard = useCallback((guard) => {
    changeGuards.current.add(guard);
    return () => changeGuards.current.delete(guard);
  }, []);

  const approveAcademicYearChange = useCallback(() =>
    [...changeGuards.current].every((guard) => guard()), []);

  const clearUserAcademicYear = useCallback(() => {
    generation.current += 1;
    setAcademicYears([]);
    setSelectedAcademicYearId(null);
    setAcademicYear(emptyPlan());
    setIsLoading(false);
    setIsSaving(false);
    saving.current = false;
    setError('');
    setRequestReference('');
  }, []);

  const loadYear = useCallback(async (yearId, expectedGeneration = generation.current) => {
    if (!organisationId || !yearId) return null;
    setIsLoading(true);
    setError('');
    setRequestReference('');
    try {
      const result = await fetchAcademicYearPlan(organisationId, yearId);
      if (expectedGeneration !== generation.current) return null;
      const plan = normalizeAcademicYear(result.plan);
      setAcademicYear(plan);
      setAcademicYears(years=>years.map(y=>y.id===plan.id?{id:plan.id,label:plan.label,startDate:plan.startDate,endDate:plan.endDate}:y));
      setSelectedAcademicYearId(plan.id);
      setRequestReference('');
      return plan;
    } catch (loadError) {
      if (expectedGeneration === generation.current) {
        setError(loadError.message || 'Could not load the academic year.');
        setRequestReference(safeRequestReference(loadError));
      }
      return null;
    } finally {
      if (expectedGeneration === generation.current) setIsLoading(false);
    }
  }, [organisationId]);

  useEffect(() => {
    clearUserAcademicYear();
    if (!user?.id || !organisationId) return undefined;
    const expectedGeneration = generation.current;
    setIsLoading(true);
    fetchAcademicYears(organisationId).then(async (result) => {
      if (expectedGeneration !== generation.current) return;
      setAcademicYears(result.academicYears);
      setRequestReference('');
      const currentId = selectCurrentAcademicYear(result.academicYears);
      if (currentId) await loadYear(currentId, expectedGeneration);
    }).catch((loadError) => {
      if (expectedGeneration === generation.current) {
        setError(loadError.message || 'Could not load academic years.');
        setRequestReference(safeRequestReference(loadError));
      }
    }).finally(() => {
      if (expectedGeneration === generation.current) setIsLoading(false);
    });
    return () => { generation.current += 1; };
  }, [user?.id, organisationId, clearUserAcademicYear, loadYear]);

  const selectAcademicYear = useCallback(async (yearId) => {
    if (!approveAcademicYearChange()) return null;
    const previousId = selectedAcademicYearId;
    generation.current += 1;
    const expectedGeneration = generation.current;
    setSelectedAcademicYearId(yearId || null);
    if (!yearId) { setAcademicYear(emptyPlan()); return null; }
    const loaded = await loadYear(yearId, expectedGeneration);
    if (!loaded && expectedGeneration === generation.current) setSelectedAcademicYearId(previousId);
    return loaded;
  }, [approveAcademicYearChange, loadYear, selectedAcademicYearId]);

  const createAcademicYear = useCallback(() => {
    if (!approveAcademicYearChange()) return false;
    generation.current += 1;
    setSelectedAcademicYearId(null);
    setAcademicYear(emptyPlan());
    setError('');
    setRequestReference('');
    return true;
  }, [approveAcademicYearChange]);

  const saveAcademicYear = useCallback(async (plan) => {
    if (saving.current || !organisationId) return null;
    saving.current = true;
    const expectedGeneration = generation.current;
    const guidanceSave = beginSetupGuidanceSave(user?.id, 'year');
    setIsSaving(true);
    setError('');
    setRequestReference('');
    try {
      const result = await saveAcademicYearPlan(organisationId, normalizeAcademicYear(plan));
      if (expectedGeneration !== generation.current) return null;
      const savedPlan = normalizeAcademicYear({ ...plan, id: result.academicYearId });
      setAcademicYear(savedPlan);
      setSelectedAcademicYearId(result.academicYearId);
      setAcademicYears((years) => {
        const summary = { id: savedPlan.id, label: savedPlan.label, startDate: savedPlan.startDate, endDate: savedPlan.endDate };
        return [...years.filter((year) => year.id !== savedPlan.id), summary]
          .sort((a, b) => b.startDate.localeCompare(a.startDate) || a.id.localeCompare(b.id));
      });
      setRequestReference('');
      finishSetupGuidanceSave(guidanceSave);
      await loadYear(result.academicYearId, expectedGeneration);
      return savedPlan;
    } catch (saveError) {
      if (expectedGeneration === generation.current) {
        setError(saveError.message || 'Could not save the academic year.');
        setRequestReference(safeRequestReference(saveError));
      }
      return null;
    } finally {
      saving.current = false;
      if (expectedGeneration === generation.current) setIsSaving(false);
    }
  }, [organisationId, loadYear, user?.id]);

  const reloadAcademicYear = useCallback(()=>loadYear(selectedAcademicYearId),[loadYear,selectedAcademicYearId]);

  const value = useMemo(() => ({
    reloadAcademicYear, organisationId, academicYears, selectedAcademicYearId, academicYear, isLoading, isSaving, error, requestReference,
    selectAcademicYear, createAcademicYear, saveAcademicYear, clearUserAcademicYear,
    registerAcademicYearChangeGuard,
  }), [reloadAcademicYear, organisationId, academicYears, selectedAcademicYearId, academicYear, isLoading, isSaving, error, requestReference,
    selectAcademicYear, createAcademicYear, saveAcademicYear, clearUserAcademicYear,
    registerAcademicYearChangeGuard]);
  return <AcademicYearContext.Provider value={value}>{children}</AcademicYearContext.Provider>;
}

export function useAcademicYear() {
  const ctx = useContext(AcademicYearContext);
  if (!ctx) throw new Error('useAcademicYear must be used within AcademicYearProvider');
  return ctx;
}

// Scoped draft adapters reuse the current screens without changing global live readers.
export function AcademicYearContextValue({ value, children }) { return <AcademicYearContext.Provider value={value}>{children}</AcademicYearContext.Provider>; }
