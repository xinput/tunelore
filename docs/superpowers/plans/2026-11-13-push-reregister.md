# Push Re-registration on Startup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On startup, silently re-register a device whose push permission is still granted, prompt once when permission was reset, and honour a per-device decision stored in MongoDB.

**Architecture:** A new `tl_push_prompts` collection records each device's intent, written by both the startup banner and the Radar toggle. The startup check reads that row first and stops on `"declined"`; otherwise it re-POSTs the browser's subscription to the already-idempotent `/push/subscribe`. All branch logic lives in one pure function so it is testable without a DOM.

**Tech Stack:** Express 5, Mongoose 9, zod 4, vitest, React 19, Redux Toolkit, MUI.

**Spec:** `docs/superpowers/specs/2026-11-13-push-reregister-design.md`

## Global Constraints

- Collection name `tl_push_prompts`, model name `TlPushPrompt`.
- `localStorage` key for the device id: `tunelore.deviceId`.
- `decision` is exactly `"enabled" | "declined"`. A missing row reads as `null`.
- Unique index on `{ userId: 1, deviceId: 1 }`.
- `deviceId` validated as `z.string().min(1).max(100)` on every route.
- Every step of the startup check is best effort: log to console and stop. Nothing blocks rendering.
- The silent repair writes no decision row. Only the banner and the Radar toggle write one.
- `/push/key`, `/push/subscribe` (both verbs) and `notifications.ts` are not modified.
- Test runner: `cd apps/server && ./node_modules/.bin/vitest run <path>` and `cd apps/client && ./node_modules/.bin/vitest run <path>` (equivalently `pnpm test` inside each app).

## Review Focus

1. **`localStorage` throws or is empty** (private window, blocked site data) — minting the device id must not crash the app; the check no-ops. Test in Task 2.
2. **A deliberate opt-out must survive** — a `"declined"` row with permission `"granted"` must yield `"nothing"`, never `"repair"`. Test in Task 3.
3. **Guests and public-token sessions** — must never be prompted and never POST. Test in Task 3 via the `enabled` input.
4. **Two users sharing one device** — a decline by user B must not silence user A, since the row is keyed on `{ userId, deviceId }`. Test in Task 1.
5. **A hostile or broken client** — an empty or 10 000-character `deviceId` is rejected with 400 and writes nothing. Test in Task 1.

---

### Task 1: Server — `tl_push_prompts` model and routes

