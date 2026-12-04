import { type PointerEvent, type MouseEvent, useEffect, useState } from "react";

import { albumFactText, musicalAgeAnswer, songFactText } from "../copy";
import { minutes } from "../wrapped";
import { ArtTile, Brand, fmt, pct, Slide } from "./Slide";
import type { SlideProps } from "./slides";

import s from "../index.module.css";
import y from "./yearSlides.module.css";

type Answer = "younger" | "same" | "older";

/** Keeps a tap on a control from reaching the story's tap zones. */
const keepTap = {
  onPointerDown: (e: PointerEvent) => e.stopPropagation(),
  onPointerUp: (e: PointerEvent) => e.stopPropagation(),
};

export function FirstSong({ data, username, ref }: SlideProps) {
  const first = data.firstSong!;
  const when = new Date(first.playedAt);
  const date = when.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
  });
  const time = when.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <Slide ref={ref} label="First song of the year">
      <Brand />
      <div className={s.kicker}>
        {date.toUpperCase()} · {time}
      </div>
      <div className={s.headline} style={{ marginTop: 12, fontSize: 32 }}>
        The year opened with this one
      </div>
      <div className={s.fill} />
      <div style={{ display: "flex", justifyContent: "center" }}>
        <ArtTile url={first.imageUrl} width={220} radius={20} />
      </div>
      <div className={s.fill} />
      <div
        className={s.songName}
        style={{ fontSize: 22, whiteSpace: "normal" }}>
        {first.name}
      </div>
      <div className={s.muted} style={{ marginTop: 4, fontSize: 14 }}>
        {first.artistName}
      </div>
      <div className={s.muted} style={{ marginTop: 22, fontSize: 12 }}>
        {username} · tunelore
      </div>
    </Slide>
  );
}

const yearsText = (n: number) => `${n} year${n === 1 ? "" : "s"}`;

function ageReveal(age: number, previousAge: number, answer: Answer) {
  const diff = Math.abs(age - previousAge);
  if (answer === "same") return "The same age as last year.";
  return `${yearsText(diff)} ${answer} than last year.`;
}

export function MusicalAge({ data, exporting, onHold, ref }: SlideProps) {
  const { age, previousAge } = data.musicalAge!;
  const [picked, setPicked] = useState<Answer | null>(null);
  const correct =
    previousAge === null ? null : musicalAgeAnswer(age, previousAge);
  const shown = picked ?? (exporting ? correct : null);
  const holding = previousAge !== null && shown === null;

  // The story waits for an answer; never leave the hold on after unmount.
  useEffect(() => {
    if (!holding) return;
    onHold(true);
    return () => onHold(false);
  }, [holding, onHold]);

  const pick = (a: Answer) => (e: MouseEvent) => {
    e.stopPropagation();
    setPicked(a);
  };

  return (
    <Slide ref={ref} label="Your musical age">
      <Brand />
      <div className={s.kicker}>MUSICAL AGE</div>
      {previousAge === null ? (
        <>
          <div className={s.body} style={{ marginTop: 14 }}>
            Your music makes you
          </div>
          <div className={`${s.grad} ${s.huge}`} style={{ marginTop: 6 }}>
            {age}
          </div>
          <div className={s.body} style={{ marginTop: 14, fontSize: 15 }}>
            Based on how old the songs you played are.
          </div>
        </>
      ) : (
        <>
          <div className={s.body} style={{ marginTop: 14 }}>
            Last year your music made you
          </div>
          <div className={`${s.grad} ${s.huge}`} style={{ marginTop: 6 }}>
            {previousAge}
          </div>
          <div className={s.fill} />
          <div className={s.lead} style={{ fontSize: 20 }}>
            And in {data.year}?
          </div>
          <div className={y.quiz} role="group" aria-label="Your guess">
            {(["younger", "same", "older"] as const).map((a) => (
              <button
                key={a}
                type="button"
                className={[
                  y.choice,
                  shown !== null && a === correct ? y.right : "",
                  picked === a && a !== correct ? y.wrong : "",
                ].join(" ")}
                disabled={shown !== null}
                onClick={pick(a)}
                {...keepTap}>
                {a === "younger" ? "Younger" : a === "same" ? "Same" : "Older"}
              </button>
            ))}
          </div>
          <div className={y.reveal} aria-live="polite">
            {shown !== null && (
              <>
                <div className={`${s.grad} ${y.revealAge}`}>{age}</div>
                <div className={s.body} style={{ fontSize: 15 }}>
                  {picked !== null &&
                    (picked === correct ? "Right. " : "Not quite. ")}
                  {ageReveal(age, previousAge, correct!)}
                </div>
              </>
            )}
          </div>
        </>
      )}
    </Slide>
  );
}

