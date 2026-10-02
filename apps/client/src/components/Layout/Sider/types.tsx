import { ReactNode } from "react";

export interface SiderLink {
  label: string;
  link: string;
  icon: ReactNode;
  iconOn: ReactNode;
  restrict?: "guest";
  /** Where the item lives on mobile: the tab bar, the More sheet, or neither. */
  mobile: "tab" | "more" | "hidden";
  /** Label in the mobile tab bar, when it differs from `label`. */
  mobileLabel?: string;
  /** Account items render in the profile card (desktop) and last in More (mobile). */
  section?: "account";
}

export interface SiderCategory {
  label: string;
  items: SiderLink[];
}
