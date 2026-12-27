"use client";

import { useMemo, useRef, useState } from "react";

import { formatKobo } from "@/lib/businessData/price";
import { MAX_ANSWER_CHARS, type InterviewAnswers, type InterviewQuestion } from "@/lib/signup/interview";
import { parsePriceList, readPrice } from "@/lib/signup/priceList";

type Props = {
  questions: InterviewQuestion[];
  answers: InterviewAnswers;
  onAnswer: (id: string, answer: string) => void;
};

/** One plain question at a time. Every one can be skipped, and answers are saved as they are typed. */
export default function OwnerQuestions({ questions, answers, onAnswer }: Props) {
  const answered = (q: InterviewQuestion) => !!answers[q.id]?.trim();
  // Coming back with answers already given opens the list, not question 1 again.
  const [at, setAt] = useState(() => (questions.some(answered) ? questions.length : 0));
  const box = useRef<HTMLTextAreaElement>(null);
  const q = questions[at];

  function move(to: number) {
    setAt(to);
    // Typing carries on without another tap; the first question never opens the keyboard by itself.
    requestAnimationFrame(() => box.current?.focus());
  }

  if (!q) {
    return (
      <div className="mt-3 rounded-2xl bg-koi-paper p-4 ring-1 ring-koi-ink/10">
        <p className="text-sm font-medium">{questions.some(answered) ? "Thank you. Here is what you told us:" : "No problem, we will write it for you."}</p>
        <ul className="mt-3 grid gap-3">
          {questions.map((x, i) => (
            <li key={x.id} className="flex items-start justify-between gap-3 text-sm">
              <span className="min-w-0">
                <span className="block text-koi-ink/60">{x.ask}</span>
                <span className="block whitespace-pre-line break-words">{answers[x.id]?.trim() || "Skipped"}</span>
              </span>
              <button type="button" onClick={() => move(i)} aria-label={`${answered(x) ? "Change" : "Answer"}: ${x.ask}`} className="shrink-0 py-1 font-medium text-koi-deep">
                {answered(x) ? "Change" : "Answer"}
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const value = answers[q.id] ?? "";
  return (
    <div className="mt-3 rounded-2xl bg-koi-paper p-4 ring-1 ring-koi-ink/10">
      <p className="text-xs text-koi-ink/60">Question {at + 1} of {questions.length}</p>
      <label htmlFor="sv-answer" className="mt-1 block text-lg font-medium">{q.ask}</label>
      <p className="mt-1 text-sm text-koi-ink/60">{q.hint}</p>
      {q.choices ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {q.choices.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={value === c}
              onClick={() => onAnswer(q.id, c)}
              className={`rounded-full px-4 py-2 text-sm ring-1 ${value === c ? "bg-koi-deep text-white ring-koi-deep" : "bg-white ring-koi-ink/15"}`}
            >
              {c}
            </button>
          ))}
        </div>
      ) : null}
      <textarea
        key={q.id}
        ref={box}
        id="sv-answer"
        rows={q.id === "hours" || q.id === "address" ? 2 : 4}
        maxLength={MAX_ANSWER_CHARS}
        value={value}
        onChange={(e) => onAnswer(q.id, e.target.value)}
        placeholder={q.example ? `For example:\n${q.example}` : undefined}
        className="mt-3 w-full rounded-2xl bg-white px-4 py-3 text-base ring-1 ring-koi-ink/10 focus:outline-none focus:ring-2 focus:ring-koi-deep"
      />
      {q.id === "offer" ? <PriceListPreview text={value} /> : null}
      <p className="mt-2 text-xs text-koi-ink/60">Don&apos;t like typing? Tap the microphone on your phone&apos;s keyboard and just talk.</p>
      <div className="mt-4 flex items-center justify-between gap-3">
        {at > 0 ? <button type="button" onClick={() => move(at - 1)} className="py-2 text-sm text-koi-ink/60">Previous</button> : <span />}
        <button
          type="button"
          onClick={() => move(at + 1)}
          className={`rounded-full px-5 py-2.5 text-sm font-medium ${answered(q) ? "bg-koi-ink text-white" : "bg-white ring-1 ring-koi-ink/15"}`}
        >
          {answered(q) ? (at + 1 === questions.length ? "Done" : "Next question") : "Skip this one"}
        </button>
      </div>
    </div>
  );
}

/** What we understood, so a misread price is caught here and not on the live site. */
function PriceListPreview({ text }: { text: string }) {
  const { items } = useMemo(() => parsePriceList(text), [text]);
  if (!items.length) return null;
  return (
    <div aria-live="polite" className="mt-2 rounded-2xl bg-koi-deep/5 px-4 py-3 text-sm">
      <p className="text-xs font-medium text-koi-deep">Here is what we understood:</p>
      <ul className="mt-1 divide-y divide-koi-ink/5">
        {items.map((it) => {
          const price = readPrice(it.price);
          return (
            <li key={it.name} className="flex justify-between gap-4 py-1.5">
              <span className="min-w-0 break-words">{it.name}</span>
              <span className={`shrink-0 ${price ? "font-medium" : "text-koi-ink/60"}`}>{price ? `${price.from ? "from " : ""}${formatKobo(price.kobo)}${price.from ? "" : ` ${price.note}`}` : "no price"}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
