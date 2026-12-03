export async function processEventAttempt(
  attempts: number,
  hasInboundClaim: () => Promise<boolean>,
  process: () => Promise<void>,
): Promise<"done" | "review" | "pending"> {
  try {
    if (attempts > 1 && await hasInboundClaim()) return "review";
    await process();
    return "done";
  } catch {
    if (attempts >= 5) return "review";
    return await hasInboundClaim().catch(() => false) ? "review" : "pending";
  }
}
