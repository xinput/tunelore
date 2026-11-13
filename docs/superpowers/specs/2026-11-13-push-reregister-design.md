# Push Re-registration on Startup — Design Spec

Status: proposed
Date: 2026-11-13

## 1. Goal

Push notifications sometimes stop arriving without the user doing anything.
On startup, Tunelore should notice that a user's push notifications are not
actually working, repair them when it can do so without asking, ask only when
asking is unavoidable, and remember a refusal so the user is not nagged.

## 2. Why they stop

Two distinct failures, which look the same to the user.

**The server drops the row.** `sendPush` deletes a subscription when the push
service answers 410 or 404 (`notifications.ts:122-123`). This is correct — the
endpoint is gone — but the browser often still holds a subscription object for
it. From then on the server has nothing to send to, while `currentPushState()`
returns `"on"` and the Radar toggle still shows On. Nothing in the app ever
notices.

**The browser drops the subscription.** Permission is still `granted`, but
`pushManager.getSubscription()` returns null after a browser update, a push
service rotation, or storage eviction.

Both are repairable without any user interaction, because re-subscribing needs
a user gesture only when the permission prompt has to be shown.

A third case, permission reset to `"default"`, genuinely needs a prompt. A
fourth, permission `"denied"`, cannot be fixed from the page at all.

## 3. Goals, non-goals, anti-goals

**Goals**

- Silently restore push for a device whose permission is still `granted` and
  which has not deliberately turned push off.
- Ask, once per device, when permission has been reset to `"default"`.
- Persist the user's intent in the database, keyed per device, and honour it
  from both the banner and the Radar toggle.

**Non-goals**

- Changing how notifications are sent, batched or rate limited.
- Improving the iOS "Add to Home Screen" path beyond the hint Radar settings
  already shows.
- A settings screen listing a user's devices.

**Anti-goals**

- Nagging. A device that declined is never asked again, and never silently
  repaired, until the user turns push on themselves.
- Undoing a deliberate opt-out. See section 6.
- Any startup check that can block, slow or break the app when it fails.
- Prompting in a case that could have been repaired silently.

## 4. Constraints

- `Notification.requestPermission()` needs a user gesture, so the prompt must
  be driven from a click, not from an effect.
- `POST /push/subscribe` is already an idempotent upsert keyed on the unique
  `endpoint` (`routes.ts:186-193`), so re-sending a subscription is safe and
  needs no new endpoint.
- A declined device has no push endpoint, so the endpoint cannot serve as the
  device identity. The client must mint its own.
- `TlSettings` is per-user. The decision is per-device, so it does not belong
  there.
- `disablePush()` does not and cannot clear `Notification.permission`. A
  deliberate opt-out is indistinguishable from damage by browser state alone.

## 5. Approaches

**A. Silent re-register, prompt only when permission was reset. (chosen)**
On startup, when permission is `granted`, fetch or recreate the subscription
and POST it to the existing `/push/subscribe`. This restores exactly the row
that `sendPush` pruned, with no new endpoint, no UI and no decision to store.
Only a `"default"` permission produces a prompt.

**B. Ask the server what it has, then prompt.** A new
`GET /push/status?endpoint=…` returns whether that endpoint is registered; the
client compares and prompts on a mismatch. Rejected: it costs a round trip on
every load and it interrupts the user in the one case that could have been
fixed silently.

**C. Server-side detection.** Flag users whose `notify.releases` or
`notify.events` are on but who have no `tl_push_subscriptions` rows, and
banner them on the next load. Rejected: it cannot tell which device broke, and
it cannot repair anything.

Chosen: **A**, decided with the user on 2026-11-13.

## 6. Intent, and why the repair is gated on it

`disablePush()` unsubscribes and deletes the server row but leaves
`Notification.permission` at `"granted"` (`push.ts:89-99`). A user who
switches the Radar toggle off therefore ends up in precisely the state the
`"granted"` branch would read as damage. Ungated, the startup check would
re-subscribe them on the next page load, and every load after that.

So the `tl_push_prompts` row is the record of intent for **every** path, not
just the banner:

| Path | Row written |
| --- | --- |
| Banner: Turn on, permission granted | `"enabled"` |
| Banner: Turn on, browser denies | `"declined"` |
| Banner: Not now | `"declined"` |
| Radar toggle on | `"enabled"` |
| Radar toggle off | `"declined"` |
| Silent repair | none — it acts on intent, it does not set it |

The startup check reads that row **before** touching any browser state, and a
`"declined"` row stops it dead in every permission state. Turning the Radar
toggle back on writes `"enabled"` and so re-arms the repair. This is what
makes the escape hatch in section 3 real.

Decided with the user on 2026-11-13: the Radar toggle writes the row, so
`RadarSettings.tsx` is in scope.

## 7. Device identity

The client mints a UUID on first use and keeps it in `localStorage` under
`tunelore.deviceId`. It is sent with the decision and used to key it. The
helper is shared by the startup hook and the Radar toggle.

Accepted consequence: clearing site data makes the device look new, so it is
asked once more. There is no way around this without a server-side device
fingerprint, which is not worth it here.

## 8. Server

### 8.1 Types

New collection `tl_push_prompts`:

```ts
/** One device's recorded intent about push, from the banner or the toggle. */
export interface PushPrompt {
  userId: Types.ObjectId;
  /** Client-generated id from localStorage; not an endpoint. */
  deviceId: string;
  decision: "enabled" | "declined";
  at: Date;
}
```

