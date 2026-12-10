# Login and session-loading feedback

Base `ef34fd5e6e0ab96930c089ee503d0faac962e803`; isolated branch `fix/login-loading-feedback`, worktree `/private/tmp/plannix-login-loading-feedback`. Changes remain unstaged/uncommitted. No production access, configuration change, notification send, migration, reset or push.

## Captured cause

The operator located the flash inside the Login box. The unchanged full App, Header, server-auth controller/transport and shipped Express cookie-auth boundary reproduced **“Your session could not be confirmed. Please try again.”** with local synthetic identities and delayed responses. The metadata trace captured it for roughly 0.7 seconds, followed by successful session restoration closing the modal. Every auth request in that reproduction returned HTTP 200, including the credential submission, status and both profile reads. No failed password/provider response caused that reproduced error.

Sequence: Login verifies the settled server cookie through status then me. Returning window focus during that verification starts a second bootstrap/status/me read. The controller's generation guard correctly retires the first read as stale; login incorrectly translated that stale result into a verification error. Header briefly displayed it, then the newer subscription read confirmed the user and closed the box. This is a reproduced code path matching the reported symptom, not a captured live credential submission or proof of which message appeared in the operator's earlier live attempt.

Visible before evidence: `/private/tmp/plannix-login-loading-review/before-visible/results.json` and `captured-flash-message.png`. Optional analytics were rejected before opening Login, so the consent overlay did not obscure the captured alert. Earlier captures are historical. Request records contain only method, fixed auth path, HTTP status, elapsed milliseconds and scenario. The before trace's historical `signedIn` field only detected a Timetable link, which also exists on the public page; it is not treated as authentication proof. Profile-read HTTP results, modal transition and the controlled shipped boundary establish the reproduction. Final traces instead check the authenticated Header control. No request/response bodies, headers, input values, cookies, CSRF values or tokens are recorded.

## Corrected transitions

A redundant focus event is ignored while Login is already validating its settled session. Actual session-change/mismatch events still reconcile and invalidate older operations. A genuinely superseded Login read produces AbortError, which Header already suppresses as cancellation, rather than a false failure. A second in-flight login is blocked without sending another credential mutation. The guard is released after either success or failure; subsequent focus verification and explicit retries still work.

Header clears previous modal errors on a fresh opening or verified success. Older modal operations cannot change a newer attempt's loading state. The submit button also waits for initial session readiness; this matters when Login is opened from the public-page CTA before restoration finishes. The existing shared LoadingSpinner occupies a fixed position inside the button after its normal 200ms delay, with existing screen-reader status and reduced-motion behavior. Its idle/active state does not move or resize the button. Private-route session loading uses the same component. A stale initial restore no longer clears a newer authentication loading state in finally; pending verification and successful Login clear outdated App verification errors.

No error timeout or blanket error suppression was added. Incorrect credentials, unconfirmed email, service outages and failed profile verification remain visible and actionable. No automatic credential retry is introduced.

## Exact message inventory

These are server-managed login/session messages from the shipped code, not a claim they all occurred in the captured run. Header displays a bounded safe server message or a transport error; other browsers can supply different native network-error wording.

| Message | Trigger / presentation |
| --- | --- |
| `Please enter both email and password.` | Local required-field validation; visible Login alert. Browser email-input validity can prevent submission before this handler. |
| `Authentication was not accepted.` | Rejected credentials or server authentication context (401); visible Login alert. |
| `Please confirm your email before logging in.` | Provider confirmation failure; visible Login alert. |
| `Authentication service is temporarily unavailable.` | Provider/dependency outage or deadline, unavailable profile, or a server error without a safe public message; visible Login alert. |
| `Too many authentication attempts. Please wait before trying again.` | Server limiter rejection; visible Login alert. |
| `Your sign-in context expired. Please try signing in again.` | Explicit expired bootstrap context (409); visible Login alert. |
| `Authentication changed. Reload and try again.` | Login intent could not start/settle against the current context; visible Login alert unless the operation itself has already been superseded. |
| `Authentication request is invalid.` | Invalid Login request shape or unexpected auth query parameters. |
| `Authentication request body is invalid.` | Unsupported/invalid/oversized JSON body. |
| `Authentication is unavailable.` | Failed bootstrap or malformed bootstrap CSRF response; may offer existing explicit browser-sign-in recovery. |
| `Authentication is required.` | Failed status verification or missing authenticated state in a protected transport operation. A normal anonymous status response is 200 with authenticated=false and is not an error. |
| `Session verification is unavailable.` | Invalid status/session-context response shape. |
| `Authentication response is invalid.` | Missing/invalid/oversized response JSON. |
| `Your session could not be confirmed. Please try again.` | Genuine incomplete/unverified status or profile result; previously also the incorrectly classified stale Login result fixed here. |
| `Authentication request failed.` | Non-success auth response without a usable bounded public message. |
| `Login failed. Please try again.` | Header fallback when the rejected operation supplies no message. |
| `Failed to fetch` | Chrome-native network failure; native wording is browser-dependent. |
| `Application origin is unavailable.` | Missing origin, generally a broken embedding/test environment. |
| `Cookie authentication requires a same-origin API.` | API origin/configuration mismatch; remains an error. |
| `Cookie authentication is disabled.` | A cookie-mode operation incorrectly invoked under another configured auth mode. |
| `Logging in…` | Shared spinner screen-reader status during submission; not an error. |
| `Checking your session…` | Shared spinner status during session readiness/private-route loading; not an error. |
| `Welcome.` / `Welcome, {name}.` | Existing visually hidden successful-login announcement. |
| `Your current session could not be confirmed. Retry the session check.` | Genuine App private-route verification failure outside the Login box, with Retry session check. Profile has its existing separate verification/retry view. |

