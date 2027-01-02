// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("../redux/modules/user/selector", () => ({}));
vi.mock("../apis/api", () => ({ DEFAULT_ITEMS_TO_LOAD: 2 }));

import LoadError, { PendingLoad } from "../../components/LoadError";
import { useLoadFailed } from "../loads";
import { Timesplit } from "../types";
import { useAPI } from "./hooks";
import { useInfiniteScroll } from "./scrolling";
import { useSelectTracks } from "./useSelectTrack";

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const interval = (t: number) => ({
  timesplit: Timesplit.day,
  start: new Date(t),
  end: new Date(t),
});

function Card({ call }: { call: () => Promise<{ data: string }> }) {
  const value = useAPI(call);
  return <p>{value ?? <PendingLoad>Loading</PendingLoad>}</p>;
}

function Bar() {
  return useLoadFailed() ? <LoadError text="Bar" /> : null;
}

it("turns a failed request into an error that can be retried", async () => {
  const call = vi
    .fn<() => Promise<{ data: string }>>()
    .mockRejectedValueOnce(new Error("500"))
    .mockResolvedValue({ data: "Stats" });
  render(<Card call={call} />);
  expect(screen.getByText("Loading")).toBeTruthy();
  await screen.findByText("Could not load this.");
  fireEvent.click(screen.getByText("Retry"));
  await screen.findByText("Stats");
  expect(screen.queryByText("Retry")).toBeNull();
});

it("keeps a slower request loading while another one failed", async () => {
  const failing = () => Promise.reject(new Error("500"));
  const slow = () => new Promise<{ data: string }>(() => {});
  render(
    <>
      <Bar />
      <Card call={failing} />
      <Card call={slow} />
    </>,
  );
  await screen.findByText("Bar");
  expect(screen.getAllByText("Loading")).toHaveLength(2);
});

it("forgets the failure once the page is left", async () => {
  const failing = () => Promise.reject(new Error("500"));
  const page = render(<Card call={failing} />);
  render(<Bar />);
  await screen.findByText("Bar");
  page.unmount();
  await waitFor(() => expect(screen.queryByText("Bar")).toBeNull());
});

it("retries the failed page of a list and keeps the rows", async () => {
  const call = vi
    .fn<() => Promise<{ data: string[] }>>()
    .mockResolvedValueOnce({ data: ["a", "b"] })
    .mockRejectedValueOnce(new Error("500"))
    .mockResolvedValue({ data: ["c"] });
  const week = interval(1);
  render(<Bar />);
  const { result } = renderHook(() => useInfiniteScroll(week, call));
  await waitFor(() => expect(result.current.items).toEqual(["a", "b"]));
  result.current.onNext();
  fireEvent.click(await screen.findByText("Retry"));
  await waitFor(() => expect(result.current.items).toEqual(["a", "b", "c"]));
});

it("clears the track selection with the list, not when it grows", () => {
  const { result, rerender } = renderHook(
    ({ ids }) => useSelectTracks({ tracks: ids.map((id) => ({ id })) }),
    { initialProps: { ids: ["a", "b"] } },
  );
  const select = result.current.setSelectedTracks;
  rerender({ ids: ["a", "b"] });
  act(() => select([1]));
  rerender({ ids: ["a", "b", "c"] });
  expect(result.current.uniqSongIds).toEqual(["b"]);
  rerender({ ids: [] });
  rerender({ ids: ["x", "y"] });
  expect(result.current.uniqSongIds).toEqual([]);
});
