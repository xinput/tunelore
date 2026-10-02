import { describe, expect, it } from "vitest";

import { isAddonProduct } from "../../src/tunelore/events/addons";

describe("isAddonProduct", () => {
  it.each([
    ["Parkticket - I Prevail", []],
    ["Trikot Upgrade - BONEZ MC & RAF CAMORA", ["RAF Camora"]],
    ["In Flames Meet & Greet Package", ["In Flames"]],
    ["Meet & Greet VIP Package - Catch Your Breath", ["Catch Your Breath"]],
    ["Trivium Side Stage Package", ["Trivium"]],
    ["Early Entry & Merchandise Package - President", ["President"]],
    ["Catch Your Breath - VIP Upgrade", ["Catch Your Breath"]],
    ["Fanpaket - Electric Callboy", ["Electric Callboy"]],
    ["Hotelpaket - Electric Callboy", ["Electric Callboy"]],
  ])("flags %s", (name, names) => {
    expect(isAddonProduct(name, names)).toBe(true);
  });

  it.each([
    ["Tokio Hotel - Live 2027", ["Tokio Hotel"]],
    [
      "BONEZ MC & RAF CAMORA - 10 JAHRE PALMEN AUS PLASTIK - OPEN AIRS 2027",
      ["RAF Camora"],
    ],
    ["In Flames + Trivium - European Co-Headline-Tour 2027", ["In Flames"]],
    ["Catch Your Breath - Not Broken Enough Tour 2027", ["Catch Your Breath"]],
    ["Hotel Diablo Tour 2027", ["Machine Gun Kelly"]],
    ["Acoustic Lounge Tour", ["Some Band"]],
    ["Hospitality in the Park Festival", []],
  ])("keeps %s", (name, names) => {
    expect(isAddonProduct(name, names)).toBe(false);
  });
});
