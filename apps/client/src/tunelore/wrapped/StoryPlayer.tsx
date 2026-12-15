import {
  ChevronLeft,
  ChevronRight,
  Close,
  Pause,
  PlayArrow,
} from "@mui/icons-material";
import { useMediaQuery } from "@mui/material";
import FocusTrap from "@mui/material/Unstable_TrapFocus";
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
/** A press longer than this is a hold to pause, not a tap to move. */
export const HOLD_MS = 250;

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

export const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.(REDUCED_MOTION).matches;

/** An MUI modal (menu, dialog) is open, for example on top of the story. */
export const otherModalOpen = () =>
  typeof document !== "undefined" &&
  document.querySelector(".MuiModal-root:not(.MuiModal-hidden)") !== null;

/** Focus trap of the story: steps aside while a menu or dialog is on top. */
export const storyTrapEnabled = () => !otherModalOpen();

/** Keys that belong to something else: a field, a menu, another dialog. */
const FOREIGN =
  'input, textarea, select, [contenteditable="true"], [role="menu"], [role="menuitem"], [role="listbox"], [role="option"]';

/**
 * Whether the story should leave this keydown alone: already handled,
 * with a modifier (Alt+Left is Back), typed into a field or a menu, or
 * aimed at a dialog other than the story (`root`).
 */
export function storyKeyIgnored(
  e: KeyboardEvent,
  root: Element | null,
): boolean {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return true;
  if (otherModalOpen()) return true;
  const target = e.target;
  if (!(target instanceof Element)) return false;
  if (target.closest(FOREIGN)) return true;
  const dialog = target.closest('[role="dialog"]');
  return dialog !== null && dialog !== root;
}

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
  /** The current slide, laid out at 360×640; its aria-label is announced. */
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
  /** A finger or the mouse holds the slide (press and hold to pause). */
  const [pressed, setPressed] = useState(false);
  const [scale, setScale] = useState(1);
  const [announcement, setAnnouncement] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; at: number } | null>(null);
  const auto = !useMediaQuery(REDUCED_MOTION);
  const still = paused || pressed || hold || !auto;

  const go = (next: number) => {
    if (next >= 0 && next < count) onIndex(next);
  };

  // Time left on the current slide, so a pause resumes where it stopped.
  // Declared before the timer: on a slide change this reset runs after
  // the old timer's cleanup and before the new timer starts.
  const remaining = useRef(STORY_SLIDE_MS);
  useEffect(() => {
    remaining.current = STORY_SLIDE_MS;
  }, [index]);

  // Auto-advance; the last slide stays.
  useEffect(() => {
    if (still || index >= count - 1) return;
    const start = Date.now();
    const t = setTimeout(() => onIndex(index + 1), remaining.current);
    return () => {
      clearTimeout(t);
      remaining.current = Math.max(0, remaining.current - (Date.now() - start));
    };
  }, [index, count, still, onIndex]);

  // One window listener; it reads the latest props through a ref.
  const onKey = (e: KeyboardEvent) => {
    if (storyKeyIgnored(e, rootRef.current)) return;
    if (e.key === "ArrowRight") go(index + 1);
    else if (e.key === "ArrowLeft") go(index - 1);
    else if (e.key === "Escape") onClose();
    else return;
    e.preventDefault();
  };
  const onKeyRef = useRef(onKey);
  useLayoutEffect(() => {
    onKeyRef.current = onKey;
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKeyRef.current(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  // Tell screen readers which slide is showing.
  useEffect(() => {
    const label = stageRef.current
      ?.querySelector("[aria-label]")
      ?.getAttribute("aria-label");
    setAnnouncement(
      `Slide ${index + 1} of ${count}${label ? `: ${label}` : ""}`,
    );
  }, [index, count]);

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
    if (e.pointerType === "mouse" && e.button !== 0) return;
    press.current = { x: e.clientX, at: Date.now() };
    setPressed(true);
  };
  const endPress = () => {
    press.current = null;
    setPressed(false);
  };
  const onPointerUp = (e: PointerEvent) => {
    const p = press.current;
    endPress();
    if (p === null) return;
    const dx = e.clientX - p.x;
    if (Math.abs(dx) >= SWIPE_PX) {
      go(dx < 0 ? index + 1 : index - 1);
      return;
    }
    // A hold paused the story; letting go only resumes it.
    if (Date.now() - p.at > HOLD_MS) return;
    const rect = stageRef.current!.getBoundingClientRect();
    go(e.clientX < rect.left + rect.width / 2 ? index - 1 : index + 1);
  };

  return (
    <FocusTrap open isEnabled={storyTrapEnabled}>
      <div
        ref={rootRef}
        tabIndex={-1}
        className={s.overlay}
        role="dialog"
        aria-modal="true"
        aria-label="Wrapped story">
        <div className={s.visuallyHidden} aria-live="polite" aria-atomic="true">
          {announcement}
        </div>
        <div className={s.progress} aria-hidden="true">
          {Array.from({ length: count }, (_, i) => (
            <div key={i} className={s.segment}>
              <div
                key={i === index ? `run-${index}` : i}
                className={[
                  s.segmentFill,
                  i < index ? s.segmentDone : "",
                  i === index && auto ? s.segmentRunning : "",
                  i === index && still ? s.segmentPaused : "",
                  // Without auto-advance the bar marks the slide, not time.
                  i === index && !auto ? s.segmentCurrent : "",
                  i === index && auto && index === count - 1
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
            onPointerCancel={endPress}
            onPointerLeave={endPress}>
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
    </FocusTrap>
  );
}
