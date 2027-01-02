// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import type { ConcertListItemDto } from "../types";

const api = vi.hoisted(() => ({ updateEntry: vi.fn(), deleteEntry: vi.fn() }));
const dispatch = vi.hoisted(() => vi.fn());
vi.mock("../api", () => ({ concertsApi: api }));
vi.mock("../../services/redux/tools", () => ({
  useAppDispatch: () => dispatch,
}));

import DidYouGoCard from "./DidYouGoCard";

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const item = {
  entry: { _id: "e1", status: "planning" },
  event: { key: "manual:1", title: "Show", date: "2026-12-30", city: "Köln" },
} as ConcertListItemDto;

function show() {
  const onAnswered = vi.fn();
  render(
    <MemoryRouter>
      <DidYouGoCard items={[item]} onAnswered={onAnswered} />
    </MemoryRouter>,
  );
  return onAnswered;
}

it("deletes the entry only after a confirmation", async () => {
  api.deleteEntry.mockResolvedValue({});
  const onAnswered = show();
  fireEvent.click(screen.getByText("Didn't go"));
  expect(api.deleteEntry).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Remove"));
  await waitFor(() => expect(onAnswered).toHaveBeenCalled());
  expect(api.deleteEntry).toHaveBeenCalledWith("e1");
});

it("says so when the answer could not be saved", async () => {
  api.updateEntry.mockRejectedValue(new Error("offline"));
  const onAnswered = show();
  fireEvent.click(screen.getByText("I went"));
  await waitFor(() => expect(dispatch).toHaveBeenCalled());
  expect(dispatch.mock.calls[0]![0].payload.level).toBe("error");
  expect(onAnswered).not.toHaveBeenCalled();
});
