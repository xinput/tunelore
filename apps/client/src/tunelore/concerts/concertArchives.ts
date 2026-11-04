/**
 * concertarchives.org → Tunelore form. The site blocks server requests with a
 * Cloudflare challenge, so a bookmarklet reads the page in the user's
 * browser and opens /concerts/new#ca=<draft>.
 *
 * The bookmarklet embeds these functions with Function.prototype.toString,
 * so each one is self-contained: no imports, no calls to other module
 * functions (the bundler renames them), no syntax the build would turn into
 * helper calls (spread, for…of over iterables).
 */

export type ProbableSetlist = {
  act: string;
  /** YYYY-MM-DD of the show the setlist is from */
  date: string;
  url: string;
  songs: string[];
};

/** Same shape as the server's `ManualInput`. */
export type ManualConcertDraft = {
  title: string;
  date: string;
  endDate?: string;
  venueName: string;
  city: string;
  isFestival: boolean;
  artists: { name: string; headliner: boolean }[];
  sourceUrl?: string;
  probableSetlists: ProbableSetlist[];
};

/** What an edit of a saved manual concert sends. */
export type ManualConcertEdit = Omit<
  ManualConcertDraft,
  "sourceUrl" | "probableSetlists"
>;

/** The concert from the page's JSON-LD blocks, or null when there is none. */
export function parseConcertArchives(
  jsonLd: string[],
): ManualConcertDraft | null {
  // "Face (US)": concertarchives tells same-named bands apart this way
  const strip = (name: string) => name.replace(/\s\([A-Z]{2,3}\)$/, "").trim();
  for (let i = 0; i < jsonLd.length; i++) {
    let ev: any;
    try {
      ev = JSON.parse(jsonLd[i]!);
    } catch {
      continue;
    }
    if (!ev || ev["@type"] !== "MusicEvent" || !ev.startDate) continue;
    const title = String(ev.name || "").trim();
    const date = String(ev.startDate).slice(0, 10);
    const end = ev.endDate ? String(ev.endDate).slice(0, 10) : "";
    const place = ev.location || {};
    const address =
      typeof place.address === "string"
        ? place.address
        : (place.address && place.address.addressLocality) || "";
    const performers: any[] = Array.isArray(ev.performer)
      ? ev.performer
      : ev.performer
        ? [ev.performer]
        : [];
    const draft: ManualConcertDraft = {
      title,
      date,
      venueName: String(place.name || "").trim(),
      city: String(address).split(",")[0]!.trim(),
      isFestival: /festival/i.test(title),
      sourceUrl: ev.url ? String(ev.url) : undefined,
      artists: performers
        .map((p) => strip(String((p && p.name) || "")))
        .filter((name) => name !== "")
        .map((name, j) => ({ name, headliner: j === 0 })),
      probableSetlists: [],
    };
    if (end && end !== date) draft.endDate = end;
    if (!draft.sourceUrl) delete draft.sourceUrl;
    return draft;
  }
  return null;
}

/** "Closest" setlists from the parsed `/concert_setlists/<id>` response. */
export function parseProbableSetlists(root: ParentNode): ProbableSetlist[] {
  const strip = (name: string) => name.replace(/\s\([A-Z]{2,3}\)$/, "").trim();
  const text = (el: Element | null | undefined) =>
    ((el && el.textContent) || "").replace(/\s+/g, " ").trim();
  const out: ProbableSetlist[] = [];
  const terms = root.querySelectorAll(".setlists-container dt");
  for (let i = 0; i < terms.length; i++) {
    const dt = terms[i]!;
    const dd = dt.nextElementSibling;
    if (!dd || dd.tagName !== "DD") continue;
    const label = text(dt.querySelector("strong"));
    if (!/ setlist:$/.test(label)) continue;
    const warning = text(dd.querySelector(".text-warning"));
    const m = /closest one \(from (\d{2})\/(\d{2})\/(\d{4})\)/.exec(warning);
    if (!m) continue;
    const songs = Array.from(dd.querySelectorAll("ol li"))
      .map((li) => text(li))
      .filter((s) => s !== "");
    const url = dd.querySelector(".setlist-fm-link a")?.getAttribute("href");
    if (songs.length === 0 || !url) continue;
    out.push({
      act: strip(label.replace(/ setlist:$/, "")),
      date: `${m[3]}-${m[1]}-${m[2]}`,
      url,
      songs,
    });
  }
  return out;
}

/** base64url of the UTF-8 JSON. */
export function encodeDraft(d: ManualConcertDraft): string {
  const bytes = new TextEncoder().encode(JSON.stringify(d));
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeDraft(s: string): ManualConcertDraft | null {
  try {
    const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const d = JSON.parse(new TextDecoder().decode(bytes));
    if (!d || typeof d.title !== "string" || !d.title) return null;
    if (typeof d.date !== "string" || !d.date) return null;
    if (!Array.isArray(d.artists)) return null;
    if (!Array.isArray(d.probableSetlists)) d.probableSetlists = [];
    return d as ManualConcertDraft;
  } catch {
    return null;
  }
}

/** Bookmarklet that opens the concert of the current page in Tunelore. */
export function bookmarkletHref(origin: string): string {
  const code = `(async()=>{
const parse=(${parseConcertArchives.toString()});
const parseSetlists=(${parseProbableSetlists.toString()});
const encode=(${encodeDraft.toString()});
const d=parse(Array.from(document.querySelectorAll('script[type="application/ld+json"]'),s=>s.textContent||""));
if(!d){alert("No concert found on this page");return}
const w=window.open("about:blank","_blank");
const m=/\\/concert_setlists\\/(\\d+)/.exec(document.documentElement.innerHTML);
if(m){try{const r=await fetch("/concert_setlists/"+m[1]+"?data%5Bajax_request%5D=true",{credentials:"same-origin"});
if(r.ok)d.probableSetlists=parseSetlists(new DOMParser().parseFromString(await r.text(),"text/html"))}catch(e){}}
const u=${JSON.stringify(origin)}+"/concerts/new#ca="+encode(d);
if(w)w.location.href=u;else location.href=u})()`;
  return `javascript:${encodeURIComponent(code)}`;
}
