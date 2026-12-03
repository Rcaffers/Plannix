import LoadingSpinner from './LoadingSpinner';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAcademicYear } from '../context/AcademicYearContext.jsx';
import { useClasses } from '../context/ClassContext.jsx';
import { useTimetableLayout } from '../context/TimetableLayoutContext.jsx';
import { fetchDatedTimetableSessions } from '../utils/timetableSessionApi.js';
import {plannerApi} from '../utils/plannerApi.js';
import {readEffectiveWeek,datedMorningSummary} from '../utils/effectiveSchedule.js';
import { eventApi } from '../utils/eventApi.js';
import { morningSummaryApi } from '../utils/morningSummaryApi.js';
import { serverManagedAuth, captureServerOperationContext, assertServerOperationContext } from '../utils/serverAuthTransport.js';
import { buildMorningSummary, londonToday, summaryDateInfo } from '../utils/morningSummary.js';
import { safeRequestReference } from '../utils/requestReference.js';
import { beginSetupGuidanceSave, finishSetupGuidanceSave } from '../utils/setupGuidance.js';
import './MorningSummaryPanel.css';

const DEFAULT_PREFERENCES = { enabled: false, deliveryTime: '07:00', revision: 0,
  academicYearId: null, lessonDetailConsent: false, eventTitleConsent: false };
const savedPreferences = result => ({ enabled:result.enabled, deliveryTime:result.deliveryTime,
  revision:result.revision, academicYearId:result.academicYearId ?? null,
  lessonDetailConsent:result.lessonDetailConsent === true,
  eventTitleConsent:result.eventTitleConsent === true });

