import { getSupabaseClient } from '../lib/supabase.js';
import { serverManagedAuth, serverAuthFetch, assertServerResponseCurrent,
  captureServerOperationContext, assertServerOperationContext } from './serverAuthTransport.js';
import { toClassRequestEntries } from './classPersistence.js';
import { CANONICAL_UUID, editableLayout, publicLayout } from './timetableLayoutPersistence.js';

/**
 * Resolves the API origin for fetch(). Vite bakes VITE_API_BASE_URL at build time—local .env values
 * like http://localhost:4000 break production (browser cannot reach your laptop). We also avoid
 * mixed content (https page → http API) and ignore loopback URLs when the page is not local.
 */
function computeApiBaseUrl() {
  let raw = import.meta.env?.VITE_API_BASE_URL;
  let trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (trimmed.endsWith('/')) {
    trimmed = trimmed.slice(0, -1);
  }

  if (typeof window !== 'undefined' && window.location) {
    const host = window.location.hostname;
    const pageIsLocal = host === 'localhost' || host === '127.0.0.1';

    if (trimmed) {
      const lower = trimmed.toLowerCase();
      const pointsAtLoopback =
        lower.includes('localhost') ||
        lower.includes('127.0.0.1') ||
        /:\/\/0\.0\.0\.0/.test(lower);
      if (!pageIsLocal && pointsAtLoopback) {
        trimmed = '';
      }
    }

    if (trimmed && window.location.protocol === 'https:') {
      try {
        const u = new URL(trimmed);
        if (u.protocol === 'http:') {
          u.protocol = 'https:';
          trimmed = `${u.origin}${u.pathname === '/' ? '' : u.pathname.replace(/\/$/, '')}`;
        }
      } catch {
        trimmed = '';
      }
    }
  }

  if (!trimmed) {
    return '';
  }

  try {
    const u = new URL(trimmed);
    const path = u.pathname === '/' ? '' : u.pathname.replace(/\/$/, '');
    return `${u.origin}${path}`;
  } catch {
    return '';
  }
}

export const API_BASE_URL = computeApiBaseUrl();

export const JSON_POST_HEADERS = {
  'Content-Type': 'application/json',
};

function isLikelyNetworkFailure(error) {
  if (!error) return false;
  if (error instanceof TypeError) return true;
  const msg = String(error.message || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('load failed') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed')
  );
}

/** Maps thrown fetch errors (e.g. Safari “Load failed”) to text that explains deployment/CORS. */
export function userFacingFetchErrorMessage(error, fallback) {
  if (isLikelyNetworkFailure(error)) {
    return (
      'Could not reach the Plannix server. Check your connection. ' +
      'On the live site: do not bake in a local API URL (remove VITE_API_BASE_URL from the build, or set it to your public https API). ' +
      'The API must allow this site in CORS (FRONTEND_ORIGIN) and use COOKIE_SECURE on https.'
    );
  }
  return String(error?.message || fallback || 'Something went wrong.');
}

export async function parseJsonSafe(response) {
  try {
    const payload = await response.json();
    assertServerResponseCurrent(response);
    return payload;
  } catch {
    assertServerResponseCurrent(response);
    return null;
  }
}

const CANONICAL_REQUEST_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export class ApiError extends Error {
  constructor(message, { status = 0, requestId = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.requestId = CANONICAL_REQUEST_ID.test(String(requestId || '')) ? requestId : null;
  }
}

export async function submitContactForm({ name, email, message }) {
  const response = await fetch(`${API_BASE_URL}/api/contact`, {
    method: 'POST',
    headers: JSON_POST_HEADERS,
    credentials: 'omit',
    body: JSON.stringify({ name, email, message }),
  });
  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    throw new Error(payload?.message || 'Could not send your message.');
  }
  return payload;
}

