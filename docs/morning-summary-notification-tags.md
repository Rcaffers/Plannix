# Stable tags for daily morning summaries

Exact base `b695a46e16b70449c18e76f090eb15992f82b18f`, verified as GitHub main before editing. Worktree `/private/tmp/plannix-summary-notification-tags`, branch `fix/daily-summary-notification-tags`. Changes remain unstaged and uncommitted.

The service worker now derives `plannix-morning-summary-<notificationRef>` from the persisted opaque daily job reference. Generic fallback and detailed display call the same helper and explicitly set `renotify: false`. A different daily job cannot replace another day's notification through the former shared tag. Repeated delivery of the same summary reuses its tag. The existing SQL job key is owner/date; retry claims preserve that job's `notification_ref`. No date, account identity or lesson text is added to the tag or push payload.

This prevents cross-day replacement. It is **not a proven fix for the missing Mac banner**. A browser notification record and push-service acceptance do not establish that a banner was visible. The local operator evidence confirmed separate entries in Notification Centre but left per-click banner observations blank. It also showed delayed native readbacks, so no historical failed native run is relabelled as passing.

A stable tag controls replacement while its entry exists; it does not provide durable deduplication after dismissal. Existing server delivery receipts, claim rules, accepted-device handling, uncertain-outcome rules and bounded transport attempts remain unchanged. There is no new retry, storage history, activation or delivery enablement. Test notifications retain their existing separate tag. Body formatting, consent/session checks, timeout fallback, routing references and the no-second-display rule after a display attempt starts remain.

## Verification

Evidence: `/private/tmp/plannix-summary-notification-tags-reviewed/`. Final commands:

```sh
node --test server/push/worker.test.js server/morningSummary/delivery.test.js
node --test server/morningSummary/polling.test.js server/routes/push-routes.test.js
node scripts/test-server-auth-bundle.js
```

The worker/delivery suite passes 47 tests, including six new cases covering different daily jobs, duplicate/concurrent delivery, worker restart, detailed late retry, generic/detail transitions, policy/session/network/shape/timeout fallback and the after-dismissal limitation. The retained polling/push-route suite passes 12 tests with mocked transport and loopback-only services. Both production authentication-mode builds/audits pass. These are mocked delivery and notification-platform tests; no real notification or live worker is sent by these suites. Existing SQL receipt code is checked for byte preservation, not claimed as a fresh SQL rehearsal.

One retained integration fixture lacked the explicit legacy source discriminator required by the existing fail-closed reader. The exact-base worker test reproduces its original failure. The fixture now supplies an explicit scoped inactive source decision; no application authorization or source-selection rule was relaxed. Initial failures and the loopback-listening sandbox failure are retained separately; final logs are authoritative.

Only the worker runtime file, its tests and this document change. All 57 migration files, backend delivery/receipt/polling code, configuration, permissions and notification preferences remain unchanged. No backup or migration is required. No production access, worker execution, job/subscription reset, automatic delivery, commit or push was performed.

## Local review

[Updated local preview](http://127.0.0.1:52001/). The daily variant calls the actual updated tag helper from the new worker source. The shared variant is a local baseline comparison. Both run through a copied generic display handler; detailed behaviour is verified by worker tests. This preview creates no push subscription and contacts no production API or push provider.

Allow notifications only for this local preview. Run Show day A, Show day B and Duplicate day B in each comparison, leaving entries present until its sequence finishes. Buttons enforce ten-second spacing; nothing sends automatically. Record banner and Notification Centre observations separately and download the observations. Optional after-dismissal replay is labelled as a tag-only deduplication limit. Do not infer a visible Mac result from browser entry counts.

The preview's desktop/mobile inspection sends zero notifications. It checks layout, the explicit “not a proven fix” wording, no automatic display, no subscription creation and no production/external API requests. The separate local server remains available for review. Stop only it with `python3 /private/tmp/plannix-summary-notification-tags-review-preview/stop-preview.py`; earlier previews and live notifications are untouched.
