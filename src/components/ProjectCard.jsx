import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import LoadingSpinner from './LoadingSpinner';
import { useAcademicYear } from '../context/AcademicYearContext';
import { useClasses } from '../context/ClassContext';
import { useTimetableLayout } from '../context/TimetableLayoutContext';
import { useTimetableSessions } from '../context/TimetableSessionContext';
import { lessonAriaLabel } from '../utils/lessonModal';
import { findSessionAt } from '../utils/timetable';
import {
  pullLessonDetailsBackwardAlongSameClassAhead,
  pullLessonDetailsBackwardAcrossWeeks,
  pushLessonDetailsForwardAlongSameClassAhead,
  pushLessonDetailsForwardAcrossWeeks,
} from '../utils/timetablePushClassForward';
import { countFullHolidayWeeksBeforeMonday, getAcademicTimetableMondayBounds, holidayLabelForLocalDate } from '../utils/academicYear';
import { TIMETABLE_CYCLE } from '../utils/timetableLayout';
import { loadTimetableEditModeFromStorage, saveTimetableEditModeToStorage } from '../utils/timetableEditModeStorage';
import { displayToSession, sameSessions, sessionToDisplay } from '../utils/timetableSessionState';
import {
  computeAvailableClassOptions,
  getPlannedClassEntries,
  mapsFromPlannedClasses,
  resolveSessionClassDisplay,
} from '../utils/timetablePlannedClasses';
import TimetableWeekPicker from './TimetableWeekPicker.jsx';
import { pickerDate } from '../utils/timetableWeekPicker.js';
import ClassPlacementPalette from './ClassPlacementPalette';
import PlacedLessonCard from './PlacedLessonCard';
import TimetableEvents from './TimetableEvents';
import { localCalendarDayDifference } from '../utils/timetableEvents';
import { classPlacementUnavailableReason } from '../utils/timetableClassPlacement';
import { timetableRoomText } from '../utils/timetableRoomDisplay';
import { newPlacementRoom } from '../utils/timetableRooms';
import { useRooms } from '../hooks/useRooms';
import { useClassPlacement } from '../hooks/useClassPlacement';
import { useWeekendEventsPreference } from '../hooks/useWeekendEventsPreference.js';
import { serverManagedAuth, captureServerOperationContext,
  assertServerOperationContext } from '../utils/serverAuthTransport.js';
import { prepareTimetableSnapshots } from '../utils/timetableOperationContext.js';
import { beginSetupGuidanceSave, finishSetupGuidanceSave } from '../utils/setupGuidance.js';
import { observeTimetableOperation } from '../utils/timetableTestObserver.js';
import './ProjectCard.css';

/** Single-day navigation is reserved for phone widths, regardless of pointer type. */
const COMPACT_TIMETABLE_QUERY = '(max-width: 767px)';

function startOfWeek(date) {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  const day = result.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  result.setDate(result.getDate() + diff);
  return result;
}

