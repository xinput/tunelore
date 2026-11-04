import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  bookmarkletHref,
  decodeDraft,
  encodeDraft,
  type ManualConcertDraft,
  parseConcertArchives,
} from "./concertArchives";

const jsonLd = readFileSync(
  join(__dirname, "fixtures/underground-2010.jsonld.json"),
  "utf8",
);

describe("parseConcertArchives", () => {
  it("reads the Underground 2010 concert", () => {
    const d = parseConcertArchives([jsonLd]);
    expect(d).toEqual({
      title: "Asking Alexandria / Dance Gavin Dance / Face (US) / In Fear",
      date: "2010-04-14",
      venueName: "Underground",
      city: "Cologne",
      isFestival: false,
      sourceUrl:
        "https://www.concertarchives.org/concerts/underground-festival-2010",
      artists: [
        { name: "Asking Alexandria", headliner: true },
        { name: "Dance Gavin Dance", headliner: false },
        { name: "Face", headliner: false },
        { name: "In Fear", headliner: false },
      ],
      probableSetlists: [],
    });
  });

  it("keeps a different end date and spots festivals", () => {
    const ld = {
      ...JSON.parse(jsonLd),
      name: "Summer Breeze Festival 2010",
      endDate: "2010-04-16",
    };
    const d = parseConcertArchives([JSON.stringify(ld)]);
    expect(d?.endDate).toBe("2010-04-16");
    expect(d?.isFestival).toBe(true);
  });

  it("is null without a MusicEvent", () => {
    expect(
      parseConcertArchives(["{not json", '{"@type":"Organization"}']),
    ).toBeNull();
  });
});

describe("draft encoding", () => {
  const draft: ManualConcertDraft = {
    title: "Mötley Crüe",
    date: "2010-06-01",
    venueName: "Kölner Dom",
    city: "Köln",
    isFestival: false,
    artists: [{ name: "Mötley Crüe", headliner: true }],
    probableSetlists: [
      {
        act: "Mötley Crüe",
        date: "2010-05-30",
        url: "https://www.setlist.fm/setlist/x/2010/y-1.html",
        songs: ["Dr. Feelgood"],
      },
    ],
  };

  it("round-trips umlauts with URL-safe characters", () => {
    const s = encodeDraft(draft);
    expect(s).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeDraft(s)).toEqual(draft);
  });

  it("is null for garbage", () => {
    expect(decodeDraft("%%%")).toBeNull();
    expect(decodeDraft(encodeDraft({ ...draft, title: "" }))).toBeNull();
  });
});

describe("bookmarkletHref", () => {
  it("is a javascript: URL that parses", () => {
    const href = bookmarkletHref("https://tl.example");
    expect(href.startsWith("javascript:")).toBe(true);
    const code = decodeURIComponent(href.slice("javascript:".length));
    expect(code).toContain('"https://tl.example"');
    expect(() => new Function(code)).not.toThrow();
  });
});
