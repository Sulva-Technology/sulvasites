// Phone numbers as WhatsApp sees them: E.164 digits without the "+". Pure.

/** Normalises a typed or WhatsApp-supplied number. Nigerian local numbers (0803...) get 234. Null when invalid. */
export function normalisePhone(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || /[^0-9+\s().-]/.test(trimmed)) return null;
  let digits = trimmed.replace(/[^0-9]/g, "");
  if (trimmed.startsWith("00")) digits = digits.slice(2);
  else if (!trimmed.startsWith("+") && digits.length === 11 && digits.startsWith("0")) digits = `234${digits.slice(1)}`;
  if (digits.length < 8 || digits.length > 15 || digits.startsWith("0")) return null;
  return digits;
}

/** "+234 803 *** 4567" for Nigerian numbers, "+447 *** 0123" otherwise. */
export function maskPhone(e164: string): string {
  if (e164.startsWith("234") && e164.length === 13) return `+234 ${e164.slice(3, 6)} *** ${e164.slice(-4)}`;
  return `+${e164.slice(0, 3)} *** ${e164.slice(-4)}`;
}
