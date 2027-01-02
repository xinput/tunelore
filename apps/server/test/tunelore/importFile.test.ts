import { mkdtemp, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { gzipSync } from "zlib";

import { describe, expect, it } from "vitest";

import {
  readImportEntries,
  readImportFile,
} from "../../src/tunelore/importFile";

const json = JSON.stringify([{ ts: "2024-01-01T00:00:00Z", ms_played: 1 }]);

describe("readImportFile", () => {
  it("reads plain JSON", async () => {
    const dir = await mkdtemp(join(tmpdir(), "import-"));
    await writeFile(join(dir, "plain"), json);
    expect(await readImportFile(join(dir, "plain"))).toBe(json);
  });

  it("unpacks gzipped JSON", async () => {
    const dir = await mkdtemp(join(tmpdir(), "import-"));
    await writeFile(join(dir, "packed"), gzipSync(json));
    expect(await readImportFile(join(dir, "packed"))).toBe(json);
  });

  it("refuses a file that unpacks to more than the cap", async () => {
    const dir = await mkdtemp(join(tmpdir(), "import-"));
    await writeFile(join(dir, "bomb"), gzipSync(Buffer.alloc(10_000)));
    await expect(readImportFile(join(dir, "bomb"), 1000)).rejects.toThrow(
      /unpacks to more than 1000 bytes/,
    );
  });
});

describe("readImportEntries", () => {
  it("joins the files and caps their total size", async () => {
    const dir = await mkdtemp(join(tmpdir(), "import-"));
    const files = [join(dir, "a"), join(dir, "b")];
    await writeFile(files[0]!, json);
    await writeFile(files[1]!, gzipSync(json));
    expect(await readImportEntries(files)).toHaveLength(2);
    await expect(readImportEntries(files, json.length * 2 - 1)).rejects.toThrow(
      /unpack/,
    );
  });
});
