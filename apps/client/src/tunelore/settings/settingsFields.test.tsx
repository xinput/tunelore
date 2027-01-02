// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ pendingImportPlays: vi.fn() }));
vi.mock("../api", () => ({ tuneloreApi: api }));

import NumberField from "./NumberField";
import PendingPlays from "./PendingPlays";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("reports text that is no number instead of clearing the setting", async () => {
  const onCommit = vi.fn().mockResolvedValue(false);
  render(
    <NumberField label="Latitude" nullable value={50.9} onCommit={onCommit} />,
  );
  const input = screen.getByLabelText<HTMLInputElement>("Latitude");
  // Browsers give "" and badInput for text like "50,9,1"
  fireEvent.change(input, { target: { value: "" } });
  Object.defineProperty(input, "validity", { value: { badInput: true } });
  await act(async () => fireEvent.blur(input));
  expect(onCommit.mock.calls).toEqual([[Number.NaN]]);
  expect(input.value).toBe("50.9");
});

it("stops asking for pending plays when left during a request", async () => {
  vi.useFakeTimers();
  let answer = (_: unknown) => {};
  api.pendingImportPlays.mockReturnValue(new Promise((r) => (answer = r)));
  const { unmount } = render(<PendingPlays />);
  unmount();
  answer({ data: { plays: 3 } });
  await vi.advanceTimersByTimeAsync(300_000);
  expect(api.pendingImportPlays).toHaveBeenCalledTimes(1);
});
