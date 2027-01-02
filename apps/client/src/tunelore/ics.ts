import { getEventTitle } from "./eventTitle";
import type { EventFeedItem } from "./types";

const SHOW_MS = 3 * 60 * 60 * 1000;

function fmtIcs(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

const HAS_ZONE = /(?:Z|[+-]\d{2}:?\d{2})$/;

/**
 * DTSTART and DTEND. Provider times without a zone ("2026-11-01T20:00:00")
 * are the venue's wall clock: write them as floating local time, so the
 * calendar shows 20:00 whatever timezone the phone is in. A time with "Z" or
 * an offset is an instant and stays in UTC.
 */
export function icsTimes(datetime: string): { start: string; end: string } {
  if (HAS_ZONE.test(datetime)) {
    const start = new Date(datetime);
    return {
      start: fmtIcs(start),
      end: fmtIcs(new Date(start.getTime() + SHOW_MS)),
    };
  }
  const [date = "", time = "20:00:00"] = datetime.split("T");
  const [y = 0, mo = 1, d = 1] = date.split("-").map(Number);
  const [h = 0, mi = 0, s = 0] = time.split(":").map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi, s);
  const floating = (ms: number) => fmtIcs(new Date(ms)).replace(/Z$/, "");
  return { start: floating(wall), end: floating(wall + SHOW_MS) };
}

/** A concert over several days: an all-day event, whose DTEND is the day after. */
function icsDates(e: EventFeedItem): string[] {
  const first = e.datetime.slice(0, 10);
  if (e.endDate && e.endDate > first) {
    const after = new Date(`${e.endDate}T00:00:00Z`);
    after.setUTCDate(after.getUTCDate() + 1);
    const day = (iso: string) => iso.slice(0, 10).replaceAll("-", "");
    return [
      `DTSTART;VALUE=DATE:${day(first)}`,
      `DTEND;VALUE=DATE:${day(after.toISOString())}`,
    ];
  }
  const { start, end } = icsTimes(e.datetime);
  return [`DTSTART:${start}`, `DTEND:${end}`];
}

const encoder = new TextEncoder();

/**
 * RFC 5545 line folding: at most 75 octets per line, continuation starts with
 * a space. A raw CR or LF would end the property and start a forged one, so
 * they are dropped (TEXT values have them escaped as "\\n" already).
 */
export function foldLine(raw: string): string {
  const line = raw.replace(/[\r\n]/g, "");
  const parts: string[] = [];
  let current = "";
  let octets = 0;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    const limit = parts.length === 0 ? 75 : 74;
    if (octets + size > limit) {
      parts.push(current);
      current = "";
      octets = 0;
    }
    current += ch;
    octets += size;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

// RFC 5545 TEXT escaping.
function esc(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n?|\n/g, "\\n");
}

export function buildIcs(e: EventFeedItem): string {
  const performers = e.isFestival ? e.artistName : e.performers.join(", ");
  const description = [
    performers ? `Artists: ${performers}` : null,
    e.ticketUrl ? `Tickets: ${e.ticketUrl}` : null,
    e.eventUrl && e.eventUrl !== e.ticketUrl ? `Info: ${e.eventUrl}` : null,
  ]
    .filter(Boolean)
    .map((l) => esc(l as string))
    .join("\\n");
  const location = [e.venueName, e.venueCity].filter(Boolean).join(", ");
  const link = e.ticketUrl || e.eventUrl;
  // URL is not TEXT and has no escaping: only a plain http(s) link goes in
  const url = link && /^https?:\/\/\S+$/.test(link) ? link : null;

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Tunelore//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${e.id}@tunelore`,
    `DTSTAMP:${fmtIcs(new Date())}`,
    ...icsDates(e),
    `SUMMARY:${esc(getEventTitle(e))}`,
    location ? `LOCATION:${esc(location)}` : null,
    description ? `DESCRIPTION:${description}` : null,
    url ? `URL:${url}` : null,
    "END:VEVENT",
    "END:VCALENDAR",
  ]
    .filter((l): l is string => Boolean(l))
    .map(foldLine)
    .join("\r\n");
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "event";

export function downloadIcs(e: EventFeedItem): void {
  const blob = new Blob([buildIcs(e)], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slug(getEventTitle(e))}.ics`;
  document.body.appendChild(a);
  try {
    a.click();
  } finally {
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
