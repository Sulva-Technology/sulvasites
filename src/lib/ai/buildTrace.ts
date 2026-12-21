// Timing and outcome record for one site build. Holds no customer data: only stage names, page keys
// (template preset keys), providers, models, durations, error codes and counts, so the summary is
// safe to log. Relative imports only (Node test runner).

export type TraceCall = {
  /** "plan", "profile" or "page:<key>". */
  label: string;
  provider: string;
  model: string;
  /** The OpenRouter upstream that served it (e.g. "Cerebras"), when known. */
  upstream?: string;
  ms: number;
  ok: boolean;
  /** GroqError code, "deadline" or "error". Never the message or response body. */
  error?: string;
  /** Providers tried before the one that answered (or all of them, when none did). */
  attempts?: Array<{ provider: string; model: string; ms: number; ok: boolean; error?: string; upstream?: string }>;
};

export type TracePage = {
  key: string;
  ms: number;
  repairRounds: number;
  aiFailed: boolean;
  /** True when this page lost at least one AI call to the shared build deadline. */
  hitDeadline: boolean;
  fallbackSections: string[];
};

export type TraceSummary = {
  totalMs: number;
  stages: Record<string, number>;
  /** "ai": buildSite finished; "offline": the whole site came from the owner's answers. */
  path: "ai" | "offline";
  deadlineHit: boolean;
  calls: TraceCall[];
  pages: TracePage[];
  gate: { fixes: number; removedSentences: number };
  extra: Record<string, number | string | boolean>;
};

export class BuildTrace {
  private now: () => number;
  private start: number;
  private open = new Map<string, number>();
  private frozen = false;
  readonly stages: Record<string, number> = {};
  readonly calls: TraceCall[] = [];
  readonly pages: TracePage[] = [];
  readonly deadlineLabels = new Set<string>();
  gate = { fixes: 0, removedSentences: 0 };
  path: "ai" | "offline" = "ai";
  readonly extra: Record<string, number | string | boolean> = {};

  constructor(now: () => number = Date.now) {
    this.now = now;
    this.start = now();
  }

  begin(stage: string) {
    this.open.set(stage, this.now());
  }

  end(stage: string) {
    const t = this.open.get(stage);
    if (t === undefined) return;
    this.open.delete(stage);
    this.stages[stage] = (this.stages[stage] ?? 0) + (this.now() - t);
  }

  call(c: TraceCall) {
    // Calls abandoned at the deadline still settle later; they are not part of the build any more.
    if (!this.frozen) this.calls.push(c);
  }

  deadline(label: string) {
    if (!this.frozen) this.deadlineLabels.add(label);
  }

  page(p: Omit<TracePage, "hitDeadline">) {
    this.pages.push({ ...p, hitDeadline: this.deadlineLabels.has(`page:${p.key}`) });
  }

  summary(): TraceSummary {
    this.frozen = true;
    return {
      totalMs: this.now() - this.start,
      stages: { ...this.stages },
      path: this.path,
      deadlineHit: this.deadlineLabels.size > 0,
      calls: [...this.calls],
      pages: [...this.pages],
      gate: { ...this.gate },
      extra: { ...this.extra },
    };
  }
}

/** One line of numbers for the server log; the full summary stays available to scripts. */
export function traceLogLine(s: TraceSummary): string {
  const providers: Record<string, number> = {};
  for (const c of s.calls) {
    if (!c.ok) continue;
    const k = `${c.provider}:${c.model}${c.upstream ? `@${c.upstream}` : ""}`;
    providers[k] = (providers[k] ?? 0) + 1;
  }
  const failed: Record<string, number> = {};
  for (const c of s.calls) if (!c.ok) failed[c.error ?? "error"] = (failed[c.error ?? "error"] ?? 0) + 1;
  return JSON.stringify({
    totalMs: s.totalMs,
    path: s.path,
    deadlineHit: s.deadlineHit,
    stages: s.stages,
    calls: s.calls.length,
    providers,
    failed,
    pages: s.pages.map((p) => ({
      key: p.key,
      ms: p.ms,
      repairs: p.repairRounds,
      aiFailed: p.aiFailed,
      deadline: p.hitDeadline,
      fallback: p.fallbackSections.length,
    })),
    gate: s.gate,
    ...s.extra,
  });
}
