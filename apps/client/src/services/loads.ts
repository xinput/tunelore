import { useSyncExternalStore } from "react";

import { isLeavingPage } from "../tunelore/session";

interface Load {
  failed: boolean;
  retry: () => void;
}

/** Requests of the page on screen that are in flight or failed. */
const loads = new Set<Load>();
const listeners = new Set<() => void>();

const changed = () => listeners.forEach((listener) => listener());

/**
 * Announce a request the page waits for. Call `done` once it answered or is not
 * wanted any more, `fail` if it failed: the page then offers `retry`.
 */
export function startLoad(retry: () => void) {
  const load: Load = { failed: false, retry };
  loads.add(load);
  changed();
  return {
    done: () => {
      if (loads.delete(load)) changed();
    },
    fail: () => {
      // The browser aborts requests when it leaves the page (login redirect)
      if (!loads.has(load) || isLeavingPage()) return;
      load.failed = true;
      changed();
    },
  };
}

export function retryFailedLoads() {
  const failed = [...loads].filter((load) => load.failed);
  failed.forEach((load) => loads.delete(load));
  changed();
  failed.forEach((load) => load.retry());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Something on this page could not be loaded. */
export const useLoadFailed = () =>
  useSyncExternalStore(subscribe, () => [...loads].some((l) => l.failed));

/** Every request ended and one failed: what still shows as loading never will. */
export const useLoadsStuck = () =>
  useSyncExternalStore(
    subscribe,
    () => loads.size > 0 && [...loads].every((l) => l.failed),
  );
