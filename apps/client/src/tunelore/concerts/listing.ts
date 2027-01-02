import { parseLocalDate } from "../dates";

const ABSOLUTE = /(Z|[+-]\d{2}:?\d{2})$/;

function toDate(value: string): Date | null {
  if (ABSOLUTE.test(value)) {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return parseLocalDate(value);
}

/** "Fr." → "FR": the tile shows short names in capitals without dots. */
const tileText = (text: string) => text.replace(/\./g, "").toUpperCase();

export interface DateTileParts {
  weekday: string;
  day: string;
  month: string;
}

/** The three lines of a list row's date block, in the viewer's language. */
export function dateTile(value: string, locale?: string): DateTileParts {
  const d = toDate(value);
  if (!d) return { weekday: "", day: "", month: "" };
  const part = (o: Intl.DateTimeFormatOptions) =>
    tileText(new Intl.DateTimeFormat(locale, o).format(d));
  return {
    weekday: part({ weekday: "short" }),
    day: String(d.getDate()).padStart(2, "0"),
    month: part({ month: "short" }),
  };
}

/** "BO" for "Bad Omens", "N" for "Narrator". */
export function initials(name: string): string {
  return name
    .replace(/^the\s+/i, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}
