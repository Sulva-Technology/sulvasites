// The live editor shows the site inside a frame that scrolls by itself, so the window never moves there.
const frame = () => document.querySelector<HTMLElement>("[data-page-scroller]");

/** How far the page is scrolled, on the live site and in the live editor. */
export function pageScrollY(): number {
  return frame()?.scrollTop ?? window.scrollY;
}

/** Calls `fn` whenever the page scrolls. Returns the function that stops it. */
export function onPageScroll(fn: () => void): () => void {
  const target = frame() ?? window;
  target.addEventListener("scroll", fn, { passive: true });
  return () => target.removeEventListener("scroll", fn);
}
