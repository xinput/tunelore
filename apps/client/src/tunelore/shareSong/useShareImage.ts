import { useEffect, useState } from "react";

import { alertMessage } from "../../services/redux/modules/message/reducer";
import { useAppDispatch } from "../../services/redux/tools";
import {
  exportSlide,
  shareOrDownload,
  SLIDE_HEIGHT,
  SLIDE_WIDTH,
} from "../wrapped/share";

/** Room the dialog chrome and buttons take around the preview. */
const CHROME_W = 64;
const CHROME_H = 150;

function previewScale(extraHeight: number): number {
  return Math.min(
    1,
    (window.innerWidth - CHROME_W) / SLIDE_WIDTH,
    (window.innerHeight - CHROME_H - extraHeight) / SLIDE_HEIGHT,
  );
}

/** Scale that fits a 360×640 card preview in a dialog on this screen. */
export function usePreviewScale(extraHeight = 0): number {
  const [scale, setScale] = useState(() => previewScale(extraHeight));
  useEffect(() => {
    const onResize = () => setScale(previewScale(extraHeight));
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [extraHeight]);
  return scale;
}

/**
 * Renders a share card to an image and opens the share sheet (or saves it).
 * `onDone` runs once the image went out.
 */
export function useShareImage(onDone: () => void) {
  const dispatch = useAppDispatch();
  const [sharing, setSharing] = useState(false);
  /** An image the browser refused to share without a fresh tap. */
  const [ready, setReady] = useState<Blob | null>(null);

  const share = async (
    node: HTMLElement | null,
    fileName: string,
    title: string,
  ) => {
    if (!node) return;
    setSharing(true);
    try {
      const blob = ready ?? (await exportSlide(node));
      const result = await shareOrDownload(blob, fileName, title);
      setReady(result === "blocked" ? blob : null);
      if (result === "blocked") {
        dispatch(
          alertMessage({
            level: "info",
            message: "Image ready. Tap Share again to send it.",
          }),
        );
      } else if (result === "downloaded") {
        dispatch(alertMessage({ level: "success", message: "Image saved" }));
      }
      if (result === "shared" || result === "downloaded") onDone();
    } catch (e) {
      console.error(e);
      dispatch(
        alertMessage({ level: "error", message: "Could not create the image" }),
      );
    } finally {
      setSharing(false);
    }
  };

  /** Drop an image made for other card content. */
  const reset = () => setReady(null);

  return { share, sharing, reset };
}
