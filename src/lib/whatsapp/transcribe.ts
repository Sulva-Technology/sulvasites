// Voice notes to text. Groq Whisper first (fast, cheap), Gemini as a fallback. Never throws.
// Pure apart from fetch, which is injectable for tests.

type Env = Record<string, string | undefined>;
type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export const MAX_VOICE_BYTES = 16 * 1024 * 1024;
export const DEFAULT_WHISPER_MODEL = "whisper-large-v3-turbo";
const GROQ_TRANSCRIBE_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models";

function fileName(mime: string): string {
  if (mime.includes("ogg")) return "voice.ogg";
  if (mime.includes("mpeg") || mime.includes("mp3")) return "voice.mp3";
  if (mime.includes("mp4") || mime.includes("m4a") || mime.includes("aac")) return "voice.m4a";
  if (mime.includes("amr")) return "voice.amr";
  return "voice.ogg";
}

async function groq(bytes: Uint8Array, mime: string, env: Env, fetchImpl: FetchLike): Promise<string | null> {
  const key = env.GROQ_API_KEY?.trim();
  if (!key) return null;
  const form = new FormData();
  form.append("file", new Blob([bytes as BlobPart], { type: mime.split(";")[0] || "audio/ogg" }), fileName(mime));
  form.append("model", env.AI_MODEL_TRANSCRIBE?.trim() || DEFAULT_WHISPER_MODEL);
  form.append("response_format", "json");
  form.append("temperature", "0");
  const res = await fetchImpl(GROQ_TRANSCRIBE_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}` },
    body: form,
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) {
    console.error("[whatsapp] groq transcription failed", res.status);
    return null;
  }
  const json = (await res.json().catch(() => null)) as { text?: string } | null;
  return typeof json?.text === "string" ? json.text : null;
}

async function gemini(bytes: Uint8Array, mime: string, env: Env, fetchImpl: FetchLike): Promise<string | null> {
  const key = env.GEMINI_API_KEY?.trim();
  if (!key) return null;
  const model = env.GEMINI_MODEL?.trim() || "gemini-3.8-flash";
  const res = await fetchImpl(`${GEMINI_URL}/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            { text: "Transcribe this voice note exactly as spoken. Reply with the transcript only, no commentary." },
            { inlineData: { mimeType: mime.split(";")[0] || "audio/ogg", data: Buffer.from(bytes).toString("base64") } },
          ],
        },
      ],
      generationConfig: { temperature: 0 },
    }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) {
    console.error("[whatsapp] gemini transcription failed", res.status);
    return null;
  }
  const json = (await res.json().catch(() => null)) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] } | null;
  const text = (json?.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought && typeof p.text === "string").map((p) => p.text).join("");
  return text || null;
}

export async function transcribeAudio(
  bytes: Uint8Array,
  mime: string,
  deps: { env?: Env; fetch?: FetchLike } = {},
): Promise<{ text: string } | { error: string }> {
  if (bytes.byteLength === 0) return { error: "Empty voice note" };
  if (bytes.byteLength > MAX_VOICE_BYTES) return { error: "Voice note too long" };
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetch ?? fetch;
  for (const provider of [groq, gemini]) {
    try {
      const text = (await provider(bytes, mime, env, fetchImpl))?.replace(/\s+/g, " ").trim();
      if (text) return { text: text.slice(0, 4000) };
    } catch (err) {
      console.error("[whatsapp] transcription error", err instanceof Error ? err.message : "error");
    }
  }
  return { error: env.GROQ_API_KEY || env.GEMINI_API_KEY ? "Could not transcribe" : "Transcription is not configured" };
}