export async function fetchHolidayCountries() {
  const response = await fetch(`${API_BASE_URL}/holidays/countries`, {
    method: 'GET',
    credentials: 'omit',
  });
  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    throw new Error(payload?.message || 'Could not load country list.');
  }
  return Array.isArray(payload?.countries) ? payload.countries : [];
}

export async function resolveCountryFromCoordinates({ lat, lng }, { signal } = {}) {
  const params = new URLSearchParams({
    lat: String(lat),
    lng: String(lng),
  });
  const response = await fetch(`${API_BASE_URL}/holidays/resolve-country?${params.toString()}`, {
    signal,
    method: 'GET',
    credentials: 'omit',
  });
  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    throw new Error(payload?.message || 'Could not detect your country from location.');
  }
  return {
    countryCode: String(payload?.countryCode || '').toUpperCase(),
    countryName: String(payload?.countryName || '').trim(),
  };
}

export async function fetchPublicHolidays({ countryCode, year }, { signal } = {}) {
  const params = new URLSearchParams({
    country: String(countryCode || '').toUpperCase(),
    year: String(year),
  });
  const response = await fetch(`${API_BASE_URL}/holidays/public?${params.toString()}`, {
    signal,
    method: 'GET',
    credentials: 'omit',
  });
  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    throw new Error(payload?.message || 'Could not load public holidays.');
  }
  return Array.isArray(payload?.holidays) ? payload.holidays : [];
}

export async function deleteAccount({ password, accessToken, expectedSessionName,
  operationContext, fetchImpl = fetch }) {
  const options = {
    method: 'DELETE',
    credentials: 'omit',
    headers: {
      ...(serverManagedAuth ? {} : { Authorization: `Bearer ${accessToken}` }),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(serverManagedAuth ? { password, expectedSessionName } : { password }),
  };
  const response = serverManagedAuth
    ? await serverAuthFetch('/__stage3/auth/account', options,
      { fetchImpl, operationContext })
    : await fetchImpl(`${API_BASE_URL}/account`, options);
  if (response.status === 204) return;
  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    throw new ApiError(payload?.message || 'Could not delete account.', {
      status: response.status,
      requestId: response.headers.get('x-request-id'),
    });
  }
}

function publicClassEntry(value) {
  const id = canonicalUuid(value?.id, 'Class');
  const name = String(value?.name || '');
  const frequency = Number(value?.frequency);
  if (!name || !Number.isInteger(frequency) || frequency < 1 || frequency > 50) {
    throw new ApiError('The server returned invalid class data.');
  }
  if (Object.hasOwn(value, 'defaultRoomId') && value.defaultRoomId !== null) canonicalUuid(value.defaultRoomId, 'Default room');
  return { id, name, frequency, ...(Object.hasOwn(value, 'defaultRoomId') ? { defaultRoomId: value.defaultRoomId } : {}) };
}

