import test from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_SETTINGS, daySlots, depositKobo, parseBookingBody, stayRange, lagosInstant, isDate, newBookingReference, isBookingReference } from "../src/lib/booking/core.ts";

// Monday 2030-01-07.
const now = lagosInstant("2030-01-07", "08:00");

test("slots fit opening hours and respect notice", () => {
  const s = { ...DEFAULT_SETTINGS, slot_minutes: 60, notice_hours: 3 };
  assert.deepEqual(daySlots(s, 120, "2030-01-07", now), ["11:00", "12:00", "13:00", "14:00", "15:00"]);
  assert.equal(daySlots(s, 60, "2030-01-08", now)[0], "09:00");
});

test("closed days, the past and beyond the window have no slots", () => {
  assert.deepEqual(daySlots(DEFAULT_SETTINGS, 60, "2030-01-13", now), []); // Sunday
  assert.deepEqual(daySlots(DEFAULT_SETTINGS, 60, "2030-01-05", now), []);
  assert.deepEqual(daySlots(DEFAULT_SETTINGS, 60, "2030-06-01", now), []);
  assert.equal(isDate("2030-02-30"), false);
});

test("stays count nights and reject backwards or very long ones", () => {
  assert.equal(stayRange(DEFAULT_SETTINGS, "2030-01-10", "2030-01-13", now).nights, 3);
  assert.equal(stayRange(DEFAULT_SETTINGS, "2030-01-10", "2030-01-10", now), null);
  assert.equal(stayRange(DEFAULT_SETTINGS, "2030-01-10", "2030-03-10", now), null);
  // Checkout day can be the next guest's check-in day.
  const a = stayRange(DEFAULT_SETTINGS, "2030-01-10", "2030-01-12", now);
  const b = stayRange(DEFAULT_SETTINGS, "2030-01-12", "2030-01-13", now);
  assert.ok(a.endsAt <= b.startsAt);
});

test("deposit is a share of the total with a card minimum", () => {
  assert.equal(depositKobo(5_000_000, 30), 1_500_000);
  assert.equal(depositKobo(20_000, 10), 10_000);
  assert.equal(depositKobo(5_000, 50), 0);
  assert.equal(depositKobo(5_000_000, 0), 0);
});

test("request validation", () => {
  const ok = { resourceId: "00000000-0000-4000-8000-000000000001", date: "2030-01-08", time: "09:00", name: "Ada", phone: "0803 000 0000" };
  assert.equal(parseBookingBody(ok).ok, true);
  assert.equal(parseBookingBody({ ...ok, phone: "abc" }).ok, false);
  assert.equal(parseBookingBody({ ...ok, time: undefined }).ok, false);
  assert.equal(parseBookingBody({ ...ok, units: 0 }).ok, false);
  assert.equal(parseBookingBody({ ...ok, website: "spam" }).value.honeypot, true);
  assert.ok(isBookingReference(newBookingReference(now, () => 3)));
});
