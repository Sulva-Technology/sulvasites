"use client";

import { useId, useMemo, useState } from "react";

import OwnerQuestions from "@/components/marketing/OwnerQuestions";

import { SITE_IMAGE_TYPES } from "@/lib/assets";
import { choiceFromLogo, type ColorChoice } from "@/lib/ai/setupPalette";
import { MAX_SETUP_FILE_BYTES } from "@/lib/ai/setupPhotos";
import { extractLogoColors } from "@/lib/logoColors";
import type { SignupAnswers } from "@/lib/signup/fallbackSite";
import { answeredCount, type InterviewAnswers, type InterviewQuestion } from "@/lib/signup/interview";
import { MAX_DETAILS_CHARS, buildDetailsPrompt, detailsSummary, parseDetails } from "@/lib/signup/ownerDetails";

export type LogoPick = { file: File; previewUrl: string };

const AI_LINKS = [
  ["ChatGPT", "https://chatgpt.com/"],
  ["Gemini", "https://gemini.google.com/"],
  ["Claude", "https://claude.ai/new"],
] as const;

type Props = {
  answers: SignupAnswers;
  templateKey: string;
  questions: InterviewQuestion[];
  interview: InterviewAnswers;
  detailsText: string;
  color: ColorChoice | null;
  logo: LogoPick | null;
  onInterview: (id: string, answer: string) => void;
  onDetails: (text: string) => void;
  onColor: (c: ColorChoice | null) => void;
  onLogo: (l: LogoPick | null) => void;
  onBack: () => void;
  onNext: () => void;
};

export default function ContentStep(p: Props) {
  const prompt = useMemo(
    () => buildDetailsPrompt({ businessName: p.answers.businessName, whatTheyDo: p.answers.whatTheyDo, city: p.answers.city, templateKey: p.templateKey }),
    [p.answers.businessName, p.answers.whatTheyDo, p.answers.city, p.templateKey],
  );
  const parsed = useMemo(() => parseDetails(p.detailsText), [p.detailsText]);
  const hasAnything = !!p.logo || parsed.kind !== "empty" || answeredCount(p.questions, p.interview) > 0;

  return (
    <form onSubmit={(e) => { e.preventDefault(); p.onNext(); }}>
      <h1 className="text-2xl font-semibold">Tell us a little more</h1>
      <p className="mt-1 text-sm text-koi-ink/60">Answer what you can and skip the rest. We write the website for you, and you can change anything later.</p>

      <section className="mt-6">
        <h2 className="text-base font-semibold">About your business</h2>
        <OwnerQuestions questions={p.questions} answers={p.interview} onAnswer={p.onInterview} />
      </section>

      <section className="mt-8">
        <h2 className="text-base font-semibold">Your logo</h2>
        <p className="text-sm text-koi-ink/60">We will match your website colours to it. No logo yet? Leave this empty.</p>
        <LogoPicker logo={p.logo} color={p.color} onLogo={p.onLogo} onColor={p.onColor} />
      </section>

      <details className="mt-8 rounded-2xl bg-koi-paper px-4 py-3 ring-1 ring-koi-ink/10" open={parsed.kind !== "empty" || undefined}>
        <summary className="cursor-pointer text-sm font-medium">Already have your business details written down?</summary>
        <label className="mt-3 block text-sm text-koi-ink/70" htmlFor="sv-details">
          Paste them here: a price list, your Instagram bio, a flyer. Any style is fine.
        </label>
        <textarea
          id="sv-details"
          rows={5}
          maxLength={MAX_DETAILS_CHARS}
          value={p.detailsText}
          onChange={(e) => p.onDetails(e.target.value)}
          className="mt-2 w-full rounded-2xl bg-white px-4 py-3 text-base ring-1 ring-koi-ink/10 focus:outline-none focus:ring-2 focus:ring-koi-deep sm:text-sm"
        />
        <DetailsStatus parsed={parsed} />
        <details className="mt-3">
          <summary className="cursor-pointer text-xs text-koi-ink/60">I use ChatGPT, Gemini or Claude and want it to write this for me</summary>
          <p className="mt-2 text-xs text-koi-ink/70">
            Copy this message, send it to{" "}
            {AI_LINKS.map(([name, href], i) => (
              <span key={name}>
                <a href={href} target="_blank" rel="noopener noreferrer" className="text-koi-deep underline underline-offset-2">{name}</a>
                {i < AI_LINKS.length - 2 ? ", " : i === AI_LINKS.length - 2 ? " or " : ""}
              </span>
            ))}
            , answer its questions, then paste its last reply in the box above.
          </p>
          <PromptBox prompt={prompt} />
        </details>
      </details>

      <div className="mt-8 flex items-center justify-between gap-3">
        <button type="button" onClick={p.onBack} className="text-sm text-koi-ink/60">← Back</button>
        <button type="submit" className="rounded-full bg-koi-deep px-6 py-3 font-medium text-white">{hasAnything ? "Next" : "Skip for now"}</button>
      </div>
    </form>
  );
}

