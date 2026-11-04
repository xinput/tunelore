// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { parseProbableSetlists } from "./concertArchives";

const html = readFileSync(
  join(__dirname, "fixtures/underground-2010-setlists.html"),
  "utf8",
);

describe("parseProbableSetlists", () => {
  it("reads the closest setlists of Underground 2010", () => {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const out = parseProbableSetlists(doc);
    expect(out.map((p) => [p.act, p.date, p.songs.length])).toEqual([
      ["Asking Alexandria", "2010-04-27", 7],
      ["Dance Gavin Dance", "2010-04-16", 10],
    ]);
    expect(out[0]!.songs[0]).toBe("A Prophecy");
    expect(out[0]!.songs[1]).toBe("When Everyday's the Weekend");
    expect(out[0]!.url).toBe(
      "https://www.setlist.fm/setlist/asking-alexandria/2010/wedgewood-rooms-portsmouth-england-53d17ba9.html",
    );
  });

  it("skips exact setlists", () => {
    const doc = new DOMParser().parseFromString(html, "text/html");
    doc.querySelectorAll(".text-warning").forEach((el) => el.remove());
    expect(parseProbableSetlists(doc)).toEqual([]);
  });
});
