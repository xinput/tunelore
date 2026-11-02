import { gunzipSync } from "zlib";

import { describe, expect, it } from "vitest";

import { gzipFile } from "./gzipFile";

describe("gzipFile", () => {
  it("gzips the content and appends .gz to the name", async () => {
    const json = JSON.stringify([{ ts: "2024-01-01T00:00:00Z" }]);
    const packed = await gzipFile(
      new File([json], "Streaming_History_Audio_2024.json"),
    );
    expect(packed.name).toBe("Streaming_History_Audio_2024.json.gz");
    const bytes = Buffer.from(await packed.arrayBuffer());
    expect(gunzipSync(bytes).toString()).toBe(json);
  });
});
