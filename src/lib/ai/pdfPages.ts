// Turns a PDF the owner attaches into pictures of its pages, in their own browser, so the assistant can
// read it like any photo (a menu or price list, scanned or not). The PDF itself is never uploaded.

/** Wide enough for small print. */
const PAGE_WIDTH = 1600;

export class PdfError extends Error {}

export const isPdf = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

/** The first `max` pages as JPEG files, and how many pages the PDF has. */
export async function pdfToPages(file: File, max: number): Promise<{ pages: File[]; total: number }> {
  // The "legacy" build also runs on phones that have not been updated for a while.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
  const task = pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false });
  try {
    const doc = await task.promise.catch((e: { name?: string }) => {
      throw new PdfError(e?.name === "PasswordException" ? "This PDF has a password. Save a copy without one, or send photos of the pages." : "This PDF could not be opened. Send photos of the pages instead.");
    });
    const base = file.name.replace(/\.pdf$/i, "") || "document";
    const pages: File[] = [];
    for (let n = 1; n <= Math.min(doc.numPages, max); n++) {
      const page = await doc.getPage(n);
      const natural = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: PAGE_WIDTH / Math.max(natural.width, natural.height) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new PdfError("This browser cannot read PDFs. Send photos of the pages instead.");
      await page.render({ canvasContext: ctx, viewport, background: "#ffffff" }).promise;
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.88));
      if (!blob) throw new PdfError("This PDF could not be read. Send photos of the pages instead.");
      pages.push(new File([blob], `${base} page ${n}.jpg`, { type: "image/jpeg" }));
    }
    return { pages, total: doc.numPages };
  } finally {
    void task.destroy();
  }
}
