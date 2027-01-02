import { REFUND_TIME } from "../shop/orderEmail.ts";
import { formatNaira, formatWhen, type BookingKind } from "./core.ts";

/** received: waiting for the business. confirmed: it's on. conflict: paid, but the slot had gone. cancelled: by the business. refunded: the deposit has left. */
export type CustomerEmailStage = "received" | "confirmed" | "conflict" | "cancelled" | "refunded";

export type CustomerEmailInput = {
  stage: CustomerEmailStage;
  siteName: string;
  resourceName: string;
  kind: BookingKind;
  startsAt: string;
  endsAt: string;
  reference: string;
  totalKobo: number;
  depositKobo: number;
  paid: boolean;
  checkInTime: string;
  checkOutTime: string;
  policy: string;
  phone: string | null;
  address: string | null;
};

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const oneLine = (s: string) => s.replace(/[\r\n\t]+/g, " ").trim();

/**
 * Nothing the person booking typed goes in here: the form accepts any email address, so their
 * name and note would let a stranger send their own words to someone else under the business's name.
 */
export function buildCustomerEmail(i: CustomerEmailInput): { subject: string; text: string; html: string } {
  const site = oneLine(i.siteName);
  const [title, intro] = {
    received: ["We got your booking request", `${site} has your request and will confirm it.`],
    confirmed: ["Your booking is confirmed", `${site} has confirmed your booking.`],
    conflict: ["Your payment arrived, but that time was taken", `We're sorry. ${site} will contact you to arrange another time or refund your deposit.`],
    cancelled: [
      "Your booking was cancelled",
      `${site} has cancelled your booking.${i.paid && i.depositKobo > 0 ? ` Please contact ${site} about your deposit.` : ""}`,
    ],
    refunded: ["Your deposit has been refunded", `${site} has refunded your deposit. ${REFUND_TIME}`],
  }[i.stage];
  const on = i.stage === "received" || i.stage === "confirmed";

  const rows: Array<[string, string]> = [
    [i.kind === "room" ? "Room" : "Booking", i.resourceName],
    ["When", formatWhen(i.kind, i.startsAt, i.endsAt)],
  ];
  if (i.kind === "room" && on) rows.push(["Times", `Check in from ${i.checkInTime}, check out by ${i.checkOutTime}`]);
  rows.push(["Total", formatNaira(i.totalKobo)]);
  if (i.paid && i.depositKobo > 0) {
    rows.push([i.stage === "refunded" ? "Deposit refunded" : "Deposit paid", formatNaira(i.depositKobo)]);
    if (on) rows.push(["Balance", formatNaira(Math.max(0, i.totalKobo - i.depositKobo))]);
  }
  rows.push(["Reference", i.reference]);
  if (i.address) rows.push(["Address", i.address]);
  if (i.phone) rows.push(["Phone", i.phone]);
  if (i.policy.trim() && i.stage !== "conflict" && i.stage !== "refunded") rows.push(["Booking policy", i.policy.trim()]);

  const footer = "If you didn't make this booking, you can ignore this email.";
  const text = `${intro}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${footer}\n`;
  const html =
    `<p>${esc(intro)}</p><table cellpadding="6" style="border-collapse:collapse">` +
    rows.map(([k, v]) => `<tr><td style="color:#666;vertical-align:top">${esc(k)}</td><td style="white-space:pre-wrap">${esc(v)}</td></tr>`).join("") +
    `</table><p style="color:#666;font-size:13px">${esc(footer)}</p>`;
  return { subject: oneLine(`${title} - ${site}`).slice(0, 200), text, html };
}
