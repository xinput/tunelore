import { describe, expect, it } from "vitest";

import { uploadFailedMessage } from "./importErrors";

describe("uploadFailedMessage", () => {
  it("names a too large upload", () => {
    expect(uploadFailedMessage({ response: { status: 413 } }).message).toBe(
      "The upload is too large, import fewer files at once",
    );
  });

  it("includes other HTTP statuses", () => {
    expect(
      uploadFailedMessage({ response: { status: 500 } }).message,
    ).toContain("HTTP 500");
  });

  it("falls back for network errors", () => {
    expect(uploadFailedMessage(new Error("Network Error")).level).toBe("error");
  });
});
