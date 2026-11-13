// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { tuneloreApi } from "./api";
import { resubscribe } from "./push";

vi.mock("./api", () => ({
  tuneloreApi: {
    pushKey: vi.fn(async () => ({ data: { publicKey: "AAAA" } })),
    subscribe: vi.fn(async () => ({ data: undefined })),
  },
}));

/** The bytes "AAAA" decodes to, so keyMatches() accepts it. */
const SERVER_KEY = new Uint8Array([0, 0, 0]);

function subscriptionWith(key: Uint8Array | null) {
  return {
    endpoint: "https://push.example/abc",
    options: { applicationServerKey: key ? key.buffer : null },
    toJSON: () => ({ endpoint: "https://push.example/abc" }),
    unsubscribe: vi.fn(async () => true),
  } as unknown as PushSubscription;
}

/**
 * Stubs the service worker registration. `existing` is what
 * pushManager.getSubscription() returns; `subscribe` is called to make a new
 * one.
 */
function stubRegistration(opts: {
  existing: PushSubscription | null;
  subscribe: ReturnType<typeof vi.fn>;
}) {
  const registration = {
    active: {},
    pushManager: {
      getSubscription: vi.fn(async () => opts.existing),
      subscribe: opts.subscribe,
    },
  };
  vi.stubGlobal("navigator", {
    serviceWorker: {
      getRegistration: vi.fn(async () => registration),
      register: vi.fn(async () => registration),
      ready: Promise.resolve(registration),
    },
    userAgent: "Mozilla/5.0 (X11; Linux x86_64)",
    maxTouchPoints: 0,
  });
  return registration;
}

beforeEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", { permission: "granted" });
});

describe("resubscribe", () => {
  // The case that fixes the reported failure: the server pruned its row after
  // a 410 while the browser kept a perfectly good subscription.
  it("re-posts a subscription the browser already has", async () => {
    const subscribe = vi.fn();
    stubRegistration({ existing: subscriptionWith(SERVER_KEY), subscribe });

    expect(await resubscribe()).toBe("enabled");

    expect(tuneloreApi.subscribe).toHaveBeenCalledOnce();
    expect(subscribe).not.toHaveBeenCalled();
    // Deliberately against spec 9.3's "skip the key fetch when a subscription
    // already exists": keyMatches() cannot compare without the server key, and
    // skipping the check means that after a VAPID key change the server prunes
    // the unusable subscription on each 410 while this re-registers the same
    // one on each load — a loop only the Radar toggle escapes.
    expect(tuneloreApi.pushKey).toHaveBeenCalledOnce();
  });

  it("creates a subscription the browser dropped", async () => {
    const fresh = subscriptionWith(SERVER_KEY);
    const subscribe = vi.fn(async () => fresh);
    stubRegistration({ existing: null, subscribe });

    expect(await resubscribe()).toBe("enabled");

    expect(subscribe).toHaveBeenCalledOnce();
    expect(tuneloreApi.subscribe).toHaveBeenCalledOnce();
  });

  it("replaces a subscription whose key no longer matches the server's", async () => {
    const stale = subscriptionWith(new Uint8Array([9, 9, 9]));
    const fresh = subscriptionWith(SERVER_KEY);
    const subscribe = vi.fn(async () => fresh);
    stubRegistration({ existing: stale, subscribe });

    expect(await resubscribe()).toBe("enabled");

    expect(stale.unsubscribe).toHaveBeenCalledOnce();
    expect(subscribe).toHaveBeenCalledOnce();
  });

  it("never asks for permission", async () => {
    const requestPermission = vi.fn();
    vi.stubGlobal("Notification", { permission: "granted", requestPermission });
    stubRegistration({
      existing: subscriptionWith(SERVER_KEY),
      subscribe: vi.fn(),
    });

    await resubscribe();

    expect(requestPermission).not.toHaveBeenCalled();
  });

  it("reports unsupported when the browser has no service worker at all", async () => {
    vi.stubGlobal("navigator", {
      userAgent: "Mozilla/5.0 (X11; Linux x86_64)",
      maxTouchPoints: 0,
    });

    expect(await resubscribe()).toBe("unsupported");
    expect(tuneloreApi.subscribe).not.toHaveBeenCalled();
    expect(tuneloreApi.pushKey).not.toHaveBeenCalled();
  });

  it("reports unsupported when the service worker will not register", async () => {
    vi.stubGlobal("navigator", {
      serviceWorker: {
        getRegistration: vi.fn(async () => undefined),
        register: vi.fn(async () => {
          throw new Error("blocked");
        }),
      },
      userAgent: "Mozilla/5.0 (X11; Linux x86_64)",
      maxTouchPoints: 0,
    });

    expect(await resubscribe()).toBe("unsupported");
    expect(tuneloreApi.subscribe).not.toHaveBeenCalled();
  });
});