export function createClassApi({
  fetchImpl = fetch,
  getSession = async () => {
    const client = getSupabaseClient();
    const { data, error } = await client.auth.getSession();
    if (error || !data?.session?.access_token) {
      throw new ApiError('Authentication is required.', { status: 401 });
    }
    const validation = await client.auth.getUser(data.session.access_token);
    if (validation.error || !validation.data?.user) {
      throw new ApiError('Authentication is required.', { status: 401 });
    }
    return data.session;
  },
} = {}) {
  async function request(path, options, fallback) {
    const operationContext = serverManagedAuth ? captureServerOperationContext() : null;
    let response;
    try {
      const session = serverManagedAuth ? null : await getSession();
      if (!serverManagedAuth && !session?.access_token) throw new ApiError('Authentication is required.', { status: 401 });
      const init = {
        ...options,
        credentials: 'omit',
        headers: { ...options?.headers, ...(serverManagedAuth ? {} : { Authorization: `Bearer ${session.access_token}` }) },
      };
      if (operationContext) assertServerOperationContext(operationContext);
      response = serverManagedAuth
        ? await serverAuthFetch(`${API_BASE_URL}${path}`, init, { fetchImpl, operationContext })
        : await fetchImpl(`${API_BASE_URL}${path}`, init);
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      if (error instanceof ApiError) throw error;
      throw new ApiError(fallback);
    }
    const payload = await parseJsonSafe(response);
    if (operationContext) assertServerOperationContext(operationContext);
    const requestId = response.headers?.get?.('x-request-id');
    if (!response.ok) {
      throw new ApiError(payload?.message || fallback, {
        status: response.status,
        requestId,
      });
    }
    const revision = Number(payload?.revision);
    if (!Number.isSafeInteger(revision) || revision < 0 || !Array.isArray(payload?.entries)) {
      throw new ApiError(fallback, { requestId });
    }
    return {
      revision,
      entries: payload.entries.map(publicClassEntry),
      requestId: CANONICAL_REQUEST_ID.test(String(requestId || '')) ? requestId : null,
    };
  }

  return {
    load(organisationId, academicYearId) {
      canonicalUuid(organisationId, 'Organisation');
      canonicalUuid(academicYearId, 'Academic year');
      const query = new URLSearchParams({ organisationId, academicYearId });
      return request(`/api/classes?${query}`, { method: 'GET' }, 'Could not load classes.');
    },
    save(organisationId, academicYearId, expectedRevision, entries) {
      canonicalUuid(organisationId, 'Organisation');
      canonicalUuid(academicYearId, 'Academic year');
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
        throw new ApiError('Class revision is invalid.');
      }
      let normalizedEntries;
      try {
        normalizedEntries = toClassRequestEntries(entries);
      } catch (error) {
        throw new ApiError(error.message || 'Class data is invalid.');
      }
      const body = { organisationId, academicYearId, expectedRevision, entries: normalizedEntries };
      return request('/api/classes', {
        method: 'PUT',
        headers: JSON_POST_HEADERS,
        body: JSON.stringify(body),
      }, 'Could not save classes.');
    },
  };
}

const classApi = createClassApi();
export const fetchClassCollection = (organisationId, academicYearId) =>
  classApi.load(organisationId, academicYearId);
export const saveClassCollection = (organisationId, academicYearId, expectedRevision, entries) =>
  classApi.save(organisationId, academicYearId, expectedRevision, entries);

