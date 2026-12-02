// Faraway for IINA: the global entry. It runs once, when IINA starts, and keeps everything Faraway knows: the world,
// the channel catalogue (iptv-org), the guide (epgshare01, open-epg, i.mjh.nz), radio (Radio Browser), favourites and
// recents. It shows the Faraway window and plays channels in a player window of its own, talking to that player's
// main entry (main.js) by messages.

const { console, menu, standaloneWindow: win, http, file, utils, preferences } = iina;
const G = iina.global;

const Names = require("./lib/names.js");
const Catalog = require("./lib/catalog.js");
const Xmltv = require("./lib/xmltv.js");
const GuideLib = require("./lib/guide.js");
const Radio = require("./lib/radio.js");
const fflate = require("./lib/vendor/fflate.js");
const PLACES = require("./data/places.js");
const REGIONS = require("./data/regions.js").regions;
const KNOWN = require("./data/guidemap.js");

const H = 3600000;
const DAY = 24 * H;
const IPTV = "https://iptv-org.github.io/api";
const UA = "Faraway-for-IINA/1.0 (open source; github.com/lennoxmeldrum)";
const LISTS = ["channels", "feeds", "streams", "logos", "blocklist", "categories", "languages"];

// ---- The world ------------------------------------------------------------------------------------------------------

const placeBy = new Map(PLACES.map((p) => [p.code, p]));
const regionOf = new Map();
for (const r of REGIONS) for (const c of r.countries) regionOf.set(c, r.id);

function placeInfo(code) {
  const p = placeBy.get(code);
  return p ? { code, name: p.name, flag: p.flag, capital: p.capital || null, tz: p.tz || null, region: regionOf.get(code) || null }
    : { code, name: code, flag: "", capital: null, tz: null, region: regionOf.get(code) || null };
}

// ---- Settings, favourites and recents ----------------------------------------------------------------------------

function setting(name) {
  const v = preferences.get(name);
  const defaults = { captions: false, showLocked: true, showPartTime: true, radioClicks: true, openAtLaunch: false };
  return v === undefined || v === null ? defaults[name] : v;
}

let lib = { favTv: [], favRadio: [], favCountries: [], recents: [], health: {}, lastRegion: null, lastRadioRegion: null };
try {
  const s = file.read("@data/library.json");
  if (s) lib = Object.assign(lib, JSON.parse(s));
} catch (e) { console.warn("library.json unreadable: " + e); }

let saveTimer = null;
function saveLibrary() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try { file.write("@data/library.json", JSON.stringify(lib)); } catch (e) { console.error("can't save library: " + e); }
  }, 1500);
}

function isFav(key) { return lib.favTv.indexOf(key) >= 0; }
function toggleFav(key) {
  const i = lib.favTv.indexOf(key);
  if (i >= 0) lib.favTv.splice(i, 1); else lib.favTv.push(key);
  saveLibrary();
  const ch = byKey.get(key);
  if (ch && i < 0) wantGuideFor(Catalog.countriesOf(ch)[0]);
  return i < 0;
}
function toggleFavStation(st) {
  const i = lib.favRadio.findIndex((s) => s.uuid === st.uuid);
  if (i >= 0) lib.favRadio.splice(i, 1); else lib.favRadio.push(st);
  saveLibrary();
  return i < 0;
}
function addRecent(r) {
  lib.recents = lib.recents.filter((x) => !(r.tv && x.tv === r.tv) && !(r.radio && x.radio && x.radio.uuid === r.radio.uuid));
  lib.recents.unshift(Object.assign({ at: Date.now() }, r));
  lib.recents = lib.recents.slice(0, 20);
  saveLibrary();
}

// Which channels answer: a quick look at the start of a channel's first streams, remembered for 6 hours; playing a
// channel counts too. Channels that don't answer go to the end of their lists, dimmed.
const HEALTH_TTL = 6 * H;
function health(key) {
  const m = lib.health[key];
  return m && Date.now() - m[1] < HEALTH_TTL ? m[0] : null;
}
function markHealth(key, ok) {
  lib.health[key] = [ok ? 1 : 0, Date.now()];
  saveLibrary();
}
function pruneHealth() {
  const now = Date.now();
  for (const k in lib.health) if (now - lib.health[k][1] > HEALTH_TTL) delete lib.health[k];
}
pruneHealth();

