// Helpers for "clicking 3D Floor puts you in fullscreen".
//
// Browsers only allow fullscreen from a user gesture, and the walk view does not exist yet at the moment of the click
// (it is a client-side page change). So the click itself takes the whole page fullscreen right away, leaves a short-lived
// note, and the floor then moves fullscreen onto its own view (or onto the first click inside it if the browser refuses).

const KEY = "casino:floor-fullscreen";
const FRESH_MS = 15_000;

type FsElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
type FsDocument = Document & { webkitFullscreenElement?: Element | null };

export function isFullscreen(): boolean {
  if (typeof document === "undefined") return false;
  return !!(document.fullscreenElement || (document as FsDocument).webkitFullscreenElement);
}

/** Resolves true when the element is (or is about to be) fullscreen. Never throws. */
export async function requestFs(el: HTMLElement): Promise<boolean> {
  try {
    if (el.requestFullscreen) {
      await el.requestFullscreen();
      return true;
    }
    const w = el as FsElement;
    if (w.webkitRequestFullscreen) {
      await w.webkitRequestFullscreen();
      return true;
    }
  } catch {
    /* refused: no gesture, or not supported (iPhone) */
  }
  return false;
}

/** Call from the click handler of a link to /floor. Ignores new-tab clicks. */
export function markFloorFullscreen(e?: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }) {
  if (e && (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) return;
  try {
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    /* storage blocked */
  }
  if (typeof document !== "undefined" && !isFullscreen()) void requestFs(document.documentElement);
}

/** True once per click on a floor link, and only if it happened a moment ago. */
export function takeFloorFullscreen(): boolean {
  try {
    const t = Number(sessionStorage.getItem(KEY));
    sessionStorage.removeItem(KEY);
    return Number.isFinite(t) && t > 0 && Date.now() - t < FRESH_MS;
  } catch {
    return false;
  }
}
