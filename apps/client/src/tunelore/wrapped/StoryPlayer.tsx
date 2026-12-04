import {
  ChevronLeft,
  ChevronRight,
  Close,
  Pause,
  PlayArrow,
} from "@mui/icons-material";
import {
  type PointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { SLIDE_HEIGHT, SLIDE_WIDTH } from "./share";

import s from "./index.module.css";

/** Time per slide before the story moves on. */
export const STORY_SLIDE_MS = 7000;
/** A horizontal move longer than this is a swipe, not a tap. */
const SWIPE_PX = 50;

export const reducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

interface StoryPlayerProps {
  count: number;
  index: number;
  onIndex: (index: number) => void;
  /** Holds the story still, for example while a share runs. */
  hold: boolean;
  onClose: () => void;
  /** Left side of the top bar, for example the year menu. */
  topLeft: ReactNode;
  footer: ReactNode;
  /** The current slide, laid out at 360×640. */
  children: ReactNode;
}

/** Full-screen story: progress, tap or swipe to move, auto-advance. */
export default function StoryPlayer({
  count,
  index,
  onIndex,
  hold,
  onClose,
  topLeft,
  footer,
  children,
}: StoryPlayerProps) {
  const [paused, setPaused] = useState(false);
  const [scale, setScale] = useState(1);
  const stageRef = useRef<HTMLDivElement>(null);
  const downX = useRef<number | null>(null);
  const auto = !reducedMotion();
  const still = paused || hold || !auto;

  const go = (next: number) => {
    if (next >= 0 && next < count) onIndex(next);
  };

  // Auto-advance; the last slide stays.
  useEffect(() => {
    if (still || index >= count - 1) return;
    const t = setTimeout(() => onIndex(index + 1), STORY_SLIDE_MS);
    return () => clearTimeout(t);
  }, [index, count, still, onIndex]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(index + 1);
      else if (e.key === "ArrowLeft") go(index - 1);
      else if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Fit the 360×640 slide into the stage.
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const fit = () =>
      setScale(
        Math.min(el.clientWidth / SLIDE_WIDTH, el.clientHeight / SLIDE_HEIGHT),
      );
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const onPointerDown = (e: PointerEvent) => {
    downX.current = e.clientX;
  };
  const onPointerUp = (e: PointerEvent) => {
    if (downX.current === null) return;
    const dx = e.clientX - downX.current;
    downX.current = null;
    if (Math.abs(dx) >= SWIPE_PX) {
      go(dx < 0 ? index + 1 : index - 1);
      return;
    }
    const rect = stageRef.current!.getBoundingClientRect();
    go(e.clientX < rect.left + rect.width / 2 ? index - 1 : index + 1);
  };

  return (
    <div
      className={s.overlay}
      role="dialog"
      aria-modal="true"
      aria-label="Wrapped story">
      <div className={s.progress} aria-hidden="true">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className={s.segment}>
            <div
              key={i === index ? `run-${index}` : i}
              className={[
                s.segmentFill,
                i < index ? s.segmentDone : "",
                i === index ? s.segmentRunning : "",
                i === index && (paused || hold) ? s.segmentPaused : "",
                i === index && (!auto || index === count - 1)
                  ? s.segmentDone
                  : "",
              ].join(" ")}
              style={
                {
                  "--tl-story-ms": `${STORY_SLIDE_MS}ms`,
                } as React.CSSProperties
              }
            />
          </div>
        ))}
      </div>
      <div className={s.top}>
        <div>{topLeft}</div>
        <div>
          {auto && (
            <button
              type="button"
              className={s.iconButton}
              aria-label={paused ? "Play" : "Pause"}
              onClick={() => setPaused((p) => !p)}>
              {paused ? <PlayArrow /> : <Pause />}
            </button>
          )}
          <button
            type="button"
            className={s.iconButton}
            aria-label="Close"
            onClick={onClose}>
            <Close />
          </button>
        </div>
      </div>
      <div className={s.middle}>
        <button
          type="button"
          className={`${s.iconButton} ${s.arrow}`}
          aria-label="Previous slide"
          disabled={index === 0}
          onClick={() => go(index - 1)}>
          <ChevronLeft />
        </button>
        <div
          ref={stageRef}
          className={s.stage}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={() => (downX.current = null)}>
          <div className={s.scaler} style={{ transform: `scale(${scale})` }}>
            {children}
          </div>
        </div>
        <button
          type="button"
          className={`${s.iconButton} ${s.arrow}`}
          aria-label="Next slide"
          disabled={index >= count - 1}
          onClick={() => go(index + 1)}>
          <ChevronRight />
        </button>
      </div>
      <div className={s.footer}>{footer}</div>
    </div>
  );
}