// ---- Network: wait, then try again soon (15 s, 30 s, 1 and 2 minutes, then every 5) -------------------------------

function retryDelay(failures) { return [15000, 30000, 60000, 120000][failures] || 300000; }
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function download(url, dest, tries) {
  tries = tries || 1;
  for (let i = 0; i < tries; i++) {
    try {
      await http.download(url, dest, { method: "GET", headers: { "User-Agent": UA } });
      return true;
    } catch (e) {
      console.warn("download failed: " + url + " " + JSON.stringify(e && e.statusCode));
      if (e && e.statusCode >= 400 && e.statusCode < 500) return false;
      if (i < tries - 1) await sleep(retryDelay(i));
    }
  }
  return false;
}

async function getJSON(url) {
  const res = await http.get(url, { headers: { "User-Agent": UA }, params: {} });
  return res.data != null ? res.data : JSON.parse(res.text);
}

function withTimeout(p, ms) {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(null); });
  });
}


// ---- The channel catalogue ------------------------------------------------------------------------------------------

let catalog = null; // { builtAt, channels, categories, languages }
let byKey = new Map();
let byCountry = new Map();
let building = false;

function setCatalog(c) {
  catalog = c;
  byKey = new Map(c.channels.map((ch) => [ch.key, ch]));
  byCountry = Catalog.byCountry(c.channels);
}

function loadSavedCatalog() {
  try {
    const s = file.read("@data/catalog.json");
    if (s) { setCatalog(JSON.parse(s)); console.log("catalogue: " + catalog.channels.length + " channels, built " + Math.round((Date.now() - catalog.builtAt) / H) + " h ago"); }
  } catch (e) { console.warn("saved catalogue unreadable: " + e); }
}

/** iptv-org's lists, downloaded and built into a new catalogue, then swapped in. */
async function rebuildCatalog() {
  if (building) return false;
  building = true;
  status("Getting the channel lists…");
  try {
    const got = await Promise.all(LISTS.map((n) => download(IPTV + "/" + n + ".json", "@tmp/iptv-" + n + ".json", 3)));
    if (!got[0] || !got[1] || !got[2]) { status(catalog ? "" : "Couldn't get the channel lists. Trying again soon."); return false; }
    const t0 = Date.now();
    const lists = {};
    for (const n of LISTS) {
      try { lists[n] = JSON.parse(file.read("@tmp/iptv-" + n + ".json") || "[]"); } catch (e) { lists[n] = []; }
      file.delete("@tmp/iptv-" + n + ".json");
    }
    const c = Catalog.build(lists);
    if (c.channels.length < 1000) { console.warn("only " + c.channels.length + " channels; keeping the old catalogue"); return false; }
    c.builtAt = Date.now();
    file.write("@data/catalog.json", JSON.stringify(c));
    const first = !catalog;
    setCatalog(c);
    console.log("catalogue rebuilt: " + c.channels.length + " channels in " + (Date.now() - t0) + " ms");
    status("");
    sendInit();
    if (first) refreshGuides();
    return true;
  } catch (e) {
    console.error("catalogue: " + e + "\n" + (e && e.stack));
    return false;
  } finally {
    building = false;
  }
}

async function keepCatalogFresh() {
  let failures = 0;
  for (;;) {
    const age = catalog ? Date.now() - catalog.builtAt : Infinity;
    if (age < DAY) { await sleep(Math.min(DAY - age + 60000, 6 * H)); continue; }
    const ok = await rebuildCatalog();
    if (ok) failures = 0; else await sleep(retryDelay(failures++));
  }
}

// ---- The guide ------------------------------------------------------------------------------------------------------

const parsed = {}; // source id → { fetchedAt, builtAt, items: [[key, programme]…] }
let guide = new GuideLib.Guide();
const guideCountries = new Set(lib.favCountries);
for (const k of lib.favTv) guideCountries.add(k.split("@")[0].split(".").pop().toUpperCase());
let guideBusy = false, guideAgain = false;

function fileId(id) { return id.replace(/[^A-Za-z0-9_.-]/g, "_"); }

function wantGuideFor(code) {
  if (!code || guideCountries.has(code)) return;
  guideCountries.add(code);
  refreshGuides();
}

