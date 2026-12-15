import LessonTitleCsv from '../components/LessonTitleCsv.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAcademicYear } from '../context/AcademicYearContext.jsx';
import { useClasses } from '../context/ClassContext.jsx';
import { useTimetableLayout } from '../context/TimetableLayoutContext.jsx';
import { useTimetableSessions } from '../context/TimetableSessionContext.jsx';
import { fetchDatedTimetableSessions, fetchRecurringTimetableSessions } from '../utils/timetableSessionApi.js';
import {plannerApi} from '../utils/plannerApi.js';
import {readEffectiveWeek,coherentEffectiveWeeks,datedClasses,datedMonitorRows} from '../utils/effectiveSchedule.js';
import { safeRequestReference } from '../utils/requestReference.js';
import { buildClassMonitor, activeClassMonitorRows, isPastClassMonitorRow, londonCalendarToday, reportDateError, reportMondays, mondayFor } from '../utils/classMonitor.js';
import { buildClassMonitorWorkbook, classMonitorFilename } from '../utils/classMonitorWorkbook.js';
import '../components/ProjectCard.css';
import './Settings.css';
import './Reports.css';

const dateLabel = ymd => {
  const [year, month, day] = ymd.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
    .format(new Date(year, month - 1, day, 12));
};
const REPORT_LIMITATIONS = 'Read-only lessons from the saved dated timetable. Published lessons use the schedule and labels saved for each date.';

async function loadDatedWeeks(scope, mondays, signal) {
  const weeks = new Array(mondays.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, mondays.length) }, async () => {
    while (next < mondays.length) {
      signal.throwIfAborted();
      const index = next++;
      weeks[index] = await fetchDatedTimetableSessions({ ...scope, weekStartDate: mondays[index] }, { signal });
    }
  }));
  return weeks;
}

const systemClock = () => new Date();

