import { registerSavedCalendarRoutes } from './saved-calendar-routes.js';
import {TEACHING_DAY_REQUIRED} from './timetable-layout-routes.js';
import { holidayDuplicateKey } from '../../shared/holidayKey.js';
import { requireSupabaseAuth } from '../middleware/requireSupabaseAuth.js';
import { createRequestSupabaseClient } from '../supabase/client.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_NAME_LENGTH = 200;
const MAX_HOLIDAYS = 100;

function publicError(statusCode, message) {
  return Object.assign(new Error(message), { expose: true, statusCode });
}

function hasOnlyKeys(value, allowed) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every((key) => allowed.has(key));
}

function validUuid(value) {
  return typeof value === 'string' && UUID.test(value);
}

function validDate(value) {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

function validName(value) {
  return typeof value === 'string'
    && value.trim().length >= 1
    && value.trim().length <= MAX_NAME_LENGTH;
}

function validateQuery(query, requiredKeys) {
  const allowed = new Set(requiredKeys);
  if (!Object.keys(query || {}).every((key) => allowed.has(key))) {
    throw publicError(400, 'Unexpected query parameters are not allowed.');
  }
  for (const key of requiredKeys) {
    if (!validUuid(query?.[key])) {
      throw publicError(400, `${key} must be a valid UUID.`);
    }
  }
}

export function validateAcademicYearBody(body) {
  if (!hasOnlyKeys(body, new Set(['organisationId', 'plan']))) {
    throw publicError(400, 'Request body contains unexpected fields.');
  }
  if (!validUuid(body.organisationId)) {
    throw publicError(400, 'organisationId must be a valid UUID.');
  }
  const plan = body.plan;
  if (!hasOnlyKeys(plan, new Set(['id', 'label', 'startDate', 'endDate', 'holidays']))) {
    throw publicError(400, 'Academic-year plan contains unexpected fields.');
  }
  if (plan.id != null && !validUuid(plan.id)) {
    throw publicError(400, 'plan.id must be a valid UUID when supplied.');
  }
  if (!validName(plan.label)) {
    throw publicError(400, 'Academic-year label must contain between 1 and 200 characters.');
  }
  if (!validDate(plan.startDate) || !validDate(plan.endDate) || plan.endDate <= plan.startDate) {
    throw publicError(400, 'Academic-year dates are invalid.');
  }
  if (!Array.isArray(plan.holidays) || plan.holidays.length > MAX_HOLIDAYS) {
    throw publicError(400, 'holidays must be an array containing no more than 100 entries.');
  }

  const holidayIds = new Set();
  const holidayKeys = new Set();
  const holidays = plan.holidays.map((holiday) => {
    if (!hasOnlyKeys(holiday, new Set(['id', 'label', 'startDate', 'endDate', 'holidayType']))) {
      throw publicError(400, 'A holiday contains unexpected fields.');
    }
    if (Object.hasOwn(holiday, 'holidayType') && !['school', 'public'].includes(holiday.holidayType)) {
      throw publicError(400, 'Holiday category must be school or public.');
    }
    if (holiday.id != null && !validUuid(holiday.id)) {
      throw publicError(400, 'Holiday IDs must be valid UUIDs when supplied.');
    }
    if (holiday.id && holidayIds.has(holiday.id)) {
      throw publicError(400, 'Holiday IDs must be unique.');
    }
    if (holiday.id) holidayIds.add(holiday.id);
    if (!validName(holiday.label)) {
      throw publicError(400, 'Holiday labels must contain between 1 and 200 characters.');
    }
    if (!validDate(holiday.startDate) || !validDate(holiday.endDate)
      || holiday.endDate < holiday.startDate
      || holiday.startDate < plan.startDate || holiday.endDate > plan.endDate) {
      throw publicError(400, 'Holiday dates must fall within the academic year.');
    }
    const key = holidayDuplicateKey(holiday);
    if (holidayKeys.has(key)) throw publicError(400, 'A holiday with this name and date range already exists.');
    holidayKeys.add(key);
    return {
      ...(holiday.id ? { id: holiday.id } : {}),
      ...(Object.hasOwn(holiday, 'holidayType') ? { holiday_type: holiday.holidayType } : {}),
      name: holiday.label.trim(),
      start_date: holiday.startDate,
      end_date: holiday.endDate,
    };
  });

  return {
    organisationId: body.organisationId,
    academicYearId: plan.id || null,
    name: plan.label.trim(),
    startDate: plan.startDate,
    endDate: plan.endDate,
    holidays,
  };
}

function mapAcademicYear(row) {
  return {
    id: row.id,
    label: row.name,
    startDate: row.start_date,
    endDate: row.end_date,
  };
}

function mapHoliday(row) {
  if (!['school', 'public'].includes(row.holiday_type)) throw dataFailure('Could not load the academic year.');
  return {
    holidayType: row.holiday_type,
    id: row.id,
    label: row.name,
    startDate: row.start_date,
    endDate: row.end_date,
  };
}

function dataFailure(message) {
  return publicError(500, message);
}

export function registerAcademicYearRoutes({
  app,
  requireAuth = requireSupabaseAuth,
  createRequestClient = (auth) => createRequestSupabaseClient(auth),
} = {}) {
  registerSavedCalendarRoutes({app,requireAuth,createRequestClient});
  const datesRpc = (method, path, name, keys) => app[method](path, requireAuth, async (req,res,next)=>{
    res.set('Cache-Control','no-store');
    try {
      const b=method==='get'?req.query:req.body;
      if(!hasOnlyKeys(b,new Set(keys)) || keys.some(k=>!Object.hasOwn(b,k)) || keys.some(k=>['startDate','endDate'].includes(k)?!validDate(b[k]):!validUuid(b[k]))) throw publicError(400,'Invalid academic-year date request.');
      const input={target_year:b.academicYearId,...(b.startDate?{proposed_start:b.startDate,proposed_end:b.endDate}:{}),...(b.reviewId?{review_id:b.reviewId}:{}),...(b.requestId?{request_id:b.requestId}:{})};
      const {data,error}=await createRequestClient(req.auth).rpc(name,input);
      if(error){if(error.code==='42501')throw publicError(403,'Confirmed personal-owner access is required.');
        if(error.code==='40001')throw publicError(409,'The timetable or saved planning changed. Your proposed dates are kept; review the impact again.');
        if(['22023','23514','23P01','23505','P1002'].includes(error.code))throw publicError(422,'The proposed dates conflict with saved records or lessons. Your proposed dates are kept; review them again.');
        throw publicError(503,name==='plannix_preview_year_dates'?'The impact preview could not be completed. Your proposed dates are kept; try Save again.':'The date request could not be confirmed. Keep the original request and check saving status.');}
      if(!data||data.academicYearId!==b.academicYearId)throw publicError(503,'The date response could not be confirmed.');
      res.json(data);
    }catch(error){next(error?.expose?error:publicError(503,'The date request could not be confirmed.'));}
  });
  datesRpc('post','/api/academic-year/dates/preview','plannix_preview_year_dates',['academicYearId','startDate','endDate','reviewId']);
  datesRpc('post','/api/academic-year/dates/commit','plannix_commit_year_dates',['academicYearId','reviewId','requestId']);
  datesRpc('get','/api/academic-year/dates/status','plannix_year_dates_status',['academicYearId','requestId']);

  app.get('/api/academic-years', requireAuth, async (req, res, next) => {
    try {
      validateQuery(req.query, ['organisationId']);
      const client = createRequestClient(req.auth);
      const { data, error } = await client
        .from('plannix_academic_years')
        .select('id, name, start_date, end_date')
        .eq('organisation_id', req.query.organisationId)
        .order('start_date', { ascending: false })
        .order('id', { ascending: true });
      if (error) throw dataFailure('Could not load academic years.');
      res.json({ academicYears: (data || []).map(mapAcademicYear) });
    } catch (error) {
      next(error?.expose === true ? error : dataFailure('Could not load academic years.'));
    }
  });

  app.get('/api/academic-year', requireAuth, async (req, res, next) => {
    try {
      validateQuery(req.query, ['organisationId', 'academicYearId']);
      const client = createRequestClient(req.auth);
      const { data: academicYear, error: academicYearError } = await client
        .from('plannix_academic_years')
        .select('id, name, start_date, end_date')
        .eq('organisation_id', req.query.organisationId)
        .eq('id', req.query.academicYearId)
        .maybeSingle();
      if (academicYearError) throw dataFailure('Could not load the academic year.');
      if (!academicYear) throw publicError(404, 'Academic year was not found.');

      const { data: holidays, error: holidaysError } = await client
        .from('plannix_holidays')
        .select('id, name, start_date, end_date, holiday_type')
        .eq('academic_year_id', academicYear.id)
        .order('start_date', { ascending: true })
        .order('id', { ascending: true });
      if (holidaysError) throw dataFailure('Could not load the academic year.');
      res.json({
        plan: {
          ...mapAcademicYear(academicYear),
          holidays: (holidays || []).map(mapHoliday),
        },
      });
    } catch (error) {
      next(error?.expose === true ? error : dataFailure('Could not load the academic year.'));
    }
  });

  app.put('/api/academic-year', requireAuth, async (req, res, next) => {
    try {
      const input = validateAcademicYearBody(req.body);
      const client = createRequestClient(req.auth);
      if(!input.academicYearId){
        const status=await client.rpc('plannix_get_teaching_day',{target_organisation_id:input.organisationId});
        if(status.error)throw publicError(status.error.code==='42501'?403:503,'Could not check your saved teaching day. Please retry.');
        const d=status.data;if(!d||d.organisationId!==input.organisationId||typeof d.applicable!=='boolean'||typeof d.valid!=='boolean')throw publicError(503,'Could not check your saved teaching day. Please retry.');
        if(d.applicable&&!d.valid)throw publicError(422,TEACHING_DAY_REQUIRED);
      }
      const { data, error } = await client.rpc('plannix_save_academic_year', {
        target_organisation_id: input.organisationId,
        target_academic_year_id: input.academicYearId,
        target_name: input.name,
        target_start_date: input.startDate,
        target_end_date: input.endDate,
        target_holidays: input.holidays,
      });
      if(error?.message==='TEACHING_DAY_REQUIRED')throw publicError(422,TEACHING_DAY_REQUIRED);
      if (error?.code === 'P2001') throw publicError(422, 'This planner uses protected scheduling. Refresh and use schedule publication; this legacy save was not applied.');
      if (error?.code === 'P1002') {
        throw publicError(409, 'Academic-year dates would exclude existing events. Move or remove those events before changing the dates.');
      }
      if (error || !validUuid(data)) throw dataFailure('Could not save the academic year.');
      res.json({ ok: true, academicYearId: data });
    } catch (error) {
      next(error?.expose === true ? error : dataFailure('Could not save the academic year.'));
    }
  });
}
