import { access, mkdtemp, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";

import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { app } from "../../src/app";
import { ImporterStateModel } from "../../src/database/Models";
import * as importer from "../../src/tools/importers/importer";
import { authCookie, makeUser, useMemoryMongo } from "./helpers";

vi.mock("web-push", () => ({
  generateVAPIDKeys: vi.fn(() => ({ publicKey: "pub", privateKey: "priv" })),
  setVapidDetails: vi.fn(),
  sendNotification: vi.fn(),
}));
vi.mock("../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  LogLevelAccepts: vi.fn(() => false),
}));
vi.mock("../../src/tools/importers/importer", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../../src/tools/importers/importer")>();
  return { ...original, runImporter: vi.fn(original.runImporter) };
});

useMemoryMongo();

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

describe("cleanupImport", () => {
  it("removes the files of a failed import", async () => {
    const user = await makeUser();
    const dir = await mkdtemp(join(tmpdir(), "import-"));
    const file = join(dir, "upload");
    await writeFile(file, "[]");
    const state = await ImporterStateModel.create({
      user: user._id,
      type: "privacy",
      total: 1,
      current: 0,
      metadata: [file],
      status: "failure",
    });
    await importer.cleanupImport(state._id.toString());
    expect(await exists(file)).toBe(false);
    expect((await ImporterStateModel.findById(state._id))?.status).toBe(
      "failure-removed",
    );
  });
});

describe("POST /import/privacy", () => {
  it("answers 500 and removes the upload when the import fails before init", async () => {
    const user = await makeUser();
    vi.mocked(importer.runImporter).mockRejectedValueOnce(new Error("db down"));
    const res = await request(app)
      .post("/import/privacy")
      .set("Cookie", await authCookie(user._id.toString()))
      .attach("imports", Buffer.from("[]"), "history.json");
    expect(res.status).toBe(500);
    const [files] = vi
      .mocked(importer.runImporter)
      .mock.calls.at(-1)!
      .slice(3) as [string[]];
    expect(files).toHaveLength(1);
    expect(await exists(files[0]!)).toBe(false);
  });

  it("removes the upload when the import does not start", async () => {
    const user = await makeUser();
    const res = await request(app)
      .post("/import/privacy")
      .set("Cookie", await authCookie(user._id.toString()))
      .attach("imports", Buffer.from("not json"), "history.json");
    expect(res.status).toBe(400);
    const [files] = vi
      .mocked(importer.runImporter)
      .mock.calls.at(-1)!
      .slice(3) as [string[]];
    await vi.waitFor(async () => expect(await exists(files[0]!)).toBe(false));
  });

  it("lets the user import again after a file that could not be read", async () => {
    const user = await makeUser({ accessToken: "a", refreshToken: "r" });
    const cookie = await authCookie(user._id.toString());
    for (let i = 0; i < 2; i += 1) {
      const res = await request(app)
        .post("/import/privacy")
        .set("Cookie", cookie)
        .attach("imports", Buffer.from("not json"), "history.json");
      expect(res.body).toEqual({ code: "IMPORT_INIT_FAILED" });
    }
  });
});
