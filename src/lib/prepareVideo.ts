import type { Input } from "mediabunny";

// Phones record far more detail than a web page shows. Before a video is uploaded, the owner's own browser makes a
// light copy (720p, H.264, ready to stream) and a cover picture. Nothing here is required: when a browser cannot do
// it, the original is uploaded as it is.

const SHORT_SIDE = 720;
const LONG_SIDE = 1280;
/** Bits a second for a 720p picture; smaller pictures need fewer. */
const BITRATE = 1_300_000;
/** Videos already this light are left alone: encoding them again would only cost quality. */
const LIGHT = 1_800_000;
/** An encoder that has said nothing for this long is not coming back. */
const STALLED_MS = 30_000;

export type PreparedVideo = { video: Blob; type: "video/mp4" | "video/webm"; poster: Blob | null };

export async function prepareVideo(file: File, onProgress?: (done: number) => void): Promise<PreparedVideo> {
  const original: Blob = file;
  const type = file.type === "video/webm" ? "video/webm" : "video/mp4";
  try {
    const light = await lightCopy(file, onProgress).catch(() => null);
    return { video: light ?? original, type: light ? "video/mp4" : type, poster: await cover(light ?? original).catch(() => null) };
  } catch {
    return { video: original, type, poster: null };
  }
}

/** Reads the file with the video library, which is only fetched when someone picks a video. */
async function reading<T>(blob: Blob, work: (lib: typeof import("mediabunny"), input: Input) => Promise<T>): Promise<T> {
  const lib = await import("mediabunny");
  const input = new lib.Input({ source: new lib.BlobSource(blob), formats: [lib.MP4, lib.QTFF, lib.WEBM] });
  try {
    return await work(lib, input);
  } finally {
    input.dispose();
  }
}

/** The lighter copy, or null when the file is light already or no better copy can be made here. */
function lightCopy(file: File, onProgress?: (done: number) => void): Promise<Blob | null> {
  return reading(file, async (lib, input) => {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return null;
    const [w, h, seconds, codec, stats, sounds] = await Promise.all([
      track.getDisplayWidth(), track.getDisplayHeight(), track.computeDuration(), track.getCodec(), track.computePacketStats(120), input.getAudioTracks(),
    ]);
    const scale = Math.min(1, SHORT_SIDE / Math.min(w, h), LONG_SIDE / Math.max(w, h));
    if (codec === "avc" && scale === 1 && (file.size * 8) / seconds <= LIGHT) return null;
    const even = (n: number) => Math.max(2, Math.round((n * scale) / 2) * 2);
    const [width, height] = [even(w), even(h)];

    const target = new lib.BufferTarget();
    const conversion = await lib.Conversion.init({
      input,
      output: new lib.Output({ format: new lib.Mp4OutputFormat({ fastStart: "in-memory" }), target }),
      tracks: "primary",
      video: {
        width, height, fit: "fill", codec: "avc", forceTranscode: true, allowTransformationMetadata: false,
        quality: new lib.Quality({ bitrate: Math.round(BITRATE * Math.max(0.3, (width * height) / (SHORT_SIDE * LONG_SIDE))) }),
        ...(stats.averagePacketRate > 31 ? { frameRate: 30 } : {}),
      },
      audio: { codec: "aac" },
    });
    const kept = (kind: "video" | "audio") => conversion.utilizedTracks.some((t) => t.type === kind);
    // A copy that lost its sound is worse than a heavy one.
    if (!conversion.isValid || !kept("video") || (sounds.length > 0 && !kept("audio"))) return null;

    let heard = Date.now();
    conversion.onProgress = (done) => {
      heard = Date.now();
      onProgress?.(done);
    };
    const watch = setInterval(() => { if (Date.now() - heard > STALLED_MS) void conversion.cancel(); }, 1000);
    try {
      await conversion.execute();
    } finally {
      clearInterval(watch);
    }
    if (!target.buffer) return null;
    // A file other phones cannot play is worth replacing even by a bigger one.
    if (codec === "avc" && target.buffer.byteLength >= file.size) return null;
    return new Blob([target.buffer], { type: "video/mp4" });
  });
}

/** The first frame as a small JPEG; a little later in when the video opens on black. */
function cover(video: Blob): Promise<Blob | null> {
  return reading(video, async (lib, input) => {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) return null;
    const [w, h, start] = await Promise.all([track.getDisplayWidth(), track.getDisplayHeight(), track.getFirstTimestamp()]);
    const scale = Math.min(1, SHORT_SIDE / Math.min(w, h));
    const sink = new lib.CanvasSink(track, { width: Math.round(w * scale), height: Math.round(h * scale), fit: "fill" });
    let first: HTMLCanvasElement | null = null;
    for (const at of [0, 0.5, 1.5]) {
      const frame = await sink.getCanvas(start + at);
      if (!frame) break;
      const canvas = document.createElement("canvas");
      canvas.width = frame.canvas.width;
      canvas.height = frame.canvas.height;
      canvas.getContext("2d")!.drawImage(frame.canvas, 0, 0);
      first ??= canvas;
      if (isBlack(canvas)) continue;
      first = canvas;
      break;
    }
    return first && new Promise((done) => first!.toBlob(done, "image/jpeg", 0.72));
  });
}

function isBlack(canvas: HTMLCanvasElement): boolean {
  const small = document.createElement("canvas");
  small.width = small.height = 16;
  const ctx = small.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(canvas, 0, 0, 16, 16);
  const { data } = ctx.getImageData(0, 0, 16, 16);
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) sum += data[i]! + data[i + 1]! + data[i + 2]!;
  return sum / (256 * 3) < 20;
}
