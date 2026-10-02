/**
 * Categorical series colors for multi-series charts, in fixed order (never
 * cycled). Validated with the dataviz validator against the card surface
 * #1A1F26 in dark mode: lightness band, chroma, CVD and normal-vision
 * separation, 3:1 contrast. Brand teal #00E5AB is too light for the band, so
 * slot 0 is a deeper teal; single-series charts keep the brand teal.
 */
export const chartPalette = [
  "#00AD82",
  "#447BE4",
  "#CB7F00",
  "#8451C9",
  "#6B9E1F",
  "#D85891",
  "#1AA1C9",
  "#CB4838",
] as const;

/** Bars for earlier periods, behind the highlighted current one. */
export const chartMuted = "#2C3A47";
