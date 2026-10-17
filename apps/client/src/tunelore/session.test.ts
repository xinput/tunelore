import { AxiosError, AxiosHeaders } from "axios";
import { describe, expect, it, vi } from "vitest";

import {
  isClientError,
  isLeavingPage,
  markLeavingPage,
  retryDelayMs,
  retryWhileUnreachable,
} from "./session";

function httpError(status: number): AxiosError {
  return new AxiosError("failed", "ERR_BAD_RESPONSE", undefined, undefined, {
    status,
    statusText: "",
    data: null,
    headers: {},
    config: { headers: new AxiosHeaders() },
  });
}

const networkError = new AxiosError("Network Error", "ERR_NETWORK");

describe("isClientError", () => {
  it("is true for 4xx answers only", () => {
    expect(isClientError(httpError(401))).toBe(true);
    expect(isClientError(httpError(404))).toBe(true);
    expect(isClientError(httpError(500))).toBe(false);
    expect(isClientError(networkError)).toBe(false);
    expect(isClientError(new Error("boom"))).toBe(false);
  });
});

describe("retryDelayMs", () => {
  it("doubles from one second up to 30 seconds", () => {
    expect([0, 1, 2, 3, 4, 5, 10].map(retryDelayMs)).toEqual([
      1000, 2000, 4000, 8000, 16000, 30000, 30000,
    ]);
  });
});

describe("retryWhileUnreachable", () => {
  const noWait = () => Promise.resolve();

  it("retries network errors and 5xx until the server answers", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fn = vi
      .fn()
      .mockRejectedValueOnce(networkError)
      .mockRejectedValueOnce(httpError(502))
      .mockResolvedValue("ok");
    const onFirstFailure = vi.fn();

    await expect(
      retryWhileUnreachable(fn, onFirstFailure, noWait),
    ).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(3);
    expect(onFirstFailure).toHaveBeenCalledTimes(1);
  });

  it("gives up at once on a 4xx", async () => {
    const fn = vi.fn().mockRejectedValue(httpError(401));
    const onFirstFailure = vi.fn();

    await expect(
      retryWhileUnreachable(fn, onFirstFailure, noWait),
    ).rejects.toBeInstanceOf(AxiosError);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(onFirstFailure).not.toHaveBeenCalled();
  });
});

describe("markLeavingPage", () => {
  it("flags the page as leaving", () => {
    expect(isLeavingPage()).toBe(false);
    markLeavingPage();
    expect(isLeavingPage()).toBe(true);
  });
});
