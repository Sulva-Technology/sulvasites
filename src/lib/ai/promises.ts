// Promises about how a business operates ("we sterilise every tool", "returns accepted") that the
// writer may only make when the owner mentioned the subject. A customer can hold the owner to them. Pure.

type Topic = { label: string; claim: RegExp; support: RegExp };

const TOPICS: Topic[] = [
  { label: "returns or refunds", claim: /\brefund\w*|\breturns? (or|and|policy)\b|\b(accept|arrange|offer)\w* (a |an )?(return|exchange|replacement)\w*|\bexchange(d|s)? (it|them|items?|within)\b|money[- ]back|\breplacement\b/i, support: /refund|return|exchange|replace|money back/i },
  { label: "a guarantee or warranty", claim: /\bguarantee\w*|\bwarrant(y|ies)\b/i, support: /guarantee|warrant/i },
  { label: "hygiene", claim: /\bsteril\w*|\bsaniti[sz]\w*|\bhygien\w*|\bdisinfect\w*|\bclean tools\b/i, support: /steril|saniti|hygien|disinfect|clean/i },
  { label: "how fast you reply", claim: /\b(repl(y|ies)|respond\w*|answered)\b[^.?!]*\b(within|same[ -]day|quickly|promptly|immediately|instantly|minutes|hours)\b/i, support: /\brepl(y|ies)\b|\brespond|\bresponse/i },
  { label: "speed or punctuality", claim: /\b(fast|quick|express|prompt|same[ -]day|speedy|swift)\b[^.?!]*\b(deliver\w*|dispatch\w*|shipping|service)\b|\b(deliver\w*|dispatch\w*|ship)\b[^.?!]*\b(fast|quickly|promptly|same[ -]day|within minutes|swiftly)\b|\bon[ -]time\b|\b(agreed|scheduled) time\b|\bon schedule\b/i, support: /\bfast|\bquick|\bexpress|same[ -]day|\bprompt|on[ -]time|punctual|within (minutes|an? hour|hours)/i },
  { label: "delivery", claim: /\b(we|we'll|we will|we can) (\w+ )?(deliver|ship|dispatch)\w*|\bdeliver(y|ed|ies)? (to your|within|across|nationwide)|\bnationwide\b/i, support: /\bdeliver|\bship|\bdispatch|waybill|\bgig\b|nationwide|areas? served/i },
  { label: "payment options", claim: /\bcash\b|\b(pay|payment) (on|upon) delivery\b|\bpaystack\b|\bpayment link\b|\bbank transfer\b/i, support: /\bcash|\bpay|\btransfer/i },
  { label: "where supplies come from", claim: /\bwe source\b|\bsourced (daily|locally|directly|fresh)/i, support: /source/i },
  { label: "genuine or original goods", claim: /\b(genuine|authentic)\b|\boriginal (product|item|brand|accessor)\w*|\b100% original\b/i, support: /genuine|authentic|original/i },
  { label: "certified or trained staff", claim: /\b(certified|licensed|trained|qualified)\b/i, support: /certif|licen[sc]|trained|training|qualif/i },
  { label: "something free", claim: /\bfree (delivery|shipping|consultation|trial|quote|sample)\b/i, support: /\bfree\b/i },
];

/** The first promise in `sentence` whose subject the owner never raised. Questions promise nothing. */
export function unsupportedPromise(sentence: string, facts: string): { label: string; match: string } | null {
  if (sentence.trimEnd().endsWith("?")) return null;
  for (const t of TOPICS) {
    const m = sentence.match(t.claim);
    if (m && !t.support.test(facts)) return { label: t.label, match: m[0] };
  }
  return null;
}

/** Takes the hurry words out of a headline so "Fast Lagos delivery" keeps its subject. */
export function withoutSpeedWords(text: string): string {
  return text.replace(/\b(fast|quick|express|prompt|same[ -]day|speedy|swift)(ly)?\b\s*/gi, "").replace(/\s{2,}/g, " ").trim();
}
