// Galleries hold photos and videos side by side; the file's ending says which it is. Pure (Node test runner).
export function isVideoUrl(url: string | null | undefined): boolean {
  return !!url && /\.(mp4|webm|mov)([?#].*)?$/i.test(url.trim());
}

/** Gallery entries a design may reuse where only a photo fits (banners, covers). */
export function photosOnly<T extends { url: string }>(images: T[] | undefined): T[] {
  return (images ?? []).filter((i) => i && !isVideoUrl(i.url));
}
