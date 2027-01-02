import { createTheme } from "@mui/material";

import { tokens } from "../tunelore/design/tokens";

// Tunelore is dark only (spec §6/§7). Values come from the brand tokens.
const theme = createTheme({
  palette: {
    mode: "dark",
    primary: { main: tokens.teal, contrastText: tokens.onAccent },
    secondary: { main: tokens.blue },
    error: { main: tokens.danger },
    background: { default: tokens.bg, paper: tokens.surface },
    text: { primary: tokens.text, secondary: tokens.textMuted },
    divider: tokens.border,
  },
  typography: {
    fontFamily: tokens.fontBody,
    h1: {
      fontFamily: tokens.fontDisplay,
      fontWeight: 800,
      fontSize: 34,
      letterSpacing: "-0.02em",
    },
    h2: { fontFamily: tokens.fontDisplay, fontWeight: 700, fontSize: 18 },
    h3: { fontFamily: tokens.fontDisplay, fontWeight: 700, fontSize: 16 },
    h4: { fontFamily: tokens.fontDisplay, fontWeight: 700 },
    h5: { fontFamily: tokens.fontDisplay, fontWeight: 700 },
    h6: { fontFamily: tokens.fontDisplay, fontWeight: 700 },
    button: { textTransform: "none", fontWeight: 600 },
  },
  shape: { borderRadius: tokens.radiusControl },
  components: {
    MuiButtonBase: {
      styleOverrides: {
        root: {
          "&.Mui-focusVisible": {
            outline: `2px solid ${tokens.teal}`,
            outlineOffset: 2,
          },
        },
      },
    },
    MuiButton: {
      styleOverrides: {
        root: {
          minHeight: 40,
          borderRadius: tokens.radiusControl,
          variants: [
            {
              props: { variant: "contained", color: "primary" },
              style: {
                background: tokens.gradient,
                color: tokens.onAccent,
                boxShadow: "none",
                "&:hover": {
                  background: tokens.gradient,
                  filter: "brightness(1.08)",
                  boxShadow: "none",
                },
                "&.Mui-disabled": {
                  background: tokens.surfaceHover,
                  color: tokens.textFaint,
                },
              },
            },
            {
              props: { variant: "outlined" },
              style: { borderColor: tokens.borderStrong, color: tokens.text },
            },
            {
              props: { variant: "outlined", color: "error" },
              style: { borderColor: tokens.danger, color: tokens.danger },
            },
            {
              props: { variant: "text", color: "primary" },
              style: { color: tokens.teal },
            },
          ],
        },
      },
    },
    MuiPaper: {
      defaultProps: { elevation: 0 },
      styleOverrides: {
        root: { backgroundImage: "unset", backgroundColor: tokens.surface },
        outlined: { borderColor: tokens.border },
      },
    },
    MuiCard: {
      styleOverrides: {
        root: {
          borderRadius: tokens.radiusCard,
          border: `1px solid ${tokens.border}`,
        },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          backgroundColor: tokens.bg,
          minHeight: 44,
          "& .MuiOutlinedInput-notchedOutline": {
            borderColor: tokens.borderStrong,
          },
          "&.Mui-focused .MuiOutlinedInput-notchedOutline": {
            borderColor: tokens.teal,
          },
        },
      },
    },
    MuiTab: {
      defaultProps: {
        disableRipple: true,
        focusRipple: false,
        disableFocusRipple: true,
        disableTouchRipple: true,
      },
      styleOverrides: {
        root: {
          textTransform: "none",
          fontWeight: 600,
          color: tokens.textMuted,
          "&.Mui-selected": { color: tokens.text },
        },
      },
    },
    MuiTabs: {
      styleOverrides: {
        root: { backgroundColor: "var(--content-background)" },
        indicator: { backgroundColor: tokens.teal, height: 2 },
      },
    },
    MuiToggleButtonGroup: {
      styleOverrides: {
        root: {
          gap: 2,
          padding: 4,
          borderRadius: tokens.radiusControl,
          backgroundColor: tokens.surface,
        },
        grouped: { border: 0, borderRadius: "8px !important", margin: 0 },
      },
    },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          height: 32,
          padding: "0 14px",
          border: 0,
          color: tokens.textMuted,
          fontFamily: tokens.fontBody,
          fontSize: 13,
          fontWeight: 500,
          textTransform: "none",
          whiteSpace: "nowrap",
          "@media (max-width: 900px)": { height: 40, padding: "0 8px" },
          "&.Mui-selected, &.Mui-selected:hover": {
            backgroundColor: tokens.bg,
            color: tokens.text,
            boxShadow: "0 0 0 1px rgba(0,229,171,0.35)",
          },
          "&.Mui-focusVisible": { outline: `2px solid ${tokens.teal}` },
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: {
          borderRadius: 999,
          fontWeight: 600,
          variants: [
            {
              props: { variant: "outlined", color: "default" },
              style: {
                borderColor: tokens.borderStrong,
                color: tokens.textMuted,
              },
            },
            {
              props: { variant: "outlined", color: "primary" },
              style: {
                borderColor: "transparent",
                backgroundColor: tokens.tealTint,
                color: tokens.teal,
              },
            },
          ],
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: {
          borderRadius: 20,
          border: `1px solid ${tokens.border}`,
          backgroundColor: tokens.surface,
        },
        paperFullScreen: { borderRadius: 0 },
      },
    },
    MuiDialogTitle: {
      styleOverrides: {
        root: { fontFamily: tokens.fontDisplay, fontWeight: 700, fontSize: 20 },
      },
    },
    MuiDrawer: {
      styleOverrides: {
        anchorBottom: {
          "& .MuiDrawer-paper": {
            borderRadius: "24px 24px 0 0",
            backgroundColor: tokens.surface,
          },
        },
      },
    },
    MuiMenu: {
      styleOverrides: {
        paper: {
          border: `1px solid ${tokens.border}`,
          backgroundColor: tokens.surfaceHover,
        },
      },
    },
    MuiTooltip: {
      styleOverrides: {
        tooltip: {
          backgroundColor: tokens.surfaceHover,
          color: tokens.text,
          fontSize: 13,
          borderRadius: 8,
        },
      },
    },
    MuiSwitch: {
      styleOverrides: {
        switchBase: {
          "&.Mui-checked": { color: tokens.teal },
          "&.Mui-checked + .MuiSwitch-track": { backgroundColor: tokens.teal },
        },
      },
    },
    MuiCheckbox: {
      styleOverrides: { root: { color: "var(--accent) !important" } },
    },
    MuiSkeleton: {
      styleOverrides: {
        root: { backgroundColor: tokens.surfaceHover },
        rectangular: { borderRadius: tokens.radiusControl },
      },
    },
  },
});

export const useTheme = () => theme;