**Files:**
- Modify: `apps/server/src/tunelore/models.ts` (add interface, schema, model; register in `tuneloreModels`)
- Modify: `apps/server/src/tunelore/routes.ts` (add two routes beside the existing push routes at lines 178-202)
- Test: `apps/server/test/tunelore/pushPrompt.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `PushPromptModel`, and the HTTP contract the client uses —
  `GET /tunelore/push/prompt?deviceId=<id>` → `200 { decision: "enabled" | "declined" | null }`;
  `POST /tunelore/push/prompt` with `{ deviceId, decision }` → `204`.

- [ ] **Step 1: Write the failing tests**

Follow the harness in `apps/server/test/tunelore/routes.test.ts`: `useMemoryMongo()`, `makeUser()`, `authCookie()`, `supertest(app)`.

```ts
describe("push prompt", () => {
  it("returns null for a device that has never answered", async () => {
    const { cookie } = await login();
    const res = await request(app)
      .get("/tunelore/push/prompt?deviceId=dev1")
      .set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ decision: null });
  });

  it("round-trips a decision", async () => {
    const { cookie } = await login();
    await request(app)
      .post("/tunelore/push/prompt")
      .set("Cookie", cookie)
      .send({ deviceId: "dev1", decision: "declined" })
      .expect(204);
    const res = await request(app)
      .get("/tunelore/push/prompt?deviceId=dev1")
      .set("Cookie", cookie);
    expect(res.body).toEqual({ decision: "declined" });
  });

  it("updates instead of duplicating", async () => {
    const { user, cookie } = await login();
    for (const decision of ["declined", "enabled"]) {
      await request(app)
        .post("/tunelore/push/prompt")
        .set("Cookie", cookie)
        .send({ deviceId: "dev1", decision })
        .expect(204);
    }
    expect(await PushPromptModel.countDocuments({ userId: user._id })).toBe(1);
    const res = await request(app)
      .get("/tunelore/push/prompt?deviceId=dev1")
      .set("Cookie", cookie);
    expect(res.body).toEqual({ decision: "enabled" });
  });

  // Review Focus 4: one browser profile, two accounts.
  it("keeps one user's decision out of another's", async () => {
    const a = await login();
    const b = await login();
    await request(app)
      .post("/tunelore/push/prompt")
      .set("Cookie", b.cookie)
      .send({ deviceId: "shared", decision: "declined" })
      .expect(204);
    const res = await request(app)
      .get("/tunelore/push/prompt?deviceId=shared")
      .set("Cookie", a.cookie);
    expect(res.body).toEqual({ decision: null });
  });

  // Review Focus 5.
  it.each(["", "x".repeat(10_000)])(
    "rejects a deviceId of %s characters",
    async (deviceId) => {
      const { cookie } = await login();
      await request(app)
        .post("/tunelore/push/prompt")
        .set("Cookie", cookie)
        .send({ deviceId, decision: "enabled" })
        .expect(400);
      expect(await PushPromptModel.countDocuments({})).toBe(0);
    },
  );

  it("rejects an unknown decision", async () => {
    const { cookie } = await login();
    await request(app)
      .post("/tunelore/push/prompt")
      .set("Cookie", cookie)
      .send({ deviceId: "dev1", decision: "maybe" })
      .expect(400);
  });
});
```

Also add `["get", "/tunelore/push/prompt"]` and `["post", "/tunelore/push/prompt"]` to the `routes` table in `routes.test.ts:77-95`, so the existing auth test covers them.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd apps/server && ./node_modules/.bin/vitest run test/tunelore/pushPrompt.test.ts`
Expected: FAIL — `PushPromptModel` is not exported, and the routes 404.

- [ ] **Step 3: Add the model in `apps/server/src/tunelore/models.ts`**

Interface exactly as the spec's section 8.1. Schema beside `pushSubscriptionSchema` (line 357), with `decision: { type: String, enum: ["enabled", "declined"], required: true }` and `at: { type: Date, default: () => new Date() }`. Export `PushPromptModel = model("TlPushPrompt", pushPromptSchema, "tl_push_prompts")` and add it to `tuneloreModels`.

- [ ] **Step 4: Add the routes in `apps/server/src/tunelore/routes.ts`**

Two zod schemas beside the existing ones (line 70): `pushPromptQuerySchema` for `{ deviceId }` and `pushPromptBodySchema` for `{ deviceId, decision }` — note the body schema must not be named `pushPromptSchema`, which would collide with the Mongoose schema name if both are ever imported together. Both routes use the `logged` middleware and scope every query to `user._id`. The POST upserts on `{ userId, deviceId }` with `$set: { decision, at: new Date() }`.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `cd apps/server && ./node_modules/.bin/vitest run test/tunelore/pushPrompt.test.ts test/tunelore/routes.test.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/tunelore/models.ts apps/server/src/tunelore/routes.ts \
  apps/server/test/tunelore/pushPrompt.test.ts apps/server/test/tunelore/routes.test.ts
git commit -m "feat(push): store each device's push decision"
```

---

### Task 2: Client — device id and API calls

**Files:**
- Create: `apps/client/src/tunelore/device.ts`
- Create: `apps/client/src/tunelore/device.test.ts`
- Modify: `apps/client/src/tunelore/api.ts` (beside `pushKey`/`subscribe`, lines 71-77)

