import { domToPng } from "modern-screenshot";

/** Slide size on screen; the export is 3x, the Instagram Story size. */
export const SLIDE_WIDTH = 360;
export const SLIDE_HEIGHT = 640;
const EXPORT_SCALE = 3;

/** Renders a slide node to a 1080×1920 PNG. */
export async function exportSlide(node: HTMLElement): Promise<Blob> {
  await document.fonts.ready;
  const url = await domToPng(node, {
    width: SLIDE_WIDTH,
    height: SLIDE_HEIGHT,
    scale: EXPORT_SCALE,
    // The slide is scaled on screen; export it at its own size.
    style: { transform: "none" },
  });
  return (await fetch(url)).blob();
}

/**
 * Opens the system share sheet with the image where the browser can share
 * files (phones), else downloads it. A share the user cancels is not an
 * error.
 */
export async function shareOrDownload(
  blob: Blob,
  fileName: string,
  title: string,
): Promise<"shared" | "downloaded" | "cancelled"> {
  const file = new File([blob], fileName, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return "shared";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") {
        return "cancelled";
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
