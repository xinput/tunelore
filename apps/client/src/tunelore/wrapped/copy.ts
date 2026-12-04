import type { SongFact, TimeMachineFact, VibeId, WrappedAlbum } from "../types";
import { minutes } from "./wrapped";

const num = (n: number) => n.toLocaleString("en-GB");
const times = (n: number) => (n === 1 ? "once" : `${num(n)} times`);
const mins = (ms: number) => {
  const m = minutes(ms);
  return `${num(m)} minute${m === 1 ? "" : "s"}`;
};

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "younger" when the music got newer than the year before, "older" when older. */
export function musicalAgeAnswer(
  age: number,
  previousAge: number | null,
): "younger" | "same" | "older" {
  if (previousAge === null || age === previousAge) return "same";
  return age > previousAge ? "older" : "younger";
}

/** "2026-01-01 00:30" to "1 January · 00:30"; no timezone conversion. */
export function firstSongWhen(local: string): string {
  const [date = "", time = ""] = local.split(" ");
  const [, month = "", day = ""] = date.split("-");
  return `${Number(day)} ${MONTHS[Number(month) - 1] ?? ""} · ${time}`;
}

/** "2026-01-03" to "3 Jan"; no timezone conversion. */
export function shortDate(local: string): string {
  const [, month = "", day = ""] = local.split("-");
  return `${Number(day)} ${MONTHS[Number(month) - 1]?.slice(0, 3) ?? ""}`;
}

export function songFactText(f: SongFact): string {
  switch (f.kind) {
    case "streak":
      return `You played it ${num(f.days)} days in a row`;
    case "oneDay": {
      const day = new Date(`${f.date}T00:00:00Z`).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        timeZone: "UTC",
      });
      return `You played it ${times(f.plays)} on ${day}`;
    }
    case "firstMonth":
      return `It joined your rotation in ${MONTHS[f.month - 1]}`;
    case "total":
      return `You played it ${times(f.plays)} this year`;
  }
}

export function albumFactText(f: NonNullable<WrappedAlbum["fact"]>): string {
  return f.kind === "days"
    ? `You came back to it on ${num(f.days)} different days`
    : `That is ${mins(f.ms)} with this one album`;
}

export function yearFactText(f: TimeMachineFact, storyYear: number): string {
  switch (f.kind) {
    case "found":
      return `You found ${f.artistName}, and have played them ${times(f.playsSince)} since`;
    case "peakYear":
      return `${f.artistName} had their biggest year ever: ${mins(f.ms)}`;
    case "loop":
      return `${f.songName} by ${f.artistName} ran on loop for ${mins(f.ms)}`;
    case "album":
      return `${f.albumName} by ${f.artistName} got ${num(f.plays)} plays`;
    case "stillPlaying":
      return `${f.songName} still comes back: ${times(f.playsNow)} in ${storyYear}`;
    case "faded":
      return f.msNow === 0
        ? `${f.artistName} did not come up once in ${storyYear}`
        : `${f.artistName} faded out: just ${mins(f.msNow)} in ${storyYear}`;
    case "minutes":
      return "Music kept you company all year";
  }
}

export const VIBES: Record<VibeId, { title: string; line: string }> = {
  basementShow: {
    title: "Basement show at 2 a.m.",
    line: "Loud, raw and a little sweaty: you like your music close and unpolished.",
  },
  arenaSoundcheck: {
    title: "Arena soundcheck",
    line: "Big hooks and big sound: you play music made to fill a hall.",
  },
  nightDrive: {
    title: "Night drive on an empty highway",
    line: "Moody and smooth, best with the windows down and nowhere to be.",
  },
  festivalMainStage: {
    title: "Festival main stage",
    line: "High energy and singalong choruses: every song sounds like a crowd.",
  },
  arcadeAfterClosing: {
    title: "Arcade after closing",
    line: "Bright, electric and a bit nostalgic: neon beats on repeat.",
  },
  campfire: {
    title: "Campfire with one guitar",
    line: "Warm and quiet: you lean on voices, strings and a good story.",
  },
  studyDesk: {
    title: "Late-night study desk",
    line: "Calm and steady: your music keeps you company while you focus.",
  },
  vinylCafe: {
    title: "Vinyl café, 1978",
    line: "Classic records and timeless songs: you listen like it is a golden age.",
  },
  rooftopGoldenHour: {
    title: "Rooftop at golden hour",
    line: "Easy, sunny and a little dreamy: music for the best light of the day.",
  },
  garageRehearsal: {
    title: "Garage rehearsal room",
    line: "Guitars up and drums loud: you like music a band could play live.",
  },
};

const COUNT_WORDS = ["", "one", "two", "three"];

/** The song-count slide's countdown clause; empty without song-fact slides. */
export function countdownText(songFacts: number): string {
  return songFacts > 0
    ? ` Counting down from ${COUNT_WORDS[songFacts] ?? songFacts}.`
    : "";
}
