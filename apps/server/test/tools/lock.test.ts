import { expect, it, vi } from "vitest";

import { Lock } from "../../src/tools/lock";

vi.mock("../../src/tools/logger", () => ({ logger: { debug: vi.fn() } }));

it("run releases the lock when the work throws", async () => {
  const lock = new Lock("test");
  await expect(
    lock.run(async () => {
      throw new Error("db down");
    }),
  ).rejects.toThrow("db down");
  await expect(lock.run(async () => 1)).resolves.toBe(1);
});
