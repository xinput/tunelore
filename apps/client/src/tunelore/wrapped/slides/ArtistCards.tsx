import { type MouseEvent, useEffect, useState } from "react";

import { shortDate } from "../copy";
import { minutes } from "../wrapped";
import { ArtTile, Brand, fmt, pct, Slide } from "./Slide";
import type { SlideProps } from "./slides";
import { keepTap } from "./yearSlides";

import s from "../index.module.css";
import c from "./ArtistCards.module.css";

export function ArtistCards({ data, exporting, onHold, ref }: SlideProps) {
  // Cards come in rank order; the slide plays them from #N down to #1.
  const cards = data.artistCards
    .flatMap((card) => {
      const artist = data.topArtists.find((a) => a.id === card.id);
      return artist ? [{ card, artist }] : [];
    })
    .reverse();
  const total = cards.length;
  // `shown` is how many cards are out.
  const [shown, setShown] = useState(1);
  const [flipped, setFlipped] = useState(false);
  const last = shown >= total;

  // The story waits until the last card is out; never leave it held.
  useEffect(() => {
    if (last) return;
    onHold(true);
    return () => onHold(false);
  }, [last, onHold]);

  const current = cards[shown - 1];
  if (!current) return null;
  const rank = total - shown + 1;
  const back = flipped && !exporting;

  const next = (e: MouseEvent) => {
    e.stopPropagation();
    setFlipped(false);
    setShown((n) => Math.min(n + 1, total));
  };

  return (
    <Slide ref={ref} label="Your top artists">
      <Brand />
      <div className={s.kicker}>YOUR TOP ARTISTS</div>
      <div className={s.headline} style={{ marginTop: 12, fontSize: 24 }}>
        {fmt(data.distinctArtists)} artists this year. Here{" "}
        {total === 1 ? "is your top one" : `are your top ${total}`}.
      </div>
      <div className={s.fill} />
      <div className={c.wrap}>
        <button
          key={current.card.id}
          type="button"
          className={[
            c.card,
            back ? c.flipped : "",
            exporting ? c.still : "",
          ].join(" ")}
          aria-pressed={back}
          aria-label={`Flip the card for ${current.artist.name}`}
          onClick={(e) => {
            e.stopPropagation();
            setFlipped((f) => !f);
          }}
          onPointerDown={keepTap.onPointerDown}
          onPointerUp={keepTap.onPointerUp}>
          <span className={c.face} aria-hidden={back}>
            <span className={c.rank}>
              #{rank} · {data.year}
            </span>
            <span className={c.art}>
              <ArtTile url={current.artist.imageUrl} width={140} round />
            </span>
            <span className={s.fill} />
            <span className={c.name}>{current.artist.name}</span>
            <span className={s.muted}>
              {fmt(minutes(current.card.ms))} minutes
            </span>
          </span>
          {!exporting && (
            <span className={`${c.face} ${c.back}`} aria-hidden={!back}>
              <span className={c.rank}>
                #{rank} · {current.artist.name}
              </span>
              <dl className={c.stats}>
                <Stat
                  label="First play"
                  value={shortDate(current.card.firstPlayedLocal)}
                />
                <Stat label="Days" value={fmt(current.card.days)} />
                <Stat label="Songs" value={fmt(current.card.songs)} />
                <Stat label="Minutes" value={fmt(minutes(current.card.ms))} />
                <Stat label="Share" value={pct(current.card.share)} />
              </dl>
              <span className={s.fill} />
              {current.card.topSong && (
                <span>
                  <span className={s.muted}>Top song</span>
                  <span className={c.topSong}>{current.card.topSong.name}</span>
                </span>
              )}
            </span>
          )}
        </button>
      </div>
      <div className={c.dots} aria-hidden="true">
        {cards.map(({ card }, i) => (
          <i key={card.id} className={i === shown - 1 ? c.on : ""} />
        ))}
      </div>
      {!exporting && (
        <>
          <button
            type="button"
            className={c.next}
            disabled={last}
            onClick={next}
            onPointerDown={keepTap.onPointerDown}
            onPointerUp={keepTap.onPointerUp}>
            {last ? "All shown" : "Next card"}
          </button>
          <div
            className={s.muted}
            style={{ marginTop: 10, textAlign: "center", fontSize: 12 }}>
            Tap the card to flip it
          </div>
        </>
      )}
    </Slide>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
