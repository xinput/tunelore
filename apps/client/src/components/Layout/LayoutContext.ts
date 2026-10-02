import { createContext } from "react";

// The mobile drawer is gone (bottom tab bar instead); closeDrawer stays as a
// no-op because the sider search and links still call it.
export const LayoutContext = createContext({
  closeDrawer: () => {},
});