export default function Reports({ user, clock = systemClock, readSchedule = plannerApi, previewTimeline = null, titleImportApi }) {
  const { academicYear, selectedAcademicYearId, isLoading: yearLoading, error: yearError,
    requestReference: yearReference } = useAcademicYear();
  const classes = useClasses();
  const layout = useTimetableLayout();
  const sessions = useTimetableSessions();
  const [selection, setSelection] = useState({ yearId: null, classId: '' });
  const [dates, setDates] = useState({ yearId: null, from: '', to: '' });
  const [retry, setRetry] = useState(0);
  const titlesApplied = useCallback(() => setRetry(value => value + 1), []);
  const [lessonDisplay, setLessonDisplay] = useState({ scope:'', hidePast:true });
  const [result, setResult] = useState({ scope: '', status: 'idle', rows: [], error: null });
  const [exportError, setExportError] = useState({ scope: '', message: '' });
  const [today, setToday] = useState(() => londonCalendarToday(clock()));
  const generation = useRef(0);
  const yearId = selectedAcademicYearId;
  const yearReady = Boolean(yearId && academicYear?.id === yearId && !yearLoading);
  const effectiveClasses = result.dataScope?.startsWith(`${user?.id}:${user?.organisationId}:${yearId}:`) && result.kind === 'dated' ? result.classes : null;
  const savedClasses = effectiveClasses || (classes.isLoaded ? (classes.authoritativeEntries || []).filter(entry => entry.id) : []);
  const classId = selection.yearId === yearId && savedClasses.some(entry => entry.id === selection.classId)
    ? selection.classId : '';
  const from = dates.yearId === yearId ? dates.from : academicYear?.startDate || '';
  const to = dates.yearId === yearId ? dates.to : academicYear?.endDate || '';
  const dateError = yearReady ? reportDateError(from, to, academicYear) : '';
  const scope = user?.id && user.organisationId && yearReady && !dateError
    ? `${user.id}:${user.organisationId}:${yearId}:${layout.timetableId}:${layout.revision}:${sessions.revision}:${classes.revision}:${classId}:${from}:${to}:${JSON.stringify(academicYear.holidays)}` : '';
  const active = result.scope === scope ? {...result,status:classId?result.status:'idle', rows:result.kind === 'dated' ? datedMonitorRows({weeks:result.weeks,classId,from,to}) : result.rows} : { scope, status: scope ? 'loading' : 'idle', rows: [], error: null };
  const displayScope = `${user?.id || ''}:${user?.organisationId || ''}:${yearId || ''}:${classId}`;
  const hidePast = lessonDisplay.scope !== displayScope || lessonDisplay.hidePast;
  const reportRows = activeClassMonitorRows(active.rows);
  const displayedRows = hidePast ? reportRows.filter(row => !isPastClassMonitorRow(row, today)) : reportRows;
  const selectedClass = savedClasses.find(entry => entry.id === classId);
  const canUseReport = Boolean(scope && selectedClass && active.status === 'ready' && !dateError
    && !yearError && (active.kind === 'dated' || (!classes.error && !layout.error && !classes.isLoading && !layout.isLoading)));
  const patternScope = useMemo(() => ({ organisationId: user?.organisationId, academicYearId: yearId,
    timetableId: layout.timetableId }), [user?.organisationId, yearId, layout.timetableId]);

  useEffect(() => {
    setLessonDisplay({ scope:displayScope, hidePast:true });
  }, [displayScope]);

  useEffect(() => {
    setToday(londonCalendarToday(clock()));
    const timer = window.setInterval(() => setToday(londonCalendarToday(clock())), 60000);
    return () => window.clearInterval(timer);
  }, [clock]);

  useEffect(() => {
    setSelection({ yearId, classId: '' });
    setDates({ yearId, from: academicYear?.id === yearId ? academicYear.startDate : '',
      to: academicYear?.id === yearId ? academicYear.endDate : '' });
    setResult({ scope: '', status: 'idle', rows: [], error: null });
    setExportError({ scope: '', message: '' });
  }, [yearId, academicYear?.startDate, academicYear?.endDate]);

  useEffect(() => {
    const current = ++generation.current;
    const controller = new AbortController();
    if (!scope) return () => { generation.current += 1; controller.abort(); };
    setResult(previous=>({...previous,scope,status:'loading',rows:[],error:null}));
    // Frozen closures must not be pre-filtered by today's editable calendar.
    const mondays = reportMondays(from, to, {...academicYear,holidays:[]});
    // Even a weekend-only range needs an explicit source decision. Keep the
    // legacy report's empty weekday request list separate from that decision.
    const readMondays=mondays.length?mondays:[mondayFor(from)];
    const readScope={userId:user.id,organisationId:user.organisationId,academicYearId:yearId};
    (async()=>{
      const sources=[];
      // Bounded fanout; every week must confirm the same selection/revision.
      for(let i=0;i<readMondays.length;i+=4)sources.push(...await Promise.all(readMondays.slice(i,i+4).map(monday=>readEffectiveWeek({scope:readScope,monday,read:readSchedule,signal:controller.signal,timelineId:previewTimeline}))));
      coherentEffectiveWeeks(sources);
      if(sources[0]?.kind==='dated'){
        const weeks=sources.map(s=>s.week);
        return {kind:'dated',weeks,classes:datedClasses(weeks),rows:[],dataScope:`${user.id}:${user.organisationId}:${yearId}:${from}:${to}`};
      }
      if(!classId)return {kind:'legacy',rows:[]};
      if(!classes.isLoaded||!layout.isPersisted||!layout.timetableId||classes.error||layout.error)throw Error('Complete report data is unavailable.');
      const [recurring,datedWeeks]=await Promise.all([
        mondays.length?fetchRecurringTimetableSessions(patternScope,{signal:controller.signal}):Promise.resolve({weeks:[]}),
        loadDatedWeeks(patternScope,mondays,controller.signal),
      ]);
      if(datedWeeks.some(week=>week.revision!==recurring.revision))throw Error('The timetable changed.');
      return {kind:'legacy',rows:buildClassMonitor({year:academicYear,from,to,classId,datedWeeks,recurringWeeks:recurring.weeks,periods:layout.periods})};
    })().then(data=>{
      if(generation.current!==current||controller.signal.aborted)return;
      setResult(previous=>({scope,status:'ready',...data,...(data.kind==='dated'?{classes:[...new Map([...(classes.authoritativeEntries||[]),...(previous.dataScope?.startsWith(`${user.id}:${user.organisationId}:${yearId}:`)?previous.classes||[]:[]),...data.classes].map(entry=>[entry.id,entry])).values()]}:{}),error:null}));
    }).catch(error => {
      if (generation.current !== current || controller.signal.aborted) return;
      controller.abort();
      setResult(previous=>({...previous,scope,status:'error',rows:[],error:safeRequestReference(error)}));
    });
    return () => { generation.current += 1; controller.abort(); };
  }, [scope, retry]);

  const exportExcel = () => {
    if (!canUseReport) return;
    setExportError({ scope: '', message: '' });
    try {
      const bytes = buildClassMonitorWorkbook({ rows: displayedRows, className: selectedClass.name,
        academicYear: academicYear.label, from, to, limitations: REPORT_LIMITATIONS });
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = classMonitorFilename(selectedClass.name, from, to);
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch {
      setExportError({ scope, message: 'Could not create the Excel file. Please try again.' });
    }
  };

  return <main className="settings-page reports-page"><div className="container settings-inner settings-inner--wide">
    <p className="settings-breadcrumb"><Link to="/">Home</Link><span aria-hidden> / </span>Reports</p>
    <h1 className="settings-title">Reports</h1>
    <div className="reports-tabs" role="group" aria-label="Report selection">
      <button type="button" className="classes-subnav-link is-active" aria-pressed="true">Class Monitor</button>
        {selectedClass&&active.kind==='dated'&&<LessonTitleCsv key={displayScope} scope={{userId:user.id,organisationId:user.organisationId,academicYearId:yearId,classId}} available={canUseReport&&active.kind==='dated'} onApplied={titlesApplied} api={titleImportApi}/>}
    </div>
    <div className="settings-timetable-form reports-card">
      <h2 className="settings-section-title">Class Monitor</h2>
      <p className="settings-hint">{REPORT_LIMITATIONS}</p>
      {!yearId ? <p role="status">Select an academic year in <Link to="/settings/academic-year">Settings</Link> to view a report.</p> : null}
      {yearError ? <div className="reports-error" role="alert"><p>{yearError}</p>{yearReference ? <p>Support reference: <code>{yearReference}</code></p> : null}</div> : null}
      {classes.error ? <div className="reports-error" role="alert"><p>{classes.error}</p>{classes.requestReference ? <p>Support reference: <code>{classes.requestReference}</code></p> : null}<button type="button" className="settings-reset" onClick={classes.reload}>Retry classes</button></div> : null}
      {layout.error ? <div className="reports-error" role="alert"><p>{layout.error}</p>{layout.requestReference ? <p>Support reference: <code>{layout.requestReference}</code></p> : null}<button type="button" className="settings-reset" onClick={layout.reload}>Retry timetable</button></div> : null}
      {yearReady && active.kind === 'legacy' && !layout.isLoading && !layout.isPersisted ? <p role="status">Save a timetable layout in Settings before viewing scheduled lessons.</p> : null}
      {yearReady ? <p className="reports-year">Academic year: <strong>{academicYear.label}</strong></p> : null}
      <div className="reports-filters">
        <div className="settings-field reports-class-filter"><label htmlFor="report-class">Class</label><select id="report-class" value={classId}
          disabled={!yearReady || (!effectiveClasses && (!classes.isLoaded || !layout.isPersisted))}
          onChange={event => setSelection({ yearId, classId: event.target.value })}>
          <option value="">Choose a class</option>{savedClasses.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select></div>
        <div className="settings-field reports-date-filter"><label htmlFor="report-from">From</label><input id="report-from" type="date" value={from}
          min={academicYear?.startDate || undefined} max={academicYear?.endDate || undefined} disabled={!yearReady}
          onChange={event => setDates({ yearId, from: event.target.value, to })} /></div>
        <div className="settings-field reports-date-filter"><label htmlFor="report-to">To</label><input id="report-to" type="date" value={to}
          min={academicYear?.startDate || undefined} max={academicYear?.endDate || undefined} disabled={!yearReady}
          onChange={event => setDates({ yearId, from, to: event.target.value })} /></div>
      </div>
      {dateError ? <p className="reports-error" role="alert">{dateError}</p> : null}
      <p className="visually-hidden" role="status" aria-live="polite">{active.status === 'loading' ? 'Loading Class Monitor…' : active.status === 'ready' ? 'Class Monitor loaded.' : ''}</p>
      {active.status === 'error' ? <div className="reports-error" role="alert"><p>Could not load Class Monitor. The selected dates and class are unchanged.</p>
        {active.error ? <p>Support reference: <code>{active.error}</code></p> : null}
        <button type="button" className="settings-reset" onClick={() => setRetry(value => value + 1)}>Retry report</button></div> : null}
      <div className="reports-actions">
        <button type="button" className="settings-reset" disabled={!canUseReport} onClick={exportExcel}>Export Excel</button>
        <button type="button" className="settings-reset" disabled={!canUseReport} onClick={() => { if (canUseReport) window.print(); }}>Print</button>
        <button type="button" className="settings-reset" disabled={!canUseReport} aria-pressed={hidePast}
          aria-controls="class-monitor-results" onClick={() => setLessonDisplay({ scope:displayScope, hidePast:!hidePast })}>
          {hidePast ? 'Show all lessons' : 'Hide past lessons'}
        </button>
      </div>
      {exportError.scope === scope && exportError.message ? <p className="reports-error" role="alert">{exportError.message}</p> : null}
      {canUseReport ? <div className="reports-print-header"><h1>Class Monitor</h1>
        <p><strong>Class:</strong> {selectedClass.name} · <strong>Academic year:</strong> {academicYear.label}</p>
        <p><strong>From:</strong> {dateLabel(from)} · <strong>To:</strong> {dateLabel(to)}</p>
        <p>{REPORT_LIMITATIONS}</p>
      </div> : null}
      {active.status === 'ready' ? <section id="class-monitor-results" className="reports-results" aria-label={`Class Monitor for ${selectedClass?.name || 'class'}`}>
        {hidePast && !displayedRows.some(row => row.type === 'lesson') ? <p role="status">No current or future lessons for this class in the selected dates.</p> : null}
        {!hidePast && !reportRows.length ? <p>No scheduled lessons or school closures for this class in the selected dates.</p> : null}
        {displayedRows.map((row, index) => ['holiday', 'school-unknown'].includes(row.type)
          ? <article className="reports-holiday" key={`holiday-${index}`}><h3>{row.type === 'school-unknown' ? `School holiday or closure — ${row.label}` : row.label}</h3>
            <p>{dateLabel(row.visibleStart)} – {dateLabel(row.visibleEnd)}{row.visibleStart !== row.startDate || row.visibleEnd !== row.endDate ? ' (portion in selected dates)' : ''}</p></article>
          : <article className={`reports-entry${row.type === 'closure' ? ' reports-entry--closure' : ''}`} key={`${row.date}-${row.periodId}-${row.sessionId || index}`}>
            <p className="reports-entry-date">{dateLabel(row.date)} · Period {row.periodOrder + 1}</p>
            {row.type === 'closure' ? <strong>Lesson not held — {row.label}</strong>
              : <div className={`lesson-card reports-lesson${isPastClassMonitorRow(row, today) ? ' reports-lesson--past' : ''}`}><strong className="session-class">{row.className || selectedClass?.name}</strong>
                {row.title ? <span className="session-lesson-title">{row.title}</span> : null}
                {row.notes ? <span className="session-lesson-notes">{row.notes}</span> : null}</div>}
          </article>)}
      </section> : null}
    </div>
  </div></main>;
}