export function Genres({ data, ref }: SlideProps) {
  const g = data.genres!;
  const max = Math.max(...g.top.map((t) => t.share), 0.0001);
  return (
    <Slide ref={ref} label="Your genres">
      <Brand />
      <div className={s.kicker}>GENRES</div>
      <div className={`${s.grad} ${s.big}`} style={{ marginTop: 12 }}>
        {fmt(g.distinct)}
      </div>
      <div className={s.lead} style={{ marginTop: 8, fontSize: 20 }}>
        {g.distinct === 1 ? "genre" : "genres"} this year
      </div>
      <div className={s.fill} />
      <ol className={y.list}>
        {g.top.map((t, i) => (
          <li key={t.name} className={y.genreRow}>
            <span className={`${s.grad} ${s.rank}`}>{i + 1}</span>
            <div className={y.genreBody}>
              <div className={s.songName}>{t.name}</div>
              <div className={y.track}>
                <div
                  className={`${y.fill} ${s.barPeak}`}
                  style={{ width: `${(t.share / max) * 100}%` }}
                />
              </div>
            </div>
            <span className={s.muted} style={{ fontWeight: 600 }}>
              {pct(t.share)}
            </span>
          </li>
        ))}
      </ol>
      <div className={s.fill} />
    </Slide>
  );
}

export function SongsCount({ data, ref }: SlideProps) {
  return (
    <Slide ref={ref} label="Your song count">
      <Brand />
      <div className={s.kicker}>SONGS</div>
      <div className={s.fill} />
      <div className={`${s.grad} ${s.huge}`} style={{ fontSize: 96 }}>
        {fmt(data.distinctSongs)}
      </div>
      <div className={s.headline} style={{ marginTop: 10, fontSize: 30 }}>
        different songs this year
      </div>
      <div className={s.body} style={{ marginTop: 12, fontSize: 16 }}>
        One of them was played more than any other. Counting down from three.
      </div>
      <div className={s.fill} />
    </Slide>
  );
}

export function SongFact({ data, n, ref }: SlideProps) {
  const rank = n ?? 1;
  const song = data.topSongs[rank - 1];
  const fact = song && data.songFacts.find((f) => f.id === song.id)?.fact;
  return (
    <Slide ref={ref} label={`Your number ${rank} song`}>
      <Brand />
      <div className={y.rankMark} aria-hidden="true">
        {rank}
      </div>
      <div className={s.kicker}>YOUR #{rank} SONG</div>
      <div className={s.fill} />
      {song && (
        <>
          <div style={{ display: "flex", justifyContent: "center" }}>
            <ArtTile url={song.imageUrl} width={220} radius={20} />
          </div>
          <div className={s.fill} />
          <div
            className={s.songName}
            style={{ fontSize: 26, whiteSpace: "normal" }}>
            {song.name}
          </div>
          <div className={s.muted} style={{ marginTop: 4, fontSize: 14 }}>
            {song.artistName}
          </div>
          {fact && <div className={y.factBox}>{songFactText(fact)}.</div>}
        </>
      )}
      <div style={{ height: 8 }} />
    </Slide>
  );
}

export function Albums({ data, ref }: SlideProps) {
  const top = data.topAlbums[0];
  return (
    <Slide ref={ref} label="Your top albums">
      <Brand />
      <div className={s.kicker}>ALBUMS</div>
      <div className={`${s.grad} ${s.big}`} style={{ marginTop: 12 }}>
        {fmt(data.distinctAlbums)}
      </div>
      <div className={s.lead} style={{ marginTop: 8, fontSize: 20 }}>
        {data.distinctAlbums === 1 ? "album" : "albums"} this year
      </div>
      <ol className={y.list} style={{ marginTop: 22 }}>
        {data.topAlbums.map((a, i) => (
          <li key={a.id} className={s.songRow}>
            <div className={`${s.grad} ${s.rank}`}>{i + 1}</div>
            <ArtTile url={a.imageUrl} width={48} />
            <div className={s.songText}>
              <div className={s.songName}>{a.name}</div>
              <div className={s.muted}>
                {a.artistName} · {fmt(minutes(a.ms))} min
              </div>
            </div>
          </li>
        ))}
      </ol>
      <div className={s.fill} />
      {top?.fact && <div className={y.factBox}>{albumFactText(top.fact)}.</div>}
    </Slide>
  );
}
