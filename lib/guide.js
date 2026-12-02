// What's on: the free guide files, matching their channels to ours, and the guide itself.
// A port of Faraway's core/Guide.kt and the guide part of data/Store.kt.

const Names = require("./names.js");

const EPGSHARE = "https://epgshare01.online/epgshare01/epg_ripper_";

/** Checked 29 Nov 2026 (Faraway's SPEC.md, "What's on"); fetched whatever country is open. */
const FIXED = [
  // VN1 writes Vietnam clock times with its server's zone, -0600; they're really +0700. Read as labelled if fixed.
  { id: "epgshare01:VN1", url: EPGSHARE + "VN1.xml.gz", countries: ["VN"], fix: { whenLabelled: "-0600", use: "+0700" } },
  { id: "open-epg:vietnam", url: "https://www.open-epg.com/files/vietnam.xml.gz", countries: ["VN"] },
  { id: "epgshare01:SG1", url: EPGSHARE + "SG1.xml.gz", countries: ["SG"] },
  { id: "epgshare01:ALJAZEERA1", url: EPGSHARE + "ALJAZEERA1.xml.gz", countries: ["QA"] },
];

/** epgshare01's country files (checked 29 Nov 2026), by iptv-org country code. */
const EPGSHARE_FILES = {
  AE: "AE1", AL: "AL1", AR: "AR1", AT: "AT1", AU: "AU1", BA: "BA1", BB: "BB1", BE: "BE2", BG: "BG1", BR: "BR1", CA: "CA2",
  CH: "CH1", CL: "CL1", CO: "CO1", CR: "CR1", CY: "CY1", CZ: "CZ1", DE: "DE1", DK: "DK1", DO: "DO1", EC: "EC1", ES: "ES1",
  FI: "FI1", FR: "FR1", GR: "GR1", HK: "HK1", HR: "HR1", HU: "HU1", ID: "ID1", IE: "IE1", IL: "IL1", IN: "IN1", IT: "IT1",
  JM: "JM1", JP: "JP1", KE: "KE1", KR: "KR1", KZ: "KZ1", LT: "LT1", LU: "LU1", LV: "LV1", MN: "MN1", MT: "MT1", MX: "MX1",
  MY: "MY1", NG: "NG1", NL: "NL1", NO: "NO1", NZ: "NZ1", PA: "PA1", PE: "PE1", PH: "PH2", PL: "PL1", PT: "PT1", RO: "RO1",
  RS: "RS1", SA: "SA2", SE: "SE1", SK: "SK1", SV: "SV1", TH: "TH1", TR: "TR1", UA: "UA1", UK: "UK1", US: "US2", UY: "UY1",
  ZA: "ZA1",
};

/**
 * The guide files for a set of countries: the fixed ones, each country's epgshare01 file, then the i.mjh.nz files
 * (Pluto, Samsung, Plex…) that carry channels of those countries, the ones with the most of them first.
 */
function sourcesFor(countries, wantedKeys, known) {
  const out = FIXED.slice();
  for (const cc of countries) {
    const f = EPGSHARE_FILES[cc];
    if (f && !out.some((s) => s.id === "epgshare01:" + f)) out.push({ id: "epgshare01:" + f, url: EPGSHARE + f + ".xml.gz", countries: [cc] });
  }
  const mjh = [];
  for (const src of Object.keys(known)) {
    // i.mjh.nz's Foxtel and Singtel files hold old programmes behind fresh dates (Faraway's SPEC, "What's on").
    if (!src.startsWith("mjh:") || /^mjh:(Foxtel|Singtel)\b/i.test(src)) continue;
    let n = 0;
    const m = known[src];
    for (const g in m) if (wantedKeys.has(m[g])) n++;
    if (n) mjh.push([src, n]);
  }
  mjh.sort((a, b) => b[1] - a[1]);
  for (const [src] of mjh) out.push({ id: src, url: "https://i.mjh.nz/" + src.substring(4) + ".xml.gz", countries: [] });
  return out;
}

/** How long a downloaded file is good for: open-epg allows 20 downloads a day; i.mjh.nz updates hourly. */
function maxAgeMs(source) {
  const H = 3600000;
  if (source.id.startsWith("open-epg")) return 20 * H;
  if (source.id.startsWith("mjh")) return 6 * H;
  return 8 * H;
}

/**
 * Which of our channels each guide channel is: Faraway's table built on the Mac first (known: guide id → key), then
 * the id itself, then by name within the source's countries, then a looser name. Returns guide id → [keys].
 */
