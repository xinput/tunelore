// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("../../services/redux/modules/user/selector", () => ({}));

import ThreePoints from "./ThreePoints";

afterEach(cleanup);

it("moves the focus into the menu and closes on Escape", async () => {
  const onClick = vi.fn();
  render(<ThreePoints items={[{ label: "Retry", onClick }]} />);
  fireEvent.click(screen.getByLabelText("More actions"));
  const item = screen.getByRole("menuitem", { name: "Retry" });
  await waitFor(() => expect(document.activeElement).toBe(item));
  fireEvent.keyDown(item, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("menuitem")).toBeNull());
  expect(onClick).not.toHaveBeenCalled();
});