Unique index on `{ userId: 1, deviceId: 1 }`. Registered in `tuneloreModels`
so the test harness syncs its indexes.

### 8.2 Routes

Both under the existing `logged` middleware, beside the push routes in
`routes.ts`.

- `GET /push/prompt?deviceId=<id>` → `{ decision: "enabled" | "declined" | null }`.
  `null` means this device has never answered.
- `POST /push/prompt` with `{ deviceId, decision }` → upsert on
  `{ userId, deviceId }`, setting `decision` and `at`. 204.

`deviceId` is validated as a non-empty string with a sane length cap so a
client cannot write unbounded keys.

### 8.3 Untouched

`/push/key`, `/push/subscribe` (both verbs) and everything in
`notifications.ts` stay exactly as they are.

## 9. Client

### 9.1 Startup check

A `usePushRecheck()` hook, run once per page load.

```
if (pushSupport() !== "supported")        -> stop
GET /push/prompt for this deviceId
if decision === "declined"                -> stop, in every permission state
switch (Notification.permission)
  "granted":  ensure a subscription exists (subscribe if the browser dropped
              it or the VAPID key no longer matches, reusing the logic
              enablePush() already has), POST it to /push/subscribe, stop.
              No UI, no row written.
  "default":  show the banner.
  "denied":   stop. The browser will not let the page ask again; Radar
              settings already shows this state.
```

### 9.2 Mount point — builder's call, settled here

Not `index.tsx`, which runs before login is known, and not `PrivateRoute`,
which re-renders per routed match. A dedicated component rendered once inside
the authenticated shell in `Layout`, guarded on a real logged-in user:
guests (`user?.isGuest`) and `selectPublicToken` sessions are skipped, so
nobody viewing a shared concert link is ever prompted. Once-per-load is
enforced with a module-level flag, not a ref, so route changes do not re-run
it.

### 9.3 Request cost — builder's call, settled here

A healthy load costs one `GET /push/prompt`, one `GET /push/key` and one
`POST /push/subscribe`. No local caching of the result: the unconditional
upsert is the mechanism that fixes the reported failure, so weakening it would
defeat the feature.

**Amended 2026-11-13, during implementation.** This section originally said the
`GET /push/key` was skipped when the browser already had a subscription, since
the key is only needed to create one. That contradicts the requirement to
re-create a subscription whose VAPID key no longer matches: `keyMatches()`
cannot compare without the server's key. Skipping the fetch would mean that
after a key change the server prunes the unusable subscription on each 410
while the startup check re-registers the same unusable subscription on the
next load — a loop whose only escape is the Radar toggle. The key is therefore
always fetched, and `push.test.ts` asserts the call so the optimisation cannot
be reintroduced by someone reading the original wording.

### 9.4 The banner — builder's call, settled here

A new shared component rendered once in `Layout`, beside the existing
public-token strip, so it survives route changes. Not a modal, and not the
existing `Message` snackbar, which is transient and has no room for an action.
State comes from the hook's return value; no context or Redux slice is needed.
Visibility is driven entirely by the decision row, so there is no
session-only dismissal state. It offers:

- **Turn on** — calls `enablePush()` from the click handler, so the gesture
  requirement is met. On `"enabled"`, POST `"enabled"`. On `"denied"`, POST
  `"declined"`, since the browser will not ask again. On `"dismissed"` (the
  user closed the browser's own prompt without choosing), record nothing and
  leave the banner for the next load.
- **Not now** — POST `"declined"` and hide the banner.

### 9.5 Radar settings

`togglePush()` in `RadarSettings.tsx:147` gains one step on each side: after a
successful `enablePush()` it POSTs `"enabled"`, and after `disablePush()` it
POSTs `"declined"`. Nothing else about that screen changes.

### 9.6 Notification settings do not gate the repair — builder's call, settled here

The repair runs even when `notify.releases` and `notify.events` are both off.
Those control what gets sent, not whether this device is registered to
receive anything.

## 10. Error handling

Every step of the check is best effort. A failed GET, a failed POST, a
service worker that will not register, a rejected `subscribe()` — each is
logged to the console and ends the check. Nothing propagates to the UI and
nothing blocks rendering. A failed decision POST from the Radar toggle does
surface, since the user is watching that one; it reuses the existing
"Could not change push notifications" message.

## 11. Known consequence: shared devices

`/push/subscribe` upserts `userId` on the unique `endpoint`, so logging in as
a different user in the same browser profile reassigns that device's
subscription to the new user. This is already true today via the Radar
toggle; the startup check makes it happen automatically on login. For a
single-user instance this is the correct behaviour, and it is what makes the
silent repair work at all.

## 12. Testing

- Route tests: GET with no row returns `null`; POST then GET round-trips;
  POST twice updates rather than duplicating; another user's row for the same
  `deviceId` is not visible.
- Unit tests for the startup decision logic, with `Notification.permission`,
  `pushSupport()` and the stored decision as inputs and
  `"repair" | "prompt" | "nothing"` as the output, so the branch table is
  pinned without a DOM.
- A regression test that the `"granted"` branch POSTs to `/push/subscribe`
  even when the browser already has a subscription — that is the case that
  fixes the reported failure.
- A regression test for section 6: a `"declined"` row plus permission
  `"granted"` produces `"nothing"`, so a deliberate opt-out is never undone.

## 13. Out of scope

- Re-asking a declined device after some time has passed.
- Telling the user, in Radar settings, that the server has no row for this
  device.
- ntfy, which is unaffected.
