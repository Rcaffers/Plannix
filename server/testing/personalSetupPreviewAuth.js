// Build-time substitution for the disposable P3.6 harness only.
export const getSupabaseClient=()=>({auth:{getSession:async()=>({data:{session:window.__p36Session},error:null}),getUser:async token=>({data:{user:token===window.__p36Session?.access_token?{...window.__p36Session.user,email_confirmed_at:'2026-01-01'}:null},error:null})}});
