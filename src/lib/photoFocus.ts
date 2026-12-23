// The part of a photo that stays in view when a design crops it. It travels at the end of the photo's address
// ("...jpg#at-x50-y20", in percent), so it works wherever a photo is kept, and browsers never send it anywhere.
// globals.css turns it into the crop. Pure; relative imports only (Node test runner).

const FOCUS = /#at-x(\d{1,3})-y(\d{1,3})$/;
const step = (n: number) => Math.min(100, Math.max(0, Math.round(n / 5) * 5));

export type Focus = { x: number; y: number };
/** Where the designs crop a photo nobody has positioned: people's heads are near the top. */
export const DEFAULT_FOCUS: Focus = { x: 50, y: 10 };

/** The photo itself, however it is positioned. */
export const photoKey = (url: string): string => url.trim().replace(FOCUS, "");

export function photoFocus(url: string): Focus | null {
  const m = FOCUS.exec(url.trim());
  return m ? { x: step(Number(m[1])), y: step(Number(m[2])) } : null;
}

export const withFocus = (url: string, { x, y }: Focus): string => `${photoKey(url)}#at-x${step(x)}-y${step(y)}`;