function rebuildGuide() {
  const sources = Object.keys(parsed).sort((a, b) => rank(a) - rank(b));
  guide = GuideLib.Guide.from(sources.map((id) => parsed[id].items));
}
// Fixed sources first (they win when two start within a minute), then country files, then the FAST services.
function rank(id) { const i = GuideLib.FIXED.findIndex((s) => s.id === id); return i >= 0 ? i : id.startsWith("epgshare01:") ? 10 : 20; }

let guideNotify = null;
function guideChanged() {
  if (guideNotify) return;
  guideNotify = setTimeout(() => {
    guideNotify = null;
    post("guide-changed", {});
    toPlayer("guide-changed", {});
  }, 800);
}

async function refreshGuides() {
  if (!catalog) return;
  if (guideBusy) { guideAgain = true; return; }
  guideBusy = true;
  try {
    do {
      guideAgain = false;
      const wanted = new Set();
      for (const cc of guideCountries) for (const ch of byCountry.get(cc) || []) wanted.add(ch.key);
      const sources = GuideLib.sourcesFor(Array.from(guideCountries), wanted, KNOWN);
      for (const s of sources) {
        try { await readSource(s); } catch (e) { console.warn(s.id + ": " + e); }
      }
    } while (guideAgain);
  } finally {
    guideBusy = false;
  }
}

/** One guide file: from what was read before when it's fresh, else downloaded, unpacked and read in slices. */
async function readSource(s) {
  const now = Date.now();
  const name = fileId(s.id);
  let p = parsed[s.id];
  if (!p) {
    try {
      const saved = file.read("@data/guide-" + name + ".json");
      if (saved) { p = JSON.parse(saved); parsed[s.id] = p; rebuildGuide(); guideChanged(); }
    } catch (e) { p = null; }
  }
  if (p && now - p.fetchedAt < GuideLib.maxAgeMs(s) && p.builtAt === catalog.builtAt) return;

  const gz = "@tmp/guide-" + name + ".xml.gz";
  if (!(await download(s.url, gz, 2))) return;
  const h = file.handle(gz, "read");
  const bytes = h.readToEnd();
  h.close();
  file.delete(gz);
  if (!bytes || !bytes.length) return;
  const text = await unpackText(bytes);
  if (!text) return;

  const t0 = Date.now();
  let map;
  if (s.id.startsWith("mjh:")) {
    map = {};
    const table = KNOWN[s.id] || {};
    for (const g in table) if (byKey.has(table[g])) map[g] = [table[g]];
  } else {
    map = GuideLib.match(s, Xmltv.channels(text), catalog.channels, byKey, KNOWN[s.id]);
  }
  const items = [];
  await new Promise((done) => Xmltv.programmes(text, {
    keep: (id) => id in map, fix: s.fix, from: now - 3 * H, until: now + 30 * H, budgetMs: 20,
  }, (ch, prog) => { for (const k of map[ch]) items.push([k, trimProgramme(prog)]); }, done));
  parsed[s.id] = { fetchedAt: now, builtAt: catalog.builtAt, items };
  file.write("@data/guide-" + name + ".json", JSON.stringify(parsed[s.id]));
  console.log(s.id + ": " + Object.keys(map).length + " channels matched, " + items.length + " programmes in " + (Date.now() - t0) + " ms");
  rebuildGuide();
  guideChanged();
}

/**
 * A guide file's text: gunzipped (fflate) and decoded a slice at a time on IINA's main thread, so IINA stays responsive
 * while a big country file (the UK's is 23 MB) is read. Files that aren't gzipped are taken as they are.
 */
function unpackText(bytes) {
  return new Promise((resolve) => {
    const parts = [];
    const decoder = new fflate.DecodeUTF8((str) => parts.push(str));
    const gzipped = bytes[0] === 0x1f && bytes[1] === 0x8b;
    const gunzip = gzipped ? new fflate.Gunzip((chunk, final) => decoder.push(chunk, final)) : null;
    const STEP = 64 * 1024;
    let pos = 0;
    function step() {
      const t0 = Date.now();
      try {
        while (pos < bytes.length && Date.now() - t0 < 25) {
          const end = Math.min(bytes.length, pos + STEP);
          const piece = bytes.subarray(pos, end);
          if (gunzip) gunzip.push(piece, end === bytes.length); else decoder.push(piece, end === bytes.length);
          pos = end;
        }
      } catch (e) {
        console.warn("unpacking a guide: " + e);
        return resolve("");
      }
      if (pos < bytes.length) setTimeout(step, 0); else resolve(parts.join(""));
    }
    setTimeout(step, 0);
  });
}

