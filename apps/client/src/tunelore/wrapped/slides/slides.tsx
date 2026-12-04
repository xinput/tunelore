import type { Ref } from "react";

import type { TimeMachineYear, WrappedData } from "../../types";
import {
  afterglowMultiple,
  changeLabel,
  changeVsPrevious,
  durationText,
  minutes,
  peakLabel,
  rangeLabel,
  type SlideId,
} from "../wrapped";
import { ArtistCards } from "./ArtistCards";
import {
  ArtTile,
  Brand,
  fmt,
  monthLong,
  monthShort,
  pct,
  Slide,
  useCountUp,
} from "./Slide";
import { TimeMachineIntro, TimeMachineYearSlide } from "./TimeMachine";
import { Vibe } from "./Vibe";
import {
  Albums,
  FirstSong,
  Genres,
  MusicalAge,
  SongFact,
  SongsCount,
} from "./yearSlides";

import s from "../index.module.css";

export interface SlideProps {
  data: WrappedData;
  username: string;
  /** Song rank or time-machine year of the slide, when it has one. */
  n?: number;
  /** True while a share export renders the slide: show the final state. */
  exporting: boolean;
  /** A slide that waits for the user holds the story with this. */
  onHold: (hold: boolean) => void;
  timeMachine: TimeMachineYear[];
  /** Jumps to the slide with this slug (see `slideSlug`). */
  goTo: (slug: string) => void;
  ref?: Ref<HTMLDivElement>;
}

function Intro({ data, username, ref }: SlideProps) {
  return (
    <Slide ref={ref} label={`Your ${data.year} in music`}>
      <svg
        className={s.rings}
        width="420"
        height="420"
        viewBox="0 0 420 420"
        fill="none"
        aria-hidden="true">
        <circle
          cx="210"
          cy="210"
          r="200"
          stroke="#00e5ab"
          strokeOpacity=".12"
        />
        <circle
          cx="210"
          cy="210"
          r="150"
          stroke="#00e5ab"
          strokeOpacity=".18"
        />
        <circle
          cx="210"
          cy="210"
          r="100"
          stroke="#1fc2c9"
          strokeOpacity=".26"
        />
        <circle cx="210" cy="210" r="50" stroke="#3b82f6" strokeOpacity=".4" />
      </svg>
      <Brand />
      <div className={s.fill} />
      <div style={{ position: "relative" }}>
        <div className={s.kicker} style={{ marginTop: 0 }}>
          YOUR YEAR IN MUSIC
        </div>
        <div className={`${s.grad} ${s.huge}`} style={{ fontSize: 112 }}>
          {data.year}
        </div>
        <div className={s.lead} style={{ marginTop: 12, fontSize: 30 }}>
          Wrapped,
          <br />
          the Tunelore way.
        </div>
      </div>
      <div style={{ height: 64 }} />
      <div className={s.muted} style={{ position: "relative", fontSize: 13 }}>
        {username} · {rangeLabel(data)}
      </div>
    </Slide>
  );
}

function Minutes({ data, exporting, ref }: SlideProps) {
  const total = useCountUp(minutes(data.totalMs), exporting);
  const max = Math.max(...data.monthMs, 1);
  const peak = data.monthMs.indexOf(Math.max(...data.monthMs));
  const change = changeVsPrevious(data.totalMs, data.previousYearMs);
  return (
    <Slide ref={ref} label="Minutes listened">
      <Brand />
      <div className={s.fill} />
      <div className={s.kicker} style={{ marginTop: 0 }}>
        MINUTES LISTENED
      </div>
      <div className={`${s.grad} ${s.big}`} style={{ marginTop: 10 }}>
        {fmt(total)}
      </div>
      <div className={s.lead} style={{ marginTop: 14 }}>
        That is {durationText(data.totalMs)} of music.
      </div>
      <div style={{ marginTop: 30 }}>
        <div className={s.bars} style={{ height: 90 }}>
          {data.monthMs.map((ms, i) => (
            <div
              key={i}
              className={`${s.bar} ${i === peak ? s.barPeak : ""}`}
              style={{ height: `${(ms / max) * 100}%` }}
            />
          ))}
        </div>
        <div className={s.axis}>
          <span>Jan</span>
          <span>Mar</span>
          <span>Jun</span>
          <span>Sep</span>
          <span>Dec</span>
        </div>
      </div>
      <div style={{ height: 34 }} />
      {change !== null && (
        <div className={s.body} style={{ fontSize: 14 }}>
          {changeLabel(change, data.year - 1, data.partial)}
        </div>
      )}
    </Slide>
  );
}

