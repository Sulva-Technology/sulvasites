// Delivery and collection settings for "Ask AI": what the shop charges to deliver, where, and whether
// customers can collect. Payment settings are deliberately out of reach: the owner changes those on their
// own screen. Pure; relative imports only (Node test runner).
import { MAX_DELIVERY_ZONES, parseDeliveryZones, type DeliveryZone } from "../shop/deliveryZones.ts";
import { formatNaira } from "../shop/money.ts";
import { ownerNumbers, priceToKobo } from "./shopAssistant.ts";

export type ShopSettings = { enabled: boolean; deliveryFeeKobo: number; zones: DeliveryZone[]; pickup: boolean; pickupNote: string };

export const SHOP_SETTINGS_DEFAULTS: ShopSettings = { enabled: false, deliveryFeeKobo: 0, zones: [], pickup: false, pickupNote: "" };
const NOTE_MAX = 300;

/** A shop_settings row (or none yet) as the assistant works with it; null when its areas cannot be read. */
export function settingsFromRow(row: Record<string, unknown> | null | undefined): ShopSettings | null {
  if (!row) return { ...SHOP_SETTINGS_DEFAULTS };
  const zones = parseDeliveryZones(row.delivery_zones ?? []);
  if (!zones) return null;
  return {
    enabled: row.enabled === true,
    deliveryFeeKobo: Number(row.delivery_fee_kobo) || 0,
    zones,
    pickup: row.pickup_enabled === true,
    pickupNote: typeof row.pickup_note === "string" ? row.pickup_note : "",
  };
}

export function settingsToRow(s: Partial<ShopSettings>): Record<string, unknown> {
  return {
    ...(s.enabled !== undefined ? { enabled: s.enabled } : {}),
    ...(s.deliveryFeeKobo !== undefined ? { delivery_fee_kobo: s.deliveryFeeKobo } : {}),
    ...(s.zones !== undefined ? { delivery_zones: s.zones } : {}),
    ...(s.pickup !== undefined ? { pickup_enabled: s.pickup } : {}),
    ...(s.pickupNote !== undefined ? { pickup_note: s.pickupNote } : {}),
  };
}

const zoneText = (zones: DeliveryZone[]) => zones.map((z) => `${z.name} ${formatNaira(z.feeKobo)}`).join(", ");

export function renderSettings(s: ShopSettings | null | undefined): string {
  if (!s) return "DELIVERY: not available right now.";
  return [
    `DELIVERY: the shop is ${s.enabled ? "open" : "switched off"}.`,
    s.zones.length ? `Delivery is charged by area: ${zoneText(s.zones)}.` : `One delivery fee everywhere: ${formatNaira(s.deliveryFeeKobo)}.`,
    `Collection (pickup) is ${s.pickup ? "on" : "off"}.${s.pickupNote ? ` Pickup note: ${JSON.stringify(s.pickupNote)}.` : ""}`,
  ].join(" ");
}

export type SettingsChange = { before: Partial<ShopSettings>; after: Partial<ShopSettings> };

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const lower = (s: string) => s.trim().toLowerCase();

/** The change the owner asked for, or a sentence saying what is missing. Every fee must be one they stated. */
export function shapeSettings(raw: Record<string, unknown>, now: ShopSettings, ownerText: string): SettingsChange | string | null {
  const said = ownerNumbers(ownerText);
  const free = /\bfree\b|\bno (delivery )?(fee|charge)\b|\b0\b/i.test(ownerText);
  const fee = (v: unknown): number | null => {
    if (v === 0 || v === "0") return free ? 0 : null;
    const kobo = priceToKobo(v);
    return kobo !== null && said.has(kobo / 100) ? kobo : null;
  };
  const next: ShopSettings = { ...now, zones: now.zones.map((z) => ({ ...z })) };

  if (raw.deliveryFee !== undefined && raw.deliveryFee !== null) {
    const kobo = fee(raw.deliveryFee);
    if (kobo === null) return "How much should delivery cost?";
    if (now.zones.length && raw.sameEverywhere !== true) {
      return `You charge by area at the moment (${zoneText(now.zones)}). Which area should change, or should I use one fee everywhere?`;
    }
    next.deliveryFeeKobo = kobo;
    next.zones = [];
  }
  for (const name of Array.isArray(raw.removeAreas) ? raw.removeAreas : []) {
    const at = next.zones.findIndex((z) => typeof name === "string" && lower(z.name) === lower(name));
    if (at < 0) return `I couldn't find “${String(name).slice(0, 40)}” in your delivery areas. Which one do you mean?`;
    next.zones.splice(at, 1);
  }
  for (const a of (Array.isArray(raw.areas) ? raw.areas : []).filter(record)) {
    const name = typeof a.name === "string" ? a.name.replace(/\s+/g, " ").trim() : "";
    const kobo = fee(a.fee);
    if (!name) continue;
    if (kobo === null) return `How much should delivery to ${name.slice(0, 40)} cost?`;
    const hit = next.zones.find((z) => lower(z.name) === lower(name));
    if (hit) hit.feeKobo = kobo;
    else next.zones.push({ name, feeKobo: kobo });
  }
  if (!parseDeliveryZones(next.zones)) {
    return next.zones.length > MAX_DELIVERY_ZONES ? `You can have up to ${MAX_DELIVERY_ZONES} delivery areas.` : "Delivery fees go up to ₦1,000,000. What should it be?";
  }
  if (next.deliveryFeeKobo > 100_000_000) return "Delivery fees go up to ₦1,000,000. What should it be?";
  if (typeof raw.pickup === "boolean") next.pickup = raw.pickup;
  if (typeof raw.pickupNote === "string") next.pickupNote = raw.pickupNote.replace(/\s+/g, " ").trim().slice(0, NOTE_MAX);
  if (typeof raw.shopOpen === "boolean") next.enabled = raw.shopOpen;

  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const k of Object.keys(next) as Array<keyof ShopSettings>) {
    if (JSON.stringify(now[k]) === JSON.stringify(next[k])) continue;
    before[k] = now[k];
    after[k] = next[k];
  }
  return Object.keys(after).length ? ({ before, after } as SettingsChange) : null;
}

/** Each setting before and after, in the owner's words. */
export function settingsChanges(c: SettingsChange): Array<{ path: string; before: string; after: string }> {
  const out: Array<{ path: string; before: string; after: string }> = [];
  const { before: b, after: a } = c;
  const onOff = (v: boolean | undefined) => (v ? "on" : "off");
  const areas = (z: DeliveryZone[] | undefined) => (z?.length ? zoneText(z) : "none, one fee everywhere");
  if (a.enabled !== undefined) out.push({ path: "Your shop", before: b.enabled ? "open" : "closed", after: a.enabled ? "open" : "closed" });
  if (a.deliveryFeeKobo !== undefined) out.push({ path: "Delivery fee", before: formatNaira(b.deliveryFeeKobo ?? 0), after: formatNaira(a.deliveryFeeKobo) });
  if (a.zones !== undefined) out.push({ path: "Delivery areas", before: areas(b.zones), after: areas(a.zones) });
  if (a.pickup !== undefined) out.push({ path: "Customers can collect", before: onOff(b.pickup), after: onOff(a.pickup) });
  if (a.pickupNote !== undefined) out.push({ path: "Pickup note", before: b.pickupNote || "(none)", after: a.pickupNote || "(none)" });
  return out;
}

/** Written from the change itself, never by the model. */
export function describeSettings(c: SettingsChange): string {
  return settingsChanges(c).map((x) => `${x.path}: ${x.after}`).join(". ").slice(0, 200);
}