function trimProgramme(p) {
  const out = { start: p.start, stop: p.stop, title: p.title };
  if (p.desc) out.desc = p.desc.length > 400 ? p.desc.substring(0, 397) + "…" : p.desc;
  if (p.category) out.category = p.category;
  return out;
}

async function keepGuideFresh() {
  for (;;) {
    await refreshGuides();
    await sleep(3 * H);
  }
}

// ---- Health checks --------------------------------------------------------------------------------------------------

const checking = new Set();
let healthQueue = [];
let healthRunning = 0;
let healthNotify = null;

function checkHealth(channels) {
  for (const ch of channels) if (health(ch.key) === null && !checking.has(ch.key)) { checking.add(ch.key); healthQueue.push(ch); }
  while (healthRunning < 4 && healthQueue.length) runHealth(healthQueue.shift());
}

async function runHealth(ch) {
  healthRunning++;
  try {
    let ok = false;
    for (const s of ch.streams.slice(0, 3)) { if (await answers(s)) { ok = true; break; } }
    if (health(ch.key) === null) markHealth(ch.key, ok);
  } finally {
    checking.delete(ch.key);
    healthRunning--;
    if (healthQueue.length) runHealth(healthQueue.shift());
    if (!healthNotify) healthNotify = setTimeout(() => { healthNotify = null; post("health", healthMap()); }, 700);
  }
}

async function answers(s) {
  if (!/^https?:/i.test(s.url)) return false;
  const headers = { Range: "bytes=0-2047", "User-Agent": s.ua || UA };
  if (s.referrer) headers.Referer = s.referrer;
  const res = await withTimeout(http.get(s.url, { headers, params: {} }), 8000);
  if (!res) return false;
  const head = String(res.text || "").replace(/^\s+/, "");
  // A playlist must look like one; anything else that answers is taken on trust.
  return !(/\.m3u8/i.test(s.url) && head.indexOf("#EXTM3U") !== 0);
}

function healthMap() {
  const out = {};
  for (const k in lib.health) out[k] = health(k);
  return out;
}

// ---- Radio ----------------------------------------------------------------------------------------------------------

let radioCounts = {};
const stationCache = {};

async function loadRadioCounts() {
  for (let i = 0; ; i++) {
    try {
      radioCounts = Radio.countryCounts(await getJSON(Radio.API + "/json/countries"));
      post("radio-counts", radioCounts);
      return;
    } catch (e) { await sleep(retryDelay(i)); }
  }
}

async function stations(code) {
  const c = stationCache[code];
  if (c && Date.now() - c.at < DAY) return c.list;
  const list = Radio.stations(await getJSON(Radio.API + "/json/stations/bycountrycodeexact/" + Radio.iso(code) +
    "?hidebroken=true&order=clickcount&reverse=true&limit=400"));
  stationCache[code] = { at: Date.now(), list };
  return list;
}

async function searchStations(q) {
  if (q.length < 2) return [];
  return Radio.stations(await getJSON(Radio.API + "/json/stations/search?name=" + encodeURIComponent(q) +
    "&hidebroken=true&order=clickcount&reverse=true&limit=20"));
}

function reportClick(st) {
  if (!setting("radioClicks") || !st.uuid) return;
  http.get(Radio.API + "/json/url/" + st.uuid, { headers: { "User-Agent": UA }, params: {} }).catch(() => {});
}

// ---- What the window and the player are shown --------------------------------------------------------------------

/** A channel as lists show it. */
function vm(ch) {
  const o = { key: ch.key, name: ch.name, country: ch.country, cats: ch.categories, langs: ch.languages };
  if (ch.logo) o.logo = ch.logo;
  const h = Catalog.height(ch);
  if (h) o.height = h;
  if (Catalog.geoBlocked(ch)) o.geo = true;
  if (Catalog.partTime(ch)) o.part = true;
  if (isFav(ch.key)) o.fav = true;
  const hl = health(ch.key);
  if (hl !== null) o.ok = hl;
  if (guide.has(ch.key)) o.guide = true;
  return o;
}

