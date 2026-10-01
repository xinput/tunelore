import { getEventTitle } from "./eventTitle";
import type { EventFeedItem } from "./types";

function fmtIcs(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

// RFC 5545 TEXT escaping.
function esc(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

export function buildIcs(e: EventFeedItem): string {
  const start = new Date(e.datetime);
  const end = new Date(start.getTime() + 3 * 60 * 60 * 1000);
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
  const url = e.ticketUrl || e.eventUrl;

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Tunelore//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${e.id}@tunelore`,
    `DTSTAMP:${fmtIcs(new Date())}`,
    `DTSTART:${fmtIcs(start)}`,
    `DTEND:${fmtIcs(end)}`,
    `SUMMARY:${esc(getEventTitle(e))}`,
    location ? `LOCATION:${esc(location)}` : null,
    description ? `DESCRIPTION:${description}` : null,
    url ? `URL:${url}` : null,
    "END:VEVENT",
    "END:VCALENDAR",
  ]
    .filter(Boolean)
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
