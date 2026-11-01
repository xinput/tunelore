import { parseLocalDate } from "../dates";

const ABSOLUTE = /(Z|[+-]\d{2}:?\d{2})$/;
const LOCAL_TIME = /T(\d{2}):(\d{2})/;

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

/** "19:30" for a date-time, null for a plain date. */
export function timeOf(value: string): string | null {
  if (ABSOLUTE.test(value)) {
    const d = toDate(value);
    if (!d) return null;
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  const m = LOCAL_TIME.exec(value);
  return m ? `${m[1]}:${m[2]}` : null;
}

/** Why a concert near you is listed: how much the user plays the act. */
export function playsLine(plays: number, isFestival: boolean): string | null {
  if (plays <= 0) return null;
  return isFestival
    ? `${plays} plays from this lineup`
    : `You played them ${plays}×`;
}
