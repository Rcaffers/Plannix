import { API_BASE_URL, ApiError, parseJsonSafe } from './api.js';
import { getSupabaseClient } from '../lib/supabase.js';
import { serverManagedAuth, serverAuthFetch, captureServerOperationContext, assertServerOperationContext } from './serverAuthTransport.js';
export function createPlannerApi({ fetchImpl = fetch, cookieMode = serverManagedAuth, captureContext = captureServerOperationContext, verifyContext = assertServerOperationContext, fetchServer = serverAuthFetch, getSession = async () => {
  const c = getSupabaseClient(); const { data, error } = await c.auth.getSession();
  if (error || !data?.session) throw new ApiError('Sign in to continue.', { status: 401 });
  const verified = await c.auth.getUser(data.session.access_token);
  if (verified.error || verified.data?.user?.id !== data.session.user?.id) throw new ApiError('Sign in to continue.', { status: 401 });
  return data.session;
} } = {}) {
  // No timeout, mutation retry or polling. Identity is checked on both sides of
  // each asynchronous boundary, including bearer-mode account switches.
  return async (scope, path, body) => {
    const context = cookieMode ? captureContext(scope.userId) : null;
    const session = cookieMode ? null : await getSession();
    if (session && session.user?.id !== scope.userId) throw new ApiError('The account changed. Return to the original account to check this request.', { status: 401 });
    if (context) verifyContext(context);
    const options = { method: body ? 'POST' : 'GET', credentials: 'omit', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) };
    const response = cookieMode ? await fetchServer(API_BASE_URL + path, options, { fetchImpl, operationContext: context }) : await fetchImpl(API_BASE_URL + path, options);
    const data = await parseJsonSafe(response);
    if (context) verifyContext(context);
    if (!cookieMode && (await getSession())?.user?.id !== scope.userId) throw new ApiError('The account changed. Check this request in the original account.', { status: 401 });
    if (!response.ok) throw Object.assign(new ApiError(data?.message || 'The planner request could not be confirmed.', { status: response.status }), { code: data?.code });
    if (!data || typeof data !== 'object') throw new ApiError('The planner response could not be confirmed.');
    return data;
  };
}
export const plannerApi = createPlannerApi();
