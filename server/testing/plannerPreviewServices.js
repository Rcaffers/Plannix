// Build-time substitutions for the loopback preview only. Never shipped by App.
// No push registration, permission prompt, subscription, job or delivery service.
const disabled = async () => { throw new Error('This action is disabled in the local routing preview. No notification or event was sent or saved.'); };
export const eventApi = { list: async () => ({ events: [] }), create: disabled, update: disabled, remove: disabled };
export async function fetchAcademicYearPlan(_org,id) {
 const s=window.__plannerModel?.getSnapshot();
 if(s?.workspace?.academicYearId!==id)throw Error('Synthetic year scope changed.');
 return {plan:{id,label:'Disposable year',startDate:s.workspace.horizonStart,endDate:s.workspace.horizonEnd,holidays:[]}};
}
export const morningSummaryApi = {
 load: async () => ({enabled:false,deliveryTime:'07:00',revision:0,academicYearId:null,lessonDetailConsent:false,eventTitleConsent:false}),
 save: disabled,
 day: disabled,
};
export const pushSupport = () => false;
export const currentPushSubscription = async () => null;
export const waitForPushAccountReconciliation = async () => {};
export const reconcilePushAccount = async () => {};
export const disableCurrentDevice = disabled;
export const pushRequest = disabled;
export const vapidBytes = () => {throw Error('Push is disabled in this preview.');};
export const fetchDatedTimetableSessions = disabled;
