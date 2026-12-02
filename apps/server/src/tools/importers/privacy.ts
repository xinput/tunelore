import { unlink } from "fs/promises";

import { z } from "zod";

import { setImporterStateCurrent } from "../../database/queries/importer";
import { User } from "../../database/schemas/user";
import { readImportFile } from "../../tunelore/importFile";
import { findMatch, matchByName, searchKey } from "../../tunelore/nameMatch";
import { ImportedPlay, storePlays } from "../../tunelore/pendingPlays";
import { triggerPendingPlays } from "../../tunelore/scheduler";
import { logger } from "../logger";
import { Unpack } from "../types";
import { HistoryImporter, PrivacyImporterState } from "./types";

// Tunelore: entries stored per database round, and how often progress is logged.
const CHUNK = 1000;

const privacyFileSchema = z.array(
  z.object({
    endTime: z.string(),
    artistName: z.string(),
    trackName: z.string(),
    msPlayed: z.number(),
  }),
);

export type PrivacyItem = Unpack<z.infer<typeof privacyFileSchema>>;

export class PrivacyImporter implements HistoryImporter<"privacy"> {
  private id: string;

  private userId: string;

  private elements: PrivacyItem[] | null;

  private currentItem: number;

  constructor(user: User) {
    this.id = "";
    this.userId = user._id.toString();
    this.elements = null;
    this.currentItem = 0;
  }

  initWithJSONContent = async (content: any[]) => {
    const value = privacyFileSchema.safeParse(content);
    if (value.success) {
      this.elements = value.data;
      return content;
    }
    logger.error(
      "The import files do not match the expected format. Check that you uploaded the right files from the Spotify export; the details follow.",
      JSON.stringify(value.error.issues, null, " "),
    );
    return null;
  };

  initWithFiles = async (filePaths: string[]) => {
    const files = await Promise.all(filePaths.map((f) => readImportFile(f)));
    const filesContent = files.map((f) => JSON.parse(f));

    const totalContent = filesContent.reduce<PrivacyItem[]>((acc, curr) => {
      acc.push(...curr);
      return acc;
    }, []);

    if (!(await this.initWithJSONContent(totalContent))) {
      return false;
    }

    return true;
  };

  init = async (
    existingState: PrivacyImporterState | null,
    filePaths: string[],
  ) => {
    try {
      this.currentItem = existingState?.current ?? 0;
      const success = await this.initWithFiles(filePaths);
      if (success) {
        return { total: this.elements!.length };
      }
    } catch (e) {
      logger.error(e);
    }
    return null;
  };

  // Tunelore: asks Spotify nothing. Names are matched against stored tracks;
  // the rest wait as pending plays and are searched later within the Spotify
  // request budget (tunelore/pendingPlays.ts).
  run = async (id: string) => {
    this.id = id;
    if (!this.elements) {
      return false;
    }
    const total = this.elements.length;
    const sum = { stored: 0, waiting: 0, duplicates: 0, skipped: 0 };
    for (let start = this.currentItem; start < total; start += CHUNK) {
      const entries = this.elements
        .slice(start, start + CHUNK)
        // Played for less than 30 seconds
        .filter((e) => e.msPlayed >= 30 * 1000);
      sum.skipped += Math.min(CHUNK, total - start) - entries.length;
      const matches = await matchByName(this.userId, entries);
      const plays: ImportedPlay[] = entries.map((e) => {
        const match = findMatch(matches, e.trackName, e.artistName);
        return {
          trackId: match?.trackId ?? searchKey(e.trackName, e.artistName),
          sameAs: match?.sameAs,
          playedAt: new Date(`${e.endTime}Z`),
          trackName: e.trackName,
          artistName: e.artistName,
          msPlayed: e.msPlayed,
        };
      });
      const result = await storePlays(this.userId, plays);
      sum.stored += result.stored;
      sum.waiting += result.waiting;
      sum.duplicates += result.duplicates;
      this.currentItem = Math.min(start + CHUNK, total);
      await setImporterStateCurrent(this.id, this.currentItem);
      logger.info(
        `[import] ${this.currentItem}/${total}: ${sum.stored} plays stored, ${sum.waiting} waiting for a Spotify search, ${sum.duplicates} duplicates, ${sum.skipped} skipped`,
      );
    }
    void triggerPendingPlays();
    return true;
  };

  cleanup = async (filePaths: string[]) => {
    await Promise.all(filePaths.map((f) => unlink(f)));
  };
}