The existing optional browser-reset path inside the modal retains `Resetting browser sign-in…`, `Browser sign-in reset. Click Login to sign in normally.` and `Browser sign-in reset could not be confirmed. Click Login to check again.` Its transport also supplies explicit reset-only errors; Header intentionally maps those failures to the last fixed message. No browser-sign-in reset is invoked by this work. The bearer-mode adapter retains its existing `Unable to log in with those details.` and unconfirmed-email mapping; this investigation concerns the deployed server-managed mode.

## Verification and local review

Authoritative results and clean preview are recorded in `/private/tmp/plannix-login-loading-review/review-results.json`. The full-App synthetic browser checks cover desktop/mobile fast and slow sign-in, the focus race, successful retry after a real rejection, reopening stale-error modals, confirmation/service/profile failures, one credential mutation per submission, stable button geometry and reduced motion. Controller tests cover old successful/failed reads completing after authentication, account-change cancellation, duplicate protection and focus verification after Login. Existing full-App cookie/profile/account-switch browser checks pass. The older timetable session-boundary harness has a pre-existing failure, documented below; it is excluded from passing evidence. Both production authentication-mode build audits must pass.

The real-PostgREST browser-reset script was invoked without its required isolated-stack arguments and stopped before contacting anything. It is not passing evidence and no new Supabase stack was started for this UI/controller fix. Relevant reset/transport contracts remain in the client regression suite; production reset/transport configuration is unchanged. Intermediate driver failures (an Express wildcard mismatch, a before-run navigation assumption, and a submit attempted before session readiness) are retained separately and excluded from passing totals.

Use only the local synthetic preview for review. Its banner offers controlled scenarios; use the displayed synthetic email and any nonempty invented password. It uses the actual UI and cookie boundary with in-memory synthetic identities; no Supabase, user records or external delivery. No live sign-in, cookies or credentials were inspected or captured. No database, permission, deployment or production notification setting changes are required.

### Separate retained-harness finding

The historical timetable browser harness initially lacked current scoped v3 reader fixtures and usable Profile-menu navigation. Diagnostic-only fixture corrections allowed its existing assertions to execute, but its same-account provider-mount assertion still failed: actual 22, expected 18. The same exact diagnostic fixture fails at the same assertion against an isolated `git archive` of the unchanged reviewed base. `retained-base-comparison.json` verifies the base App/Header/controller bytes and identical diagnostic fixture. No assertion was relaxed. The original committed harness was restored in this worktree; the diagnostic copy/logs remain outside it. This pre-existing harness finding remains open and is not counted as a passed regression or as a blocker introduced by this login fix.

## Final local review

Preview: http://localhost:58814/ . Use a private browser window, select Slow in the synthetic banner, click Load synthetic scenario, then open Login. Use only the shown synthetic address and an invented nonempty password. Fast demonstrates no spinner flash; Invalid, Unconfirmed and Outage retain genuine alerts. No real credentials should be entered. The scenario controls belong only to this preview and change its own in-memory synthetic state. The preview will be left on the default focus-race scenario after automated checks; no existing account or timetable record is reset.

Final passing evidence comprises 46 client tests, 62 desktop/mobile checks, both production auth-mode build audits and the retained full-App cookie/profile/account-switch browser suite. The historical timetable harness failure described above is excluded. `review-results.json` and the before/after execution-input manifests identify the exact final source revision. Screenshots are cropped to the Login button or the static error text, never credential fields. No commit, staging, push, schema/permission change or production operation has occurred.

Final before/after manifests contain 718 execution inputs and match byte-for-byte; SHA-256 `e0bc1df9eeac101a9086ce3814facc37320062e27f884be18cf8fe8d4f2976a2`. All 58 existing migration files and all production server routes/security/notification sources remain unchanged.