function match(source, guideChannels, channels, byKey, known) {
  known = known || {};
  const out = {};
  const local = new Map(), localLoose = new Map(), everywhere = new Map();
  const add = (m, k, c) => { let l = m.get(k); if (!l) m.set(k, (l = [])); l.push(c); };
  for (const c of channels) {
    const keys = keysOf(c);
    const cs = c.countries || [c.country];
    const home = !source.countries.length || cs.some((x) => source.countries.includes(x));
    for (const k of keys) {
      if (home) add(local, k, c);
      add(everywhere, k, c);
    }
    if (home) {
      const loose = Array.from(new Set(keys.map((k) => k.replace(/tv/g, "")).filter((k) => k.length >= 3)));
      for (const k of loose) add(localLoose, k, c);
    }
  }
  for (const g of guideChannels) {
    const kk = known[g.id];
    if (kk && byKey.has(kk)) { out[g.id] = [kk]; continue; }
    if (byKey.has(g.id)) { out[g.id] = [g.id]; continue; }
    const dot = g.id.lastIndexOf(".");
    const country = dot >= 0 && g.id.length - dot - 1 === 2 ? g.id.substring(dot + 1) : null;
    const base = country ? g.id.substring(0, dot) : g.id;
    const names = [base].concat(g.names);
    const gKeys = Array.from(new Set(names.map((n) => Names.matchKey(n, country)).filter((k) => k.length >= 2)));
    let pick = null;
    for (const k of gKeys) { const l = local.get(k); if (l && (pick = unique(l))) break; }
    if (!pick) for (const k of gKeys) { const l = everywhere.get(k); if (l && (pick = unique(l))) break; }
    if (!pick) {
      const loose = Array.from(new Set(names.map((n) => Names.looseKey(n, country)).filter((k) => k.length >= 3)));
      for (const k of loose) { const l = localLoose.get(k); if (l && (pick = unique(l))) break; }
    }
    if (pick) out[g.id] = pick;
  }
  return out;
}

/**
 * The keys a name stands for: one channel; or, when a name covers a channel and its feeds, the main listing; or all the
 * feeds of one channel. Different channels with one name: none (unsure).
 */
function unique(list) {
  const seen = new Map();
  for (const c of list) seen.set(c.key, c);
  const d = Array.from(seen.values());
  if (d.length === 1) return [d[0].key];
  const mains = d.filter((c) => c.key.indexOf("@") < 0);
  if (mains.length === 1) return [mains[0].key];
  return new Set(d.map((c) => c.id)).size === 1 ? d.map((c) => c.key) : null;
}

function keysOf(c) {
  const i = c.name.indexOf(" · ");
  const base = i >= 0 ? c.name.substring(0, i) : c.name;
  const feed = i >= 0 ? c.name.substring(i + 3) : "";
  const names = [c.name, base].concat(c.alt || [], [c.id.split(".")[0]]);
  if (feed) names.push(base + " " + feed);
  return Array.from(new Set(names.map((n) => Names.matchKey(n, c.country)).filter((k) => k.length >= 2)));
}

/** What's on, by channel key, kept sorted; built from what each guide file gave. */
class Guide {
  constructor() { this.by = new Map(); }

  /** Rebuilds from [[key, programme], …] lists, the earlier lists winning when two start within a minute. */
  static from(lists) {
    const g = new Guide();
    for (const list of lists) for (const [k, p] of list) {
      let l = g.by.get(k);
      if (!l) g.by.set(k, (l = []));
      if (l.some((x) => Math.abs(x.start - p.start) < 60000)) continue;
      l.push(p);
    }
    for (const [k, l] of g.by) {
      l.sort((a, b) => a.start - b.start);
      // Sources sometimes overlap by a minute or two; each programme ends when the next begins.
      for (let i = 0; i + 1 < l.length; i++) if (l[i].stop > l[i + 1].start && l[i + 1].start > l[i].start) l[i] = Object.assign({}, l[i], { stop: l[i + 1].start });
    }
    return g;
  }

  has(key) { const l = this.by.get(key); return !!(l && l.length); }
  now(key, t) { const l = this.by.get(key); if (!l) return null; for (let i = l.length - 1; i >= 0; i--) if (l[i].start <= t && l[i].stop > t) return l[i]; return null; }
  next(key, t) { const l = this.by.get(key); if (!l) return null; for (const p of l) if (p.start >= t) return p; return null; }
  between(key, from, to) { return (this.by.get(key) || []).filter((p) => p.stop > from && p.start < to); }
  /** The guide ran out for this channel (its last programme ended), as opposed to never having one. */
  ranOut(key, t) { const l = this.by.get(key); return !!(l && l.length && l[l.length - 1].stop <= t); }
  get size() { return this.by.size; }

  search(query, t, limit) {
    limit = limit || 30;
    const out = [];
    for (const [k, l] of this.by) {
      for (const p of l) if (p.stop > t && Names.matches(query, p.title)) out.push([k, p]);
      if (out.length >= limit * 4) break;
    }
    out.sort((a, b) => a[1].start - b[1].start);
    return out.slice(0, limit);
  }
}

module.exports = { FIXED, EPGSHARE_FILES, sourcesFor, maxAgeMs, match, keysOf, Guide };
