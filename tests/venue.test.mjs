import assert from "node:assert/strict";
import test from "node:test";
import { courtLabel, googleMapsUrl, parseVenue, venueForSession, venueMapUrl, venueMoved } from "../lib/venue.js";

const usual = { key: "default", name: "Sân A", address: "1 Đường A", map_url: null };
const own = { key: "2026-12-19", name: "Sân B", address: "2 Đường B", map_url: "https://maps.app.goo.gl/abc" };

test("only Google Maps links are accepted, also inside shared text", () => {
  assert.equal(googleMapsUrl("Sân A\n1 Đường A\nhttps://maps.app.goo.gl/abc?g_st=ic"), "https://maps.app.goo.gl/abc?g_st=ic");
  assert.equal(googleMapsUrl("http://goo.gl/maps/xyz"), "https://goo.gl/maps/xyz");
  assert.ok(googleMapsUrl("https://www.google.com/maps/place/X/@21.0,105.8,17z"));
  assert.ok(googleMapsUrl("https://maps.google.com/?q=21,105"));
  for (const bad of ["", "javascript:alert(1)", "https://evil.com/maps", "https://google.com.evil.com/maps", "https://maps.app.goo.gl.evil.com/a", "https://google.com@evil.com/maps", "https://www.google.com/url?q=https://evil.com"]) {
    assert.equal(googleMapsUrl(bad), null, bad);
  }
});

test("name and address are required, the link is optional", () => {
  assert.ok(parseVenue({ name: " ", address: "x" }).error);
  assert.ok(parseVenue({ name: "x", address: "" }).error);
  assert.ok(parseVenue({ name: "x", address: "y", mapUrl: "https://evil.com" }).error);
  assert.ok(parseVenue({ name: "x".repeat(81), address: "y" }).error);
  assert.deepEqual(parseVenue({ name: "  Sân   A ", address: "1 Đường A" }), { error: null, venue: { name: "Sân A", address: "1 Đường A", map_url: null, court: null } });
});

test("the court number is optional and said the usual way", () => {
  assert.equal(parseVenue({ name: "x", address: "y", court: " Sân  3 " }).venue?.court, "3");
  assert.ok(parseVenue({ name: "x", address: "y", court: "1".repeat(21) }).error);
  assert.equal(courtLabel("3"), "Sân 3");
  assert.equal(courtLabel("3, 4"), "Sân 3, 4");
  assert.equal(courtLabel(null), "");
  assert.ok(venueMoved({ name: "A", address: "B", court: "3" }, { name: "A", address: "B", court: "5" }));
  assert.ok(!venueMoved({ name: "A", address: "B", court: null }, { name: "A", address: "B" }));
});

test("a session's own court replaces the usual one for that date only", () => {
  assert.equal(venueForSession([], "2026-12-19"), null);
  assert.deepEqual(venueForSession([usual, own], "2026-12-19"), { ...own, changed: true });
  assert.deepEqual(venueForSession([usual, own], "2026-12-26"), { ...usual, changed: false });
  assert.equal(venueForSession([own], "2026-12-19")?.changed, false);
});

test("directions use the link, or search for the name and address", () => {
  assert.equal(venueMapUrl(own), "https://maps.app.goo.gl/abc");
  assert.equal(venueMapUrl(usual), `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent("Sân A, 1 Đường A")}`);
});

test("the group is told only when a session that had a court moves to another one", () => {
  const a = { name: "Sân A", address: "1 Đường X" };
  assert.equal(venueMoved(a, { name: "Sân B", address: "2 Đường Y" }), true);
  assert.equal(venueMoved(a, { ...a, address: "3 Đường Z" }), true);
  assert.equal(venueMoved(a, { ...a }), false);
  assert.equal(venueMoved(null, a), false);
  assert.equal(venueMoved(a, null), false);
});
