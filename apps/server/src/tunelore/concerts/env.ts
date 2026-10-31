import { readFileSync } from "node:fs";

export interface ConcertsEnv {
  setlistfmKey?: string;
  degoogUrl?: string;
}

function readKeyFile(path: string | undefined): string | undefined {
  if (!path) return undefined;
  try {
    return readFileSync(path, "utf8").trim() || undefined;
  } catch {
    return undefined;
  }
}

/** Optional concert settings; a missing value turns its feature off. */
export function concertsEnv(): ConcertsEnv {
  return {
    setlistfmKey:
      process.env.SETLISTFM_API_KEY?.trim() ||
      readKeyFile(process.env.SETLISTFM_API_KEY_FILE),
    degoogUrl: process.env.DEGOOG_URL?.trim().replace(/\/+$/, "") || undefined,
  };
}
