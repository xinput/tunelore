// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import PushBanner from "./PushBanner";

// Vitest runs without globals, so RTL's automatic cleanup is not registered.
afterEach(cleanup);

describe("PushBanner", () => {
  it("renders nothing while it is not shown", () => {
    const { container } = render(
      <PushBanner show={false} onTurnOn={vi.fn()} onNotNow={vi.fn()} />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("offers both choices when shown", () => {
    render(<PushBanner show onTurnOn={vi.fn()} onNotNow={vi.fn()} />);
    expect(
      screen.getByText("Push notifications are off on this device."),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Turn on" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Not now" })).toBeTruthy();
  });

  it("calls the handler behind each button", async () => {
    const onTurnOn = vi.fn();
    const onNotNow = vi.fn();
    render(<PushBanner show onTurnOn={onTurnOn} onNotNow={onNotNow} />);

    screen.getByRole("button", { name: "Turn on" }).click();
    expect(onTurnOn).toHaveBeenCalledOnce();
    expect(onNotNow).not.toHaveBeenCalled();

    screen.getByRole("button", { name: "Not now" }).click();
    expect(onNotNow).toHaveBeenCalledOnce();
  });
});
