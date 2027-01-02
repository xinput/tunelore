// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../redux/modules/user/selector", () => ({}));
vi.mock("../apis/api", () => ({ DEFAULT_ITEMS_TO_LOAD: 2 }));

import { Timesplit } from "../types";
import { useAPI, useConditionalAPI } from "./hooks";
import { useInfiniteScroll } from "./scrolling";

afterEach(cleanup);

/** A call whose answers the test releases by key, in any order. */
function controlled<T>() {
  const pending = new Map<unknown, (data: T) => void>();
  return {
    request: (key: unknown) =>
      new Promise<{ data: T }>((resolve) =>
        pending.set(key, (data) => resolve({ data })),
      ),
    answer: (key: unknown, data: T) => act(async () => pending.get(key)!(data)),
    asked: (key: unknown) => pending.has(key),
  };
}

describe("older answers", () => {
  it("do not replace newer ones in useAPI", async () => {
    const c = controlled<string>();
    const call = (id: string) => c.request(id);
    const { result, rerender } = renderHook(({ id }) => useAPI(call, id), {
      initialProps: { id: "a" },
    });
    rerender({ id: "b" });
    await c.answer("b", "B");
    await c.answer("a", "A");
    expect(result.current).toBe("B");
  });

  it("do not come back after the condition is off in useConditionalAPI", async () => {
    const c = controlled<string>();
    const call = (q: string) => c.request(q);
    const { result, rerender } = renderHook(
      ({ q }) => useConditionalAPI(q.length >= 3, call, q),
      { initialProps: { q: "abc" } },
    );
    expect(result.current).toEqual([null, true]);
    rerender({ q: "ab" });
    await c.answer("abc", "results");
    expect(result.current).toEqual([null, false]);
  });

  it("do not mix into the list of another interval", async () => {
    const c = controlled<string[]>();
    const call = (start: Date) => c.request(start.getTime());
    const interval = (t: number) => ({
      timesplit: Timesplit.day,
      start: new Date(t),
      end: new Date(t),
    });
    const [all, today] = [interval(1), interval(2)];
    const { result, rerender } = renderHook(
      ({ i }) => useInfiniteScroll(i, call),
      { initialProps: { i: all } },
    );
    await waitFor(() => expect(c.asked(1)).toBe(true));
    rerender({ i: today });
    await waitFor(() => expect(c.asked(2)).toBe(true));
    await c.answer(2, ["today"]);
    await c.answer(1, ["all", "all"]);
    expect(result.current.items).toEqual(["today"]);
    expect(result.current.hasMore).toBe(false);
  });
});
