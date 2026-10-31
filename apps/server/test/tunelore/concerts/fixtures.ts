import { readFileSync } from "node:fs";
import { join } from "node:path";

import type {
  ConcertEvent,
  ConcertSource,
} from "../../../src/tunelore/concerts/types";

/** Minimal valid tl_concert_events document. */
export function eventDoc(
  key: string,
  o: Partial<ConcertEvent> = {},
): Partial<ConcertEvent> {
  const [source, sourceId] = key.split(":");
  return {
    key,
    source: source as ConcertSource,
    sourceId,
    title: "Paleface Swiss - Cursed Tour 2026",
    date: "2026-01-29",
    venueName: "Turbinenhalle",
    city: "Oberhausen",
    ...o,
  };
}

/** A JSON fixture copied from Medialore's mock data. */
export function fixture<T = any>(name: string): T {
  return JSON.parse(readFileSync(join(__dirname, "fixtures", name), "utf8"));
}
