import type { WrappedGenres } from "./queries";

export type VibeId =
  | "basementShow"
  | "arenaSoundcheck"
  | "nightDrive"
  | "festivalMainStage"
  | "arcadeAfterClosing"
  | "campfire"
  | "studyDesk"
  | "vinylCafe"
  | "rooftopGoldenHour"
  | "garageRehearsal";

const FAMILIES = {
  heavy: ["metal", "core", "djent", "screamo"],
  electronic: [
    "edm",
    "house",
    "techno",
    "trance",
    "big room",
    "dubstep",
    "electro",
    "drum and bass",
  ],
  game: ["video game", "soundtrack", "chiptune", "anime"],
  acoustic: ["acoustic", "folk", "singer-songwriter"],
  chill: ["lo-fi", "lofi", "chill", "ambient", "classical", "jazz"],
  pop: ["pop"],
} as const;

type Family = keyof typeof FAMILIES;

const LATE_MIN = 0.3;
const VINTAGE_MAX_YEAR = 1990;
const GOLDEN_HOURS = { from: 17, to: 21 };

/** The family whose genres hold the largest share of listening. */
function topFamily(genres: WrappedGenres): Family | null {
  let best: Family | null = null;
  let bestScore = 0;
  for (const family of Object.keys(FAMILIES) as Family[]) {
    const score = genres.top
      .filter(({ name }) =>
        FAMILIES[family].some((word) => name.toLowerCase().includes(word)),
      )
      .reduce((sum, { share }) => sum + share, 0);
    if (score > bestScore) {
      best = family;
      bestScore = score;
    }
  }
  return best;
}

/** The listening "vibe" of the year; null without genre data. */
export function pickVibe(i: {
  genres: WrappedGenres | null;
  lateShare: number;
  averageYear: number | null;
  peakHour: number;
}): VibeId | null {
  if (!i.genres) {
    return null;
  }
  const family = topFamily(i.genres);
  const late = i.lateShare >= LATE_MIN;
  if (family === "heavy") {
    return late ? "basementShow" : "arenaSoundcheck";
  }
  if (family === "electronic") {
    return late ? "nightDrive" : "festivalMainStage";
  }
  if (family === "game") {
    return "arcadeAfterClosing";
  }
  if (family === "acoustic") {
    return "campfire";
  }
  if (family === "chill") {
    return "studyDesk";
  }
  if (i.averageYear !== null && i.averageYear <= VINTAGE_MAX_YEAR) {
    return "vinylCafe";
  }
  if (
    family === "pop" &&
    i.peakHour >= GOLDEN_HOURS.from &&
    i.peakHour <= GOLDEN_HOURS.to
  ) {
    return "rooftopGoldenHour";
  }
  return "garageRehearsal";
}
