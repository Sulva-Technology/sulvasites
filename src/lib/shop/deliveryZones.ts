export type DeliveryZone = { name: string; feeKobo: number };

export const MAX_DELIVERY_ZONES = 25;
export const MAX_ZONE_NAME = 80;
const MAX_FEE_KOBO = 100_000_000;

export function parseDeliveryZones(value: unknown): DeliveryZone[] | null {
  if (!Array.isArray(value) || value.length > MAX_DELIVERY_ZONES) return null;
  const zones: DeliveryZone[] = [];
  const names = new Set<string>();
  for (const zone of value) {
    if (!zone || typeof zone.name !== "string") return null;
    const name = zone.name.trim();
    const key = name.toLowerCase();
    const feeKobo = zone.feeKobo;
    if (!name || name.length > MAX_ZONE_NAME || /[\u0000-\u001f\u007f]/.test(name)
      || names.has(key) || !Number.isSafeInteger(feeKobo) || feeKobo < 0 || feeKobo > MAX_FEE_KOBO) return null;
    names.add(key);
    zones.push({ name, feeKobo });
  }
  return zones;
}

export function configuredDeliveryZones(value: unknown): DeliveryZone[] {
  const zones = parseDeliveryZones(value);
  if (!zones) throw new Error("Invalid shop delivery zones");
  return zones;
}

export function quoteDelivery(
  zones: DeliveryZone[], flatFeeKobo: number, method: "delivery" | "pickup",
  area: string | null | undefined, address: string | null,
): { feeKobo: number; address: string | null } | null {
  if (method === "pickup") return { feeKobo: 0, address: null };
  if (zones.length === 0) return { feeKobo: flatFeeKobo, address };
  const zone = zones.find((option) => option.name === area);
  return zone && address ? { feeKobo: zone.feeKobo, address: `${address}\nDelivery area: ${zone.name}` } : null;
}

export const DELIVERY_AREA_REQUIRED = "Choose a delivery area served by this shop and enter your address.";