**Interfaces:**
- Consumes: the HTTP contract from Task 1.
- Produces:
  - `getDeviceId(): string | null` — the stored id, minting and persisting one on first call; `null` when `localStorage` is unusable.
  - `tuneloreApi.pushPrompt(deviceId: string): Promise<{ data: { decision: "enabled" | "declined" | null } }>`
  - `tuneloreApi.setPushPrompt(deviceId: string, decision: "enabled" | "declined"): Promise<{ data: void }>`

- [ ] **Step 1: Write the failing test**

```ts
describe("getDeviceId", () => {
  it("mints an id once and reuses it", () => {
    const first = getDeviceId();
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(getDeviceId()).toBe(first);
    expect(localStorage.getItem("tunelore.deviceId")).toBe(first);
  });

  it("reuses an id already in storage", () => {
    localStorage.setItem("tunelore.deviceId", "existing");
    expect(getDeviceId()).toBe("existing");
  });

  // Review Focus 1: private window, blocked site data.
  it("returns null when localStorage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    expect(getDeviceId()).toBeNull();
  });

  it("returns null when storage cannot be written", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    expect(getDeviceId()).toBeNull();
  });
});
```

Clear `localStorage` and restore mocks in `beforeEach`.

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd apps/client && ./node_modules/.bin/vitest run src/tunelore/device.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `getDeviceId()` in `apps/client/src/tunelore/device.ts`**

`crypto.randomUUID()` for the id. Every read and write wrapped so any throw returns `null` rather than propagating — a caller that gets `null` skips the whole check.

- [ ] **Step 4: Add the two API calls in `apps/client/src/tunelore/api.ts`**

Same axios style as the push calls above them; `pushPrompt` sends `deviceId` as a query param, `setPushPrompt` as a JSON body.

- [ ] **Step 5: Run the test to verify it passes**

Run: `cd apps/client && ./node_modules/.bin/vitest run src/tunelore/device.test.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add apps/client/src/tunelore/device.ts apps/client/src/tunelore/device.test.ts apps/client/src/tunelore/api.ts
git commit -m "feat(push): per-device id and decision API calls"
```

---

### Task 3: Client — the branch decision, as a pure function

This is where the spec's branch table lives. Keeping it free of React and of the DOM is what makes Review Focus 2 and 3 testable at all.

**Files:**
- Create: `apps/client/src/tunelore/pushRecheck.ts`
- Create: `apps/client/src/tunelore/pushRecheck.test.ts`

**Interfaces:**
- Consumes: `PushSupport` from `./push`.
- Produces:
  - `type PushDecision = "enabled" | "declined" | null`
  - `type PushAction = "repair" | "prompt" | "nothing"`
  - `nextPushAction(input: { enabled: boolean; support: PushSupport; permission: NotificationPermission; decision: PushDecision }): PushAction`

  `enabled` is false for guests and public-token sessions. Task 4 passes the live values.

- [ ] **Step 1: Write the failing test**

```ts
const base = {
  enabled: true,
  support: "supported" as PushSupport,
  permission: "granted" as NotificationPermission,
  decision: null as PushDecision,
};

describe("nextPushAction", () => {
  it("repairs a granted device with no recorded decision", () => {
    expect(nextPushAction(base)).toBe("repair");
  });

  it("repairs a granted device that previously enabled push", () => {
    expect(nextPushAction({ ...base, decision: "enabled" })).toBe("repair");
  });

  // Review Focus 2: the opt-out must never be undone.
  it.each(["granted", "default", "denied"] as NotificationPermission[])(
    "does nothing for a declined device with permission %s",
    permission => {
      expect(
        nextPushAction({ ...base, permission, decision: "declined" }),
      ).toBe("nothing");
    },
  );

  it("prompts when permission was reset and nothing was declined", () => {
    expect(nextPushAction({ ...base, permission: "default" })).toBe("prompt");
  });

  it("does nothing when the browser has denied permission", () => {
    expect(nextPushAction({ ...base, permission: "denied" })).toBe("nothing");
  });

  it.each(["ios-needs-home-screen", "unsupported"] as PushSupport[])(
    "does nothing when support is %s",
    support => {
      expect(nextPushAction({ ...base, support })).toBe("nothing");
    },
  );

  // Review Focus 3: guests and shared-link viewers.
  it("does nothing when not enabled for this session", () => {
    expect(nextPushAction({ ...base, enabled: false })).toBe("nothing");
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd apps/client && ./node_modules/.bin/vitest run src/tunelore/pushRecheck.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `nextPushAction` in `apps/client/src/tunelore/pushRecheck.ts`**

Guards in the order the spec's section 9.1 lists them: `enabled`, then `support`, then `decision === "declined"`, then the permission switch. The declined check must come before the permission switch, or Review Focus 2 fails.

Note that `notify.releases` and `notify.events` are deliberately absent from the input: per spec section 9.6 they control what gets sent, not whether a device is registered, so they must not gate the repair. Leaving them out of the signature is what enforces that.

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd apps/client && ./node_modules/.bin/vitest run src/tunelore/pushRecheck.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/client/src/tunelore/pushRecheck.ts apps/client/src/tunelore/pushRecheck.test.ts
git commit -m "feat(push): decide what a startup push check should do"
```