export function createTimetableLayoutApi({ fetchImpl = fetch, getSession = async () => {
  const client = getSupabaseClient();
  const { data, error } = await client.auth.getSession();
  if (error || !data?.session?.access_token) throw new ApiError('Authentication is required.', { status: 401 });
  const validation = await client.auth.getUser(data.session.access_token);
  if (validation.error || !validation.data?.user) throw new ApiError('Authentication is required.', { status: 401 });
  return data.session;
} } = {}) {
  async function request(path, options, fallback) {
    const operationContext = serverManagedAuth ? captureServerOperationContext() : null;
    try {
      const session = serverManagedAuth ? null : await getSession();
      const init = {
        ...options, credentials: 'omit',
        headers: { ...options?.headers, ...(serverManagedAuth ? {} : { Authorization: `Bearer ${session.access_token}` }) },
      };
      const response = serverManagedAuth
        ? await serverAuthFetch(`${API_BASE_URL}${path}`, init, { fetchImpl, operationContext })
        : await fetchImpl(`${API_BASE_URL}${path}`, init);
      const payload = await parseJsonSafe(response);
      const requestId = response.headers?.get?.('x-request-id');
      if (!response.ok) throw new ApiError(payload?.message || fallback, { status: response.status, requestId });
      if(path.startsWith('/api/teaching-day')){
        const d=payload,l=d?.layout,expectedOrg=options.body?JSON.parse(options.body).organisationId:new URLSearchParams(path.split('?')[1]).get('organisationId');
        if(!d||typeof d.applicable!=='boolean'||typeof d.valid!=='boolean'||!Number.isSafeInteger(d.revision)||d.revision<0||d.valid!==!!l||d.organisationId!==expectedOrg
          ||(l&&(typeof l.name!=='string'||!l.name.trim()||!['one-week','two-week'].includes(l.cycle)||!Number.isInteger(l.periodsPerDay)||l.periodsPerDay<1||l.periodsPerDay>12||!Number.isInteger(l.periodLengthMinutes)||l.periodLengthMinutes<20||l.periodLengthMinutes>120||!Array.isArray(l.periods))))throw new ApiError('Could not confirm saved teaching-day settings.');
        return {...d,requestId};
      }
      return { layout: payload?.layout === null ? null : publicLayout(payload?.layout), requestId: CANONICAL_UUID.test(String(requestId || '')) ? requestId : null };
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      if (error instanceof ApiError) throw error;
      throw new ApiError(fallback);
    }
  }
  function ids(organisationId, academicYearId, timetableId) {
    canonicalUuid(organisationId, 'Organisation'); canonicalUuid(academicYearId, 'Academic year');
    if (timetableId) canonicalUuid(timetableId, 'Timetable');
  }
  return {
    teachingDay(organisationId){canonicalUuid(organisationId,'Organisation');return request('/api/teaching-day?'+new URLSearchParams({organisationId}),{method:'GET'},'Could not load teaching day.');},
    saveTeachingDay(organisationId,expectedRevision,layout){canonicalUuid(organisationId,'Organisation');if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0)throw new ApiError('Invalid teaching-day revision.');return request('/api/teaching-day',{method:'PUT',headers:JSON_POST_HEADERS,body:JSON.stringify({organisationId,expectedRevision,layout:editableLayout(layout)})},'Could not save teaching day.');},
    load(organisationId, academicYearId, timetableId = null) {
      ids(organisationId, academicYearId, timetableId);
      const query = new URLSearchParams({ organisationId, academicYearId });
      if (timetableId) query.set('timetableId', timetableId);
      return request(`/api/timetable/layout?${query}`, { method: 'GET' }, 'Could not load timetable layout.');
    },
    save(organisationId, academicYearId, timetableId, expectedRevision, layout) {
      ids(organisationId, academicYearId, timetableId);
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw new ApiError('Timetable revision is invalid.');
      const body = { organisationId, academicYearId, ...(timetableId ? { timetableId } : {}), expectedRevision, layout: editableLayout(layout) };
      return request('/api/timetable/layout', { method: 'PUT', headers: JSON_POST_HEADERS, body: JSON.stringify(body) }, 'Could not save timetable layout.');
    },
  };
}

const timetableLayoutApi = createTimetableLayoutApi();
export const fetchTeachingDay=(...args)=>timetableLayoutApi.teachingDay(...args);
export const saveTeachingDay=(...args)=>timetableLayoutApi.saveTeachingDay(...args);
export const fetchTimetableLayout = (...args) => timetableLayoutApi.load(...args);
export const saveTimetableLayout = (...args) => timetableLayoutApi.save(...args);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function canonicalUuid(value, label) {
  if (!UUID.test(String(value || ''))) throw new ApiError(`${label} is invalid.`);
  return value;
}

function publicHolidayType(value) {
  if (value === undefined) return 'school'; // Compatibility with older responses.
  if (!['school', 'public'].includes(value)) throw new ApiError('Could not read the holiday category.');
  return value;
}

function publicYear(value, withHolidays = false) {
  const year = {
    id: canonicalUuid(value?.id, 'Academic year'),
    label: String(value?.label || ''),
    startDate: DATE.test(String(value?.startDate || '')) ? value.startDate : '',
    endDate: DATE.test(String(value?.endDate || '')) ? value.endDate : '',
  };
  if (withHolidays) {
    if (!Array.isArray(value?.holidays)) throw new ApiError('Could not read saved holidays.');
    year.holidays = value.holidays.map((holiday) => ({
      id: canonicalUuid(holiday?.id, 'Holiday'),
      holidayType: publicHolidayType(holiday?.holidayType),
      label: String(holiday?.label || ''),
      startDate: DATE.test(String(holiday?.startDate || '')) ? holiday.startDate : '',
      endDate: DATE.test(String(holiday?.endDate || '')) ? holiday.endDate : '',
    }));
  }
  return year;
}

