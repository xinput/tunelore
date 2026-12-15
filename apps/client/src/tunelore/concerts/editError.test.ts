import { AxiosError, AxiosHeaders } from "axios";
import { describe, expect, it } from "vitest";

import { editErrorMessage, NOT_OWNER } from "./editError";

const withStatus = (status: number) =>
  new AxiosError("fail", undefined, undefined, undefined, {
    status,
    statusText: "",
    data: {},
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

describe("editErrorMessage", () => {
  it("explains a 403 as someone else's concert", () => {
    expect(editErrorMessage(withStatus(403), "Could not save.")).toBe(
      NOT_OWNER,
    );
  });

  it("falls back for other failures", () => {
    expect(editErrorMessage(withStatus(500), "Could not save.")).toBe(
      "Could not save.",
    );
    expect(editErrorMessage(new Error("offline"), "Could not save.")).toBe(
      "Could not save.",
    );
  });
});
