import { unlink } from "fs/promises";

import { Response, Router } from "express";
import multer from "multer";
import { z } from "zod";

import {
  getImporterState,
  getUserImporterState,
} from "../database/queries/importer";
import { getWithDefault } from "../tools/env";
import {
  canUserImport,
  cleanupImport,
  runImporter,
} from "../tools/importers/importer";
import {
  ImporterStateFromType,
  ImporterStateType,
} from "../tools/importers/types";
import { logger } from "../tools/logger";
import { logged, notAlreadyImporting, validate } from "../tools/middleware";
import { LoggedRequest } from "../tools/types";

export const router = Router();

// Kept until the import is done, so a retry after a restart still finds
// them; the production image points this at a volume (Dockerfile).
const upload = multer({
  dest: getWithDefault("IMPORT_DIR", "/tmp/imports/"),
  limits: {
    files: 50,
    fileSize: 1024 * 1024 * 20, // 20 mo
  },
});

async function removeFiles(paths: string[]) {
  await Promise.all(
    paths.map((f) =>
      unlink(f).catch((e) =>
        logger.warn(`Could not remove import file ${f}`, e),
      ),
    ),
  );
}

/**
 * Starts an import and answers once it is initialised. Files of a new upload
 * are removed when the import does not start: no import state keeps them for
 * a retry. A failure before initialisation still answers (500).
 */
function startImport<T extends ImporterStateType>(
  res: Response,
  existingStateId: string | null,
  type: T,
  userId: string,
  metadata: ImporterStateFromType<T>["metadata"],
  newUpload: boolean,
) {
  let initDone = false;
  const removeUpload = async () => {
    if (newUpload) await removeFiles(metadata as string[]);
  };
  runImporter(existingStateId, type, userId, metadata, (success) => {
    initDone = true;
    if (success) {
      res.status(200).send({ code: "IMPORT_STARTED" });
      return;
    }
    void removeUpload();
    res.status(400).send({ code: "IMPORT_INIT_FAILED" });
  }).catch(async (e) => {
    logger.error(e);
    if (initDone) return;
    await removeUpload();
    if (!res.headersSent) {
      res.status(500).send({ code: "IMPORT_INIT_FAILED" });
    }
  });
}

router.post(
  "/import/privacy",
  logged,
  notAlreadyImporting,
  upload.array("imports", 50),
  async (req, res) => {
    const { files, user } = req as LoggedRequest;

    if (!files) {
      res.status(400).end();
      return;
    }

    if (!canUserImport(user._id.toString())) {
      await removeFiles((files as Express.Multer.File[]).map((f) => f.path));
      res.status(400).send({ code: "ALREADY_IMPORTING" });
      return;
    }

    startImport(
      res,
      null,
      "privacy",
      user._id.toString(),
      (files as Express.Multer.File[]).map((f) => f.path),
      true,
    );
  },
);

router.post(
  "/import/full-privacy",
  logged,
  notAlreadyImporting,
  upload.array("imports", 50),
  async (req, res) => {
    const { files, user } = req as LoggedRequest;

    if (!files) {
      res.status(400).end();
      return;
    }

    if (!canUserImport(user._id.toString())) {
      await removeFiles((files as Express.Multer.File[]).map((f) => f.path));
      res.status(400).send({ code: "ALREADY_IMPORTING" });
      return;
    }

    startImport(
      res,
      null,
      "full-privacy",
      user._id.toString(),
      (files as Express.Multer.File[]).map((f) => f.path),
      true,
    );
  },
);

const retrySchema = z.object({ existingStateId: z.string() });

router.post("/import/retry", logged, notAlreadyImporting, async (req, res) => {
  const { user } = req as LoggedRequest;
  const { existingStateId } = validate(req.body, retrySchema);

  const importState =
    await getImporterState<ImporterStateType>(existingStateId);
  if (!importState || importState.user.toString() !== user._id.toString()) {
    res.status(404).end();
    return;
  }

  if (importState.status !== "failure") {
    res.status(400).end();
    return;
  }

  startImport(
    res,
    importState._id.toString(),
    importState.type,
    user._id.toString(),
    importState.metadata,
    false,
  );
});

const cleanupImportSchema = z.object({ id: z.string() });

router.delete("/import/clean/:id", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const { id } = validate(req.params, cleanupImportSchema);

  const importState = await getImporterState(id);
  if (!importState) {
    res.status(404).end();
    return;
  }
  if (importState.user.toString() !== user._id.toString()) {
    res.status(404).end();
    return;
  }
  await cleanupImport(importState._id.toString());
  res.status(204).end();
});

router.get("/imports", logged, async (req, res) => {
  const { user } = req as LoggedRequest;

  const state = await getUserImporterState(user._id.toString());
  res.status(200).send(state);
});
