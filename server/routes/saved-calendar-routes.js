// Calendar-only application. The database reads the immutable saved draft;
// clients cannot send dates, occurrences, labels, or room/placement mutations.
export function registerSavedCalendarRoutes({app,requireAuth,createRequestClient}) {
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
 for(const [method,path,rpc,keys] of [
  ['post','apply','plannix_apply_saved_calendar',['academicYearId','draftId','expectedRevision','requestId']],
  ['get','status','plannix_saved_calendar_status',['academicYearId','requestId']],
  ['get','state','plannix_saved_calendar_state',['academicYearId','draftId']],
  ['get','history','plannix_closure_plan_history',['academicYearId','occurrenceId','requestId']],
 ])app[method]('/api/academic-year/calendar/'+path,requireAuth,async(req,res)=>{
  res.set('Cache-Control','no-store');const b=method==='get'?req.query:req.body;
  if(!b||Object.keys(b).length!==keys.length||keys.some(k=>k==='expectedRevision'?!Number.isSafeInteger(b[k])||b[k]<0:!uuid(b[k])))return res.status(400).json({message:'Invalid holiday save request.'});
  try{
   const {data,error}=await createRequestClient(req.auth).rpc(rpc,{target_year:b.academicYearId,...(path==='history'?{target_occurrence:b.occurrenceId,target_request:b.requestId}:{}),...(b.requestId&&path!=='history'?{request_id:b.requestId}:{}),...(path==='state'?{draft_id:b.draftId}:{}),...(method==='post'?{draft_id:b.draftId,expected_revision:b.expectedRevision}:{})});
   if(error){const status=error.code==='42501'?403:error.code==='40001'?409:['22023','23514'].includes(error.code)?422:503;
    const message=error.message==='CALENDAR_TRANSFER_YEAR_END'?'Holiday changes are saved to the draft but not applied. There are not enough same-class lessons before the academic year ends to keep all planning. The published calendar and planning are unchanged.':error.message==='CALENDAR_TRANSFER_EIGHT_WEEKS'?'Holiday changes are saved to the draft but not applied. There are not enough available same-class lessons within the eight-week transfer limit. The published calendar and planning are unchanged.':error.message==='CALENDAR_PAST_CHANGE'?'Holiday changes are saved in the draft but not applied. A closure before today needs a separate historical correction.':status===409?'The saved draft changed. Save the academic year again to apply its holidays.':status===403?'Confirmed personal-owner access is required.':'Holiday application could not be confirmed. Check saving status for the original request.';
    return res.status(status).json({message});}
   if(!data||data.academicYearId!==b.academicYearId||(path==='state'?data.draftId!==b.draftId:data.requestId!==b.requestId))throw Error('Incomplete calendar response');
   res.json(data);
  }catch{return res.status(503).json({message:'Holiday application could not be confirmed. Check saving status for the original request.'});}
 });
}
