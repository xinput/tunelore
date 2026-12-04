import { VIBES } from "../copy";
import { Brand, Slide } from "./Slide";
import type { SlideProps } from "./slides";

import s from "../index.module.css";
import v from "./Vibe.module.css";

const STREAKS = Array.from({ length: 7 }, (_, k) => ({
  left: 30 + k * 46,
  top: 60 + (k % 3) * 70,
  opacity: 0.25 + (k % 4) * 0.15,
}));

export function Vibe({ data, ref }: SlideProps) {
  const vibe = VIBES[data.vibe!];
  return (
    <Slide ref={ref} label="Your music spot">
      <div className={v.bg} aria-hidden="true">
        {STREAKS.map((st) => (
          <span key={st.left} className={v.streak} style={st} />
        ))}
      </div>
      <Brand />
      <div className={s.kicker}>YOUR MUSIC SPOT</div>
      <div className={s.fill} />
      <div className={s.headline} style={{ fontSize: 38 }}>
        {vibe.title}
      </div>
      <div className={s.body} style={{ marginTop: 14, fontSize: 15 }}>
        {vibe.line}
      </div>
      <div className={s.fill} />
    </Slide>
  );
}
