import type { CSSProperties, ReactNode, Ref } from "react";
import { useEffect, useRef } from "react";

import { DateFormatter } from "../../services/date";
import { formatEventDateTime, parseLocalDate } from "../dates";
import { tokens } from "../design/tokens";
import {
  type Artwork,
  BG_HEIGHT,
  BG_WIDTH,
  bakedSize,
} from "../shareSong/artwork";
import { FALLBACK_PALETTE } from "../shareSong/palette";
import type { ConcertEventDto, FanStatsDto, ForecastDto } from "../types";
import {
  type Countdown,
  chance,
  fanSince,
  type GoingStyle,
  POSTER_BOX,
  type SetlistTeaser,
} from "./card";

import song from "../shareSong/index.module.css";
import s from "./index.module.css";

interface ConcertCardProps {
  ref?: Ref<HTMLDivElement>;
  variant: "going" | "went";
  /** Look of the "going" card. */
  look: GoingStyle;
  event: ConcertEventDto;
  posterUrl: string | null;
  /** Null while loading or when the poster could not be read. */
  artwork: Artwork | null;
  onPosterLoad: () => void;
  countdown: Countdown;
  /** Null hides the "First play" look's data; the dialog only offers it with data. */
  fan: FanStatsDto | null;
  /** Null hides the "Forecast" look's data; the dialog only offers it with data. */
  forecast: ForecastDto | null;
  /** Out of 10. */
  score: number | null;
  /** "Concert #4 of 2026"; on the "going" card the number this show will get. */
  number: number | null;
  teaser: SetlistTeaser | null;
  style?: CSSProperties;
}

/** The 360×640 concert share card; the export renders exactly this node. */
export default function ConcertCard({
  ref,
  variant,
  look,
  event,
  posterUrl,
  artwork,
  onPosterLoad,
  countdown,
  fan,
  forecast,
  score,
  number,
  teaser,
  style,
}: ConcertCardProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const posterCanvas = useRef<HTMLCanvasElement>(null);
  const palette = artwork?.palette ?? FALLBACK_PALETTE;
  const place = [event.venueName, event.city].filter(Boolean).join(", ");
  const box = artwork?.box ?? POSTER_BOX[variant === "went" ? "went" : look];
  const baked = bakedSize(box);

  useEffect(() => {
    if (!artwork) return;
    canvas.current?.getContext("2d")?.putImageData(artwork.background, 0, 0);
    posterCanvas.current?.getContext("2d")?.putImageData(artwork.cover, 0, 0);
  }, [artwork]);

  const poster = (
    <div
      className={artwork ? s.poster : `${s.poster} ${s.posterCss}`}
      style={{ width: box.width, height: box.height }}>
      {artwork ? (
        <canvas
          ref={posterCanvas}
          className={s.posterArt}
          width={baked.width}
          height={baked.height}
          style={{ width: baked.width / 3, height: baked.height / 3 }}
        />
      ) : posterUrl ? (
        <img
          src={posterUrl}
          alt=""
          crossOrigin="anonymous"
          onLoad={onPosterLoad}
          onError={onPosterLoad}
        />
      ) : (
        <div className={s.posterEmpty} />
      )}
    </div>
  );

  const label =
    variant === "going"
      ? `I'm going to ${event.title}`
      : `I was at ${event.title}`;

  return (
    <div
      ref={ref}
      className={song.card}
      role="img"
      aria-label={label}
      style={
        {
          ...style,
          "--sc-base": palette.base,
          "--sc-title": palette.title,
          "--sc-accent": palette.accent,
          "--sc-glow": palette.glow,
        } as CSSProperties
      }>
      <canvas
        ref={canvas}
        className={song.bg}
        width={BG_WIDTH}
        height={BG_HEIGHT}
      />
      <div className={song.shade} />
      {variant === "going" ? (
        look === "forecast" && forecast ? (
          <ForecastLook
            event={event}
            poster={poster}
            place={place}
            forecast={forecast}
          />
        ) : look === "firstPlay" && fan ? (
          <FirstPlayLook
            event={event}
            poster={poster}
            place={place}
            fan={fan}
          />
        ) : look === "ticket" ? (
          <TicketLook event={event} poster={poster} number={number} />
        ) : (
          <div className={s.going}>
            <span className={s.kicker}>I'm going</span>
            {poster}
            <div className={s.goingTitle}>{event.title}</div>
            <div className={s.meta}>
              {[formatEventDateTime(event.date), place]
                .filter(Boolean)
                .join(" · ")}
            </div>
            <div className={s.countdown}>
              <div className={s.countRow}>
                {countdown.value && (
                  <span className={s.countValue}>{countdown.value}</span>
                )}
                <span className={s.countLabel}>{countdown.label}</span>
              </div>
              {countdown.filled !== null && (
                <div className={s.weekBar} aria-hidden>
                  {Array.from({ length: 7 }, (_, i) => (
                    <i key={i} className={i < countdown.filled! ? s.on : ""} />
                  ))}
                </div>
              )}
            </div>
            <div className={song.spacer} />
            <Brand />
          </div>
        )
      ) : (
        <div className={s.went}>
          <div className={s.wentTop}>
            {poster}
            <div className={s.wentDate}>
              <span className={s.kicker}>I was there</span>
              <span className={s.day}>{event.date.slice(8, 10)}</span>
              <span className={s.monthYear}>{monthYear(event.date)}</span>
            </div>
          </div>
          <div className={s.wentTitle}>{event.title}</div>
          {place && <div className={s.meta}>{place}</div>}
          {score !== null && <Stars score={score} />}
          {teaser && (
            <div className={s.setlist}>
              <div className={s.setlistHead}>
                <span>Setlist</span>
                <span>
                  {teaser.songs.length + teaser.more}{" "}
                  {teaser.songs.length + teaser.more === 1 ? "song" : "songs"}
                </span>
              </div>
              <ol>
                {teaser.songs.map((name, i) => (
                  <li key={i}>
                    <span className={s.songNo}>
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    {name}
                  </li>
                ))}
                {teaser.more > 0 && (
                  <li className={s.moreSongs}>
                    <span className={s.songNo}>··</span>+ {teaser.more} more
                    {teaser.encoreLast && ` · encore: ${teaser.encoreLast}`}
                  </li>
                )}
              </ol>
            </div>
          )}
          <div className={song.spacer} />
          <div className={s.footer}>
            <span className={s.number}>
              {number !== null
                ? `Concert #${number} of ${event.date.slice(0, 4)}`
                : ""}
            </span>
            <Brand />
          </div>
        </div>
      )}
    </div>
  );
}

