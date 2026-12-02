import { unlink } from "fs/promises";

import { z } from "zod";

import { setImporterStateCurrent } from "../../database/queries/importer";
import { User } from "../../database/schemas/user";
import { readImportFile } from "../../tunelore/importFile";
import { ImportedPlay, storePlays } from "../../tunelore/pendingPlays";
import { triggerPendingPlays } from "../../tunelore/scheduler";
import { logger } from "../logger";
import { Unpack } from "../types";
import { FullPrivacyImporterState, HistoryImporter } from "./types";

// Tunelore: entries stored per database round, and how often progress is logged.
const CHUNK = 1000;

const fullPrivacyFileSchema = z.array(
  z.object({
    ts: z.string(),
    ms_played: z.number(),
    spotify_track_uri: z.string().nullable(),
    master_metadata_track_name: z.string().nullable(),
    master_metadata_album_artist_name: z.string().nullable(),
  }),
);

export type FullPrivacyItem = Unpack<z.infer<typeof fullPrivacyFileSchema>>;

export class FullPrivacyImporter implements HistoryImporter<"full-privacy"> {
  private id: string;

  private userId: string;

  private elements: FullPrivacyItem[] | null;

  private currentItem: number;

  constructor(user: User) {
    this.id = "";
    this.userId = user._id.toString();
    this.elements = null;
    this.currentItem = 0;
  }

  static idFromSpotifyURI = (uri: string) => uri.split(":")[2];

  initWithJSONContent = async (content: any[]) => {
    const value = fullPrivacyFileSchema.safeParse(content);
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

    const totalContent = filesContent.reduce<FullPrivacyItem[]>((acc, curr) => {
      acc.push(...curr);
      return acc;
    }, []);

    if (!(await this.initWithJSONContent(totalContent))) {
      return false;
    }

    return true;
  };

  init = async (
    existingState: FullPrivacyImporterState | null,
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

  /** Tunelore: one entry as a play; null when it is skipped. */
  static toPlay = (content: FullPrivacyItem): ImportedPlay | null => {
    if (
      !content.spotify_track_uri ||
      !content.master_metadata_track_name ||
      !content.master_metadata_album_artist_name ||
      // Played for less than 30 seconds
      content.ms_played < 30 * 1000
    ) {
      return null;
    }
    const trackId = FullPrivacyImporter.idFromSpotifyURI(
      content.spotify_track_uri,
    );
    if (!trackId) {
      return null;
    }
    return {
      trackId,
      playedAt: new Date(content.ts),
      trackName: content.master_metadata_track_name,
      artistName: content.master_metadata_album_artist_name,
      msPlayed: content.ms_played,
    };
  };

  // Tunelore: asks Spotify nothing. Plays of unknown tracks wait as pending
  // plays and are filled in later within the Spotify request budget
  // (tunelore/pendingPlays.ts).
  run = async (id: string) => {
    this.id = id;
    if (!this.elements) {
      return false;
    }
    const total = this.elements.length;
    const sum = { stored: 0, waiting: 0, duplicates: 0, skipped: 0 };
    for (let start = this.currentItem; start < total; start += CHUNK) {
      const plays: ImportedPlay[] = [];
      for (const content of this.elements.slice(start, start + CHUNK)) {
        const play = FullPrivacyImporter.toPlay(content);
        if (play) {
          plays.push(play);
        } else {
          sum.skipped += 1;
        }
      }
      const result = await storePlays(this.userId, plays);
      sum.stored += result.stored;
      sum.waiting += result.waiting;
      sum.duplicates += result.duplicates;
      this.currentItem = Math.min(start + CHUNK, total);
      await setImporterStateCurrent(this.id, this.currentItem);
      logger.info(
        `[import] ${this.currentItem}/${total}: ${sum.stored} plays stored, ${sum.waiting} waiting for track info, ${sum.duplicates} duplicates, ${sum.skipped} skipped`,
      );
    }
    void triggerPendingPlays();
    return true;
  };

  cleanup = async (filePaths: string[]) => {
    await Promise.all(filePaths.map((f) => unlink(f)));
  };
}
