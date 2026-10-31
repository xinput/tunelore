import { describe, expect, it } from "vitest";

import {
  cityKey,
  concertTitle,
  venueKey,
} from "../../../src/tunelore/concerts/text";

describe("concert text rules", () => {
  it("titles a concert by its tour, falling back to the venue", () => {
    expect(concertTitle("Architects", "The Classic Symptoms Tour", "X")).toBe(
      "Architects - The Classic Symptoms Tour",
    );
    expect(concertTitle("A", "", "E-Werk")).toBe("A @ E-Werk");
  });

  it("maps English exonyms and suffixes to one city key", () => {
    expect(cityKey("Cologne")).toBe("koln");
    expect(cityKey("Köln")).toBe("koln");
    expect(cityKey("Nürburg/Eifel")).toBe("nurburg");
  });

  it("venueKey merges E-Werk Köln and E-Werk in Cologne", () => {
    expect(venueKey("E-Werk Köln", "Köln")).toEqual(
      venueKey("E-Werk", "Cologne"),
    );
    expect(venueKey("E-Werk, Cologne", "Köln")).toEqual(["e-werk", "koln"]);
  });

  it("keeps a same-named venue in another city apart", () => {
    expect(venueKey("E-Werk", "Erlangen")).not.toEqual(
      venueKey("E-Werk", "Köln"),
    );
  });
});
