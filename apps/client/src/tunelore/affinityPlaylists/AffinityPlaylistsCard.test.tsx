// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AffinityPlaylist } from "../types";

const api = vi.hoisted(() => ({
  affinityPlaylists: vi.fn(),
  forgetAffinityPlaylist: vi.fn(),
  buildAffinityPlaylist: vi.fn(),
}));
const dispatch = vi.hoisted(() => vi.fn());

vi.mock("../api", () => ({ tuneloreApi: api }));
vi.mock("../../services/redux/tools", () => ({
  useAppDispatch: () => dispatch,
}));

import AffinityPlaylistsCard from "./AffinityPlaylistsCard";

// Vitest runs without globals, so RTL's automatic cleanup is not registered.
afterEach(cleanup);

const playlist: AffinityPlaylist = {
  id: "p1",
  playlistId: "sp1",
  name: "Road trip",
  owner: { id: "u1", username: "me" },
  mine: true,
  users: [{ id: "u1", username: "me" }],
  interval: { type: "preset", name: "This year" },
  mode: "average",
  nb: 50,
  lastBuiltAt: null,
  lastTrackCount: 0,
  invite: null,
};

describe("AffinityPlaylistsCard", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("shows a retry line when the list fails, and loads on retry", async () => {
    api.affinityPlaylists.mockRejectedValueOnce(new Error("down"));
    api.affinityPlaylists.mockResolvedValueOnce({ data: [playlist] });
    render(<AffinityPlaylistsCard />);

    const retry = await screen.findByRole("button", { name: "Retry" });
    expect(screen.getByRole("alert").textContent).toContain(
      "Could not load your affinity playlists",
    );
    await act(async () => {
      fireEvent.click(retry);
    });
    expect(await screen.findByText("Road trip")).toBeTruthy();
  });

  it("forgets once on a double click and keeps the dialog on failure", async () => {
    api.affinityPlaylists.mockResolvedValue({ data: [playlist] });
    let reject: (e: Error) => void = () => {};
    api.forgetAffinityPlaylist.mockReturnValue(
      new Promise((_, r) => {
        reject = r;
      }),
    );
    render(<AffinityPlaylistsCard />);

    fireEvent.click(await screen.findByRole("button", { name: "Forget" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Forget Road trip?");
    const confirm = screen
      .getAllByRole("button", { name: "Forget" })
      .find((b) => dialog.contains(b))!;
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(api.forgetAffinityPlaylist).toHaveBeenCalledOnce();

    await act(async () => {
      reject(new Error("nope"));
    });
    expect(dispatch).toHaveBeenCalledOnce();
    expect(screen.getByRole("dialog").textContent).toContain(
      "Forget Road trip?",
    );
  });
});