interface LookProps {
  event: ConcertEventDto;
  poster: ReactNode;
}

/** A paper ticket with a tear-off stub; the number is the show's place in its year. */
function TicketLook({
  event,
  poster,
  number,
}: LookProps & { number: number | null }) {
  const date = parseLocalDate(event.date.slice(0, 10));
  const fields = [
    ["Date", date ? DateFormatter.toWeekdayDayMonth(date, true) : event.date],
    ["Show", event.time],
    ["Venue", event.venueName],
    ["City", event.city],
  ].filter((f): f is [string, string] => Boolean(f[1]));
  return (
    <div className={s.ticketLook}>
      <div className={s.ticket}>
        <div className={s.ticketHead}>
          <span>Admit one</span>
          {number !== null && <span>Nº {String(number).padStart(3, "0")}</span>}
        </div>
        {poster}
        <div className={s.ticketTitle}>{event.title}</div>
        <dl className={s.ticketFields}>
          {fields.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <div className={song.spacer} />
        <div className={s.perforation} aria-hidden>
          <i />
          <i />
        </div>
        <div className={s.stub}>
          <div className={s.barcode} aria-hidden />
          {number !== null && (
            <div className={s.stubNumber}>
              Concert {event.date.slice(0, 4)}
              <span>#{number}</span>
            </div>
          )}
        </div>
      </div>
      <div className={s.footer}>
        <span className={s.number}>See you in the crowd</span>
        <Brand />
      </div>
    </div>
  );
}

const FIRST_PLAY_DATE = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
});