function formatDateKeyPart(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function clampWeekStartForDateMode(weekMonday, bounds) {
  const w = startOfWeek(new Date(weekMonday));
  if (!bounds?.minMonday && !bounds?.maxMonday) {
    return w;
  }
  if (bounds.minMonday) {
    const minT = startOfWeek(new Date(bounds.minMonday)).getTime();
    if (w.getTime() < minT) {
      return new Date(minT);
    }
  }
  if (bounds.maxMonday) {
    const maxT = startOfWeek(new Date(bounds.maxMonday)).getTime();
    if (w.getTime() > maxT) {
      return new Date(maxT);
    }
  }
  return w;
}

function formatWeekCommencing(date) {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

function formatVisibleCalendarDay(date) {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

function getIsoWeekNumber(date) {
  const utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  return Math.ceil(((utc - yearStart) / 86400000 + 1) / 7);
}

/** Calendar “today” as a column index (0 = Monday of `weekStartDate`) or -1 if today is outside that teaching week. */
function getTodayColumnIndexForWeek({ weekStartDate, dayCount, weekMode }) {
  if (weekMode !== 'date') {
    return -1;
  }
  const now = new Date();
  now.setHours(12, 0, 0, 0);
  const monday = new Date(weekStartDate);
  monday.setHours(12, 0, 0, 0);
  const diffDays = localCalendarDayDifference(now, monday);
  if (diffDays < 0 || diffDays >= dayCount) {
    return -1;
  }
  return diffDays;
}

/**
 * First visible day on phone when “today” does not map to a column (e.g. weekend with Mon–Fri grid).
 * If today is still the same calendar week as `weekStartDate` but after the last teaching day, use that last day (e.g. Friday).
 * Otherwise fall back to Monday (0) for other weeks.
 */
function getCompactBootstrapDayIndex({ weekStartDate, dayCount, weekMode }) {
  const inWeek = getTodayColumnIndexForWeek({ weekStartDate, dayCount, weekMode });
  if (inWeek >= 0) {
    return inWeek;
  }
  if (weekMode !== 'date' || dayCount < 1) {
    return 0;
  }
  const now = new Date();
  now.setHours(12, 0, 0, 0);
  const monday = new Date(weekStartDate);
  monday.setHours(12, 0, 0, 0);
  const diffDays = localCalendarDayDifference(now, monday);

  const displayedMonday = startOfWeek(weekStartDate);
  displayedMonday.setHours(12, 0, 0, 0);
  const thisMonday = startOfWeek(now);
  thisMonday.setHours(12, 0, 0, 0);
  const sameCalendarWeek = displayedMonday.getTime() === thisMonday.getTime();

  if (sameCalendarWeek && diffDays >= dayCount) {
    return Math.max(0, dayCount - 1);
  }
  return 0;
}

function DatedLessonHeading({className,roomName}) {
  return <span className="dated-lesson-heading"><span className="dated-heading-content"><span className="session-class" title={className}>{className}</span><span className="dated-room-label" title={roomName||undefined}>{roomName||''}</span></span></span>;
}

export default function ProjectCard({
  project,
  enableEditing = true,
  enableClassPlacement = false,
  enableRoomSelection = false,
  showAssignedRooms = false,
  weekMode = 'date',
  enableFixedPhoneSingleDay = false,
  fixedWeekKey = 'cycle-1',
  fixedWeekLabel = '',
  weekendEventsUserId = null,
  previewDays = null,
  readOnlyPreview = false,
  datedLessonView = null,
  onDisplayedWeekChange = null,
  weekLoading = false,
}) {
  const { layout, dayLabels, rowSegments, isLoading: layoutLoading, isSaving: layoutSaving, error: layoutError } = useTimetableLayout();
  const { academicYear, selectedAcademicYearId, isLoading: academicYearLoading } = useAcademicYear();
  const {
    roomScope,
    authoritativeEntries: classEntries,
    isLoading: classesLoading,
    error: classesError,
  } = useClasses();
  const sessionState = useTimetableSessions();
  const roomControls = enableRoomSelection && enableEditing && enableClassPlacement && weekMode === 'fixed';
  const roomDisplay = showAssignedRooms && weekMode === 'date';
  const roomConsumer = roomControls || roomDisplay;
  const timetableMondayBounds = useMemo(
    () => getAcademicTimetableMondayBounds(academicYear),
    [academicYear],
  );
  const isTwoWeekCycle = layout.cycle === TIMETABLE_CYCLE.TWO_WEEK;
  const displayDayLabels = useMemo(() => {
    if (previewDays) return previewDays.map(d=>new Date(d.date+'T12:00:00Z').toLocaleDateString('en-GB',{timeZone:'Europe/London',weekday:'short',day:'numeric',month:'short'}));
    if (!isTwoWeekCycle) return dayLabels;
    return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  }, [dayLabels, isTwoWeekCycle, previewDays]);
  const dayCount = displayDayLabels.length;
  const [navigationWeekStart, setWeekStartDate] = useState(() => startOfWeek((datedLessonView?.requestedWeek||datedLessonView?.initialWeek) ? pickerDate(datedLessonView.requestedWeek||datedLessonView.initialWeek) : new Date()));
  // Navigation requests can run ahead; the visible week only advances with the
  // confirmed lesson document. Keep dates, frozen labels and rows together.
  const committedWeekStart = useMemo(() => datedLessonView?.initialWeek
    ? startOfWeek(pickerDate(datedLessonView.initialWeek)) : null, [datedLessonView?.initialWeek]);
  const weekStartDate = committedWeekStart || navigationWeekStart;
  const timetableBusy = Boolean(weekLoading || datedLessonView?.loading || classesLoading || layoutLoading || sessionState.isLoading);
  const catalogueScope = roomDisplay && roomScope ? {...roomScope,key:`${roomScope.key}:${formatDateKeyPart(weekStartDate)}`} : roomScope;
  const liveRooms = useRooms(catalogueScope, !sessionState.draftRooms && roomConsumer && !!roomScope?.userId && (roomControls || !!sessionState.scope));
  const rooms = sessionState.draftRooms || liveRooms;
  const roomReady = !roomControls || (sessionState.roomAssignmentsReady && rooms.loaded && !rooms.loading && !rooms.error);
  useEffect(() => { if (roomConsumer) return sessionState.requireRoomAssignments?.(); }, [roomConsumer, sessionState.requireRoomAssignments]);

  const [weekPickerScope, setWeekPickerScope] = useState(null);
  const weekPickerKey = `${sessionState.userId || ''}:${selectedAcademicYearId || ''}:${academicYear?.startDate || ''}:${academicYear?.endDate || ''}`;
  const canChooseWeek = Boolean(!academicYearLoading && selectedAcademicYearId && academicYear?.id === selectedAcademicYearId
    && pickerDate(academicYear?.startDate) && pickerDate(academicYear?.endDate)
    && academicYear.startDate <= academicYear.endDate);
  const timetableOptionsRef = useRef(null);
  useEffect(() => {
    setWeekPickerScope(null);
    if (timetableOptionsRef.current) timetableOptionsRef.current.open = false;
  }, [weekPickerKey]);

  useEffect(() => {
    if (weekMode !== 'date') {
      return;
    }
    setWeekStartDate((cur) => clampWeekStartForDateMode(cur, timetableMondayBounds));
  }, [weekMode, timetableMondayBounds]);
  useEffect(() => { (datedLessonView?.onWeekChange || onDisplayedWeekChange)?.(formatDateKeyPart(navigationWeekStart)); }, [navigationWeekStart, datedLessonView?.onWeekChange, onDisplayedWeekChange]);
  const isoWeekNumber = useMemo(() => getIsoWeekNumber(weekStartDate), [weekStartDate]);
  const repeatingWeekKey = useMemo(() => {
    if (layout.cycle !== TIMETABLE_CYCLE.TWO_WEEK) return 'cycle-1';
    const fullHolidayWeeksBefore =
      weekMode === 'date' ? countFullHolidayWeeksBeforeMonday(academicYear, weekStartDate) : 0;
    const adjustedIso = isoWeekNumber + fullHolidayWeeksBefore;
    return adjustedIso % 2 === 0 ? 'cycle-2' : 'cycle-1';
  }, [layout.cycle, isoWeekNumber, weekMode, academicYear, weekStartDate]);
  const weekCommencingLabel = useMemo(() => {
    if (weekMode !== 'date') return fixedWeekLabel;
    if (datedLessonView) return formatWeekCommencing(weekStartDate);
    if (layout.cycle === TIMETABLE_CYCLE.TWO_WEEK) {
      const weekName = repeatingWeekKey === 'cycle-2' ? 'Week B' : 'Week A';
      return `${formatWeekCommencing(weekStartDate)} (${weekName})`;
    }
    return formatWeekCommencing(weekStartDate);
  }, [fixedWeekLabel, layout.cycle, repeatingWeekKey, weekMode, weekStartDate, datedLessonView?.weekLabel]);

  const todayColumnIndex = useMemo(
    () => getTodayColumnIndexForWeek({ weekStartDate, dayCount, weekMode }),
    [weekMode, weekStartDate, dayCount],
  );

  const columnHolidayLabels = useMemo(() => {
    if (previewDays) return previewDays.map(d=>d.closed ? d.closureLabel || 'Before timetable start' : null);
    if (weekMode !== 'date') {
      return Array.from({ length: dayCount }, () => null);
    }
    return Array.from({ length: dayCount }, (_, dayIndex) => {
      const d = new Date(weekStartDate);
      d.setHours(12, 0, 0, 0);
      d.setDate(d.getDate() + dayIndex);
      return holidayLabelForLocalDate(academicYear, d);
    });
  }, [weekMode, weekStartDate, academicYear, dayCount, previewDays]);

  const [isCompactTimetable, setIsCompactTimetable] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(COMPACT_TIMETABLE_QUERY).matches,
  );

  useEffect(() => {
    const mq = window.matchMedia(COMPACT_TIMETABLE_QUERY);
    const onChange = () => setIsCompactTimetable(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => { setWeekPickerScope(null); }, [isCompactTimetable, weekMode]);

  const isSingleDayTimetable = isCompactTimetable && (weekMode === 'date' || enableFixedPhoneSingleDay);
  const [showWeekendEvents] = useWeekendEventsPreference(weekendEventsUserId);
  const navigationDayCount = weekMode === 'date' && showWeekendEvents ? 7 : dayCount;
  const [compactDayIndex, setCompactDayIndex] = useState(0);
  const compactDayBootstrappedRef = useRef(false);
  const pendingCompactDay = useRef(null);
  const showCompactDay = (monday,index) => {
    if(datedLessonView && formatDateKeyPart(monday)!==formatDateKeyPart(weekStartDate)) {
      pendingCompactDay.current={week:formatDateKeyPart(monday),index};
    } else {pendingCompactDay.current=null;setCompactDayIndex(index);}
  };
  useLayoutEffect(()=>{
    const pending=pendingCompactDay.current;
    if(pending?.week===formatDateKeyPart(weekStartDate)) {
      pendingCompactDay.current=null;setCompactDayIndex(pending.index);
    }
  },[weekStartDate]);
  const weekStartRef = useRef(weekStartDate);
  const dayCountRef = useRef(dayCount);
  weekStartRef.current = weekStartDate;
  dayCountRef.current = dayCount;

  useLayoutEffect(() => {
    if (!isSingleDayTimetable) {
      compactDayBootstrappedRef.current = false;
      return;
    }
    if (compactDayBootstrappedRef.current) {
      return;
    }

    const pickIndex = () =>
      getCompactBootstrapDayIndex({
        weekStartDate: weekStartRef.current,
        dayCount: dayCountRef.current,
        weekMode,
      });

    const finish = (idx) => {
      if (compactDayBootstrappedRef.current) return;
      const maxIdx = Math.max(0, navigationDayCount - 1);
      setCompactDayIndex(Math.min(maxIdx, Math.max(0, idx)));
      compactDayBootstrappedRef.current = true;
    };

    if (todayColumnIndex >= 0) {
      finish(pickIndex());
      return;
    }

    const rafId = requestAnimationFrame(() => finish(pickIndex()));
    return () => cancelAnimationFrame(rafId);
  }, [isSingleDayTimetable, todayColumnIndex, weekMode, navigationDayCount]);

  useLayoutEffect(() => {
    setCompactDayIndex((i) => (i >= navigationDayCount ? Math.max(0, navigationDayCount - 1) : i));
  }, [navigationDayCount]);

  const visibleCalendarDay = useMemo(() => {
    if (weekMode !== 'date') {
      return null;
    }
    const d = new Date(weekStartDate);
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + compactDayIndex);
    return d;
  }, [weekMode, weekStartDate, compactDayIndex]);

  const repeatingDayLabel = displayDayLabels[compactDayIndex] || '';
  const visibleDayTitle = weekMode === 'date'
    ? (visibleCalendarDay && isSingleDayTimetable ? formatVisibleCalendarDay(visibleCalendarDay) : '')
    : ({ Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday' }[repeatingDayLabel] || repeatingDayLabel);

  const scheduleDateInputValue = useMemo(() => {
    if (!visibleCalendarDay) return '';
    return formatDateKeyPart(visibleCalendarDay);
  }, [visibleCalendarDay]);

  const dayIndicesToRender = useMemo(() => {
    if (isSingleDayTimetable) {
      return compactDayIndex < dayCount ? [compactDayIndex] : [];
    }
    return displayDayLabels.map((_, i) => i);
  }, [isSingleDayTimetable, compactDayIndex, dayCount, displayDayLabels]);

  const phoneNonTeachingDay = isSingleDayTimetable && weekMode === 'date' && compactDayIndex >= dayCount;

  const gridDayCount = isSingleDayTimetable ? 1 : dayCount;

  // Use a literal repeat count for WebKit and the same sizing for heading/body.
  // The minimum protects narrow containers; fractional tracks fill wider ones.
  const fullWeekGridStyle = useMemo(() => {
    if (isSingleDayTimetable || gridDayCount < 1) return null;
    const dayPx = 118;
    const timePx = 72;
    return {
      gridTemplateColumns: `${timePx}px repeat(${gridDayCount}, minmax(${dayPx}px, 1fr))`,
      width: '100%',
      minWidth: `${timePx + gridDayCount * dayPx}px`,
      boxSizing: 'border-box',
    };
  }, [isSingleDayTimetable, gridDayCount]);

  const teachingPeriods = useMemo(() => sessionState.periods
    .filter((period) => period.type === 'teaching')
    .sort((left, right) => (left.number ?? left.order) - (right.number ?? right.order)), [sessionState.periods]);
  const lessonRows = useMemo(() => rowSegments.filter((row) => row.kind === 'lesson'), [rowSegments]);
  const periodIndexById = useMemo(() => new Map(teachingPeriods.map((period, index) =>
    [period.id, lessonRows[index]?.rowIndex])), [teachingPeriods, lessonRows]);
  const periodIdByIndex = useMemo(() => new Map(teachingPeriods.map((period, index) =>
    [lessonRows[index]?.rowIndex, period.id])), [teachingPeriods, lessonRows]);
  const classNameById = useMemo(() => new Map((classEntries || []).map((entry) => [entry.id, entry.name])), [classEntries]);
  const fixedCode = fixedWeekKey === 'cycle-2' ? 'B' : 'A';
  const activeCollection = weekMode === 'date'
    ? sessionState.dated
    : sessionState.recurring.find((week) => week.code === fixedCode) || null;
  const target = weekMode === 'date'
    ? { type: 'date', weekStartDate: formatDateKeyPart(weekStartDate) }
    : activeCollection ? { type: 'recurring', weekId: activeCollection.weekId } : null;
  const displayedDateKey = formatDateKeyPart(weekStartDate);
  const displayedContextRef = useRef(null);
  displayedContextRef.current = `${sessionState.recurringScopeKey}:${displayedDateKey}`;
  const displayAssignmentsReady = !roomDisplay || Boolean(!sessionState.isLoading && !sessionState.error
    && sessionState.loadedRecurringScopeKey === sessionState.recurringScopeKey
    && activeCollection?.weekStartDate === displayedDateKey && activeCollection?.roomAssignmentsLoaded === true);
  const roomCatalogueReady = rooms.loaded && !rooms.loading && !rooms.error;
  const roomDisplayOptions = {assignmentsReady:displayAssignmentsReady,catalogueReady:roomCatalogueReady,rooms:rooms.rooms};
  const missingRoomNames = !datedLessonView && roomDisplay && displayAssignmentsReady && activeCollection.sessions.some(session =>
    timetableRoomText(session,roomDisplayOptions) === 'Room unavailable');
  useLayoutEffect(() => {
    if (roomDisplay && activeCollection?.weekStartDate === displayedDateKey && activeCollection?.roomAssignmentsLoaded)
      void rooms.reload();
  }, [roomDisplay, displayedDateKey, activeCollection, rooms.reload]);
  useLayoutEffect(() => { if (roomDisplay) closeLessonModal(); }, [roomDisplay, sessionState.recurringScopeKey, displayedDateKey]);
  const canRestoreDisplayedWeek = weekMode === 'date' && !sessionState.isLoading && !sessionState.isSaving
    && activeCollection?.weekStartDate === target?.weekStartDate;
  const sessions = useMemo(() => (weekMode==='date'&&!datedLessonView&&activeCollection?.weekStartDate!==displayedDateKey?[]:activeCollection?.sessions || []).map((session, index) =>
    sessionToDisplay(session, periodIndexById, classNameById, `temporary-${index}`)).filter(Boolean),
  [activeCollection?.sessions, activeCollection?.weekStartDate, displayedDateKey, datedLessonView, weekMode, periodIndexById, classNameById]);

  useEffect(() => {
    if (weekMode === 'date' && sessionState.scope && sessionState.recurringReady)
      void sessionState.loadDate(formatDateKeyPart(weekStartDate));
  }, [weekMode, weekStartDate, sessionState.scope, sessionState.recurringReady]);

  function persistDisplaySessions(next) {
    if (!target || !roomReady || !displayAssignmentsReady) return false;
    try { return sessionState.edit(target, next.map((entry) => displayToSession(entry, periodIdByIndex))); }
    catch { return false; }
  }

  function reloadRoomAware() {
    if(roomConsumer && sessionState.unsaved && window.__plannixConfirmSessionDiscard?.()===false)return;
    void (roomControls ? sessionState.reloadRecurring() : roomDisplay ? (!sessionState.recurringReady || sessionState.loadedRecurringScopeKey !== sessionState.recurringScopeKey ? sessionState.reloadRecurring() : sessionState.loadDate(displayedDateKey)) : sessionState.reload()); if(roomConsumer)void rooms.reload();
  }

  function updateSessions(update) {
    const next = typeof update === 'function' ? update(sessions) : update;
    persistDisplaySessions(next);
    return next;
  }

  const [modalSlot, setModalSlot] = useState(null);
  const lessonModalRef = useRef(null);
  const [classDraft, setClassDraft] = useState('');
  const [titleDraft, setTitleDraft] = useState('');
  const roomEditKey = `${sessionState.recurringScopeKey || ''}:${activeCollection?.weekId || ''}:${activeCollection?.collectionId || ''}:${sessionState.revision}`;
  const [roomDraftKey,setRoomDraftKey] = useState(null);
  const [roomDraft,setRoomDraft] = useState('__choose-room__');
  const [notesDraft, setNotesDraft] = useState('');
  const [availableClasses, setAvailableClasses] = useState([]);
  const [classLimitError, setClassLimitError] = useState('');
  const [isEditingClasses, setIsEditingClasses] = useState(() =>
    enableEditing ? loadTimetableEditModeFromStorage() : false,
  );
  const finishPlacementRef = useRef(null);

  useEffect(() => {
    const ticket = finishPlacementRef.current;
    if (!ticket) return;
    if (ticket.userId !== sessionState.userId || sessionState.error || sessionState.conflict) {
      finishPlacementRef.current = null;
      return;
    }
    if (sessionState.isSaving || sessionState.unsaved || sessionState.isLoading) return;
    finishPlacementRef.current = null;
    if (sessionState.recurringReady && sessionState.saved && finishSetupGuidanceSave(ticket)) setIsEditingClasses(false);
  }, [sessionState.userId, sessionState.isSaving, sessionState.unsaved, sessionState.isLoading,
    sessionState.error, sessionState.conflict, sessionState.recurringReady, sessionState.saved]);

  const modalSession =
    modalSlot == null ? null : findSessionAt(sessions, modalSlot.day, modalSlot.time) ?? null;
  const modalRowSegment = modalSlot == null ? null : rowSegments[modalSlot.time] ?? null;
  const modalDayLabel = modalSlot == null ? '' : dayLabels[modalSlot.day] ?? '';

  const [lessonPushForwardError, setLessonPushForwardError] = useState('');
  const [lessonPushForwardSuccess, setLessonPushForwardSuccess] = useState('');

  useEffect(() => {
    if (!modalSlot) {
      return undefined;
    }
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement;
    const dialog = lessonModalRef.current;
    document.body.style.overflow = 'hidden';
    dialog?.querySelector('select, input')?.focus();
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault(); event.stopPropagation(); closeLessonModal();
      } else if (event.key === 'Tab') {
        const controls = [...dialog.querySelectorAll('button:not(:disabled), input, select, textarea, a[href]')];
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    dialog?.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      dialog?.removeEventListener('keydown', handleKeyDown);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [modalSlot]);

  useEffect(() => {
    setLessonPushForwardError('');
    setLessonPushForwardSuccess('');
  }, [modalSlot]);

  const plannedClasses = useMemo(
    () => getPlannedClassEntries({ entries: classEntries || [] }),
    [classEntries],
  );
  const { byId: plannedClassById } = useMemo(
    () => mapsFromPlannedClasses(plannedClasses),
    [plannedClasses],
  );

  useEffect(() => {
    if (!enableEditing) return;
    saveTimetableEditModeToStorage(isEditingClasses);
  }, [isEditingClasses, enableEditing]);

  const placementEnabled = enableClassPlacement && enableEditing && isEditingClasses && weekMode === 'fixed';
  const placementWeekId = activeCollection?.weekId;
  const placementSlots = useMemo(() => displayDayLabels.flatMap((_, day) =>
    columnHolidayLabels[day] ? [] : lessonRows.flatMap((row) => {
      const periodId = periodIdByIndex.get(row.rowIndex);
      return periodId ? [{ weekId: placementWeekId, day, periodId,
        label: `${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'][day % 5]} at ${row.timeLabel}` }] : [];
    })), [displayDayLabels, columnHolidayLabels, lessonRows, periodIdByIndex, placementWeekId]);
  const placementUnavailableReason = (roomControls && !roomReady ? 'Load and confirm room assignments before placing classes.' : '') || classPlacementUnavailableReason({ target, sessionState,
    classesLoading, classesError, layoutLoading, layoutSaving, layoutError, modalSlot, slots: placementSlots });
  const placementSafe = !placementUnavailableReason;
  const removalSafe = roomReady && !classPlacementUnavailableReason({ target, sessionState,
    classesLoading, classesError, layoutLoading, layoutSaving, layoutError, slots: placementSlots });
  const placementFrequencySessions = useMemo(() => sessionState.recurring
    .filter((week) => isTwoWeekCycle || week.code === 'A').flatMap((week) => week.sessions),
  [sessionState.recurring, isTwoWeekCycle]);
  const placement = useClassPlacement({ enabled: placementEnabled, safe: placementSafe, removalSafe,
    weekId: placementWeekId, sessions: activeCollection?.sessions || [],
    frequencySessions: placementFrequencySessions, plannedClasses, slots: placementSlots,
    save: saveRoomAwarePlacement,
  });

  function initialRoom(classId) {
    const value=newPlacementRoom(classId,classEntries,rooms.rooms);
    return value===undefined ? '__choose-room__' : value || '';
  }
  function saveRoomAwarePlacement(next) {
    if (!target || !roomReady || !displayAssignmentsReady) return false;
    if (!roomControls) return sessionState.edit(target,next);
    const current=activeCollection?.sessions || [];
    const inserted=next.find(entry=>!entry.id && !current.some(old=>old.day===entry.day && old.periodId===entry.periodId));
    if(inserted && initialRoom(inserted.classId)==='__choose-room__') {
      openLessonModal(inserted.day,periodIndexById.get(inserted.periodId));
      setClassDraft(inserted.classId);setRoomDraft('__choose-room__');
      return 'choose-room';
    }
    return sessionState.edit(target,next.map(entry=>{
      if(Object.hasOwn(entry,'roomId'))return entry;
      if(entry.id || current.some(old=>old.day===entry.day && old.periodId===entry.periodId))return entry;
      return {...entry,roomId:initialRoom(entry.classId) || null};
    }));
  }
  const previousRoomWeek = useRef(null);
  useLayoutEffect(() => {
    const previous = previousRoomWeek.current;
    previousRoomWeek.current = roomControls ? {scope:sessionState.recurringScopeKey, week:fixedWeekKey} : null;
    if (!roomControls) return;
    closeLessonModal();
    // The page has already confirmed discarding pending edits before a week switch.
    // Refresh both repeating weeks and invalidate the previous week's queue callbacks.
    if (previous && previous.scope === sessionState.recurringScopeKey && previous.week !== fixedWeekKey)
      void sessionState.reloadRecurring();
  }, [roomControls, sessionState.recurringScopeKey, fixedWeekKey, sessionState.reloadRecurring]);

  function moveModalPlacement() {
    if (!modalSlot) return;
    if (placement.beginMove({ weekId: placementWeekId, day: modalSlot.day,
      periodId: periodIdByIndex.get(modalSlot.time) })) closeLessonModal();
  }

  function removeModalPlacement() {
    if (!modalSlot) return;
    if (placement.removeSession({ weekId: placementWeekId, day: modalSlot.day,
      periodId: periodIdByIndex.get(modalSlot.time) })) closeLessonModal();
  }

  function toggleEditMode() {
    if (!enableEditing) return;
    if (!isEditingClasses) { setIsEditingClasses(true); return; }
    if (!enableClassPlacement || weekMode !== 'fixed' || !sessionState.userId) {
      setIsEditingClasses(false); return;
    }
    if (sessionState.error || sessionState.conflict || !sessionState.recurringReady) return;
    const ticket = beginSetupGuidanceSave(sessionState.userId, 'placements');
    if (sessionState.isSaving || sessionState.unsaved || sessionState.isLoading) {
      finishPlacementRef.current = ticket;
      return;
    }
    finishSetupGuidanceSave(ticket);
    setIsEditingClasses(false);
  }

  function handleClearTimetable() {
    if (!enableEditing && weekMode !== 'date') {
      return;
    }
    if (sessions.length === 0 && !(weekMode === 'date' && sessionState.dated?.overrideExists)) {
      return;
    }
    if (!window.confirm('Clear all classes from this timetable?')) {
      return;
    }
    updateSessions([]);
    closeLessonModal();
  }

  function chooseWeek(value) {
    if (!canChooseWeek || weekPickerScope !== weekPickerKey || value < academicYear.startDate
      || value > academicYear.endDate || !pickerDate(value)) return;
    if (window.__plannixConfirmSessionDiscard?.() === false) return;
    setWeekStartDate(clampWeekStartForDateMode(startOfWeek(pickerDate(value)), timetableMondayBounds));
    setWeekPickerScope(null);
  }

  function restoreRepeatingWeek() {
    if (!canRestoreDisplayedWeek || window.__plannixConfirmSessionDiscard?.() === false) return;
    void sessionState.removeOverride();
    if (timetableOptionsRef.current) timetableOptionsRef.current.open = false;
    timetableOptionsRef.current?.querySelector('summary')?.focus();
  }

  function moveWeek(offset) {
    if (window.__plannixConfirmSessionDiscard?.() === false) return;
    setWeekStartDate((current) => {
      const next = new Date(current);
      next.setDate(next.getDate() + offset * 7);
      if (weekMode !== 'date') {
        return next;
      }
      return clampWeekStartForDateMode(next, timetableMondayBounds);
    });
  }

  function jumpToCurrentWeek() {
    if (window.__plannixConfirmSessionDiscard?.() === false) return;
    const mon = startOfWeek(datedLessonView?.today ? pickerDate(datedLessonView.today) : new Date());
    setWeekStartDate(weekMode === 'date' ? clampWeekStartForDateMode(mon, timetableMondayBounds) : mon);
  }

  function moveCompactDay(delta) {
    if (!isSingleDayTimetable || delta === 0) return;
    compactDayBootstrappedRef.current = true;
    if (weekMode === 'fixed') {
      setCompactDayIndex((index) => (index + delta + dayCount) % dayCount);
      return;
    }
    const baseWeek=pendingCompactDay.current?pickerDate(pendingCompactDay.current.week):navigationWeekStart;
    const nextIndex = (pendingCompactDay.current?.index ?? compactDayIndex) + delta;
    if (nextIndex < 0) {
      moveWeek(-1);
      const monday=new Date(baseWeek);monday.setDate(monday.getDate()-7);
      showCompactDay(clampWeekStartForDateMode(monday,timetableMondayBounds),navigationDayCount-1);
      return;
    }
    if (nextIndex >= navigationDayCount) {
      moveWeek(1);
      const monday=new Date(baseWeek);monday.setDate(monday.getDate()+7);
      showCompactDay(clampWeekStartForDateMode(monday,timetableMondayBounds),0);
      return;
    }
    showCompactDay(baseWeek,nextIndex);
  }

  function jumpToToday() {
    if (window.__plannixConfirmSessionDiscard?.() === false) return;
    let monday = startOfWeek(datedLessonView?.today?pickerDate(datedLessonView.today):new Date());
    if (weekMode === 'date') {
      monday = clampWeekStartForDateMode(monday, timetableMondayBounds);
    }
    setWeekStartDate(monday);
    const idx = getCompactBootstrapDayIndex({ weekStartDate: monday, dayCount, weekMode });
    const maxIdx = Math.max(0, dayCount - 1);
    showCompactDay(monday,Math.min(maxIdx, Math.max(0, idx)));
    if (isSingleDayTimetable) {
      compactDayBootstrappedRef.current = true;
    }
  }

  function handleScheduleDateChange(event) {
    if (window.__plannixConfirmSessionDiscard?.() === false) return;
    const raw = event.target.value;
    if (!raw || !isSingleDayTimetable) return;
    const parts = raw.split('-').map((n) => parseInt(n, 10));
    const [y, mo, d] = parts;
    if (!Number.isFinite(y) || !Number.isFinite(mo) || !Number.isFinite(d)) return;
    const pickedNoon = new Date(y, mo - 1, d, 12, 0, 0, 0);
    let monday = startOfWeek(pickedNoon);
    if (weekMode === 'date') {
      monday = clampWeekStartForDateMode(monday, timetableMondayBounds);
    }
    const mondayNoon = new Date(monday);
    mondayNoon.setHours(12, 0, 0, 0);
    const diffDays = localCalendarDayDifference(pickedNoon, mondayNoon);
    setWeekStartDate(monday);
    let idx = diffDays;
    if (idx < 0) idx = 0;
    if (idx >= navigationDayCount) idx = navigationDayCount - 1;
    showCompactDay(monday,idx);
    compactDayBootstrappedRef.current = true;
  }

  function resolveSessionClass(session) {
    return resolveSessionClassDisplay(session, plannedClassById);
  }

  function sessionsForCadenceLimit() {
    if (weekMode === 'date') return sessionState.recurring.flatMap((week) => week.sessions)
      .map((entry, index) => sessionToDisplay(entry, periodIndexById, classNameById, `frequency-${index}`))
      .filter(Boolean);
    return sessionState.recurring.flatMap((week) => week.sessions)
      .map((entry, index) => sessionToDisplay(entry, periodIndexById, classNameById, `frequency-${index}`))
      .filter(Boolean);
  }

  function buildClassOptions(dayIndex, rowIndex, currentSession = null) {
    return computeAvailableClassOptions({
      plannedClasses,
      sessions: sessionsForCadenceLimit(),
      dayIndex,
      rowIndex,
      plannedClassById,
      currentSession,
    });
  }

  function loadClassOptions(dayIndex, rowIndex) {
    const currentSession = findSessionAt(sessions, dayIndex, rowIndex) ?? null;
    setAvailableClasses(buildClassOptions(dayIndex, rowIndex, currentSession));
  }

  function openLessonModal(dayIndex, rowIndex) {
    if(datedLessonView) {
      const lesson=findSessionAt(sessions,dayIndex,rowIndex);
      if(lesson&&!sessionState.isLoading)datedLessonView.onOpen(lesson.id);
      return;
    }
    if(readOnlyPreview || previewDays)return;
    if(!roomReady || !displayAssignmentsReady)return;
    if (weekMode === 'date' && columnHolidayLabels[dayIndex]) return;
    const seg = rowSegments[rowIndex];
    if (!seg || seg.kind !== 'lesson') return;
    const session = findSessionAt(sessions, dayIndex, rowIndex);
    if (!enableEditing && !session) {
      return;
    }
    if (!isEditingClasses && !session) {
      return;
    }
    if (isEditingClasses) {
      loadClassOptions(dayIndex, rowIndex);
    } else {
      setAvailableClasses([]);
    }
    setClassLimitError('');
    setModalSlot({ day: dayIndex, time: rowIndex });
    setClassDraft(
      (session?.classId && plannedClassById.get(session.classId)?.id) || '',
    );
    setRoomDraftKey(roomEditKey);
    setRoomDraft(session && Object.hasOwn(session,'roomId') ? session.roomId || '' : '__choose-room__');
    setTitleDraft(session?.title ?? '');
    setNotesDraft(session?.notes ?? '');
  }

  function closeLessonModal() {
    setModalSlot(null);
    setClassDraft('');
    setTitleDraft('');
    setNotesDraft('');
    setAvailableClasses([]);
    setClassLimitError('');
    setLessonPushForwardError('');
    setLessonPushForwardSuccess('');
  }

  function saveLessonDetails(event) {
    event.preventDefault();
    if (modalSlot == null || !roomReady || !displayAssignmentsReady) return;
    const currentSession = findSessionAt(sessions, modalSlot.day, modalSlot.time) ?? null;
    if(roomControls && roomDraft==='__choose-room__' && (classDraft || currentSession)) { setClassLimitError('Choose an active room or explicitly select No room.');return; }
    if(roomControls && roomDraftKey!==roomEditKey){setClassLimitError('Timetable changed. Close and reopen this lesson before saving.');return;}
    const selectedTitle = titleDraft.trim();
    const selectedNotes = notesDraft.trim().slice(0, 4000);
    if(roomControls) {
      if(sessionState.isSaving || sessionState.error || sessionState.conflict || sessionState.unsaved) {setClassLimitError('Resolve the pending save or reload the timetable before editing rooms.');return;}
      const selectedClass=isEditingClasses ? classDraft.trim() : currentSession?.classId;
      if(selectedClass && isEditingClasses && !buildClassOptions(modalSlot.day,modalSlot.time,currentSession).some(option=>option.id===selectedClass)){setClassLimitError('This class has reached its allowed frequency.');return;}
      const next=sessions.filter(entry=>!(entry.day===modalSlot.day&&entry.time===modalSlot.time));
      if(selectedClass)next.push({...currentSession,day:modalSlot.day,time:modalSlot.time,classId:selectedClass,
        class:plannedClassById.get(selectedClass)?.name || '',title:selectedTitle,notes:selectedNotes,roomId:roomDraft || null});
      if(!persistDisplaySessions(next)){setClassLimitError('Changes were not accepted. Resolve the save error before trying again.');return;}
      closeLessonModal();return;
    }


    if (!isEditingClasses) {
      if (!currentSession) {
        closeLessonModal();
        return;
      }
      updateSessions((prev) => {
        const next = prev.map((session) =>
          session.day === modalSlot.day && session.time === modalSlot.time
            ? { ...session, title: selectedTitle, notes: selectedNotes }
            : session,
        );
        return next;
      });
      closeLessonModal();
      return;
    }

    const selectedClass = classDraft.trim();
    if (placementEnabled && currentSession && !selectedClass) {
      removeModalPlacement();
      return;
    }

    if (selectedClass) {
      const allowedOptions = buildClassOptions(modalSlot.day, modalSlot.time, currentSession);
      const isAllowed = allowedOptions.some((option) => option.id === selectedClass);
      if (!isAllowed) {
        setClassLimitError('This class has reached its allowed frequency for the selected period.');
        setAvailableClasses(allowedOptions);
        return;
      }
    }

    updateSessions((prev) => {
      const existing = findSessionAt(prev, modalSlot.day, modalSlot.time);
      const base = prev.filter((s) => !(s.day === modalSlot.day && s.time === modalSlot.time));

      if (!selectedClass) {
        return base;
      }

      const selectedClassEntry = plannedClassById.get(selectedClass);
      const nextSession = {
        day: modalSlot.day,
        time: modalSlot.time,
        classId: selectedClass,
        class: selectedClassEntry?.name ?? '',
        title: selectedTitle,
        notes: selectedNotes,
      };

      const next = [...base, nextSession];
      return next;
    });
    closeLessonModal();
  }

  const stopLessonModalCloseFromInnerClick = (event) => {
    event.stopPropagation();
  };

  async function shiftLessonDetailsAcrossDatedWeeks(direction) {
    let operationContext;
    try { operationContext = serverManagedAuth ? captureServerOperationContext(sessionState.userId) : null; }
    catch { return { ok:false, reason:'STALE_SCOPE' }; }
    const dates = Array.from({ length: 8 }, (_, offset) => {
      const date = new Date(weekStartDate); date.setDate(date.getDate() + offset * 7);
      return formatDateKeyPart(date);
    });
    const expectedDisplayContext = displayedContextRef.current;
    let snapshots;
    try { snapshots = await prepareTimetableSnapshots(operationContext,
      () => sessionState.loadDateSnapshots(dates, operationContext)); }
    catch { if (operationContext) {
        try { assertServerOperationContext(operationContext); } catch { return { ok:false, reason:'STALE_SCOPE' }; }
      }
      setLessonPushForwardError('Could not load the upcoming weeks.');
      return { ok:false, reason:'LOAD_FAILED' }; }
    if (displayedContextRef.current !== expectedDisplayContext) return {ok:false,reason:'STALE_SCOPE'};
    const byWeekKey = {};
    snapshots.forEach((snapshot, index) => {
      byWeekKey[dates[index]] = snapshot.sessions.map((session, sessionIndex) =>
        sessionToDisplay(session, periodIndexById, classNameById, `batch-${index}-${sessionIndex}`)).filter(Boolean);
    });
    byWeekKey[dates[0]] = sessions;
    const args = { byWeekKey, orderedWeekKeys: dates, pivotWeekKey: dates[0], pivotDayIndex: modalSlot.day,
      pivotTime: modalSlot.time, pivotSessionRef: modalSession, rowSegments, dayCount };
    const result = direction === 'forward'
      ? pushLessonDetailsForwardAcrossWeeks(args)
      : pullLessonDetailsBackwardAcrossWeeks(args);
    if (!result.ok) return result;
    const mutations = Object.entries(result.byWeekKey)
      .filter(([date, items]) => !sameSessions(items, byWeekKey[date]))
      .map(([weekStartDate, items]) => ({ type: 'date_override', weekStartDate,
        sessions: items.map((entry) => displayToSession(entry, periodIdByIndex)) }));
    if (!mutations.length) return result;
    let savedResult;
    try { savedResult = await sessionState.saveBatch(mutations, operationContext); }
    catch { if (operationContext) {
        try { assertServerOperationContext(operationContext); } catch { return { ok:false, reason:'STALE_SCOPE' }; }
      }
      return { ok:false, reason:'SAVE_FAILED' }; }
    if (operationContext) {
      try { assertServerOperationContext(operationContext); } catch { return { ok:false, reason:'STALE_SCOPE' }; }
    }
    return savedResult ? result : { ok: false, reason: 'SAVE_FAILED' };
  }

  async function handlePushLessonsForwardForClass() {
    if (modalSlot == null || !modalSession) {
      setLessonPushForwardError('Assign a class on this slot first.');
      setLessonPushForwardSuccess('');
      return;
    }
    setLessonPushForwardError('');
    setLessonPushForwardSuccess('');

    if (weekMode !== 'date') {
      const result = pushLessonDetailsForwardAlongSameClassAhead({
        sessions,
        pivotDayIndex: modalSlot.day,
        pivotTime: modalSlot.time,
        pivotSessionRef: modalSession,
        rowSegments,
        dayCount,
      });
      if (!result.ok) {
        const copy =
          result.reason === 'PIVOT_NOTHING_TO_SHIFT'
            ? 'There’s nothing on this card to move (add a title or notes first).'
            : result.reason === 'LAST_DETAIL_WOULD_DROP'
              ? 'The last matching slot already has title or notes — clear those first or extend the chain (add another lesson for this class) so nothing need be dropped.'
              : result.reason === 'NO_FURTHER_SAME_CLASS_SLOT'
                ? 'There isn’t a later slot in this timetable where this class is already assigned (next days first, then later periods on the same day).'
                : result.reason === 'NOT_LESSON_ROW'
                    ? 'This row is not a teaching period.'
                    : result.reason === 'NO_CLASS'
                      ? 'This slot has no class to match against.'
                      : 'Could not shift lesson details forward.';
        setLessonPushForwardError(copy);
        setLessonPushForwardSuccess('');
        return;
      }
      updateSessions(result.sessions);
      setTitleDraft('');
      setNotesDraft('');
      setLessonPushForwardSuccess(
        `Lesson details pushed to ${result.movedCount === 1 ? '1 next slot' : `${result.movedCount} next slots`}.`,
      );
      return;
    }

    const observedId = import.meta.env.MODE === 'stage4-timetable-browser-test'
      ? globalThis.crypto?.randomUUID?.() : null;
    observeTimetableOperation({ kind:'snapshot-start', id:observedId });
    try {
    const result = await shiftLessonDetailsAcrossDatedWeeks('forward');
    if (result.reason === 'STALE_SCOPE' || result.reason === 'LOAD_FAILED') return;
    if (!result.ok) {
      const copy =
        result.reason === 'PIVOT_NOTHING_TO_SHIFT'
          ? 'There’s nothing on this card to move (add a title or notes first).'
          : result.reason === 'LAST_DETAIL_WOULD_DROP'
            ? 'The last matching slot already has title or notes — clear those first or extend the chain (add another lesson for this class) so nothing need be dropped.'
            : result.reason === 'NO_FURTHER_SAME_CLASS_SLOT'
              ? 'There isn’t a later slot in any of the upcoming weeks where this class is already assigned.'
              : result.reason === 'NOT_LESSON_ROW'
                  ? 'This row is not a teaching period.'
                  : result.reason === 'NO_CLASS'
                    ? 'This slot has no class to match against.'
                    : 'Could not save shifted lesson details.';
      setLessonPushForwardError(copy);
      setLessonPushForwardSuccess('');
      return;
    }

    const currentWeekSessions = result.byWeekKey[formatDateKeyPart(weekStartDate)] || [];
    setTitleDraft('');
    setNotesDraft('');
    setLessonPushForwardSuccess(
      `Lesson details pushed to ${result.movedCount === 1 ? '1 next slot' : `${result.movedCount} next slots`}.`,
    );
    } finally { observeTimetableOperation({ kind:'snapshot-terminal', id:observedId }); }
  }

  async function handlePullLessonsBackwardForClass() {
    if (modalSlot == null || !modalSession) {
      setLessonPushForwardError('Assign a class on this slot first.');
      setLessonPushForwardSuccess('');
      return;
    }
    setLessonPushForwardError('');
    setLessonPushForwardSuccess('');

    if (weekMode !== 'date') {
      const result = pullLessonDetailsBackwardAlongSameClassAhead({
        sessions,
        pivotDayIndex: modalSlot.day,
        pivotTime: modalSlot.time,
        pivotSessionRef: modalSession,
        rowSegments,
        dayCount,
      });
      if (!result.ok) {
        const copy =
          result.reason === 'NO_LATER_DETAIL_TO_PULL'
            ? 'There are no later title or notes entries to pull back.'
            : result.reason === 'NO_FURTHER_SAME_CLASS_SLOT'
              ? 'There isn’t a later slot in this timetable where this class is already assigned.'
              : result.reason === 'NOT_LESSON_ROW'
                ? 'This row is not a teaching period.'
                : result.reason === 'NO_CLASS'
                  ? 'This slot has no class to match against.'
                  : 'Could not pull lesson details back.';
        setLessonPushForwardError(copy);
        setLessonPushForwardSuccess('');
        return;
      }
      updateSessions(result.sessions);
      const updatedPivot = findSessionAt(result.sessions, modalSlot.day, modalSlot.time);
      setTitleDraft(updatedPivot?.title ?? '');
      setNotesDraft(updatedPivot?.notes ?? '');
      setLessonPushForwardSuccess(
        `Lesson details pulled back from ${result.movedCount === 1 ? '1 later slot' : `${result.movedCount} later slots`}.`,
      );
      return;
    }

    const result = await shiftLessonDetailsAcrossDatedWeeks('backward');
    if (result.reason === 'STALE_SCOPE' || result.reason === 'LOAD_FAILED') return;
    if (!result.ok) {
      const copy =
        result.reason === 'NO_LATER_DETAIL_TO_PULL'
          ? 'There are no later title or notes entries in upcoming weeks to pull back.'
          : result.reason === 'NO_FURTHER_SAME_CLASS_SLOT'
            ? 'There isn’t a later slot in any upcoming week where this class is already assigned.'
            : result.reason === 'NOT_LESSON_ROW'
              ? 'This row is not a teaching period.'
              : result.reason === 'NO_CLASS'
                ? 'This slot has no class to match against.'
                : 'Could not save pulled lesson details.';
      setLessonPushForwardError(copy);
      setLessonPushForwardSuccess('');
      return;
    }

    const currentWeekSessions = result.byWeekKey[formatDateKeyPart(weekStartDate)] || [];
    const updatedPivot = findSessionAt(currentWeekSessions, modalSlot.day, modalSlot.time);
    setTitleDraft(updatedPivot?.title ?? '');
    setNotesDraft(updatedPivot?.notes ?? '');
    setLessonPushForwardSuccess(
      `Lesson details pulled back from ${result.movedCount === 1 ? '1 later slot' : `${result.movedCount} later slots`}.`,
    );
  }

  const scheduleVars = {
    '--timetable-days': gridDayCount,
    '--timetable-periods': rowSegments.length,
  };

  const scheduleHeadClass = [
    'schedule-head',
    dayLabels.length > 5 && !isSingleDayTimetable ? 'schedule-head--compact' : '',
    isSingleDayTimetable ? 'schedule-head--single-day' : '',
  ]
    .filter(Boolean)
    .join(' ');

  // Keep fixed Input classes reads mounted (including room requirements), but
  // don't expose an unconfirmed grid or loading prose during their first read.
  const inputLoading = weekMode==='fixed' && enableClassPlacement && selectedAcademicYearId
    && (sessionState.scope || sessionState.draftSetup)
    && !sessionState.error && !rooms.error && !classesError && !layoutError
    && (classesLoading || layoutLoading || sessionState.isLoading || !roomReady);
  if(inputLoading)return <div className="settings-content-loading" aria-busy="true" aria-label="Input classes timetable"><LoadingSpinner label="Loading input classes…"/></div>;

  return (
    <article
      className={`project-card${datedLessonView ? ' project-card--dated' : ''}${enableEditing && isEditingClasses ? ' project-card--editing' : ''}${
        isSingleDayTimetable ? ' project-card--compact-day' : ''
      }`}
    >
      <div className="schedule-card">

        {classesError ? <p className="classes-hint classes-hint--error" role="alert">{classesError}</p> : null}

        <p className="timetable-announcement timetable-save-status visually-hidden" role="status" aria-live="polite" aria-atomic="true">
          {classesLoading || layoutLoading || sessionState.isLoading ? (weekMode==='date'?'':'Loading timetable…') : layoutSaving || sessionState.isSaving ? 'Saving…' : sessionState.saved ? 'Saved' : ''}
        </p>
        {sessionState.error ? <p className="classes-hint classes-hint--error" role="alert">{sessionState.error}</p> : null}
        {sessionState.conflict ? <p className="classes-hint classes-hint--error">The timetable changed elsewhere. Reload before retrying.</p> : null}
        {sessionState.error && sessionState.requestReference ? <p className="classes-hint">Support reference: {sessionState.requestReference}</p> : null}
        <div className={`schedule-titlebar${isSingleDayTimetable ? ' schedule-titlebar--stack' : ''}`}>
          <div className="schedule-titlebar-main">
            <strong>{project.title}</strong>
            <span>{datedLessonView?.weekLabel || project.subtitle}</span>
          </div>
          {isSingleDayTimetable ? (
              <div className="schedule-compact-nav">
                {weekMode === 'fixed' ? <span className="schedule-week-label">{fixedWeekLabel}</span> : null}
                <div className="schedule-day-nav-row" aria-label="Day navigation">
                  <button
                    type="button"
                    className="schedule-day-arrow"
                    onClick={() => moveCompactDay(-1)}
                    aria-label="Previous day"
                  >
                    ←
                  </button>
                  <p className="schedule-day-label"><span className="schedule-day-label-text" aria-live={datedLessonView?"polite":undefined}>{visibleDayTitle}</span>{weekMode==='date'&&<LoadingSpinner active={timetableBusy} label="Loading timetable week…"/>}</p>
                  <button
                    type="button"
                    className="schedule-day-arrow"
                    onClick={() => moveCompactDay(1)}
                    aria-label="Next day"
                  >
                    →
                  </button>
                </div>
                {weekMode === 'date' ? <div className="schedule-compact-toolbar">
                  <button
                    type="button"
                    className="schedule-day-today"
                    onClick={jumpToToday}
                    aria-label="Jump to today"
                  >
                    Today
                  </button>
                  <label className="schedule-date-picker">
                    <input
                      type="date"
                      className="schedule-date-input"
                      value={scheduleDateInputValue}
                      onChange={handleScheduleDateChange}
                      aria-label="Choose a date on the timetable"
                    />
                  </label>
                </div> : null}
              </div>
            ) : weekMode === 'date' ? (
              <div className="schedule-week-nav" aria-label="Week navigation">
                <button
                  type="button"
                  className="schedule-week-arrow"
                  onClick={() => moveWeek(-1)}
                  aria-label="Go to previous week"
                >
                  ←
                </button>
                <span className="schedule-week-label schedule-week-label--loading-slot"><span className="schedule-week-label-text" aria-live={datedLessonView?"polite":undefined}>Week commencing {weekCommencingLabel}</span><LoadingSpinner active={timetableBusy} label="Loading timetable week…"/></span>
                <button
                  type="button"
                  className="schedule-week-today"
                  onClick={jumpToCurrentWeek}
                  aria-label="Jump to current week"
                >
                  This week
                </button>
                <button
                  type="button"
                  className="schedule-week-arrow"
                  onClick={() => moveWeek(1)}
                  aria-label="Go to next week"
                >
                  →
                </button>
              </div>
          ) : (
            <div className="schedule-week-nav">
              <span className="schedule-week-label">{weekCommencingLabel}</span>
            </div>
          )}
          {target && (enableEditing || sessionState.error || (weekMode === 'date' && (!isSingleDayTimetable || sessionState.dated?.overrideExists))) ? (
            <div className="schedule-titlebar-actions">
              {weekMode === 'date' && !isSingleDayTimetable ? <button type="button" className="schedule-edit-toggle schedule-choose-week"
                aria-haspopup="dialog" aria-expanded={weekPickerScope === weekPickerKey} disabled={!canChooseWeek}
                onClick={event => { event.currentTarget.focus(); setWeekPickerScope(weekPickerKey); }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/></svg>
                Choose week
              </button> : null}
              {weekMode === 'date' && sessionState.dated?.overrideExists ? (isSingleDayTimetable ?
                <button type="button" className="schedule-edit-toggle" disabled={!canRestoreDisplayedWeek}
                  onClick={restoreRepeatingWeek}>Restore repeating timetable</button>
                : <details ref={timetableOptionsRef} className="schedule-timetable-options" onKeyDown={event => {
                    if (event.key === 'Escape') { event.preventDefault(); event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus(); }
                  }}>
                  <summary className="schedule-edit-toggle">Timetable options</summary>
                  <div className="schedule-timetable-options-panel">
                    <p>Restore this week to its repeating lessons by removing this week’s changes, including an intentionally cleared week.</p>
                    <button type="button" className="settings-reset" disabled={!canRestoreDisplayedWeek}
                      onClick={restoreRepeatingWeek}>Restore repeating timetable</button>
                  </div>
                </details>) : null}
              {sessionState.error ? (
                <><button type="button" className="schedule-edit-toggle" onClick={sessionState.retry}>Retry save</button>
                {!roomControls && <button type="button" className="schedule-edit-toggle" onClick={roomDisplay ? reloadRoomAware : sessionState.reload}>Reload</button>}</>
              ) : null}
              {enableEditing ? <><button type="button" className="schedule-edit-toggle" onClick={toggleEditMode}>
                {isEditingClasses ? 'Finish editing' : 'Edit classes'}
              </button>
              <button
                type="button"
                className="schedule-edit-toggle schedule-edit-toggle--danger"
                onClick={handleClearTimetable}
                disabled={weekMode !== 'fixed' && sessions.length === 0}
              >
                Clear timetable
              </button>
              </> : null}
            </div>
          ) : null}
        </div>
        {placementEnabled ? <>
          <ClassPlacementPalette entries={placement.entries} selectedId={placement.selectedId}
            disabled={!placementSafe} disabledReason={placementUnavailableReason} onSelect={placement.select} onDragStart={placement.dragClass}
            onDragEnd={placement.endDrag} onCancel={placement.cancel} dropProps={placement.paletteDropProps} />
          {placement.moving ? <div className="class-placement-move">
            Choose an empty slot to move the lesson.
            <button type="button" onClick={placement.cancel}>Cancel move</button>
          </div> : null}
          <p className={`class-placement-status${placement.statusIsError ? ' classes-hint--error' : ' timetable-announcement visually-hidden'}`} role="status" aria-live="polite" aria-atomic="true">{placement.status}</p>
        </> : null}
        <div className="schedule-dynamic" style={scheduleVars} aria-busy={timetableBusy}>
          <div className={`schedule-scroll${isSingleDayTimetable ? ' schedule-scroll--single-day' : ''}`}
            tabIndex={enableClassPlacement && !isSingleDayTimetable ? 0 : undefined}
            aria-label={enableClassPlacement && !isSingleDayTimetable ? 'Timetable days; scroll horizontally to see all weekdays' : undefined}>
            <div
              className={`schedule-scroll-track${isSingleDayTimetable ? ' schedule-scroll-track--single-day' : ''}`}
            >
              {!phoneNonTeachingDay ? <>
              <div className={scheduleHeadClass} style={fullWeekGridStyle ?? undefined}>
                <span className="time-head">Time</span>
                {dayIndicesToRender.map((dayIndex) => {
                  const day = displayDayLabels[dayIndex];
                  return (
                  <span
                    key={`${day}-${dayIndex}`}
                    className={`day-head${columnHolidayLabels[dayIndex] ? ' day-head--holiday' : ''}${todayColumnIndex === dayIndex ? ' day-head--today' : ''}`}
                    title={
                      columnHolidayLabels[dayIndex]
                        ? `Holiday: ${columnHolidayLabels[dayIndex]}`
                        : undefined
                    }
                  >
                    <span className="day-head-label">{day}</span>
                  </span>
                  );
                })}
              </div>

              <div
                className={`schedule-grid${isSingleDayTimetable ? ' schedule-grid--single-day' : ''}`}
                style={fullWeekGridStyle ?? undefined}
              >
              <div className="time-col">
                {rowSegments.map((seg) => (
                  <span key={seg.rowIndex} className="time-label">
                    <span className="time-label-start">{seg.timeLabel}</span>
                    {seg.kind !== 'lesson' ? (
                      <span className="time-label-kind">
                        {seg.kind === 'lunch'
                          ? 'Lunch'
                          : seg.kind === 'registration'
                            ? 'Reg'
                            : 'Break'}
                      </span>
                    ) : null}
                  </span>
                ))}
              </div>

              {dayIndicesToRender.map((dayIndex) => {
                const day = displayDayLabels[dayIndex];
                const holidayLabel = columnHolidayLabels[dayIndex];
                return (
                <div
                  key={`col-${day}-${dayIndex}`}
                  className={`day-col${holidayLabel ? ' day-col--holiday' : ''}${todayColumnIndex === dayIndex ? ' day-col--today' : ''}`}
                >
                  {rowSegments.map((seg) => {
                    const placementSlot = { weekId: placementWeekId, day: dayIndex,
                      periodId: periodIdByIndex.get(seg.rowIndex) };
                    const { className: placementStyle = '', ...placementEvents } = placement.slotProps(placementSlot);
                    if (holidayLabel) {
                      return (
                        <div key={seg.rowIndex} className={`slot slot--holiday${placementStyle}`} {...placementEvents}>
                          <div
                            className="schedule-block-holiday"
                            aria-label={`School closed, ${holidayLabel}`}
                          >
                            <span className="schedule-block-holiday-title">Holiday</span>
                            <span className="schedule-block-holiday-name">{holidayLabel}</span>
                          </div>
                        </div>
                      );
                    }
                    const frozenPeriod = datedLessonView ? previewDays?.[dayIndex]?.periods.find(p => `${p.type}:${p.startTime}–${p.endTime}` === seg.periodKey) : null;
                    if (datedLessonView && seg.kind !== 'lesson' && !frozenPeriod) return <div key={seg.rowIndex} className="slot"/>;
                    if (seg.kind === 'lesson') {
                      const session = findSessionAt(sessions, dayIndex, seg.rowIndex);
                      const sessionClassName = resolveSessionClass(session);
                      const trimmedTitle = session ? String(session.title ?? '').trim() : '';
                      const trimmedNotes = session ? String(session.notes ?? '').trim() : '';
                      const assignedRoomText = previewDays ? (session ? session.roomName ? 'Room: '+session.roomName : 'No room' : null) : roomDisplay ? timetableRoomText(session,roomDisplayOptions) : null;
                      const baseAriaLabel =
                        lessonAriaLabel(session ? { ...session, class: sessionClassName } : session) ??
                        `Assign class for ${day} at ${seg.rangeLabel}`;
                      const ariaLabel = (assignedRoomText ? `${baseAriaLabel}; ${assignedRoomText}` : baseAriaLabel) + (datedLessonView && session ? `; ${session.date}; ${session.periodLabel}` : '');

                      const classHeading = datedLessonView ? <DatedLessonHeading className={sessionClassName} roomName={session?.roomName}/> : roomDisplay || previewDays ? (
                        <span className="session-heading">
                          <span className="session-class">{sessionClassName}</span>
                          {previewDays && session ? <span className="session-room session-room--dated"><span>{session.periodLabel}</span>{assignedRoomText&&<span aria-label={assignedRoomText}>{assignedRoomText.replace(/^Room: /, '')}</span>}</span> : assignedRoomText && (
                            <span className="session-room" aria-label={assignedRoomText}>
                              {assignedRoomText.replace(/^Room: /, '')}
                            </span>
                          )}
                        </span>
                      ) : <span className="session-class">{sessionClassName}</span>;

                      const datedTimeDetails = datedLessonView && session ? <span className="session-time-range">{seg.rangeLabel}</span> : null;

                      return (
                        <div key={seg.rowIndex} className={`slot${datedLessonView && frozenPeriod && !session ? ' slot--unassigned-teaching' : ''}${placementStyle}`} {...placementEvents}>
                          {session || (enableEditing && isEditingClasses) ? (
                            session && placementEnabled ? (
                              <PlacedLessonCard draggable={placementSafe && Boolean(placementSlot.periodId)}
                                dragging={placement.isDragging(placementSlot)} label={ariaLabel}
                                onDragStart={(event) => placement.dragSession(event, placementSlot)}
                                onDragEnd={placement.endDrag} onOpen={() => openLessonModal(dayIndex, seg.rowIndex)}>
                                {classHeading}
                                {datedTimeDetails || <span>{seg.rangeLabel}</span>}
                                {trimmedTitle ? <span className="session-lesson-title">{trimmedTitle}</span> : null}
                                {trimmedNotes ? <span className="session-lesson-notes">{trimmedNotes}</span> : null}
                              </PlacedLessonCard>
                            ) : (
                            <button
                              type="button"
                              data-occurrence-id={datedLessonView ? session?.id : undefined}
                              className={`lesson-card${datedLessonView ? ' lesson-card--dated' : ''}${session ? '' : ' lesson-card--empty'}`}
                              draggable={Boolean(placementEnabled && placementSafe && session && placementSlot.periodId)}
                              onDragStart={placementEnabled ? (event) => placement.dragSession(event, placementSlot) : undefined}
                              onDragEnd={placementEnabled ? placement.endDrag : undefined}
                              onClick={() => {
                                if (placementEnabled && (placement.selectedId || placement.moving) && !session) placement.place(placementSlot);
                                else openLessonModal(dayIndex, seg.rowIndex);
                              }}
                              aria-label={ariaLabel}
                              title={datedLessonView && session ? `${sessionClassName} · ${session.date} · ${session.periodLabel} · ${seg.rangeLabel} · ${assignedRoomText || 'No room'}` : undefined}
                            >
                              {session ? (
                                <>
                                  {classHeading}
                                  {datedTimeDetails || <span>{seg.rangeLabel}</span>}
                                  {trimmedTitle ? (
                                    <span className="session-lesson-title">{trimmedTitle}</span>
                                  ) : null}
                                  {trimmedNotes ? (
                                    <span className="session-lesson-notes">{trimmedNotes}</span>
                                  ) : null}
                                </>
                              ) : (
                                <span className="session-empty-label">+ Add class</span>
                              )}
                            </button>
                            )
                          ) : null}
                        </div>
                      );
                    }

                    return (
                      <div key={seg.rowIndex} className={`slot slot--nonlesson${placementStyle}`} {...placementEvents}>
                        <div className={`schedule-block-muted schedule-block-muted--${seg.kind}`}>
                          <span className="schedule-block-muted-title">
                            {frozenPeriod?.label || (seg.kind === 'lunch'
                              ? 'Lunch'
                              : seg.kind === 'registration'
                                ? 'Registration'
                                : 'Break')}
                          </span>
                          <span className="schedule-block-muted-range">{seg.rangeLabel}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
                );
              })}
              </div>
              </> : null}
              {weekMode === 'date' ? <TimetableEvents userId={weekendEventsUserId} academicYearId={academicYear?.id === selectedAcademicYearId ? selectedAcademicYearId : null}
                monday={formatDateKeyPart(weekStartDate)} dayIndices={dayIndicesToRender} dayLabels={displayDayLabels}
                gridStyle={fullWeekGridStyle} singleDay={isSingleDayTimetable} selectedDay={compactDayIndex}
                nonTeachingDayOnly={phoneNonTeachingDay} /> : null}
            </div>
          </div>
        </div>
      </div>

      {weekMode === 'date' && !isSingleDayTimetable && canChooseWeek && weekPickerScope === weekPickerKey
        ? <TimetableWeekPicker displayedWeek={formatDateKeyPart(weekStartDate)} min={academicYear.startDate} max={academicYear.endDate}
            onChoose={chooseWeek} onClose={() => setWeekPickerScope(null)} /> : null}
      {roomDisplay && sessionState.scope && (!displayAssignmentsReady || !roomCatalogueReady || missingRoomNames) && <div className="class-placement-instructions timetable-room-status" role="status">
        <p>{sessionState.isLoading || rooms.loading ? 'Loading room information…' : 'Room information is unavailable. Existing room assignments are preserved.'}</p>
        <button type="button" className="schedule-edit-toggle" disabled={sessionState.isLoading || sessionState.isSaving || rooms.loading} onClick={reloadRoomAware}>Retry room information</button>
      </div>}
      {roomControls && (!roomReady || rooms.error || sessionState.error) && <div className="class-placement-instructions" role="status">
        <p>{rooms.error || (sessionState.error ? 'Reload to confirm the current room assignments.' : 'Loading and confirming room assignments…')}</p>
        <button type="button" disabled={sessionState.isLoading || sessionState.isSaving || rooms.loading} onClick={reloadRoomAware}>Reload timetable and rooms</button>
      </div>}
      {modalSlot && typeof document !== 'undefined'
        ? createPortal(
            <div className="lesson-modal-backdrop" onClick={closeLessonModal}>
              <div
                ref={lessonModalRef}
                className="lesson-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="lesson-modal-title"
                onClick={stopLessonModalCloseFromInnerClick}
              >
                <button type="button" className="lesson-modal-close" aria-label="Close" onClick={closeLessonModal}>
                  ×
                </button>
                <p className="lesson-modal-kicker">Lesson details</p>
                <h2 id="lesson-modal-title">{modalSession ? 'Edit lesson' : 'Assign class'}</h2>
                <p className="lesson-modal-context">
                  <span className="lesson-modal-class">{modalDayLabel}</span>
                  <span className="lesson-modal-meta">{modalRowSegment?.rangeLabel ?? ''}</span>
                  {modalSession ? (
                    <span className="lesson-modal-teacher">{resolveSessionClass(modalSession)}</span>
                  ) : null}
                </p>
                <form className="lesson-modal-form" onSubmit={saveLessonDetails}>
                  {isEditingClasses ? (
                    <>
                      <label htmlFor="lesson-class-input">Class</label>
                      <select
                        id="lesson-class-input"
                        value={classDraft}
                        onChange={(event) => { setClassDraft(event.target.value); if(roomControls && !modalSession) setRoomDraft(initialRoom(event.target.value)); }}
                      >
                        <option value="">No class selected</option>
                        {availableClasses.map((classOption) => (
                          <option key={classOption.id} value={classOption.id}>
                            {classOption.label}{' '}
                            ({classOption.used}/{classOption.max}
                            {layout.cycle === TIMETABLE_CYCLE.TWO_WEEK ? ' over 2 weeks' : ' this week'})
                          </option>
                        ))}
                      </select>
                      {availableClasses.length === 0 ? (
                        <p className="lesson-modal-note">
                          No classes available. Add classes in <a href="/classes">Classes</a> and set each class
                          frequency to at least 1.
                        </p>
                      ) : null}
                      {classLimitError ? <p role="alert" className="lesson-modal-note">{classLimitError}</p> : null}
                    </>
                  ) : null}

                  {roomControls && <>
                    <label htmlFor="lesson-room-input">Room</label>
                    <select id="lesson-room-input" value={roomReady ? roomDraft : '__choose-room__'} disabled={!roomReady || !displayAssignmentsReady || sessionState.isSaving || (roomControls && !!(sessionState.error || sessionState.conflict || sessionState.unsaved))}
                      onChange={event=>{setRoomDraft(event.target.value);setClassLimitError('');}}>
                      <option value="__choose-room__" disabled>Choose a room or No room</option>
                      <option value="">No room</option>
                      {modalSession?.roomId && !rooms.rooms.some(room=>room.id===modalSession.roomId && room.isActive) && <option value={modalSession.roomId} disabled>{rooms.rooms.find(room=>room.id===modalSession.roomId)?.name || 'Existing room'} (Archived — retained)</option>}
                      {rooms.rooms.filter(room=>room.isActive).map(room=><option key={room.id} value={room.id}>{room.name}</option>)}
                    </select>
                    {!roomReady && <p role="alert">Room assignments are not confirmed. Reload the timetable before saving.</p>}
                    {classLimitError && !isEditingClasses && <p role="alert">{classLimitError}</p>}
                  </>}

                  {sessionState.draftSetup ? <p className="lesson-modal-note">This screen places repeating lessons. Planning stays with individual dated lessons.</p> : <>
                  <label htmlFor="lesson-title-input">Title</label>
                  <input
                    id="lesson-title-input"
                    type="text"
                    value={titleDraft}
                    onChange={(event) => setTitleDraft(event.target.value)}
                    placeholder="e.g. Introduction to fractions"
                    autoComplete="off"
                  />

                  <label htmlFor="lesson-notes-input">Notes</label>
                  <textarea
                    id="lesson-notes-input"
                    className="lesson-modal-notes"
                    rows={4}
                    value={notesDraft}
                    onChange={(event) => setNotesDraft(event.target.value)}
                    placeholder="Room, equipment, reminders for this slot…"
                    maxLength={4000}
                  />

                  <div className="lesson-modal-bump-row">
                    <div className="lesson-modal-bump-actions">
                      <button
                        type="button"
                        className="lesson-modal-bump lesson-modal-bump--danger"
                        onClick={() => handlePullLessonsBackwardForClass()}
                        disabled={!modalSession}
                        aria-label="Pull lesson details left one step"
                      >
                        ×
                      </button>
                      <button
                        type="button"
                        className="lesson-modal-bump"
                        onClick={() => handlePushLessonsForwardForClass()}
                        disabled={!modalSession}
                        aria-label="Push lesson details right one step"
                      >
                        →
                      </button>
                    </div>
                    {lessonPushForwardError ? (
                      <p className="lesson-modal-note lesson-modal-note--warn" role="alert">
                        {lessonPushForwardError}
                      </p>
                    ) : null}
                    {lessonPushForwardSuccess ? (
                      <p className="lesson-modal-note visually-hidden" role="status">
                        {lessonPushForwardSuccess}
                      </p>
                    ) : null}
                  </div>

                  </>}
                  {placementEnabled && modalSession ? (
                    <div className="lesson-modal-secondary-actions" role="group" aria-label="Lesson placement actions">
                      <button type="button" className="lesson-modal-secondary" disabled={!removalSafe}
                        onClick={moveModalPlacement}>Move lesson</button>
                      <button type="button" className="lesson-modal-secondary lesson-modal-secondary--danger" disabled={!removalSafe}
                        onClick={removeModalPlacement}>Remove from timetable</button>
                    </div>
                  ) : null}
                  <div className="lesson-modal-actions">
                    <button type="button" className="lesson-modal-cancel" onClick={closeLessonModal}>
                      Cancel
                    </button>
                    <button type="submit" className="lesson-modal-save" disabled={!roomReady || !displayAssignmentsReady || sessionState.isSaving || (roomControls && !!(sessionState.error || sessionState.conflict || sessionState.unsaved))}>
                      Save
                    </button>
                  </div>
                </form>
              </div>
            </div>,
            document.body,
          )
        : null}
    </article>
  );
}
