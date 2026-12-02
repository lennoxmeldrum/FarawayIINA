// Runs the plugin's lib/ on real copies of iptv-org's lists and guide files, the way the plugin does in IINA.
// FARAWAY_DATA=<folder with channels.json … and epg_ripper_VN1.xml.gz …> node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const Catalog = require("../lib/catalog.js");
const Xmltv = require("../lib/xmltv.js");
const G = require("../lib/guide.js");
const known = require("../data/guidemap.js");

const DATA = process.env.FARAWAY_DATA;
const skip = !DATA || !existsSync(path.join(DATA, "channels.json")) ? "set FARAWAY_DATA to a folder of real lists" : false;
const json = (n) => JSON.parse(readFileSync(path.join(DATA, n + ".json"), "utf8"));
const xml = (n) => gunzipSync(readFileSync(path.join(DATA, n))).toString("utf8");

let cat;
function catalog() {
  if (cat) return cat;
  const t0 = Date.now();
  const lists = {};
  for (const n of ["channels", "feeds", "streams", "logos", "blocklist", "categories", "languages"]) lists[n] = json(n);
  const t1 = Date.now();
  cat = Catalog.build(lists);
  console.log(`parse ${t1 - t0} ms, build ${Date.now() - t1} ms, ${cat.channels.length} channels, JSON ${(JSON.stringify(cat).length / 1e6).toFixed(1)} MB`);
  return cat;
}

test("catalogue: about Faraway's size, Vietnam with VTV in order, feeds as their own listings", { skip }, () => {
  const c = catalog();
  assert.ok(c.channels.length > 9000, "channels " + c.channels.length);
  const by = Catalog.byCountry(c.channels);
  const vn = by.get("VN");
  assert.ok(vn.length > 80, "Vietnam " + vn.length);
  const names = vn.map((x) => x.name);
  assert.ok(names.indexOf("VTV2") < names.indexOf("VTV10") || names.indexOf("VTV10") < 0);
  assert.ok(c.channels.some((x) => x.key.startsWith("France24.fr@")), "France 24 feeds");
  assert.ok(by.has("UK"), "iptv-org writes the UK as UK");
  for (const ch of c.channels) assert.ok(ch.streams.length > 0);
});

test("XMLTV: VN1's -0600 read as +0700; VTV1 has something on now", { skip }, () => {
  const c = catalog();
  const byKey = new Map(c.channels.map((x) => [x.key, x]));
  const src = G.FIXED[0];
  const text = xml("epg_ripper_VN1.xml.gz");
  const t0 = Date.now();
  const chans = Xmltv.channels(text);
  const map = G.match(src, chans, c.channels, byKey, known[src.id]);
  const out = [];
  const now = Date.now();
  Xmltv.programmes(text, { keep: (id) => id in map, fix: src.fix, from: now - 3 * 3600e3, until: now + 30 * 3600e3 }, (ch, p) => map[ch].forEach((k) => out.push([k, p])));
  console.log(`VN1: ${chans.length} guide channels, ${Object.keys(map).length} matched, ${out.length} programmes in ${Date.now() - t0} ms`);
  const guide = G.Guide.from([out]);
  const vn = Catalog.byCountry(c.channels).get("VN");
  const withNow = vn.filter((x) => guide.now(x.key, now));
  console.log(`Vietnam: ${withNow.length} of ${vn.length} with something on now`);
  assert.ok(withNow.length > 40);
  // The fix: 19:00 Vietnam time is 12:00 UTC.
  assert.equal(Xmltv.time("20261128190000 -0600", src.fix), Date.UTC(2026, 10, 28, 12));
  assert.equal(Xmltv.time("20261128190000 +0700"), Date.UTC(2026, 10, 28, 12));
});

test("XMLTV: a big country file in slices, the UK's", { skip }, async () => {
  const c = catalog();
  const byKey = new Map(c.channels.map((x) => [x.key, x]));
  const text = xml("epg_ripper_UK1.xml.gz");
  const src = { id: "epgshare01:UK1", countries: ["UK"] };
  const t0 = Date.now();
  const map = G.match(src, Xmltv.channels(text), c.channels, byKey, known[src.id]);
  const t1 = Date.now();
  let n = 0, slices = 0;
  const now = Date.now();
  await new Promise((done) => Xmltv.programmes(text, { keep: (id) => id in map, from: now - 3 * 3600e3, until: now + 30 * 3600e3, budgetMs: 25, later: (f) => { slices++; setTimeout(f, 0); } }, () => n++, done));
  console.log(`UK1: ${(text.length / 1e6).toFixed(0)} MB, match ${t1 - t0} ms, ${Object.keys(map).length} matched, ${n} programmes in ${Date.now() - t1} ms over ${slices + 1} slices`);
  assert.ok(n > 1000);
});

test("i.mjh.nz: Perth's file through the Mac-built table", { skip }, () => {
  const c = catalog();
  const byKey = new Map(c.channels.map((x) => [x.key, x]));
  const text = xml("mjh_perth.xml.gz");
  const table = known["mjh:au/Perth/epg"];
  const keys = Object.keys(table).filter((g) => byKey.has(table[g]));
  let n = 0;
  Xmltv.programmes(text, { keep: (id) => keys.includes(id) }, () => n++);
  assert.ok(keys.length > 3 && n > 50, `${keys.length} channels, ${n} programmes`);
});
