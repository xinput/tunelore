import { describe, expect, it, vi } from "vitest";

import { logger } from "../../../src/tools/logger";
import { inBackground } from "../../../src/tunelore/concerts/background";

describe("inBackground", () => {
  it("logs a failed job instead of leaving an unhandled rejection", async () => {
    const error = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    inBackground("poster", () => Promise.reject(new Error("db down")));
    await new Promise((r) => setTimeout(r, 20));
    process.off("unhandledRejection", unhandled);
    expect(unhandled).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith(
      "[tunelore] Background job poster failed",
      expect.any(Error),
    );
  });

  it("logs a job that throws synchronously", async () => {
    const error = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    inBackground("sync", () => {
      throw new Error("boom");
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(error).toHaveBeenCalled();
  });
});
