import { useEffect } from "react";

const APP = "Tunelore";

/** Names the browser tab and history entry, e.g. "Top songs · Tunelore". */
export function usePageTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title ? `${title} · ${APP}` : APP;
    return () => {
      document.title = APP;
    };
  }, [title]);
}
