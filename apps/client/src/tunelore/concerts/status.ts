import type {
  ConcertEventDto,
  ConcertListItemDto,
  ConcertStatus,
} from "../types";

const LABELS: Record<ConcertStatus, string> = {
  planning: "Planning",
  completed: "Went",
  dropped: "Dropped",
};

export function statusLabel(s: ConcertStatus): string {
  return LABELS[s];
}

function localIsoDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local start "YYYY-MM-DDTHH:MM:SS"; 20:00 when the provider gave no time. */
export function concertStart(
  e: Pick<ConcertEventDto, "date" | "time">,
): string {
  return `${e.date}T${e.time ?? "20:00"}:00`;
}

/** A planned concert whose last day has passed: ask "Did you go?". */
export function isAwaitingAnswer(item: ConcertListItemDto, now: Date): boolean {
  const last = item.event.endDate ?? item.event.date;
  return item.entry.status === "planning" && last < localIsoDate(now);
}
