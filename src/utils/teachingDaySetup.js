import {emptyPlannerDraft} from './plannerWorkspace.js';
import {layoutDocument} from './personalDraftAdapters.js';

// Preparation must wait for this year's authoritative read. In particular, a
// slow/failed read must never turn a persisted teaching day back into defaults.
export function teachingDaySeed(saved, academicYearId) {
  if (!academicYearId || saved.isLoading || saved.error || saved.loadedAcademicYearId !== academicYearId) {
    throw new Error('Load the saved timetable layout before preparing a draft.');
  }
  if (!saved.isPersisted) return undefined;
  const layout = saved.authoritativeLayout;
  if (!layout || !Array.isArray(layout.periods) || !layout.periods.length) {
    throw new Error('The saved timetable layout is incomplete. Reload before preparing a draft.');
  }
  const seed = layoutDocument(emptyPlannerDraft(), layout);
  // Inactive legacy placeholders have no schedule occupancy; their form
  // preferences remain in editor.layout. Keep all concrete active periods.
  // The existing layoutMatchesDraft guard blocks
  // irregular structures instead of silently regenerating uniform periods.
  return {...seed, periods: layout.periods.filter(p => p.enabled !== false).map(p => ({
    id:p.id, type:p.type, number:p.number, label:p.label, order:p.order,
    startTime:p.startTime, endTime:p.endTime, enabled:p.enabled, visible:p.visible,
  }))};
}
