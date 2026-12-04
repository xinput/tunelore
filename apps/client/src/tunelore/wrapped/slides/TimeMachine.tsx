import { yearFactText } from "../copy";
import { minutes } from "../wrapped";
import { ArtTile, Brand, fmt, Slide } from "./Slide";
import type { SlideProps } from "./slides";
import { keepTap } from "./yearSlides";

import s from "../index.module.css";
import t from "./TimeMachine.module.css";

export function TimeMachineIntro({ timeMachine, ref }: SlideProps) {
  return (
    <Slide ref={ref} label="Time machine">
      <Brand />
      <div className={s.fill} />
      <div className={s.kicker} style={{ marginTop: 0 }}>
        ONE MORE THING
      </div>
      <div className={s.headline} style={{ marginTop: 12, fontSize: 34 }}>
        Back through the years
      </div>
      <div className={s.body} style={{ marginTop: 12, fontSize: 15 }}>
        {timeMachine.length === 1
          ? "1 earlier year"
          : `${timeMachine.length} earlier years`}
        , one at a time.
      </div>
      <div className={s.fill} />
    </Slide>
  );
}

export function TimeMachineYearSlide({
  data,
  n,
  timeMachine,
  goTo,
  ref,
}: SlideProps) {
  const entry = timeMachine.find((y) => y.year === n);
  if (!entry) return null;
  const years = [...timeMachine].sort((a, b) => a.year - b.year);
  return (
    <Slide ref={ref} label={`Your ${entry.year}`}>
      <Brand />
      <div className={s.kicker}>TIME MACHINE</div>
      <div className={`${s.grad} ${t.year}`}>{entry.year}</div>
      <div className={t.artist}>
        <ArtTile url={entry.topArtist.imageUrl} width={150} round />
      </div>
      <div className={t.center}>
        <div className={s.lead} style={{ fontSize: 22 }}>
          {entry.topArtist.name}
        </div>
        <div className={s.muted} style={{ marginTop: 6, fontSize: 14 }}>
          {entry.topSong ? `Top song: ${entry.topSong.name} · ` : ""}
          {fmt(minutes(entry.ms))} minutes
        </div>
      </div>
      <div className={t.fact}>{yearFactText(entry.fact, data.year)}.</div>
      <div className={s.fill} />
      <div className={t.years} role="group" aria-label="Jump to a year">
        {years.map((y) => (
          <button
            key={y.year}
            type="button"
            className={y.year === entry.year ? t.on : ""}
            aria-current={y.year === entry.year ? "true" : undefined}
            onClick={(e) => {
              e.stopPropagation();
              goTo(`time-machine-${y.year}`);
            }}
            {...keepTap}>
            {y.year}
          </button>
        ))}
      </div>
    </Slide>
  );
}