export default function MorningSummaryPanel({ userId, organisationId, detailDevice = null,
  preferenceApi = morningSummaryApi,
  loadDated = fetchDatedTimetableSessions, listEvents = eventApi.list, readSchedule = plannerApi, previewTimeline = null }) {
  const year = useAcademicYear();
  const location = useLocation();
  const classes = useClasses();
  const layout = useTimetableLayout();
  const [date, setDate] = useState(() => londonToday());
  const [preferences, setPreferences] = useState({ userId: null, status: 'loading', value: DEFAULT_PREFERENCES, error: '', reference: '' });
  const [draft, setDraft] = useState(DEFAULT_PREFERENCES);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saveReference, setSaveReference] = useState('');
  const [savedNotice, setSavedNotice] = useState('');
  const [detailMessage, setDetailMessage] = useState('');
  const [detailUnknown, setDetailUnknown] = useState(false);
  const [preferenceRetry, setPreferenceRetry] = useState(0);
  const preferenceGeneration = useRef(0);
  const savingRef = useRef(false);
  const reloadingRef = useRef(false);
  const draftVersion = useRef(0);

  useEffect(() => {
    const ticket = ++preferenceGeneration.current;
    const controller = new AbortController();
    setPreferences({ userId, status: 'loading', value: DEFAULT_PREFERENCES, error: '', reference: '' });
    setDraft(DEFAULT_PREFERENCES); draftVersion.current++; setSaving(false); savingRef.current = false;
    reloadingRef.current = false; setReloading(false); setConflict(false); setReloadError('');
    setSaveError(''); setSaveReference(''); setSavedNotice('');
    setDetailMessage(''); setDetailUnknown(false);
    if (userId) preferenceApi.load(userId, { signal: controller.signal }).then(result => {
      if (ticket !== preferenceGeneration.current || controller.signal.aborted) return;
      const value = { enabled: result.enabled, deliveryTime: result.deliveryTime, revision: result.revision,
        academicYearId: result.academicYearId ?? null,
        lessonDetailConsent: result.lessonDetailConsent === true,
        eventTitleConsent: result.eventTitleConsent === true };
      setPreferences({ userId, status: 'ready', value, error: '', reference: '' });
      setDraft({ ...value, academicYearId: value.academicYearId || year.selectedAcademicYearId || null });
    }).catch(error => {
      if (ticket !== preferenceGeneration.current || controller.signal.aborted) return;
      setPreferences({ userId, status: 'error', value: DEFAULT_PREFERENCES,
        error: 'Could not load morning summary preferences.', reference: safeRequestReference(error) });
    });
    return () => { controller.abort(); preferenceGeneration.current++; };
  }, [userId, preferenceRetry, preferenceApi]);

  useEffect(() => {
    if (preferences.userId === userId && preferences.status === 'ready'
      && !preferences.value.academicYearId && year.selectedAcademicYearId) {
      setDraft(value => value.academicYearId ? value
        : { ...value, academicYearId: year.selectedAcademicYearId });
    }
  }, [preferences, userId, year.selectedAcademicYearId]);

  const currentPreferences = preferences.userId === userId ? preferences : { status: 'loading' };
  async function savePreferences() {
    if (savingRef.current || reloadingRef.current || conflict || currentPreferences.status !== 'ready' || !userId) return;
    savingRef.current = true; setSaving(true); setSaveError(''); setSaveReference(''); setSavedNotice('');
    const ticket = preferenceGeneration.current;
    const guidanceSave = beginSetupGuidanceSave(userId, 'notifications');
    // The general Save button only edits scheduling. Detail consent is granted
    // or withdrawn exclusively by its own clearly labelled action button.
    const value = { ...draft, revision: currentPreferences.value.revision,
      lessonDetailConsent: currentPreferences.value.lessonDetailConsent,
      eventTitleConsent: currentPreferences.value.eventTitleConsent };
    const version = draftVersion.current;
    try {
      const result = await preferenceApi.save(userId, value);
      if (ticket !== preferenceGeneration.current) return;
      const saved = { enabled: result.enabled, deliveryTime: result.deliveryTime, revision: result.revision,
        academicYearId: result.academicYearId,
        lessonDetailConsent: result.lessonDetailConsent === true,
        eventTitleConsent: result.eventTitleConsent === true };
      setPreferences({ userId, status: 'ready', value: saved, error: '', reference: '' });
      if (version === draftVersion.current) setDraft(saved);
      setSavedNotice('Morning summary preferences saved. Summaries are not active yet.');
      finishSetupGuidanceSave(guidanceSave);
    } catch (error) {
      if (ticket === preferenceGeneration.current) {
        if (error?.status === 409) {
          setConflict(true);
          setSaveError('Preferences changed elsewhere. Your choices are still here. Reload latest before saving.');
        } else setSaveError('Could not save morning summary preferences. Please retry.');
        setSaveReference(safeRequestReference(error));
      }
    } finally {
      if (ticket === preferenceGeneration.current) { savingRef.current = false; setSaving(false); }
    }
  }

  async function reloadPreferences() {
    if (!conflict || reloadingRef.current || savingRef.current || currentPreferences.status !== 'ready') return;
    const changed = draft.enabled !== currentPreferences.value.enabled
      || draft.deliveryTime !== currentPreferences.value.deliveryTime
      || draft.academicYearId !== currentPreferences.value.academicYearId;
    if (changed && !window.confirm('Discard your unsaved morning summary preference changes and reload latest?')) return;
    reloadingRef.current = true; setReloading(true); setReloadError('');
    const ticket = preferenceGeneration.current;
    const version = draftVersion.current;
    const controller = new AbortController();
    try {
      const result = await preferenceApi.load(userId, { signal: controller.signal });
      if (ticket !== preferenceGeneration.current) return;
      if (version !== draftVersion.current) {
        setReloadError('Preferences changed while reloading. Your choices are retained; reload latest again.');
        return;
      }
      const value = { enabled: result.enabled, deliveryTime: result.deliveryTime, revision: result.revision,
        academicYearId: result.academicYearId,
        lessonDetailConsent: result.lessonDetailConsent === true,
        eventTitleConsent: result.eventTitleConsent === true };
      setPreferences({ userId, status: 'ready', value, error: '', reference: '' });
      setDraft(value); setConflict(false); setSaveError(''); setSaveReference('');
    } catch (error) {
      if (ticket === preferenceGeneration.current) {
        setReloadError('Could not reload preferences. Your choices are retained. Please retry.');
        setSaveReference(safeRequestReference(error));
      }
    } finally {
      controller.abort();
      if (ticket === preferenceGeneration.current) { reloadingRef.current = false; setReloading(false); }
    }
  }

  const editDraft = update => {
    if (savingRef.current || reloadingRef.current || currentPreferences.status !== 'ready') return;
    draftVersion.current++;
    setDraft(value => ({ ...value, ...update }));
    setSavedNotice('');
  };

  async function toggleDetail(kind) {
    if (!serverManagedAuth || !detailDevice || !userId || savingRef.current
      || reloadingRef.current || conflict || currentPreferences.status !== 'ready') return;
    const field = kind === 'lesson' ? 'lessonDetailConsent' : 'eventTitleConsent';
    const desired = !currentPreferences.value[field];
    const choice = kind === 'lesson' ? 'Lesson-detail' : 'Event-title';
    if (desired && (!detailDevice.available || !detailDevice.bound
      || detailDevice.registered !== true || detailDevice.loading || detailDevice.busy)) return;
    let context;
    try { context = captureServerOperationContext(userId); }
    catch { setDetailUnknown(true);
      setDetailMessage('Your account session changed. Reload Notifications before trying again.'); return; }
    const ticket = preferenceGeneration.current;
    const stillCurrent = () => {
      assertServerOperationContext(context);
      if (ticket !== preferenceGeneration.current) throw new DOMException('Account changed.', 'AbortError');
    };
    savingRef.current = true; setSaving(true); setDetailMessage(''); setDetailUnknown(false);
    try {
      await detailDevice.perform(context, async deviceTicket => {
        const source = currentPreferences.value;
        const refreshDevice = async () => {
          try { await detailDevice.read(context,deviceTicket); stillCurrent(); return true; }
          catch { stillCurrent(); setDetailUnknown(true); return false; }
        };
        let saved;
        try {
          saved = await preferenceApi.save(userId, { ...source, [field]:desired },
            { operationContext:context });
        } catch {
          stillCurrent();
          try {
            const latest = savedPreferences(await preferenceApi.load(userId,{ operationContext:context }));
            stillCurrent();
            setPreferences({ userId, status:'ready', value:latest, error:'', reference:'' });
            setDraft(value => ({ ...value, lessonDetailConsent:latest.lessonDetailConsent,
              eventTitleConsent:latest.eventTitleConsent }));
            const deviceKnown = await refreshDevice();
            setDetailMessage(deviceKnown
              ? 'The account preference request was not confirmed. Current saved choices and device status were reloaded; try again if needed.'
              : 'The account preference request was not confirmed. Saved choices were reloaded, but device status is unknown. Reload Notifications before trying again.');
          } catch {
            stillCurrent(); setDetailUnknown(true);
            setDetailMessage('The account preference request could not be confirmed. Reload Notifications before trying again.');
          }
          return;
        }
        stillCurrent();
        let latest;
        try {
          latest = savedPreferences(await preferenceApi.load(userId,{ operationContext:context }));
          stillCurrent();
        } catch {
          stillCurrent(); setDetailUnknown(true);
          setDetailMessage('The account preference may have saved, but readback failed. Reload Notifications before trying again.');
          return;
        }
        setPreferences({ userId, status:'ready', value:latest, error:'', reference:'' });
        setDraft(value => ({ ...value, lessonDetailConsent:latest.lessonDetailConsent,
          eventTitleConsent:latest.eventTitleConsent }));
        if (latest.revision !== saved.revision || latest[field] !== desired) {
          const deviceKnown = await refreshDevice();
          setDetailMessage(deviceKnown
            ? 'Account preferences changed during this action. Current saved choices and device status are shown; no device policy was changed.'
            : 'Account preferences changed during this action. Device status is unknown; reload Notifications before trying again.');
          return;
        }
        if (!detailDevice.available) {
          setDetailMessage(`${choice} consent ${desired ? 'enabled' : 'withdrawn'} for this account. Detailed display is unavailable on this device while its server gate is off.`);
          return;
        }
        let policyError = false;
        try { await detailDevice.setPolicy(latest.lessonDetailConsent || latest.eventTitleConsent,
          context,deviceTicket); }
        catch { policyError = true; }
        stillCurrent();
        let actual;
        try { actual = await detailDevice.read(context,deviceTicket); stillCurrent(); }
        catch {
          stillCurrent(); setDetailUnknown(true);
          setDetailMessage(`${choice} consent ${desired ? 'enabled' : 'withdrawn'} for this account, but this device policy could not be confirmed. Reload Notifications before trying again.`);
          return;
        }
        if (!actual.bound) {
          setDetailMessage(`${choice} consent ${desired ? 'enabled' : 'withdrawn'} for this account, but this device binding is stale. Use Disable on this device, then Enable notifications to reconnect.`);
        } else if (actual.enabled !== Boolean(latest.lessonDetailConsent || latest.eventTitleConsent)) {
          setDetailMessage(`${choice} consent ${desired ? 'enabled' : 'withdrawn'} for this account, but this device is not displaying details. If its policy is off, use “Enable details on this device”. If the binding is stale, use the reconnect steps above.`);
        } else {
          setDetailMessage(policyError
            ? 'The device request was uncertain, but readback confirms the current consent and display state.'
            : 'Account consent and this device’s detail state were saved and verified.');
        }
      });
    } catch {
      if (ticket === preferenceGeneration.current) {
        setDetailUnknown(true);
        setDetailMessage('This detail change could not be confirmed. Reload Notifications before trying again.');
      }
    } finally {
      if (ticket === preferenceGeneration.current) { savingRef.current = false; setSaving(false); }
    }
  }

  async function enableDeviceDetails() {
    if (!canRecoverDeviceDetails || savingRef.current || reloadingRef.current || conflict
      || detailDevice.loading || detailDevice.busy) return;
    let context;
    try { context = captureServerOperationContext(userId); }
    catch { setDetailUnknown(true); setDetailMessage('Your session changed. Reload Notifications before trying again.'); return; }
    const ticket = preferenceGeneration.current;
    const stillCurrent = () => {
      assertServerOperationContext(context);
      if (ticket !== preferenceGeneration.current) throw new DOMException('Account changed.', 'AbortError');
    };
    savingRef.current = true; setSaving(true); setDetailMessage('Enabling details on this device…');
    try {
      await detailDevice.perform(context, async deviceTicket => {
        // Read saved consent; never save preferences or register a subscription here.
        const latest = savedPreferences(await preferenceApi.load(userId, {operationContext:context}));
        stillCurrent();
        setPreferences({userId, status:'ready', value:latest, error:'', reference:''});
        const before = await detailDevice.read(context,deviceTicket);
        stillCurrent();
        if (!latest.enabled || !latest.academicYearId || !(latest.lessonDetailConsent || latest.eventTitleConsent)) {
          setDetailMessage('Saved notification preferences no longer allow details. No device policy was enabled.');
          return;
        }
        if (!before.subscribed || !before.bound) {
          setDetailMessage('This device binding changed. No device policy was enabled. Reload Notifications to check its status.');
          return;
        }
        if (typeof before.serverEnabled !== 'boolean') {
          setDetailUnknown(true);
          setDetailMessage('This device policy could not be verified. Reload Notifications before trying again. No policy request was sent.');
          return;
        }
        let uncertain = false;
        // An already enabled policy needs only readiness verification, never a new write.
        if (!before.serverEnabled) {
          try { await detailDevice.setPolicy(true,context,deviceTicket, {
            installationVersion:before.installationVersion, policyVersion:before.policyVersion }); }
          catch { uncertain = true; }
        }
        stillCurrent();
        const actual = await detailDevice.read(context,deviceTicket);
        stillCurrent();
        if (actual.bound && actual.serverEnabled && actual.enabled) {
          setDetailMessage(uncertain
            ? 'The request was uncertain, but readback confirms details are enabled and ready on this device. Account settings were not changed.'
            : 'Details are enabled and ready on this device. Account settings were not changed.');
        } else {
          setDetailMessage(actual.serverEnabled
            ? 'This device policy is enabled, but worker readiness could not be confirmed. Retry notification status; account settings were not changed.'
            : 'Details were not confirmed ready on this device. Current device status is shown; account settings were not changed. No request was retried.');
        }
      });
    } catch {
      if (ticket === preferenceGeneration.current) {
        setDetailUnknown(true);
        setDetailMessage('This device change could not be confirmed. Reload Notifications to check before trying again. Account settings were not changed.');
      }
    } finally {
      if (ticket === preferenceGeneration.current) { savingRef.current = false; setSaving(false); }
    }
  }

  const detailPreferences = currentPreferences.value || DEFAULT_PREFERENCES;
  const canRecoverDeviceDetails = serverManagedAuth && currentPreferences.status === 'ready'
    && detailPreferences.enabled && Boolean(detailPreferences.academicYearId)
    && (detailPreferences.lessonDetailConsent || detailPreferences.eventTitleConsent)
    && detailDevice?.available && detailDevice.registered === true && detailDevice.bound
    && detailDevice.policyEnabled === false && !detailUnknown;

  const accountDetails = detailPreferences.lessonDetailConsent && detailPreferences.eventTitleConsent
    ? 'Lesson details and event titles enabled'
    : detailPreferences.lessonDetailConsent ? 'Lesson details enabled'
      : detailPreferences.eventTitleConsent ? 'Event titles enabled' : 'Details disabled';
  const detailStatus = currentPreferences.status !== 'ready' || detailDevice?.loading
    ? 'Checking details…' : saving || reloading ? 'Updating details…'
      : detailUnknown ? 'Detail status could not be verified'
        : accountDetails === 'Details disabled' ? accountDetails
          : detailDevice?.enabled ? accountDetails
            : !detailDevice?.available ? `${accountDetails} for this account; detailed display is unavailable on this server`
              : detailDevice.registered === false ? `${accountDetails} for this account; notifications are off on this device`
                : detailDevice.registered !== true ? `${accountDetails} for this account; this device's subscription status is unverified`
                : !detailDevice.bound ? `${accountDetails} for this account; this device needs reconnecting`
                  : detailDevice.policyEnabled === false ? `${accountDetails} for this account; this device's detail policy is off`
                    : detailDevice.policyEnabled === true && detailDevice.selectorCurrent === false
                      ? `${accountDetails} for this account; this device's detail setup needs reconnecting`
                      : `${accountDetails} for this account; this device's detail status is unverified`;

  const selectedYear = year.selectedAcademicYearId && year.academicYear?.id === year.selectedAcademicYearId
    && !year.isLoading ? year.academicYear : null;
  const initialEligibility = selectedYear ? summaryDateInfo(date,{...selectedYear,holidays:[]}) : null;
  const ready = Boolean(userId && organisationId && selectedYear && initialEligibility?.eligible && !year.error);
  const scope = ready ? JSON.stringify([userId, organisationId, year.selectedAcademicYearId, date, layout.timetableId,
    layout.revision, classes.revision, selectedYear.holidays]) : '';
  const [preview, setPreview] = useState({ scope: '', status: 'idle', summary: null, reference: '' });
  const [previewRetry, setPreviewRetry] = useState(0);
  const previewGeneration = useRef(0);
  const linkedParams = new URLSearchParams(location.search);
  const linkedRef = linkedParams.get('summaryRef');
  const linkedScope = linkedRef && userId ? JSON.stringify([userId, linkedRef]) : '';
  const [linked, setLinked] = useState({ scope: '', status: 'idle', summary: null, reference: '' });
  const [linkedRetry, setLinkedRetry] = useState(0);
  const linkedGeneration = useRef(0);
  const linkedActive = linked.scope === linkedScope ? linked
    : { scope: linkedScope, status: linkedScope ? 'loading' : 'idle', summary: null, reference: '' };

  useEffect(() => {
    const ticket = ++linkedGeneration.current;
    const controller = new AbortController();
    setLinked({ scope: linkedScope, status: linkedScope ? 'loading' : 'idle', summary: null, reference: '' });
    if (linkedScope) preferenceApi.day(userId, linkedRef, { signal: controller.signal })
      .then(summary => {
        if (ticket === linkedGeneration.current && !controller.signal.aborted)
          setLinked({ scope: linkedScope, status: 'ready', summary, reference: '' });
      }).catch(error => {
        if (ticket === linkedGeneration.current && !controller.signal.aborted)
          setLinked({ scope: linkedScope, status: 'error', summary: null, reference: safeRequestReference(error) });
      });
    return () => { controller.abort(); linkedGeneration.current++; };
  }, [linkedScope, linkedRetry, preferenceApi]);
  const active = preview.scope === scope ? preview : { scope, status: scope ? 'loading' : 'idle', summary: null, reference: '' };
  const eligibility = active.status === 'closed' ? active.summary : initialEligibility;

  useEffect(() => {
    const ticket = ++previewGeneration.current;
    const controller = new AbortController();
    setPreview({ scope, status: scope ? 'loading' : 'idle', summary: null, reference: '' });
    if (scope) (async()=>{
      const source=await readEffectiveWeek({scope:{userId,organisationId,academicYearId:year.selectedAcademicYearId},monday:initialEligibility.monday,read:readSchedule,signal:controller.signal,timelineId:previewTimeline});
      if(source.kind==='dated'){
        const events=await listEvents(year.selectedAcademicYearId,{from:date,to:date,signal:controller.signal});
        return datedMorningSummary({week:source.week,date,events:events.events});
      }
      const legacyEligibility=summaryDateInfo(date,selectedYear);
      if(!legacyEligibility.eligible)return legacyEligibility;
      if(!layout.isPersisted||!layout.timetableId||layout.isLoading||!classes.isLoaded||classes.isLoading||layout.error||classes.error)return {...legacyEligibility,pendingLayout:true};
      const [dated,eventResult]=await Promise.all([
        loadDated({organisationId,academicYearId:year.selectedAcademicYearId,timetableId:layout.timetableId,weekStartDate:initialEligibility.monday},{signal:controller.signal}),
        listEvents(year.selectedAcademicYearId,{from:date,to:date,signal:controller.signal}),
      ]);
      return buildMorningSummary({date,dated,periods:layout.periods,classes:classes.authoritativeEntries,events:eventResult.events,weeks:layout.weeks});
    })().then(summary=>{
      if(ticket!==previewGeneration.current||controller.signal.aborted)return;
      setPreview({scope,status:summary.pendingLayout?'idle':summary.eligible===false?'closed':'ready',summary,reference:''});
    }).catch(error => {
      if (ticket !== previewGeneration.current || controller.signal.aborted) return;
      setPreview({ scope, status: 'error', summary: null, reference: safeRequestReference(error) });
    });
    return () => { controller.abort(); previewGeneration.current++; };
  }, [scope, previewRetry]);

  return <div className="morning-summary">
    {linkedScope ? <section aria-labelledby="morning-linked-heading">
      <h2 id="morning-linked-heading" className="settings-section-title">Notification day{linkedActive.status === 'ready' ? `: ${linkedActive.summary.date}` : ''}</h2>
      {linkedActive.status === 'error' ? <div className="settings-error" role="alert"><p>Could not load this notification’s day. Access or school-day eligibility may have changed.</p>
        {linkedActive.reference ? <p>Support reference: <code>{linkedActive.reference}</code></p> : null}
        <button type="button" className="settings-reset" onClick={() => setLinkedRetry(value => value + 1)}>Retry daily summary</button></div> : null}
      <p className="visually-hidden" role="status" aria-live="polite">{linkedActive.status === 'loading' ? 'Loading notification day.' : ''}</p>
      {linkedActive.status === 'ready' ? <div className="morning-preview-content">
        <p>Week {linkedActive.summary.week}</p>
        <h3>Teaching periods</h3>
        <ol className="morning-lessons">{linkedActive.summary.lessons.map(lesson => <li key={lesson.period}>
          <strong>{lesson.period}</strong> — {lesson.isPpa ? 'PPA' : <>{lesson.className}{lesson.title ? ` — ${lesson.title}` : ' — Untitled lesson'}</>}
        </li>)}</ol>
        <h3>Events</h3>
        {linkedActive.summary.events.length ? <ul className="morning-events">{linkedActive.summary.events.map(event => <li key={event.id}>
          <strong>{event.title}</strong> — {event.startTime === null ? 'All day' : `${event.startTime}–${event.endTime}`}{event.location ? ` · ${event.location}` : ''}
        </li>)}</ul> : <p>No events for this date.</p>}
      </div> : null}
    </section> : null}
    <section aria-labelledby="morning-preferences-heading">
      <h2 id="morning-preferences-heading" className="settings-section-title">Morning summary preferences</h2>
      {currentPreferences.status==='loading'&&<LoadingSpinner label="Loading morning summary preferences…"/>}
      <p className="settings-hint"><strong>Morning summaries are not active yet.</strong> These preferences do not schedule or send notifications.</p>
      <p className="settings-hint">Delivery time uses Europe/London, including clock changes. It is separate from this device’s notification subscription.</p>
      <p className="settings-hint">Changing the academic year selected in Settings does not change the saved notification year. Save these preferences again to confirm a new year.</p>
      {currentPreferences.status === 'error' ? <div className="settings-error" role="alert"><p>{currentPreferences.error}</p>
        {currentPreferences.reference ? <p>Support reference: <code>{currentPreferences.reference}</code></p> : null}
        <button type="button" className="settings-reset" onClick={() => setPreferenceRetry(value => value + 1)}>Retry preferences</button></div> : null}
      <div className="morning-preference-controls">
        <label className="morning-opt-in"><input type="checkbox" checked={draft.enabled}
          disabled={currentPreferences.status !== 'ready' || saving || reloading}
          onChange={event => editDraft({ enabled: event.target.checked })} />
          Opt in to morning summaries when this feature becomes active</label>
        <div className="settings-field"><label htmlFor="morning-delivery-time">Preferred delivery time (Europe/London)</label>
          <input id="morning-delivery-time" type="time" value={draft.deliveryTime}
            disabled={currentPreferences.status !== 'ready' || saving || reloading}
            onChange={event => editDraft({ deliveryTime: event.target.value })} /></div>
        <div className="settings-field"><label htmlFor="morning-academic-year">Notification academic year</label>
          <select id="morning-academic-year" value={draft.academicYearId || ''}
            disabled={currentPreferences.status !== 'ready' || saving || reloading}
            onChange={event => editDraft({ academicYearId: event.target.value || null })}>
            <option value="">Choose an academic year</option>
            {year.academicYears.map(item => <option key={item.id} value={item.id}>{item.label || item.name}</option>)}
          </select></div>
        <p className="settings-hint">Saved notification year: <strong>{year.academicYears.find(item => item.id === currentPreferences.value?.academicYearId)?.label || 'Not confirmed'}</strong></p>
        <button type="button" className="settings-save" disabled={currentPreferences.status !== 'ready' || saving || reloading || conflict
          || !draft.academicYearId}
          onClick={savePreferences}>Save preferences</button>
      </div>
      {saveError ? <div className="settings-error" role="alert"><p>{saveError}</p>
        {reloadError ? <p>{reloadError}</p> : null}
        {saveReference ? <p>Support reference: <code>{saveReference}</code></p> : null}
        {conflict ? <button type="button" className="settings-reset" disabled={reloading || saving}
          onClick={reloadPreferences}>Reload latest</button> : null}</div> : null}
      <p className="visually-hidden" role="status" aria-live="polite">{currentPreferences.status === 'loading'
        ? 'Loading morning summary preferences.' : reloading ? 'Reloading morning summary preferences.'
          : saving ? 'Saving morning summary preferences.' : savedNotice}</p>
    </section>
    {serverManagedAuth && detailDevice ? <section aria-labelledby="morning-detail-heading" className="morning-notification-details">
      <h2 id="morning-detail-heading" className="settings-section-title">Morning notification details</h2>
      <p role="status" aria-live="polite"><strong>{detailStatus}</strong></p>
      <p className="settings-hint">Lesson and class names or event titles may appear on lock screens and connected watches. Displayed notifications cannot be recalled.</p>
      <p className="settings-hint">Changing either consent affects this account across devices. Enabling display applies only to this device.</p>
      {!detailDevice.available ? <p className="settings-hint">Detailed display is unavailable on this server. Account consent can still be withdrawn.</p> : null}
      {detailDevice.registered === true && !detailDevice.bound ? <p className="settings-error" role="alert">
        This subscription needs reconnecting for the current session. Use “Disable on this device” above, then “Enable notifications”.
      </p> : null}
      {currentPreferences.status === 'ready' && accountDetails !== 'Details disabled'
        && detailDevice.bound && !detailDevice.enabled && !detailUnknown && !detailDevice.loading
        && detailDevice.available ? <p className="settings-hint">Your account consent is saved, but this device is not ready to display details. If its detail policy is off, use “Enable details on this device” below. Otherwise use “Retry notification status” above to check readiness. If its session binding needs reconnecting, use the device controls above.</p> : null}
      {canRecoverDeviceDetails ? <div className="morning-detail-actions">
        <button type="button" className="settings-save"
          disabled={saving || reloading || conflict || detailDevice.loading || detailDevice.busy}
          onClick={enableDeviceDetails}>Enable details on this device</button>
        <p className="settings-hint">Uses your saved account consents. This enables only this device; other devices and saved preferences stay unchanged.</p>
      </div> : null}
      <div className="morning-detail-actions">
        {['lesson','event'].map(kind => {
          const field = kind === 'lesson' ? 'lessonDetailConsent' : 'eventTitleConsent';
          const enabled = detailPreferences[field] === true;
          const label = kind === 'lesson' ? 'lesson details' : 'event titles';
          return <button key={kind} type="button" className={enabled ? 'settings-reset' : 'settings-save'}
            disabled={currentPreferences.status !== 'ready' || saving || reloading || conflict
              || detailDevice.loading || detailDevice.busy || detailUnknown
              || (!enabled && (!detailDevice.available || !detailDevice.bound || detailDevice.registered !== true))}
            onClick={() => toggleDetail(kind)}>{enabled ? 'Disable' : 'Enable'} {label}</button>;
        })}
      </div>
      {detailMessage ? <p className="settings-hint" role="alert">{detailMessage}</p> : null}
    </section> : null}
    <section aria-labelledby="morning-preview-heading">
      <h2 id="morning-preview-heading" className="settings-section-title">Daily summary preview</h2>
      <p className="settings-hint">Read-only preview for the academic year selected in Settings. No summary is sent.</p>
      <div className="settings-field"><label htmlFor="morning-preview-date">Preview date (Europe/London)</label>
        <input id="morning-preview-date" type="date" value={date} onChange={event => setDate(event.target.value)} /></div>
      {!selectedYear ? <p role="status">Select a saved academic year in <Link to="/settings/academic-year">Settings</Link> to preview a summary.</p> : null}
      {selectedYear ? <p className="settings-hint">Academic year: <strong>{selectedYear.label}</strong></p> : null}
      {selectedYear && !eligibility?.eligible ? <p role="status">No morning summary — {eligibility.reason}</p> : null}
      {selectedYear && eligibility?.eligible && active.summary?.pendingLayout && !layout.isLoading ? <p role="status">Save a timetable layout before previewing a summary.</p> : null}
      {year.error || layout.error || classes.error ? <div className="settings-error" role="alert"><p>{year.error || layout.error || classes.error}</p>
        {year.requestReference || layout.requestReference || classes.requestReference ? <p>Support reference: <code>{year.requestReference || layout.requestReference || classes.requestReference}</code></p> : null}
        {layout.error ? <button type="button" className="settings-reset" onClick={layout.reload}>Retry timetable</button> : null}
        {classes.error ? <button type="button" className="settings-reset" onClick={classes.reload}>Retry classes</button> : null}</div> : null}
      {active.status === 'error' ? <div className="settings-error" role="alert"><p>Could not load the daily summary preview. No lesson information is shown.</p>
        {active.reference ? <p>Support reference: <code>{active.reference}</code></p> : null}
        <button type="button" className="settings-reset" onClick={() => setPreviewRetry(value => value + 1)}>Retry preview</button></div> : null}
      <p className="visually-hidden" role="status" aria-live="polite">{active.status === 'loading' ? 'Loading daily summary preview.'
        : active.status === 'ready' ? 'Daily summary preview loaded.' : ''}</p>
      {active.status === 'ready' ? <div className="morning-preview-content">
        <p><strong>{date}</strong> · Week {active.summary.week}</p>
        <h3>Teaching periods</h3>
        {active.summary.lessons.length ? <ol className="morning-lessons">{active.summary.lessons.map(lesson =>
          <li key={lesson.period}><strong>{lesson.period}</strong> — {lesson.isPpa ? 'PPA'
            : <>{lesson.className}{lesson.title ? ` — ${lesson.title}` : ' — Untitled lesson'}</>}</li>)}</ol>
          : <p>No teaching periods configured for this date.</p>}
        <h3>Events</h3>
        {active.summary.events.length ? <ul className="morning-events">{active.summary.events.map(event =>
          <li key={event.id}><strong>{event.title}</strong> — {event.startTime === null ? 'All day'
            : `${event.startTime}–${event.endTime}`}{event.location ? ` · ${event.location}` : ''}</li>)}</ul>
          : <p>No events for this date.</p>}
      </div> : null}
    </section>
  </div>;
}