function PromptBox({ prompt }: { prompt: string }) {
  const [copied, setCopied] = useState<"idle" | "ok" | "fail">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied("ok");
    } catch {
      setCopied("fail"); // e.g. clipboard blocked: the text is selectable below
    }
    setTimeout(() => setCopied("idle"), 2500);
  }
  return (
    <div className="mt-3 overflow-hidden rounded-2xl bg-koi-paper ring-1 ring-koi-ink/10">
      <div className="flex items-center justify-between gap-3 border-b border-koi-ink/10 px-4 py-2">
        <span className="text-xs font-medium text-koi-ink/60">Message to copy</span>
        <button type="button" onClick={copy} className="rounded-full bg-koi-ink px-4 py-1.5 text-xs font-medium text-white">
          {copied === "ok" ? "Copied ✓" : copied === "fail" ? "Select and copy below" : "Copy"}
        </button>
      </div>
      <pre className="max-h-44 overflow-auto whitespace-pre-wrap px-4 py-3 text-[11px] leading-relaxed text-koi-ink/75">{prompt}</pre>
    </div>
  );
}

function DetailsStatus({ parsed }: { parsed: ReturnType<typeof parseDetails> }) {
  if (parsed.kind === "empty") return null;
  if (parsed.kind === "text") {
    return (
      <p className="mt-2 rounded-2xl bg-koi-deep/5 px-4 py-2 text-xs text-koi-ink/80">
        <span className="font-medium text-koi-deep">Got it.</span> We&apos;ll use this to write your website.
      </p>
    );
  }
  const found = detailsSummary(parsed.details);
  return (
    <p className="mt-2 rounded-2xl bg-koi-deep/5 px-4 py-2 text-xs text-koi-ink/80">
      <span className="font-medium text-koi-deep">Got it.</span> {found.length ? `We found ${found.join(", ")}.` : "We'll use what you gave us."}
    </p>
  );
}

function LogoPicker({ logo, color, onLogo, onColor }: Pick<Props, "logo" | "color" | "onLogo" | "onColor">) {
  const inputId = useId();
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [over, setOver] = useState(false);

  async function take(file: File | undefined) {
    if (!file) return;
    if (!SITE_IMAGE_TYPES.includes(file.type)) return setError(`"${file.name}" is not a picture we can open. Try a photo or a screenshot of your logo.`);
    if (file.size > MAX_SETUP_FILE_BYTES) return setError(`"${file.name}" is too big (over 10 MB). Try a screenshot of it instead.`);
    setError(null);
    if (logo) URL.revokeObjectURL(logo.previewUrl);
    const previewUrl = URL.createObjectURL(file);
    onLogo({ file, previewUrl });
    setReading(true);
    try {
      onColor(choiceFromLogo((await extractLogoColors(previewUrl)).palette));
    } catch {
      onColor(null); // some SVGs can't be read; the design's own colours are used
    } finally {
      setReading(false);
    }
  }

  function remove() {
    if (logo) URL.revokeObjectURL(logo.previewUrl);
    onLogo(null);
    onColor(null);
  }

  const setOne = (k: "accent" | "accent2", v: string) => color && onColor({ ...color, [k]: v, source: "custom" });

  return (
    <div className="mt-3">
      {logo ? (
        <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-koi-paper p-3">
          <span className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white ring-1 ring-koi-ink/10">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={logo.previewUrl} alt="Your logo" className="max-h-full max-w-full object-contain" />
          </span>
          <div className="min-w-0 flex-1 text-sm">
            <p className="truncate font-medium">{logo.file.name}</p>
            <div className="mt-1 flex gap-3 text-xs">
              <label htmlFor={inputId} className="cursor-pointer text-koi-ink/70 underline underline-offset-2">Replace</label>
              <button type="button" onClick={remove} className="text-koi-ink/70 underline underline-offset-2">Remove</button>
            </div>
          </div>
          <div className="text-xs">
            {reading ? (
              <span className="text-koi-ink/60">Reading colours…</span>
            ) : color ? (
              <div className="flex flex-wrap gap-2">
                {([["accent", "Main"], ["accent2", "Dark"]] as const).map(([k, label]) => (
                  <label key={k} className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1.5 ring-1 ring-koi-ink/10" title="Change colour">
                    <input type="color" value={color[k]} onChange={(e) => setOne(k, e.target.value)} className="size-5 cursor-pointer rounded-full border-0 bg-transparent p-0" />
                    {label}
                  </label>
                ))}
              </div>
            ) : (
              <span className="text-koi-ink/60">We&apos;ll use the design&apos;s own colours.</span>
            )}
          </div>
        </div>
      ) : (
        <label
          htmlFor={inputId}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files[0]); }}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-6 text-center text-sm transition ${over ? "border-koi-sea bg-koi-paper" : "border-koi-ink/15 hover:border-koi-sea/50"}`}
        >
          <span className="font-medium">Tap to add your logo</span>
          <span className="mt-1 text-xs text-koi-ink/55">A photo or screenshot of it works too</span>
        </label>
      )}
      <input id={inputId} type="file" accept={SITE_IMAGE_TYPES.join(",")} className="sr-only" onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ""; }} />
      {error ? <p role="alert" className="mt-2 text-sm text-koi-orange">{error}</p> : null}
    </div>
  );
}
