// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getPlaylists: vi.fn(),
  addToPlaylist: vi.fn(),
}));
vi.mock("../../services/apis/api", () => ({ api }));

import store from "../../services/redux";
import {
  clearPlaylistContext,
  setPlaylistContext,
} from "../../services/redux/modules/playlist/reducer";
import PlaylistDialog from "./PlaylistDialog";

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  store.dispatch(setPlaylistContext({ type: "specific", songIds: ["a"] }));
});
afterEach(() => {
  store.dispatch(clearPlaylistContext());
  cleanup();
  vi.restoreAllMocks();
});

const show = () =>
  render(
    <Provider store={store}>
      <PlaylistDialog />
    </Provider>,
  );

it("stays open and says so when the playlist could not be created", async () => {
  api.getPlaylists.mockResolvedValue({ data: [] });
  api.addToPlaylist.mockRejectedValueOnce(new Error("500"));
  show();
  const name = screen.getByPlaceholderText("Name of the playlist...");
  fireEvent.change(name, { target: { value: "Mix" } });
  const create = screen.getByRole("button", { name: "Create" });
  fireEvent.click(create);
  await waitFor(() =>
    expect(store.getState().message.message?.level).toBe("error"),
  );
  expect(store.getState().playlist.context).not.toBeNull();

  api.addToPlaylist.mockResolvedValueOnce({});
  await waitFor(() => expect(create.hasAttribute("disabled")).toBe(false));
  fireEvent.click(create);
  await waitFor(() => expect(store.getState().playlist.context).toBeNull());
  expect(store.getState().message.message).toEqual({
    level: "success",
    message: "Playlist created",
  });
});
