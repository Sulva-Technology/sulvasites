// Galleries hold photos and videos side by side; the file's ending says which it is. Pure (Node test runner).
export function isVideoUrl(url: string | null | undefined): boolean {
  return !!url && /\.(mp4|webm|mov)([?#].*)?$/i.test(url.trim());
}

// iPhones leave a video blank until it plays, unless it is asked to open on a moment inside it.
const OPEN_ON = "#t=0.001";
export const videoSrc = (url: string): string => (url.includes("#") ? url : url + OPEN_ON);
/** The stored address of a picture or video on the page. */
export const storedUrl = (src: string): string => (src.endsWith(OPEN_ON) ? src.slice(0, -OPEN_ON.length) : src);

/** Gallery entries a design may reuse where only a photo fits (banners, covers). */
export function photosOnly<T extends { url: string }>(images: T[] | undefined): T[] {
  return (images ?? []).filter((i) => i && !isVideoUrl(i.url));
}
