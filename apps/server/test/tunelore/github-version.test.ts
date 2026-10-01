import { describe, it, expect, vi, afterEach } from "vitest";

import { GithubAPI } from "../../src/tools/apis/githubApi";

describe("GithubAPI.lastVersion", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns undefined instead of throwing when the repository is private (404)", async () => {
    vi.spyOn(GithubAPI.client, "get").mockRejectedValue(new Error("404"));
    await expect(GithubAPI.lastVersion()).resolves.toBeUndefined();
  });
});
