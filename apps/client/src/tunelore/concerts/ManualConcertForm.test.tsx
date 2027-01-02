// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { ManualConcertDraft } from "./concertArchives";
import ManualConcertForm from "./ManualConcertForm";

afterEach(cleanup);

const draft: ManualConcertDraft = {
  title: "Show",
  date: "2026-06-01",
  venueName: "Halle",
  city: "Köln",
  isFestival: false,
  artists: [{ name: "Kron", headliner: true }],
  probableSetlists: [
    { act: "Kron", date: "2026-05-30", url: "https://x.test", songs: ["A"] },
  ],
};

function show(initial: ManualConcertDraft) {
  const onSubmit = vi.fn().mockResolvedValue(undefined);
  render(
    <ManualConcertForm
      initial={initial}
      onSubmit={onSubmit}
      submitLabel="Save"
      showProbable
    />,
  );
  return onSubmit;
}

it("keeps the probable setlist of an act that is renamed", async () => {
  const onSubmit = show(draft);
  const act = screen.getByLabelText("Headliner", { selector: "[type=text]" });
  fireEvent.change(act, { target: { value: "Kor" } });
  fireEvent.change(act, { target: { value: "Korn " } });
  fireEvent.click(screen.getByText("Save"));
  await waitFor(() => expect(onSubmit).toHaveBeenCalled());
  expect(onSubmit.mock.calls[0]![0]).toMatchObject({
    artists: [{ name: "Korn" }],
    probableSetlists: [{ act: "Korn" }],
  });
});

it("refuses a concert of more than 14 days", () => {
  const onSubmit = show({ ...draft, endDate: "2026-06-15" });
  fireEvent.click(screen.getByText("Save"));
  screen.getByText("A concert can last 14 days at most.");
  expect(onSubmit).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("End date"), {
    target: { value: "2026-06-14" },
  });
  fireEvent.click(screen.getByText("Save"));
  expect(onSubmit).toHaveBeenCalled();
});
