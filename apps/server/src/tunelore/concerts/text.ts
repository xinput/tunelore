/** Concert title and venue/city matching, ported from Medialore `app/concerts/text.py`. */
import { normName } from "../events/eventim";

/**
 * English exonyms of German-speaking cities; setlist.fm and Eventim use
 * different spellings ("Cologne" vs "Köln").
 */
const CITY_ALIASES: Record<string, string> = {
  cologne: "koln",
  munich: "munchen",
  nuremberg: "nurnberg",
  hanover: "hannover",
  brunswick: "braunschweig",
  vienna: "wien",
};

/** "Band - Tour", or "Band @ Venue" when there is no tour. */
export function concertTitle(
  artist: string,
  tour: string,
  venue: string,
): string {
  return tour ? `${artist} - ${tour}` : `${artist} @ ${venue}`;
}

/** "Nürburg/Eifel" -> "nurburg"; English exonyms map to the local name. */
export function cityKey(city: string | null | undefined): string {
  const key = normName((city ?? "").split("/")[0] ?? "");
  return CITY_ALIASES[key] ?? key;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * A (venue, city) key that ignores the city spelled into the name:
 * "E-Werk Köln", "E-Werk, Cologne" and "E-Werk" in Köln share one key; an
 * E-Werk in Erlangen keeps its own.
 */
export function venueKey(venue: string, city: string): [string, string] {
  const c = cityKey(city);
  let name = normName(venue);
  const forms = new Set([c]);
  for (const [alias, key] of Object.entries(CITY_ALIASES))
    if (key === c) forms.add(alias);
  const sorted = [...forms].filter(Boolean).sort((a, b) => b.length - a.length);
  for (const form of sorted) {
    const f = escapeRe(form);
    const re = new RegExp(
      `^${f}[\\s,:\\u2013-]+|[\\s,(\\u2013-]+${f}\\)?$`,
      "g",
    );
    const stripped = name.replace(re, "").trim();
    if (stripped && stripped !== name) {
      name = stripped;
      break;
    }
  }
  return [name, c];
}