/** From the first play to the show: the user's history with the act. */
function FirstPlayLook({
  event,
  poster,
  place,
  fan,
}: LookProps & { place: string; fan: FanStatsDto }) {
  return (
    <div className={s.fanLook}>
      <div className={s.fanTop}>
        {poster}
        <div className={s.fanHead}>
          <div className={s.fanTitle}>{event.title}</div>
          <div className={s.fanMeta}>
            {[formatEventDateTime(event.date.slice(0, 10)), place]
              .filter(Boolean)
              .join(" · ")}
          </div>
        </div>
      </div>
      <div className={s.fanPlays}>{fan.plays.toLocaleString("en-US")}</div>
      <div className={s.fanPlaysLabel}>
        {fan.plays === 1 ? "play" : "plays"} of {fan.artist}
      </div>
      <ol className={s.timeline}>
        <li>
          <span className={s.timelineLabel}>
            First play · {FIRST_PLAY_DATE.format(new Date(fan.firstPlay.date))}
          </span>
          <span className={s.timelineText}>“{fan.firstPlay.track}”</span>
        </li>
        <li>
          <span className={s.timelineLabel}>Most played</span>
          <span className={s.timelineRow}>
            <span className={s.timelineText}>“{fan.topTrack.name}”</span>
            <span className={s.timelineCount}>
              {fan.topTrack.plays.toLocaleString("en-US")}×
            </span>
          </span>
        </li>
        <li className={s.timelineNow}>
          <span className={s.timelineLabel}>
            {FIRST_PLAY_DATE.format(
              new Date(
                +event.date.slice(0, 4),
                +event.date.slice(5, 7) - 1,
                +event.date.slice(8, 10),
              ),
            )}{" "}
            · Live
          </span>
          <span className={s.timelineNowText}>
            {fanSince(fan.firstPlay.date, event.date, fan.seenLive)}
          </span>
        </li>
      </ol>
      <div className={song.spacer} />
      <div className={s.footer}>
        <span className={s.number} />
        <Brand />
      </div>
    </div>
  );
}

/** What the act has been playing lately, and how much of it the user knows. */
function ForecastLook({
  event,
  poster,
  place,
  forecast,
}: LookProps & { place: string; forecast: ForecastDto }) {
  const rest = forecast.setLength - forecast.known;
  return (
    <div className={s.fanLook}>
      <div className={s.fanTop}>
        {poster}
        <div className={s.fanHead}>
          <div className={s.fanTitle}>{event.title}</div>
          <div className={s.fanMeta}>
            {[formatEventDateTime(event.date.slice(0, 10)), place]
              .filter(Boolean)
              .join(" · ")}
          </div>
        </div>
      </div>
      <div
        className={s.forecastHead}
        style={
          forecast.headline.name.length > 24 ? { fontSize: 22 } : undefined
        }>
        Forecast:
        <span>
          {chance(forecast.headline.played, forecast.shows)} chance of
        </span>
        “{forecast.headline.name}”
      </div>
      <div className={s.setlist}>
        <div className={s.setlistHead}>
          <span>{forecast.artist}</span>
          <span>Last {forecast.shows} shows</span>
        </div>
        {forecast.top.map((track, i) => (
          <div key={i} className={s.odds}>
            <div className={s.oddsRow}>
              <span>{track.name}</span>
              <span>
                {track.played}/{forecast.shows}
              </span>
            </div>
            <div className={s.oddsBar}>
              <i style={{ width: chance(track.played, forecast.shows) }} />
            </div>
          </div>
        ))}
      </div>
      <div className={s.forecastKnown}>
        <b>
          I know {forecast.known} of ~{forecast.setLength} songs.
        </b>{" "}
        {rest > 0 ? `Bring on the other ${rest}.` : "Every single one."}
      </div>
      <div className={song.spacer} />
      <div className={s.footer}>
        <span className={s.number}>Data: setlist.fm</span>
        <Brand />
      </div>
    </div>
  );
}

const MONTH_YEAR = new Intl.DateTimeFormat("en-US", {
  month: "short",
  year: "numeric",
});

function monthYear(date: string): string {
  const d = new Date(+date.slice(0, 4), +date.slice(5, 7) - 1, 1);
  return MONTH_YEAR.format(d);
}

function Brand() {
  return (
    <div className={song.brand}>
      <span className={song.bars} aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      Tunelore
    </div>
  );
}

const STAR =
  "M12 2l2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 17l-6.1 3.4 1.5-6.8L2.2 9l6.9-.7z";

/** Five stars in half steps; plain SVG so the export draws them as shown. */
function Stars({ score }: { score: number }) {
  const stars = score / 2;
  return (
    <div className={s.stars}>
      <svg width="0" height="0" aria-hidden style={{ position: "absolute" }}>
        <defs>
          <linearGradient id="concert-card-half">
            <stop offset="50%" stopColor={tokens.gold} />
            <stop offset="50%" stopColor="rgba(255,255,255,0.22)" />
          </linearGradient>
        </defs>
      </svg>
      {[0, 1, 2, 3, 4].map((i) => {
        const v = stars - i;
        const fill =
          v >= 1
            ? tokens.gold
            : v >= 0.5
              ? "url(#concert-card-half)"
              : "rgba(255,255,255,0.22)";
        return (
          <svg key={i} width="20" height="20" viewBox="0 0 24 24" aria-hidden>
            <path d={STAR} fill={fill} />
          </svg>
        );
      })}
      <span className={s.score}>{score}/10</span>
    </div>
  );
}