/** Programmes for these channels between from and to, compact. */
function sched(keys, from, to, withDesc) {
  const out = {};
  for (const k of keys) {
    const l = guide.between(k, from, to);
    if (l.length) out[k] = l.map((p) => compact(p, withDesc));
    else if (guide.ranOut(k, from)) out[k] = "ranOut";
  }
  return out;
}
function compact(p, withDesc) {
  const o = { s: p.start, e: p.stop, t: p.title };
  if (withDesc && p.desc) o.d = p.desc;
  if (p.category) o.c = p.category;
  return o;
}
function nowNext(keys) {
  const t = Date.now();
  const out = {};
  for (const k of keys) {
    const n = guide.now(k, t), x = guide.next(k, t);
    if (n || x) out[k] = [n ? compact(n, true) : null, x ? compact(x, false) : null];
    else if (guide.ranOut(k, t)) out[k] = "ranOut";
  }
  return out;
}

/** A list in Faraway's order, the channels that don't answer moved to the end and the hidden kinds left out. */
function visible(list) {
  const showLocked = setting("showLocked"), showPart = setting("showPartTime");
  const l = list.filter((ch) => (showLocked || !Catalog.geoBlocked(ch)) && (showPart || !Catalog.partTime(ch)));
  return l.filter((ch) => health(ch.key) !== 0).concat(l.filter((ch) => health(ch.key) === 0));
}

function tvCounts() {
  const out = {};
  for (const [cc, l] of byCountry) out[cc] = l.length;
  return out;
}

function libraryVm() {
  return {
    favTv: lib.favTv, favRadio: lib.favRadio, favCountries: lib.favCountries,
    recents: lib.recents.map((r) => (r.tv ? { tv: r.tv, at: r.at, ch: byKey.has(r.tv) ? vm(byKey.get(r.tv)) : null } : r)),
    lastRegion: lib.lastRegion, lastRadioRegion: lib.lastRadioRegion,
  };
}

// ---- The Faraway window ---------------------------------------------------------------------------------------------

let winLoaded = false, winReady = false;
let statusText = "";
let nowPlaying = null;

