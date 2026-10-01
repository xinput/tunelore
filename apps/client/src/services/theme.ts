import { createTheme, useMediaQuery } from "@mui/material";
import { useSelector } from "react-redux";
import { selectDarkMode } from "./redux/modules/user/selector";

export const useIsDark = () => {
  const dark = useSelector(selectDarkMode);
  const prefersDarkMode = useMediaQuery("(prefers-color-scheme: dark)");
  // Dark first: if the system preference cannot be read, render dark.
  const canReadPreference =
    typeof window !== "undefined" && typeof window.matchMedia === "function";

  return (
    dark === "dark" ||
    (dark === "follow" && (canReadPreference ? prefersDarkMode : true))
  );
};

export const useTheme = () => {
  const isDark = useIsDark();

  const theme = createTheme({
    palette: {
      mode: isDark ? "dark" : "light",
      primary: { main: isDark ? "#00E5AB" : "#00875F" },
      secondary: { main: isDark ? "#3B82F6" : "#2563EB" },
      ...(isDark && {
        background: { default: "#0B0F14", paper: "#1A1F26" },
        text: { primary: "#E5E7EB" },
      }),
    },
    components: {
      MuiTab: {
        defaultProps: {
          disableRipple: true,
          focusRipple: false,
          disableFocusRipple: true,
          disableTouchRipple: true,
        },
      },
      MuiTabs: {
        styleOverrides: {
          root: { backgroundColor: "var(--content-background)" },
        },
      },
      MuiPaper: { styleOverrides: { root: { backgroundImage: "unset" } } },
      MuiCheckbox: {
        styleOverrides: { root: { color: "var(--accent) !important" } },
      },
      MuiSkeleton: { styleOverrides: { rectangular: { borderRadius: "6px" } } },
    },
    shape: { borderRadius: 6 },
  });
  return theme;
};
