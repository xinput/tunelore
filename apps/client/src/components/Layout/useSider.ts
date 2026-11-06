import { useMediaQuery } from "@mui/material";
import { useLocation } from "react-router-dom";

import { showNav } from "../../tunelore/design/nav";

export function useSider() {
  const { pathname } = useLocation();
  const siderAllowed = showNav(pathname);
  const siderIsDrawer = useMediaQuery("(max-width: 900px)");

  return { siderAllowed, siderIsDrawer };
}
