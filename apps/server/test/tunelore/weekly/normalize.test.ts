import { describe, expect, it } from "vitest";

import { artistKey } from "../../../src/tunelore/weekly/normalize";

describe("artistKey", () => {
  it('treats "&" and "and" the same', () => {
    expect(artistKey("Of Mice & Men")).toBe(artistKey("of mice and men"));
  });

  it("ignores case and accents", () => {
    expect(artistKey("Motörhead")).toBe(artistKey("MOTORHEAD"));
  });

  it("keeps different artists apart", () => {
    expect(artistKey("Bring Me The Horizon")).not.toBe(artistKey("Bring Me"));
  });
});