function TopArtist({ data, ref }: SlideProps) {
  const a = data.topArtists[0]!;
  return (
    <Slide ref={ref} label="Your top artist">
      <Brand />
      <div className={s.kicker} style={{ marginTop: 34 }}>
        YOUR TOP ARTIST
      </div>
      <div style={{ marginTop: 16 }}>
        <ArtTile url={a.imageUrl} width={304} radius={20} />
      </div>
      <div className={s.headline} style={{ marginTop: 16 }}>
        {a.name}
      </div>
      <div className={s.stats} style={{ marginTop: 14 }}>
        <div className={s.stat}>
          <div className={`${s.grad} ${s.statValue}`}>{fmt(a.plays)}</div>
          <div className={s.muted}>plays</div>
        </div>
        <div className={s.stat}>
          <div className={`${s.grad} ${s.statValue}`}>{fmt(minutes(a.ms))}</div>
          <div className={s.muted}>minutes</div>
        </div>
        <div className={s.stat}>
          <div className={`${s.grad} ${s.statValue}`}>
            {monthShort(data.topArtistPeakMonth)}
          </div>
          <div className={s.muted}>peak month</div>
        </div>
      </div>
    </Slide>
  );
}

function TopSongs({ data, ref }: SlideProps) {
  const first = data.topSongs[0]!;
  return (
    <Slide ref={ref} label="Your top songs">
      <Brand />
      <div className={s.kicker}>YOUR TOP SONGS</div>
      <div className={s.songs}>
        {data.topSongs.map((song, i) => (
          <div key={song.id} className={s.songRow}>
            <div className={`${s.grad} ${s.rank}`}>{i + 1}</div>
            <ArtTile url={song.imageUrl} width={56} />
            <div className={s.songText}>
              <div className={s.songName}>{song.name}</div>
              <div className={s.muted}>
                {song.artistName} · {fmt(song.plays)} plays
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className={s.fill} />
      <div className={s.lead} style={{ fontSize: 22 }}>
        You played <span className={s.grad}>{first.name}</span>{" "}
        {fmt(first.plays)} {first.plays === 1 ? "time" : "times"}.
      </div>
    </Slide>
  );
}

function Clock({ data, ref }: SlideProps) {
  const max = Math.max(...data.hourMs, 1);
  const busiest = data.monthMs.indexOf(Math.max(...data.monthMs));
  const hour = `${String(data.peakHour).padStart(2, "0")}:00`;
  return (
    <Slide ref={ref} label="When you listen">
      <Brand />
      <div className={s.kicker}>WHEN YOU LISTEN</div>
      <div className={s.headline} style={{ marginTop: 12, fontSize: 46 }}>
        {peakLabel(data.peakHour)}.
      </div>
      <div className={s.body} style={{ marginTop: 10, fontSize: 17 }}>
        Your music peaks at{" "}
        <span className={s.grad} style={{ fontWeight: 800 }}>
          {hour}
        </span>
        . {pct(data.lateShare)} of your plays happen between 20:00 and 04:00.
      </div>
      <div className={s.fill} />
      <div>
        <div className={s.bars} style={{ height: 150, gap: 3 }}>
          {data.hourMs.map((ms, h) => (
            <div
              key={h}
              className={`${s.bar} ${h === data.peakHour ? s.barPeak : ""}`}
              style={{ height: `${(ms / max) * 100}%`, borderRadius: 2 }}
            />
          ))}
        </div>
        <div className={s.axis}>
          <span>00</span>
          <span>06</span>
          <span>12</span>
          <span>18</span>
          <span>23</span>
        </div>
      </div>
      <div style={{ height: 34 }} />
      <div className={s.body} style={{ fontSize: 14 }}>
        Busiest month: {monthLong(busiest + 1)} ·{" "}
        {fmt(minutes(data.monthMs[busiest] ?? 0))} minutes
      </div>
    </Slide>
  );
}

function Discovery({ data, ref }: SlideProps) {
  const find = data.bestNewFind;
  return (
    <Slide ref={ref} label="Discovery">
      <Brand />
      <div className={s.kicker}>DISCOVERY</div>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 22,
          marginTop: 22,
        }}>
        <div className={s.stat}>
          <div className={`${s.grad} ${s.big}`} style={{ fontSize: 72 }}>
            {fmt(data.distinctArtists)}
          </div>
          <div className={s.body} style={{ fontSize: 17 }}>
            different artists
          </div>
        </div>
        {data.newArtists !== null && (
          <div className={s.stat}>
            <div className={`${s.grad} ${s.big}`} style={{ fontSize: 72 }}>
              {fmt(data.newArtists)}
            </div>
            <div className={s.body} style={{ fontSize: 17 }}>
              of them new to you this year
            </div>
          </div>
        )}
      </div>
      <div className={s.fill} />
      {find && (
        <div className={s.findCard}>
          <div className={s.label}>BEST NEW FIND</div>
          <div className={s.songRow}>
            <ArtTile url={find.imageUrl} width={56} round />
            <div className={s.songText}>
              <div className={s.songName} style={{ fontSize: 18 }}>
                {find.name}
              </div>
              <div className={s.muted}>
                First played{" "}
                {new Date(find.firstPlayedAt).toLocaleDateString("en-GB", {
                  day: "numeric",
                  month: "short",
                })}{" "}
                · {fmt(find.plays)} plays since
              </div>
            </div>
          </div>
        </div>
      )}
    </Slide>
  );
}

function Live({ data, ref }: SlideProps) {
  const c = data.concerts!;
  const glow = c.afterglow;
  const multiple = glow && afterglowMultiple(glow.before, glow.after);
  return (
    <Slide ref={ref} label="Live">
      <Brand />
      <div className={s.kicker}>YOU WENT LIVE</div>
      <div className={s.stat} style={{ marginTop: 22 }}>
        <div className={`${s.grad} ${s.big}`} style={{ fontSize: 96 }}>
          {fmt(c.shows)}
        </div>
        <div className={s.body} style={{ fontSize: 17 }}>
          {c.shows === 1 ? "concert" : "concerts"} · {fmt(c.acts)}{" "}
          {c.acts === 1 ? "act" : "acts"}
          {c.songsHeard > 0 && <> · {fmt(c.songsHeard)} songs heard live</>}
        </div>
      </div>
      {c.mostSeen && (
        <div className={s.lead} style={{ marginTop: 22, fontSize: 22 }}>
          You saw {c.mostSeen.name} {c.mostSeen.shows} times.
        </div>
      )}
      <div className={s.fill} />
      {glow && (
        <div className={s.findCard}>
          <div className={s.label}>THE SHOW THAT STUCK</div>
          <div className={s.songRow}>
            <ArtTile url={glow.imageUrl} width={56} round />
            <div className={s.songText}>
              <div className={s.songName} style={{ fontSize: 18 }}>
                {glow.name}
              </div>
              <div className={s.muted}>
                After{" "}
                {new Date(`${glow.date}T12:00:00Z`).toLocaleDateString(
                  "en-GB",
                  { day: "numeric", month: "short" },
                )}
                :{" "}
                {multiple
                  ? `${multiple} the plays in the next 30 days`
                  : `${fmt(glow.after)} plays in the next 30 days, none before`}
              </div>
            </div>
          </div>
        </div>
      )}
    </Slide>
  );
}

function Era({ data, ref }: SlideProps) {
  const era = data.era!;
  const top = era.decades.reduce((a, b) => (b.share > a.share ? b : a));
  return (
    <Slide ref={ref} label="Your song era">
      <Brand />
      <div className={s.kicker}>YOUR SOUND IS FROM THE</div>
      <div className={`${s.grad} ${s.huge}`} style={{ marginTop: 10 }}>
        {top.label}
      </div>
      <div className={s.body} style={{ marginTop: 12, fontSize: 17 }}>
        Average release year {era.averageYear}. {pct(era.shareThisYear)} of your
        plays were released this year.
      </div>
      <div className={s.fill} />
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {era.decades.map((d) => (
          <div key={d.label} className={s.decadeRow}>
            <div className={s.muted} style={{ width: 48, fontWeight: 600 }}>
              {d.label}
            </div>
            <div className={s.decadeTrack}>
              <div
                className={`${s.decadeFill} ${d === top ? s.barPeak : ""}`}
                style={{ width: pct(d.share) }}
              />
            </div>
            <div
              className={s.muted}
              style={{
                width: 36,
                textAlign: "right",
                color: "#e5e7eb",
                fontWeight: 600,
              }}>
              {pct(d.share)}
            </div>
          </div>
        ))}
      </div>
      <div style={{ height: 26 }} />
    </Slide>
  );
}

function Summary({ data, username, ref }: SlideProps) {
  return (
    <Slide ref={ref} label={`Your ${data.year} summary`}>
      <Brand year={data.year} />
      <div style={{ marginTop: 18 }}>
        <ArtTile
          url={data.topArtists[0]?.imageUrl ?? null}
          width={304}
          height={200}
          radius={18}
        />
      </div>
      <div className={s.columns} style={{ marginTop: 18 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div className={s.label}>TOP ARTISTS</div>
          {data.topArtists.map((a, i) => (
            <div key={a.id} className={s.listItem}>
              <span className={s.listRank}>{i + 1}</span>
              {a.name}
            </div>
          ))}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div className={s.label}>TOP SONGS</div>
          {data.topSongs.map((song, i) => (
            <div key={song.id} className={s.listItem}>
              <span className={s.listRank}>{i + 1}</span>
              {song.name}
            </div>
          ))}
        </div>
      </div>
      <div className={s.columns} style={{ marginTop: 18 }}>
        <div className={s.stat}>
          <div className={s.label}>MINUTES</div>
          <div className={`${s.grad} ${s.statValue}`} style={{ fontSize: 30 }}>
            {fmt(minutes(data.totalMs))}
          </div>
        </div>
        <div className={s.stat}>
          <div className={s.label}>ARTISTS</div>
          <div className={`${s.grad} ${s.statValue}`} style={{ fontSize: 30 }}>
            {fmt(data.distinctArtists)}
          </div>
        </div>
      </div>
      <div className={s.fill} />
      <div className={s.muted} style={{ fontSize: 12, color: "#8b949e" }}>
        {username} · tunelore
      </div>
    </Slide>
  );
}

const COMPONENTS: Partial<
  Record<SlideId, (p: SlideProps) => React.JSX.Element | null>
> = {
  intro: Intro,
  firstSong: FirstSong,
  minutes: Minutes,
  musicalAge: MusicalAge,
  genres: Genres,
  songsCount: SongsCount,
  songFact: SongFact,
  albums: Albums,
  topArtist: TopArtist,
  topSongs: TopSongs,
  clock: Clock,
  discovery: Discovery,
  live: Live,
  era: Era,
  artistCards: ArtistCards,
  vibe: Vibe,
  timeMachineIntro: TimeMachineIntro,
  timeMachineYear: TimeMachineYearSlide,
  summary: Summary,
};

/** Slide ids that have a component; the page leaves the others out. */
export const RENDERABLE: ReadonlySet<SlideId> = new Set(
  Object.keys(COMPONENTS) as SlideId[],
);

/** Renders one slide by id. */
export function WrappedSlide({ id, ...props }: SlideProps & { id: SlideId }) {
  const Component = COMPONENTS[id];
  return Component ? <Component {...props} /> : null;
}
