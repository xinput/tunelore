const MONTH = /^(\d{4})-(\d{2})(?:-\d{2}(T\d{2}:\d{2}(:\d{2})?)?)?$/;
const ABSOLUTE = /(Z|[+-]\d{2}:?\d{2})$/;
const LABEL = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
});

/**
 * "YYYY-MM" for a date or local date-time, local time for absolute ones.
 * Year-only release dates key on the year; anything else keys on itself.
 */
export function monthKey(value: string): string {
  if (ABSOLUTE.test(value)) {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    }
  }
  const m = MONTH.exec(value);
  return m ? `${m[1]}-${m[2]}` : value;
}

function monthLabel(key: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(key);
  return m ? LABEL.format(new Date(Number(m[1]), Number(m[2]) - 1, 1)) : key;
}

export interface MonthGroup<T> {
  key: string;
  label: string;
  items: T[];
}

/** Splits a date-sorted list into runs of the same month, keeping order. */
export function groupByMonth<T>(
  items: T[],
  date: (item: T) => string,
): MonthGroup<T>[] {
  const groups: MonthGroup<T>[] = [];
  for (const item of items) {
    const key = monthKey(date(item));
    const last = groups.at(-1);
    if (last?.key === key) {
      last.items.push(item);
    } else {
      groups.push({ key, label: monthLabel(key), items: [item] });
    }
  }
  return groups;
}