/** Messages go as one JSON string with ` and $ escaped: IINA hands them to the page inside a template literal. */
function post(name, obj) {
  if (!winReady) return;
  win.postMessage(name, { j: JSON.stringify(obj).replace(/`/g, "\\u0060").replace(/\$/g, "\\u0024") });
}

function status(text) { statusText = text; post("status", { text }); }

function openWindow(then) {
  if (!winLoaded) {
    winLoaded = true;
    win.loadFile("ui/window.html");
    attachWinHandlers();
    win.setProperty({ title: "Faraway", resizable: true, fullSizeContentView: false, hideTitleBar: false });
    win.setFrame(1180, 780, null, null);
  }
  win.open();
  if (then) { if (winReady) then(); else pendingWin.push(then); }
}
const pendingWin = [];

function sendInit() {
  post("init", {
    regions: REGIONS.map((r) => ({ id: r.id, name: r.name, countries: r.countries })),
    places: PLACES.map((p) => ({ code: p.code, name: p.name, flag: p.flag, capital: p.capital || null, tz: p.tz || null })),
    tvCounts: catalog ? tvCounts() : {},
    tvTotal: catalog ? catalog.channels.length : 0,
    radioCounts,
    library: libraryVm(),
    settings: { captions: setting("captions"), showLocked: setting("showLocked"), showPartTime: setting("showPartTime"), radioClicks: setting("radioClicks"), openAtLaunch: setting("openAtLaunch") },
    categories: catalog ? catalog.categories : {},
    languages: catalog ? catalog.languages : {},
    ready: !!catalog,
    status: statusText,
    nowPlaying,
  });
}

// IINA's loadFile() clears every message handler registered before it, so they're kept here and attached after it.
const winHandlers = [];
function onWin(name, f) { winHandlers.push([name, f]); }
function attachWinHandlers() {
  for (const [name, f] of winHandlers) {
    win.onMessage(name, (data) => {
      try { f(data || {}); } catch (e) { console.error(name + ": " + e + "\n" + (e && e.stack)); }
    });
  }
}

onWin("ready", () => {
  winReady = true;
  sendInit();
  post("health", healthMap());
  while (pendingWin.length) pendingWin.shift()();
});

onWin("country", (d) => {
  const code = d.code;
  wantGuideFor(code);
  const list = visible(byCountry.get(code) || []);
  const t = Date.now();
  post("country", {
    code, place: placeInfo(code), fav: lib.favCountries.indexOf(code) >= 0,
    channels: list.map(vm), sched: sched(list.map((c) => c.key), t - 2 * H, t + 26 * H, true),
  });
  checkHealth(list);
});

onWin("favourites", () => {
  for (const k of lib.favTv) { const ch = byKey.get(k); if (ch) wantGuideFor(ch.country); }
  const chans = lib.favTv.map((k) => byKey.get(k)).filter(Boolean);
  const recentKeys = lib.recents.filter((r) => r.tv && byKey.has(r.tv)).map((r) => r.tv);
  const t = Date.now();
  post("favourites", {
    channels: chans.map((ch) => Object.assign(vm(ch), { place: placeInfo(ch.country) })),
    sched: sched(chans.map((c) => c.key).concat(recentKeys), t - 2 * H, t + 26 * H, true),
    library: libraryVm(),
  });
  checkHealth(chans);
});

onWin("search", async (d) => {
  const q = String(d.q || "").trim();
  if (!q) return post("search", { q, channels: [], places: [], programmes: [] });
  const t = Date.now();
  const chans = [];
  for (const ch of catalog ? catalog.channels : []) {
    if (Names.matches(q, ch.name) || (ch.alt || []).some((a) => Names.matches(q, a))) chans.push(ch);
    if (chans.length >= 80) break;
  }
  const places = PLACES.filter((p) => Names.matches(q, p.name) || (p.capital && Names.matches(q, p.capital)) || p.code.toLowerCase() === q.toLowerCase())
    .slice(0, 12).map((p) => placeInfo(p.code));
  const progs = guide.search(q, t, 30).map(([k, p]) => ({ key: k, p: compact(p, true), ch: byKey.has(k) ? vm(byKey.get(k)) : null })).filter((x) => x.ch);
  post("search", { q, channels: visible(chans).map(vm), places, programmes: progs, nowNext: nowNext(chans.map((c) => c.key)) });
  try { post("search-radio", { q, stations: await searchStations(q) }); } catch (e) { post("search-radio", { q, stations: [] }); }
});

onWin("radio-country", async (d) => {
  try { post("radio-country", { code: d.code, place: placeInfo(d.code), stations: await stations(d.code) }); }
  catch (e) { post("radio-country", { code: d.code, place: placeInfo(d.code), stations: [], error: true }); }
});

onWin("sched", (d) => { const t = Date.now(); post("sched", { sched: sched(d.keys || [], t - 2 * H, t + 26 * H, true) }); });
onWin("fav", (d) => { const on = toggleFav(d.key); post("library", libraryVm()); post("fav", { key: d.key, on }); toPlayer("fav", { key: d.key, on }); });
onWin("fav-station", (d) => { toggleFavStation(d.station); post("library", libraryVm()); });
onWin("fav-country", (d) => {
  const i = lib.favCountries.indexOf(d.code);
  if (i >= 0) lib.favCountries.splice(i, 1); else lib.favCountries.push(d.code);
  saveLibrary();
  post("library", libraryVm());
});
onWin("region", (d) => { if (d.radio) lib.lastRadioRegion = d.id; else lib.lastRegion = d.id; saveLibrary(); });
onWin("play", (d) => playFrom(d.key, d.from || {}));
onWin("play-station", (d) => playStation(d.station, d.list || [d.station], d.title || ""));
onWin("surprise", () => surprise());
onWin("player", (d) => toPlayer("command", { cmd: d.cmd }));
onWin("setting", (d) => {
  preferences.set(d.name, d.value);
  sendInit();
  toPlayer("settings", { captions: setting("captions") });
});
onWin("open-url", (d) => { if (/^https?:\/\//.test(d.url || "")) utils.open(d.url); });
onWin("refresh", () => { rebuildCatalog(); for (const k in parsed) parsed[k].fetchedAt = 0; refreshGuides(); });

// ---- Playing ---------------------------------------------------------------------------------------------------------

let playerId = null;     // the number createPlayerInstance gave
let playerLabel = null;  // its label, as its messages carry it
let lastList = null;

/**
 * Messages to the player go out from a fresh timer, never from inside a call. IINA delivers them synchronously into the
 * player's JavaScript, and a reply sent straight back would re-enter this script mid-call, which crashes IINA in
 * JavaScriptCore's garbage collector (each plugin instance has its own VM). main.js sends its messages the same way.
 */
function toPlayer(name, data) {
  if (playerId === null) return;
  const id = playerId;
  setTimeout(() => G.postMessage(id, name, data), 0);
}

function ensurePlayer() {
  if (playerId !== null) return;
  playerId = G.createPlayerInstance({ label: "faraway", enablePlugins: true });
  console.log("player " + playerId + " created");
}

/** The list a channel was picked from: the one Up and Down travel through. */
function listFrom(from, key) {
  if (from.kind === "favourites") return { title: "Favourites", keys: lib.favTv.slice() };
  if (from.kind === "keys" && from.keys && from.keys.length) return { title: from.title || "Search", keys: from.keys };
  const ch = byKey.get(key);
  const code = from.code || (ch && ch.country);
  let list = visible(byCountry.get(code) || []);
  if (from.category) list = list.filter((c) => c.categories.indexOf(from.category) >= 0);
  const p = placeInfo(code);
  return { title: p.name, flag: p.flag, keys: list.map((c) => c.key) };
}

function playFrom(key, from) {
  const ch = byKey.get(key);
  if (!ch) return;
  const list = listFrom(from, key);
  if (list.keys.indexOf(key) < 0) list.keys.unshift(key);
  lastList = list;
  playChannel(ch, list, !!from.surprise);
}

function playerChannel(ch) {
  return Object.assign(vm(ch), { streams: ch.streams.slice(0, 6), place: placeInfo(ch.country), langNames: ch.languages.map((l) => (catalog.languages || {})[l] || l) });
}

function playChannel(ch, list, isSurprise) {
  ensurePlayer();
  wantGuideFor(ch.country);
  const items = list.keys.map((k) => byKey.get(k)).filter(Boolean).map((c) => ({ key: c.key, name: c.name, logo: c.logo || null, country: c.country, flag: placeInfo(c.country).flag }));
  const t = Date.now();
  toPlayer("play", {
    kind: "tv",
    channel: playerChannel(ch),
    list: { title: list.title, flag: list.flag || "", items, index: items.findIndex((x) => x.key === ch.key) },
    sched: sched([ch.key], t - 3 * H, t + 26 * H, true),
    nowNext: nowNext(items.map((x) => x.key)),
    settings: { captions: setting("captions") },
    surprise: !!isSurprise,
    test: testing, // tests play silently, in a window that floats over the Faraway window
  });
}

function playStation(st, list, title) {
  ensurePlayer();
  reportClick(st);
  toPlayer("play", {
    kind: "radio",
    station: Object.assign({}, st, { place: placeInfo(st.country), fav: lib.favRadio.some((s) => s.uuid === st.uuid) }),
    list: { title: title || placeInfo(st.country).name, items: list.map((s) => Object.assign({}, s, { flag: placeInfo(s.country).flag, place: placeInfo(s.country) })), index: Math.max(0, list.findIndex((s) => s.uuid === st.uuid)) },
    settings: { captions: false },
    test: testing,
  });
}

/**
 * A random channel, never a black screen: from the channels that answered lately when there are some, else from
 * those that play all day everywhere; weighted toward countries you haven't watched.
 */
function surprise() {
  if (!catalog) return;
  const seen = new Set(lib.recents.filter((r) => r.tv).map((r) => (byKey.get(r.tv) || {}).country));
  let pool = catalog.channels.filter((c) => health(c.key) === 1 && !Catalog.geoBlocked(c));
  if (pool.length < 30) pool = catalog.channels.filter((c) => health(c.key) !== 0 && !Catalog.geoBlocked(c) && !Catalog.partTime(c) && c.streams.length);
  const fresh = pool.filter((c) => !seen.has(c.country));
  const from = fresh.length && Math.random() < 0.8 ? fresh : pool;
  const ch = from[Math.floor(Math.random() * from.length)];
  if (ch) playFrom(ch.key, { surprise: true });
}

// Messages from players (the Faraway player, and the sidebar of any other player).
function onPlayer(name, f) {
  G.onMessage(name, (data, label) => {
    try { f(data || {}, label); } catch (e) { console.error(name + ": " + e + "\n" + (e && e.stack)); }
  });
}

onPlayer("hello", (d, label) => { if (d.managed) playerLabel = label; });
onPlayer("open-window", () => openWindow());
onPlayer("surprise", () => surprise());
onPlayer("zap", (d) => {
  // Up/Down in the player: the next channel in the list it came from.
  const ch = byKey.get(d.key);
  if (!ch) return;
  const t = Date.now();
  toPlayer("zapped", { channel: playerChannel(ch), sched: sched([ch.key], t - 3 * H, t + 26 * H, true) });
});
onPlayer("sched", (d) => {
  const t = Date.now();
  toPlayer("sched", { sched: sched(d.keys || [], t - 3 * H, t + 26 * H, true), nowNext: nowNext(d.nowNext || []) });
});
onPlayer("fav", (d) => {
  if (d.key) { const on = toggleFav(d.key); toPlayer("fav", { key: d.key, on }); post("fav", { key: d.key, on }); }
  else if (d.station) toggleFavStation(d.station);
  post("library", libraryVm());
});
onPlayer("now", (d) => {
  // What the Faraway player is showing: { kind, key | station, state: loading | playing | off-air | stopped, title }
  nowPlaying = d.state === "stopped" ? null : d;
  if (d.kind === "tv" && d.key) {
    if (d.state === "playing") { markHealth(d.key, true); addRecent({ tv: d.key }); }
    if (d.state === "off-air") markHealth(d.key, false);
    if (d.vm !== false && byKey.has(d.key)) nowPlaying = Object.assign({}, d, { ch: vm(byKey.get(d.key)) });
  }
  if (d.kind === "radio" && d.station && d.state === "playing") addRecent({ radio: d.station });
  post("now-playing", nowPlaying);
});
onPlayer("closed", () => {
  // The player's window closed: the next channel gets a fresh one.
  playerId = null;
  playerLabel = null;
  nowPlaying = null;
  post("now-playing", null);
});

// ---- Menu and start ---------------------------------------------------------------------------------------------------

menu.addItem(menu.item("Open Faraway", () => openWindow(), { keyBinding: "Alt+Meta+t" }));
menu.addItem(menu.item("Surprise Me", () => surprise()));

loadSavedCatalog();
keepCatalogFresh();
setTimeout(() => { keepGuideFresh(); loadRadioCounts(); }, catalog ? 1500 : 0);

if (setting("openAtLaunch")) openWindow();

// Test switches for Faraway's own checks (tools/snapshot.sh). When IINA starts with a file @data/test.txt, Faraway
// runs its lines and then keeps looking for the file every second or so, so a test can drive it without restarting
// IINA. Lines: home, region:se, country:VN, guide:VN, favourites[:guide], search:<words>, radio[:VN], settings,
// play:<channel key>, station:<country> (its most listened station), surprise, fav:<key>, player:next|prev|stop|banner,
// sidebar:guide|list, wait:<seconds>. Never used otherwise.
let testing = false;
function testSwitch() {
  let t = "";
  try { if (file.exists("@data/test.txt")) { t = String(file.read("@data/test.txt") || "").trim(); file.delete("@data/test.txt"); } } catch (e) { t = ""; }
  if (t) { testing = true; console.log("test: " + t.replace(/\n/g, " | ")); runTest(t.split("\n")); }
  if (testing) setTimeout(testSwitch, 1200);
}
function runTest(lines) {
  if (!lines.length) return;
  const line = lines[0].trim(), rest = lines.slice(1);
  const what = line.split(":")[0], arg = line.split(":").slice(1).join(":");
  const next = (ms) => setTimeout(() => runTest(rest), ms || 300);
  if (!catalog && what !== "wait") return setTimeout(() => runTest(lines), 1000);
  if (what === "wait") return next(1000 * (+arg || 1));
  if (what === "play") playFrom(arg, {});
  else if (what === "surprise") surprise();
  else if (what === "fav") { if (!isFav(arg)) toggleFav(arg); }
  else if (what === "station") { stations(arg).then((l) => { if (l.length) playStation(l[0], l, placeInfo(arg).name); }); }
  else if (what === "player") toPlayer("command", { cmd: arg });
  else if (what === "sidebar") toPlayer("command", { cmd: "sidebar", tab: arg });
  else openWindow(() => post("show", { view: what, arg }));
  next();
}
testSwitch();
