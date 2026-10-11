import { domToBlob } from "modern-screenshot";

/** Slide size on screen; the export is 3x, the Instagram Story size. */
export const SLIDE_WIDTH = 360;
export const SLIDE_HEIGHT = 640;
const EXPORT_SCALE = 3;

/** Renders a slide node to a 1080×1920 PNG. */
export async function exportSlide(node: HTMLElement): Promise<Blob> {
  await document.fonts.ready;
  // domToBlob, not domToPng + fetch: the CSP blocks fetching data: URLs.
  return domToBlob(node, {
    type: "image/png",
    width: SLIDE_WIDTH,
    height: SLIDE_HEIGHT,
    scale: EXPORT_SCALE,
    // The slide is scaled on screen; export it at its own size.
    style: { transform: "none" },
  });
}

/**
 * Opens the system share sheet with the image where the browser can share
 * files (phones), else downloads it. A share the user cancels is not an
 * error. "blocked" means the browser wants a fresh tap (rendering took
 * longer than its user-activation window): share the same blob again on
 * the next tap.
 */
export async function shareOrDownload(
  blob: Blob,
  fileName: string,
  title: string,
): Promise<"shared" | "downloaded" | "cancelled" | "blocked"> {
  const file = new File([blob], fileName, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return "shared";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") {
        return "cancelled";
      }
      if (e instanceof DOMException && e.name === "NotAllowedError") {
        return "blocked";
      }
      throw e;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "downloaded";
}
