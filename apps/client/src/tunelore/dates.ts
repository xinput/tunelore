import { DateFormatter } from "../services/date";

const LOCAL_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::\d{2})?)?$/;

export function parseLocalDate(value: string): Date | null {
  const m = LOCAL_DATE.exec(value);
  if (!m) {
    return null;
  }
  const [y, mo, d, h, mi] = m.slice(1).map((p) => (p ? Number(p) : 0));
  return new Date(y!, mo! - 1, d, h, mi);
}

export function formatReleaseDate(releaseDate: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(releaseDate)) {
    return releaseDate;
  }
  const date = parseLocalDate(releaseDate);
  return date ? DateFormatter.toDayMonthYear(date) : releaseDate;
}

export function formatEventDateTime(datetime: string) {
  const currentYear = new Date().getFullYear();
  if (/(Z|[+-]\d{2}:?\d{2})$/.test(datetime)) {
    const abs = new Date(datetime);
    if (!Number.isNaN(abs.getTime())) {
      return DateFormatter.toWeekdayDayMonthTime(
        abs,
        abs.getFullYear() !== currentYear,
      );
    }
  }
  const date = parseLocalDate(datetime);
  if (!date) {
    return datetime;
  }
  const withYear = date.getFullYear() !== currentYear;
  if (/^\d{4}-\d{2}-\d{2}$/.test(datetime)) {
    return DateFormatter.toWeekdayDayMonth(date, withYear);
  }
  return DateFormatter.toWeekdayDayMonthTime(date, withYear);
}