---

### Task 4: Client — repair helper, hook, banner, and wiring

**Files:**
- Modify: `apps/client/src/tunelore/push.ts` (add `resubscribe()`; extract the shared subscribe body out of `enablePush()`)
- Create: `apps/client/src/tunelore/usePushRecheck.ts`
- Create: `apps/client/src/tunelore/PushBanner.tsx` (+ `index.module.css` if the component needs styles)
- Modify: `apps/client/src/components/Layout/Layout.tsx` (render the banner beside the public-token strip, line 71)
- Test: `apps/client/src/tunelore/push.test.ts`

**Interfaces:**
- Consumes: `nextPushAction` (Task 3), `getDeviceId` and the two API calls (Task 2).
- Produces:
  - `resubscribe(): Promise<"enabled" | "unsupported">` in `push.ts` — gets the current subscription, re-creates it if missing or if the VAPID key no longer matches, POSTs it to `/push/subscribe`. **Does not** call `requestPermission()`, so it is safe outside a click handler. Skips `GET /push/key` when a matching subscription already exists.
  - `usePushRecheck(enabled: boolean): { showBanner: boolean; turnOn: () => Promise<void>; notNow: () => Promise<void> }`

- [ ] **Step 1: Write the failing test for `resubscribe()`**

Stub `navigator.serviceWorker`, `window.PushManager`, `Notification` and `tuneloreApi`. The decisive case is Review Focus / spec section 12's third bullet:

