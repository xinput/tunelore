import { describe, expect, it } from "vitest";

import { editingInProgress } from "./PullToRefresh";

const doc = (modal: boolean, active: Partial<HTMLElement> | null) => ({
  querySelector: () => (modal ? ({} as Element) : null),
  activeElement: active as Element | null,
});

describe("editingInProgress", () => {
  it("blocks a pull while a dialog is open", () => {
    expect(editingInProgress(doc(true, null))).toBe(true);
  });

  it("blocks a pull while typing", () => {
    expect(editingInProgress(doc(false, { tagName: "INPUT" }))).toBe(true);
    expect(editingInProgress(doc(false, { tagName: "TEXTAREA" }))).toBe(true);
    expect(
      editingInProgress(
        doc(false, { tagName: "DIV", isContentEditable: true }),
      ),
    ).toBe(true);
  });

  it("allows a pull otherwise", () => {
    expect(editingInProgress(doc(false, { tagName: "BODY" }))).toBe(false);
    expect(editingInProgress(doc(false, null))).toBe(false);
  });
});
