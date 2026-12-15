// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import StoryPlayer, {
  HOLD_MS,
  STORY_SLIDE_MS,
  storyKeyIgnored,
} from "./StoryPlayer";

// Vitest runs without globals, so RTL's automatic cleanup is not registered.
afterEach(cleanup);

function setup(index = 1) {
  const onIndex = vi.fn();
  const onClose = vi.fn();
  render(
    <StoryPlayer
      count={3}
      index={index}
      onIndex={onIndex}
      hold={false}
      onClose={onClose}
      topLeft={<ul role="menu" data-testid="menu" tabIndex={-1} />}
      footer={null}>
      <div role="group" aria-label="Minutes listened" />
    </StoryPlayer>,
  );
  return {
    onIndex,
    onClose,
    stage:
      screen.getByLabelText("Minutes listened").parentElement!.parentElement!,
  };
}

describe("StoryPlayer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.querySelectorAll(".MuiModal-root").forEach((e) => e.remove());
  });

  it("announces the slide in a polite live region", () => {
    setup();
    const live = document.querySelector('[aria-live="polite"]');
    expect(live?.textContent).toBe("Slide 2 of 3: Minutes listened");
  });

  it("handles arrows and Escape from the story itself", () => {
    const { onIndex, onClose } = setup();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(onIndex).toHaveBeenCalledWith(2);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("leaves keys aimed at a menu alone", () => {
    const { onIndex, onClose } = setup();
    const menu = screen.getByTestId("menu");
    fireEvent.keyDown(menu, { key: "Escape" });
    fireEvent.keyDown(menu, { key: "ArrowLeft" });
    expect(onClose).not.toHaveBeenCalled();
    expect(onIndex).not.toHaveBeenCalled();
  });

  it("leaves keys alone while another modal is open on top", () => {
    const { onClose } = setup();
    const modal = document.createElement("div");
    modal.className = "MuiModal-root";
    document.body.append(modal);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("moves on a tap but not after a hold", () => {
    const { onIndex, stage } = setup();
    fireEvent.pointerDown(stage, { clientX: 10, pointerType: "touch" });
    act(() => {
      vi.advanceTimersByTime(HOLD_MS + 100);
    });
    fireEvent.pointerUp(stage, { clientX: 10, pointerType: "touch" });
    expect(onIndex).not.toHaveBeenCalled();

    fireEvent.pointerDown(stage, { clientX: 10, pointerType: "touch" });
    fireEvent.pointerUp(stage, { clientX: 10, pointerType: "touch" });
    expect(onIndex).toHaveBeenCalledWith(2);
  });

  it("pauses auto-advance while held and resumes with the time left", () => {
    const { onIndex, stage } = setup();
    act(() => {
      vi.advanceTimersByTime(STORY_SLIDE_MS - 1000);
    });
    fireEvent.pointerDown(stage, { clientX: 10, pointerType: "touch" });
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(onIndex).not.toHaveBeenCalled();
    fireEvent.pointerUp(stage, { clientX: 10, pointerType: "touch" });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onIndex).toHaveBeenCalledWith(2);
  });
});

describe("storyKeyIgnored", () => {
  const key = (init: KeyboardEventInit = {}) =>
    new KeyboardEvent("keydown", { key: "Escape", cancelable: true, ...init });

  it("ignores handled events and modified keys", () => {
    const e = key();
    e.preventDefault();
    expect(storyKeyIgnored(e, null)).toBe(true);
    expect(storyKeyIgnored(key({ altKey: true }), null)).toBe(true);
    expect(storyKeyIgnored(key(), null)).toBe(false);
  });

  it("ignores keys from fields and other dialogs, not from the story", () => {
    const story = document.createElement("div");
    story.setAttribute("role", "dialog");
    const inside = document.createElement("button");
    story.append(inside);
    const other = document.createElement("div");
    other.setAttribute("role", "dialog");
    const input = document.createElement("input");
    other.append(input);
    const otherButton = document.createElement("button");
    other.append(otherButton);
    document.body.append(story, other);

    const from = (el: Element) => {
      const e = key();
      Object.defineProperty(e, "target", { value: el });
      return e;
    };
    expect(storyKeyIgnored(from(inside), story)).toBe(false);
    expect(storyKeyIgnored(from(input), story)).toBe(true);
    expect(storyKeyIgnored(from(otherButton), story)).toBe(true);
    story.remove();
    other.remove();
  });
});