```ts
it("re-posts a subscription the browser already has", async () => {
  const subscribe = vi.fn();
  stubRegistration({ existing: subWithMatchingKey, subscribe });
  expect(await resubscribe()).toBe("enabled");
  expect(tuneloreApi.subscribe).toHaveBeenCalledOnce();
  expect(subscribe).not.toHaveBeenCalled();
  expect(tuneloreApi.pushKey).not.toHaveBeenCalled();
});

it("creates a subscription the browser dropped", async () => {
  const subscribe = vi.fn(async () => subWithMatchingKey);
  stubRegistration({ existing: null, subscribe });
  expect(await resubscribe()).toBe("enabled");
  expect(subscribe).toHaveBeenCalledOnce();
});

it("never asks for permission", async () => {
  const requestPermission = vi.fn();
  stubRegistration({ existing: subWithMatchingKey, subscribe: vi.fn() });
  await resubscribe();
  expect(requestPermission).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `cd apps/client && ./node_modules/.bin/vitest run src/tunelore/push.test.ts`
Expected: FAIL — `resubscribe` is not exported.

- [ ] **Step 3: Implement `resubscribe()` in `apps/client/src/tunelore/push.ts`**

Extract the subscription body of `enablePush()` (lines 66-86) into it and have `enablePush()` call it after its permission handling, so there is one copy of the key-match and subscribe logic. `keyMatches` already exists; reuse it. When the existing subscription's key matches, do not call `tuneloreApi.pushKey()`.

- [ ] **Step 4: Run it to verify it passes**

Run: `cd apps/client && ./node_modules/.bin/vitest run src/tunelore/push.test.ts`
Expected: PASS

- [ ] **Step 5: Implement `usePushRecheck(enabled)` in `apps/client/src/tunelore/usePushRecheck.ts`**

One `useEffect`, guarded by a module-level `let ran = false` so route changes do not re-run it. It reads `getDeviceId()` (stopping on `null`), fetches the decision, calls `nextPushAction`, then acts: `"repair"` → `resubscribe()`; `"prompt"` → set `showBanner`; `"nothing"` → stop. `turnOn` calls `enablePush()` and POSTs `"enabled"` on `"enabled"` or `"declined"` on `"denied"`, recording nothing on `"dismissed"`; `notNow` POSTs `"declined"`. Both hide the banner. Every await is wrapped: on throw, `console.error` and stop.

- [ ] **Step 6: Build `PushBanner` and render it in `Layout`**

`PushBanner` takes `showBanner`, `turnOn` and `notNow` as props and renders nothing when `showBanner` is false. Copy: a line saying push notifications are off for this device, a **Turn on** button and a **Not now** button. In `Layout.tsx`, call `usePushRecheck(!isGuest && !publicToken)` — both values already exist there at lines 38-40 — and render the banner beside the public-token strip.

- [ ] **Step 7: Verify the whole client suite and types**

Run: `cd apps/client && ./node_modules/.bin/vitest run && ./node_modules/.bin/tsc --noEmit`
Expected: PASS, no type errors.

- [ ] **Step 8: Commit**

```bash
git add apps/client/src/tunelore/push.ts apps/client/src/tunelore/push.test.ts \
  apps/client/src/tunelore/usePushRecheck.ts apps/client/src/tunelore/PushBanner.tsx \
  apps/client/src/components/Layout/Layout.tsx
git commit -m "feat(push): repair push on startup, ask when permission was reset"
```

---

### Task 5: Client — the Radar toggle records intent

Without this, the spec's escape hatch does not exist: a declined device could never be re-armed.

**Files:**
- Modify: `apps/client/src/tunelore/settings/RadarSettings.tsx` (`togglePush`, line 147)

**Interfaces:**
- Consumes: `getDeviceId` and `setPushPrompt` (Task 2).
- Produces: nothing new.

- [ ] **Step 1: Add the two writes**

In `togglePush`: after `enablePush()` returns `"enabled"`, POST `"enabled"`; after `disablePush()` resolves, POST `"declined"`. Skip both when `getDeviceId()` is `null`. A failing POST reuses the existing "Could not change push notifications" message, since the user is watching this screen — unlike the startup check, this one is not silent.

- [ ] **Step 2: Verify types and the full client suite**

Run: `cd apps/client && ./node_modules/.bin/tsc --noEmit && ./node_modules/.bin/vitest run`
Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add apps/client/src/tunelore/settings/RadarSettings.tsx
git commit -m "feat(push): record intent when the Radar toggle changes"
```

---

### Task 6: Full verification

- [ ] **Step 1: Server gates**

Run: `cd apps/server && ./node_modules/.bin/tsc --noEmit && ./node_modules/.bin/vitest run && ./node_modules/.bin/oxlint -c ../dev/.oxlintrc.json . && ./node_modules/.bin/oxfmt -c ../dev/.oxfmtrc.json --check .`
Expected: all pass.

- [ ] **Step 2: Client gates**

Run: `cd apps/client && ./node_modules/.bin/tsc --noEmit && ./node_modules/.bin/vitest run && ./node_modules/.bin/oxlint -c ../dev/.oxlintrc.json . && ./node_modules/.bin/oxfmt -c ../dev/.oxfmtrc.json --check .`
Expected: all pass.

- [ ] **Step 3: Commit any formatting fixes**

```bash
git commit -am "chore: formatting"
```