export function createAcademicYearApi({
  fetchImpl = fetch,
  getSession = async () => {
    const client = getSupabaseClient();
    const { data, error } = await client.auth.getSession();
    if (error) throw new ApiError('Authentication is required.', { status: 401 });
    const session = data?.session;
    if (!session?.access_token) throw new ApiError('Authentication is required.', { status: 401 });
    const validation = await client.auth.getUser(session.access_token);
    if (validation.error || !validation.data?.user) throw new ApiError('Authentication is required.', { status: 401 });
    return session;
  },
} = {}) {
  async function request(path, options, fallback) {
    const { operationContext: suppliedContext, ...requestOptions } = options;
    const operationContext = serverManagedAuth ? suppliedContext || captureServerOperationContext() : null;
    let response;
    try {
      const session = serverManagedAuth ? null : await getSession();
      if (!serverManagedAuth && !session?.access_token) throw new ApiError('Authentication is required.', { status: 401 });
      const init = {
        ...requestOptions,
        credentials: 'omit',
        headers: { ...options?.headers, ...(serverManagedAuth ? {} : { Authorization: `Bearer ${session.access_token}` }) },
      };
      response = serverManagedAuth
        ? await serverAuthFetch(`${API_BASE_URL}${path}`, init, { fetchImpl, operationContext })
        : await fetchImpl(`${API_BASE_URL}${path}`, init);
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      if (error instanceof ApiError) throw error;
      throw new ApiError(fallback);
    }
    const payload = await parseJsonSafe(response);
    const requestId = response.headers?.get?.('x-request-id');
    if (!response.ok) throw new ApiError(payload?.message || fallback, { status: response.status, requestId });
    return { payload, requestId: UUID.test(String(requestId || '')) ? requestId : null };
  }

  return {
    async list(organisationId) {
      canonicalUuid(organisationId, 'Organisation');
      const query = new URLSearchParams({ organisationId });
      const { payload, requestId } = await request(`/api/academic-years?${query}`, { method: 'GET' }, 'Could not load academic years.');
      return { academicYears: (Array.isArray(payload?.academicYears) ? payload.academicYears : []).map((year) => publicYear(year)), requestId };
    },
    async load(organisationId, academicYearId, { signal, operationContext } = {}) {
      canonicalUuid(organisationId, 'Organisation');
      canonicalUuid(academicYearId, 'Academic year');
      const query = new URLSearchParams({ organisationId, academicYearId });
      const { payload, requestId } = await request(`/api/academic-year?${query}`, { method: 'GET', signal, operationContext }, 'Could not load the academic year.');
      const plan = publicYear(payload?.plan, true);
      if (plan.id !== academicYearId) throw new ApiError('Could not read the academic year.');
      return { plan, requestId };
    },
    async save(organisationId, plan) {
      canonicalUuid(organisationId, 'Organisation');
      if (plan?.id) canonicalUuid(plan.id, 'Academic year');
      const { payload, requestId } = await request('/api/academic-year', {
        method: 'PUT', headers: JSON_POST_HEADERS, body: JSON.stringify({ organisationId, plan }),
      }, 'Could not save the academic year.');
      return { academicYearId: canonicalUuid(payload?.academicYearId, 'Academic year'), requestId };
    },
  };
}

const academicYearApi = createAcademicYearApi();
export const fetchAcademicYears = (organisationId) => academicYearApi.list(organisationId);
export const fetchAcademicYearPlan = (...args) => academicYearApi.load(...args);
export const saveAcademicYearPlan = (organisationId, plan) => academicYearApi.save(organisationId, plan);
