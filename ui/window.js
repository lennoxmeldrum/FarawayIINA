// The Faraway window: parts of the world, countries, channels with what's on, the guide grid, favourites, radio,
// search and settings. Everything it shows comes from the global entry (global.js) by messages.
/* global F */

const S = {
  init: null,          // regions, places, counts, library, settings
  view: { v: "tv" },
  back: [],
  country: {},         // code → channels and their programmes
  radio: {},           // code → stations
  fav: null,
  search: null, searchRadio: null, q: "",
  health: {},
  now: null,
  status: "",
};
const $view = document.getElementById("view");
const $now = document.getElementById("nowbar");
const $tip = document.getElementById("tip");
const esc = F.esc;

// ---- Rail -----------------------------------------------------------------------------------------------------------

const RAIL_ICONS = { favourites: "heart", tv: "tv", radio: "radio", search: "search", surprise: "dice", settings: "gear" };
for (const b of document.querySelectorAll("#rail button")) {
  b.querySelector("svg").outerHTML = F.icon(RAIL_ICONS[b.dataset.go]);
  b.addEventListener("click", () => {
    const go = b.dataset.go;
    if (go === "surprise") return F.send("surprise");
    S.back = [];
    if (go === "tv") show({ v: "parts" });
    else if (go === "radio") show({ v: "parts", radio: true });
    else show({ v: go });
  });
}

function railFor(v) {
  if (v.v === "favourites") return "favourites";
  if (v.v === "search") return "search";
  if (v.v === "settings") return "settings";
  return v.radio || v.v === "radio-country" ? "radio" : "tv";
}

function show(v, push) {
  if (push) S.back.push(S.view);
  S.view = v;
  for (const b of document.querySelectorAll("#rail button")) b.classList.toggle("on", b.dataset.go === railFor(v));
  if (v.v === "country" && !S.country[v.code]) F.send("country", { code: v.code });
  if (v.v === "radio-country" && !S.radio[v.code]) F.send("radio-country", { code: v.code });
  if (v.v === "favourites") F.send("favourites");
  if (v.v === "region") F.send("region", { id: v.id, radio: !!v.radio });
  render();
  $view.scrollTop = 0;
}
function goBack() { if (S.back.length) { S.view = S.back.pop(); show(S.view); } }

// ---- Messages ---------------------------------------------------------------------------------------------------------

F.on("init", (d) => {
  S.init = d;
  S.now = d.nowPlaying;
  S.status = d.status || "";
  placesBy = new Map(d.places.map((p) => [p.code, p]));
  renderStatus();
  render();
  renderNow();
});
F.on("status", (d) => { S.status = d.text || ""; renderStatus(); if (!S.init || !S.init.ready) render(); });
F.on("country", (d) => { S.country[d.code] = d; if (S.view.code === d.code) render(true); });
F.on("radio-country", (d) => { S.radio[d.code] = d; if (S.view.v === "radio-country" && S.view.code === d.code) render(true); });
F.on("favourites", (d) => { S.fav = d; S.init.library = d.library; if (S.view.v === "favourites") render(true); });
F.on("search", (d) => { if (d.q !== S.q) return; S.search = d; if (S.view.v === "search") renderSearchResults(); });
F.on("search-radio", (d) => { if (d.q !== S.q) return; S.searchRadio = d.stations; if (S.view.v === "search") renderSearchResults(); });
F.on("library", (d) => { if (S.init) S.init.library = d; if (S.view.v === "region" || S.view.v === "favourites" || S.view.v === "radio-country") render(true); });
F.on("radio-counts", (d) => { if (S.init) S.init.radioCounts = d; if (S.view.radio) render(true); });
F.on("health", (d) => {
  S.health = d;
  for (const el of document.querySelectorAll("[data-key]")) el.classList.toggle("dead", S.health[el.dataset.key] === 0);
});
F.on("fav", (d) => {
  for (const c of Object.values(S.country)) for (const ch of c.channels) if (ch.key === d.key) ch.fav = d.on;
  for (const el of document.querySelectorAll(`.star[data-fav="${CSS.escape(d.key)}"]`)) el.classList.toggle("on", d.on);
});
F.on("guide-changed", () => {
  // Ask again for what's on the screen; the rest is asked for when it's next opened.
  const v = S.view;
  for (const code of Object.keys(S.country)) if (v.code !== code) delete S.country[code];
  if (v.v === "country") F.send("country", { code: v.code });
  if (v.v === "favourites") F.send("favourites");
});
F.on("now-playing", (d) => { S.now = d; renderNow(); markPlaying(); });
F.on("show", (d) => {
  // Test switches (FARAWAY_TEST) and the menu: go straight to a screen.
  const a = d.arg || "";
  S.back = [];
  if (d.view === "favourites") show({ v: "favourites", tab: a === "guide" ? "guide" : "channels" });
  else if (d.view === "region") show({ v: "region", id: a || "se" });
  else if (d.view === "country") show({ v: "country", code: a, tab: "channels" });
  else if (d.view === "guide") show({ v: "country", code: a, tab: "guide" });
  else if (d.view === "radio") show(a ? { v: "radio-country", code: a } : { v: "parts", radio: true });
  else if (d.view === "search") { S.q = a; show({ v: "search" }); if (a) F.send("search", { q: a }); }
  else if (d.view === "settings") show({ v: "settings" });
  else show({ v: "parts" });
});

let placesBy = new Map();
const place = (code) => placesBy.get(code) || { code, name: code, flag: "" };

// ---- Rendering ----------------------------------------------------------------------------------------------------------

function render(keepScroll) {
  const top = $view.scrollTop;
  $view.classList.remove("fill");
  stationLists = [];
  const v = S.view;
  if (!S.init) { $view.innerHTML = `<div class="empty">Starting…</div>`; return; }
  if (!S.init.ready && v.v !== "settings") {
    $view.innerHTML = `<div class="empty"><b>Getting the channel lists</b><br><span>${esc(S.status || "The first time takes a moment: about 11,000 channels from iptv-org.")}</span></div>`;
    return;
  }
  if (v.v === "parts") renderParts(v.radio);
  else if (v.v === "region") renderRegion(v.id, v.radio);
  else if (v.v === "country") renderCountry(v.code);
  else if (v.v === "radio-country") renderRadioCountry(v.code);
  else if (v.v === "favourites") renderFavourites();
  else if (v.v === "search") renderSearch();
  else if (v.v === "settings") renderSettings();
  if (keepScroll) $view.scrollTop = top;
  markPlaying();
}

function renderStatus() { document.getElementById("status").textContent = S.status || ""; }

function counts(radio) { return radio ? S.init.radioCounts || {} : S.init.tvCounts || {}; }
function regionCountries(id) {
  if (id === "ww") return S.init.places.map((p) => p.code);
  const r = S.init.regions.find((x) => x.id === id);
  return r ? r.countries : [];
}

function renderParts(radio) {
  const c = counts(radio);
  const last = radio ? S.init.library.lastRadioRegion : S.init.library.lastRegion;
  const parts = [{ id: "ww", name: "Whole world" }].concat(S.init.regions);
  const cards = parts.map((r) => {
    const codes = regionCountries(r.id).filter((x) => c[x]);
    // A channel broadcast to several countries is in each of their lists; the whole world counts it once.
    const total = r.id === "ww" && !radio && S.init.tvTotal ? S.init.tvTotal : codes.reduce((n, x) => n + c[x], 0);
    const flags = codes.slice().sort((a, b) => c[b] - c[a]).slice(0, 7).map((x) => place(x).flag).join("");
    return `<button class="part${r.id === last ? " start" : ""}" data-act="region" data-id="${r.id}">
      <b>${esc(r.name)}</b>
      <span class="muted">${total.toLocaleString()} ${radio ? "stations" : "channels"} · ${codes.length} ${codes.length === 1 ? "country" : "countries"}</span>
      <span class="flags">${flags}</span></button>`;
  }).join("");
  $view.innerHTML = `<div class="eyebrow">${radio ? "Radio" : "Live TV"}</div>
    <h1>Pick a part of the world</h1>
    <div class="sub">${radio ? "Stations from Radio Browser, most listened first." : "Free channels from iptv-org, with what's on where a guide exists."}</div>
    ${radio && !Object.keys(c).length ? `<div class="empty">Getting the station counts…</div>` : `<div class="parts">${cards}</div>`}`;
}

function renderRegion(id, radio) {
  const c = counts(radio);
  const name = id === "ww" ? "Whole world" : (S.init.regions.find((r) => r.id === id) || {}).name || id;
  const favs = new Set(S.init.library.favCountries || []);
  const codes = regionCountries(id).filter((x) => c[x]).sort((a, b) => place(a).name.localeCompare(place(b).name));
  const cards = codes.map((code) => {
    const p = place(code);
    return `<button class="country" data-act="${radio ? "radio-country" : "country"}" data-code="${code}">
      <span class="flag">${p.flag || ""}</span>
      <span class="t"><b>${esc(p.name)}</b><span class="muted">${c[code].toLocaleString()} ${radio ? "stations" : "channels"}${p.tz ? " · " + F.clock(p.tz) : ""}</span></span>
      ${favs.has(code) ? F.icon("star", "fav") : ""}</button>`;
  }).join("");
  $view.innerHTML = `${backlink("Parts of the world")}<div class="eyebrow">${radio ? "Radio" : "Live TV"}</div><h1>${esc(name)}</h1>
    <div class="sub">${codes.length} countries · the time there beside each</div><div class="countries">${cards}</div>`;
}

function backlink(label) { return S.back.length ? `<button class="backlink" data-act="back">${F.icon("back")}${esc(label)}</button>` : ""; }

// A country: Channels | Guide.
function renderCountry(code) {
  const d = S.country[code];
  const p = place(code);
  const v = S.view;
  if (!d) { $view.innerHTML = `${backlink("Back")}<div class="empty">Opening ${esc(p.name)}…</div>`; return; }
  const cats = {};
  for (const ch of d.channels) for (const c of ch.cats || []) cats[c] = (cats[c] || 0) + 1;
  const catNames = S.init.categories || {};
  const catList = Object.keys(cats).sort((a, b) => cats[b] - cats[a]);
  const list = v.cat ? d.channels.filter((ch) => (ch.cats || []).indexOf(v.cat) >= 0) : d.channels;
  const favCountry = (S.init.library.favCountries || []).indexOf(code) >= 0;
  const withGuide = d.channels.filter((ch) => Array.isArray(d.sched[ch.key])).length;
  const head = `${backlink(regionName(p.code))}
    <div class="head"><span class="flag">${p.flag || ""}</span>
      <div class="grow"><div class="eyebrow">Live TV</div><h1>${esc(p.name)} ${F.star(favCountry, `data-act="fav-country" data-code="${code}"`)}</h1>
      <div class="sub">${d.channels.length} channels · ${withGuide ? withGuide + " with a guide" : "no guide yet"}${p.tz ? ` · ${F.clock(p.tz)} in ${esc(p.capital || p.name)}` : ""}</div></div>
    </div>
    <div class="toolbar"><div class="seg"><button class="${v.tab !== "guide" ? "on" : ""}" data-act="tab" data-tab="channels">Channels</button><button class="${v.tab === "guide" ? "on" : ""}" data-act="tab" data-tab="guide">Guide</button></div>
      <div class="cats"><button class="${!v.cat ? "on" : ""}" data-act="cat" data-cat="">All<span>${d.channels.length}</span></button>${catList.map((c) =>
        `<button class="${v.cat === c ? "on" : ""}" data-act="cat" data-cat="${esc(c)}">${esc(catNames[c] || c)}<span>${cats[c]}</span></button>`).join("")}</div></div>`;
  if (v.tab === "guide") {
    $view.classList.add("fill");
    $view.innerHTML = head + guideGrid(list, d.sched, { kind: "country", code, category: v.cat || null });
    afterGuide();
    return;
  }
  const t = Date.now();
  $view.innerHTML = head + `<div class="tiles">${list.map((ch) => tile(ch, d.sched[ch.key], t, { kind: "country", code, category: v.cat || null })).join("")}</div>`;
}

function regionName(code) {
  const r = S.init.regions.find((x) => x.countries.indexOf(code) >= 0);
  return r ? r.name : "Back";
}

function fromAttr(from) { return esc(JSON.stringify(from)); }

function tile(ch, progs, t, from) {
  const [now, next] = F.nowNext(progs, t);
  const chips = [F.quality(ch.height), ch.part ? `<span class="chip amber">Part-time</span>` : "", ch.geo ? `<span class="chip">Locked</span>` : "",
    S.health[ch.key] === 0 ? `<span class="chip live">No answer</span>` : ""].join("");
  const onNow = now ? `<div class="on-now">${esc(now.t)}</div><div class="bar"><i style="width:${Math.round(F.progress(now, t) * 100)}%"></i></div>`
    : `<div class="on-now none">${progs === "ranOut" ? "No guide right now" : ch.guide ? "Nothing listed now" : "No guide for this channel"}</div>`;
  return `<div role="button" class="tile${S.health[ch.key] === 0 ? " dead" : ""}" data-key="${esc(ch.key)}" data-act="play" data-from="${fromAttr(from)}">
    ${F.logo(ch.logo, ch.name)}
    <div class="namerow"><div class="name" title="${esc(ch.name)}">${esc(ch.name)}</div>${F.star(ch.fav, `data-act="fav" data-fav="${esc(ch.key)}"`)}</div>
    <div class="chips">${chips}</div>${onNow}${next ? `<div class="next">Next ${F.time(next.s)} · ${esc(next.t)}</div>` : ""}</div>`;
}

// The guide grid: channels down, half hours across, the red line at now.
const PX_PER_MIN = 4;
let guideState = null;
function guideGrid(list, sched, from) {
  const t = Date.now();
  const start = Math.floor(t / 1800000) * 1800000 - 1800000;
  const end = start + 26 * 3600000;
  const width = (end - start) / 60000 * PX_PER_MIN;
  const withG = list.filter((ch) => Array.isArray(sched[ch.key]));
  const without = list.filter((ch) => !Array.isArray(sched[ch.key]));
  const rows = withG.concat(without);
  guideState = { start, rows: rows.map((c) => c.key), sched, from, byKey: new Map(list.map((c) => [c.key, c])) };
  let times = "";
  for (let x = start; x < end; x += 1800000) times += `<span style="width:${30 * PX_PER_MIN}px">${F.time(x)}</span>`;
  const body = rows.map((ch) => {
    const progs = sched[ch.key];
    let cells;
    if (Array.isArray(progs)) {
      cells = progs.filter((p) => p.e > start && p.s < end).map((p, i) => {
        const l = Math.max(0, (p.s - start) / 60000 * PX_PER_MIN), r = Math.min(width, (p.e - start) / 60000 * PX_PER_MIN);
        return `<button class="cell${p.s <= t && p.e > t ? " now" : ""}" style="left:${l + 1}px;width:${Math.max(4, r - l - 2)}px" data-act="play" data-key="${esc(ch.key)}" data-p="${i}" data-from="${fromAttr(from)}">
          <b>${esc(p.t)}</b><span>${F.time(p.s)}</span></button>`;
      }).join("");
    } else {
      cells = `<div class="cell none" style="left:1px;width:${Math.min(width, 420)}px">${progs === "ranOut" ? "No guide right now" : "No guide for this channel"}</div>`;
    }
    return `<div class="row${S.health[ch.key] === 0 ? " dead" : ""}" data-key="${esc(ch.key)}"><div class="who" data-act="play" data-key="${esc(ch.key)}" data-from="${fromAttr(from)}">${F.logo(ch.logo, ch.name)}<b>${esc(ch.name)}</b></div>
      <div class="cells" style="width:${width}px">${cells}</div></div>`;
  }).join("");
  const nowX = 210 + (t - start) / 60000 * PX_PER_MIN;
  return `<div class="guide"><div class="detail" id="detail">${detailHtml(null)}</div>
    <div class="grid" id="grid"><div class="times"><div class="corner"></div>${times}</div>${body}
    <div class="nowline" style="left:${nowX}px;height:${28 + rows.length * 52}px"></div></div></div>`;
}

function detailHtml(sel) {
  if (!sel) return `<div class="eyebrow">Guide</div><div class="muted">Times are this Mac's. Point at a programme to read about it; click to watch the channel.</div>`;
  const { ch, p } = sel;
  return `<div class="eyebrow">${esc(ch.name)} · ${F.time(p.s)}–${F.time(p.e)}${p.c ? " · " + esc(p.c) : ""}</div><b>${esc(p.t)}</b>${p.d ? `<div class="d">${esc(p.d)}</div>` : ""}`;
}

function afterGuide() {
  const grid = document.getElementById("grid");
  if (!grid) return;
  grid.scrollLeft = 0;
  grid.addEventListener("mouseover", (e) => {
    const c = e.target.closest(".cell[data-p]");
    if (!c || !guideState) return;
    const ch = guideState.byKey.get(c.dataset.key);
    const progs = guideState.sched[c.dataset.key];
    const p = Array.isArray(progs) ? progs.filter((x) => x.e > guideState.start)[+c.dataset.p] : null;
    if (ch && p) document.getElementById("detail").innerHTML = detailHtml({ ch, p });
  });
}

// Favourites: channels with now and next, or their own guide; radio; recently watched.
function renderFavourites() {
  const d = S.fav;
  const v = S.view;
  const lib = S.init.library;
  const head = `<div class="eyebrow">Favourites</div><h1>Your channels and stations</h1>`;
  if (!d) { $view.innerHTML = head + `<div class="empty">…</div>`; return; }
  const t = Date.now();
  if (!d.channels.length && !lib.favRadio.length && !lib.recents.length) {
    $view.innerHTML = head + `<div class="empty">Nothing here yet. Click the star by any channel or station to keep it here.<br><br>
      <button class="btn primary" data-act="go-tv">${F.icon("globe")}Pick a part of the world</button></div>`;
    return;
  }
  const from = { kind: "favourites" };
  const seg = `<div class="toolbar"><div class="seg"><button class="${v.tab !== "guide" ? "on" : ""}" data-act="tab" data-tab="channels">Channels</button><button class="${v.tab === "guide" ? "on" : ""}" data-act="tab" data-tab="guide">Guide</button></div>
    <span class="faint">${d.channels.length} TV ${d.channels.length === 1 ? "channel" : "channels"} · ${lib.favRadio.length} radio</span></div>`;
  if (v.tab === "guide") {
    $view.classList.add("fill");
    $view.innerHTML = head + seg + (d.channels.length ? guideGrid(d.channels, d.sched, from) : `<div class="empty">No TV favourites yet.</div>`);
    afterGuide();
    return;
  }
  const cards = d.channels.map((ch) => {
    const [now, next] = F.nowNext(d.sched[ch.key], t);
    const p = ch.place || place(ch.country);
    return `<div role="button" class="card${S.health[ch.key] === 0 ? " dead" : ""}" data-key="${esc(ch.key)}" data-act="play" data-from="${fromAttr(from)}">
      ${F.logo(ch.logo, ch.name)}<span class="t"><b>${esc(ch.name)}</b><span class="where">${p.flag || ""} ${esc(p.name)}${p.tz ? " · " + F.clock(p.tz) : ""}</span>
      ${now ? `<span class="nowt">${esc(now.t)}</span><div class="bar"><i style="width:${Math.round(F.progress(now, t) * 100)}%"></i></div>` : `<span class="next">${d.sched[ch.key] === "ranOut" ? "No guide right now" : "No guide for this channel"}</span>`}
      ${next ? `<span class="next">Next ${F.time(next.s)} · ${esc(next.t)}</span>` : ""}</span>${F.star(true, `data-act="fav" data-fav="${esc(ch.key)}"`)}</div>`;
  }).join("");
  const radios = lib.favRadio.map((st) => stationRow(st, lib.favRadio, "Favourites")).join("");
  const recents = (lib.recents || []).slice(0, 12).map((r) => {
    if (r.ch) return tile(r.ch, d.sched[r.ch.key], t, { kind: "country", code: r.ch.country });
    if (r.radio) return stationRow(r.radio, [r.radio], "");
    return "";
  }).join("");
  $view.innerHTML = head + seg +
    (cards ? `<div class="favs">${cards}</div>` : `<div class="faint">No TV favourites yet.</div>`) +
    (radios ? `<h2>Radio</h2><div class="stations">${radios}</div>` : "") +
    (recents ? `<h2>Recently watched</h2><div class="tiles">${recents}</div>` : "");
}

// Radio: a country's stations, with genres.
function renderRadioCountry(code) {
  const d = S.radio[code];
  const p = place(code);
  const v = S.view;
  if (!d) { $view.innerHTML = `${backlink("Back")}<div class="empty">Tuning in to ${esc(p.name)}…</div>`; return; }
  const genres = {};
  for (const s of d.stations) for (const g of s.genres) genres[g] = (genres[g] || 0) + 1;
  const list = v.genre ? d.stations.filter((s) => s.genres.indexOf(v.genre) >= 0) : d.stations;
  $view.innerHTML = `${backlink(regionName(code))}
    <div class="head"><span class="flag">${p.flag || ""}</span><div class="grow"><div class="eyebrow">Radio</div><h1>${esc(p.name)}</h1>
    <div class="sub">${d.stations.length} stations, most listened first${p.tz ? ` · ${F.clock(p.tz)} in ${esc(p.capital || p.name)}` : ""}</div></div></div>
    <div class="toolbar"><div class="cats"><button class="${!v.genre ? "on" : ""}" data-act="genre" data-genre="">All<span>${d.stations.length}</span></button>${Object.keys(genres).map((g) =>
      `<button class="${v.genre === g ? "on" : ""}" data-act="genre" data-genre="${esc(g)}">${esc(g)}<span>${genres[g]}</span></button>`).join("")}</div></div>
    ${d.error ? `<div class="empty">Radio Browser didn't answer. Try again in a moment.</div>` : `<div class="stations">${list.map((s) => stationRow(s, list, p.name)).join("")}</div>`}`;
}

let stationLists = [];
function stationRow(s, list, title) {
  const favs = S.init.library.favRadio || [];
  const fav = favs.some((x) => x.uuid === s.uuid);
  const li = stationLists.push({ list, title }) - 1;
  const meta = [s.genres && s.genres.length ? s.genres.slice(0, 2).join(", ") : (s.tags || []).slice(0, 3).join(", "), s.codec ? s.codec + (s.bitrate ? " " + s.bitrate + " kbps" : "") : ""].filter(Boolean).join(" · ");
  return `<div role="button" class="station" data-act="station" data-uuid="${esc(s.uuid)}" data-list="${li}">
    ${F.logo(s.favicon, s.name)}<span class="t"><b>${esc(s.name)}</b><span class="muted">${esc(meta) || "&nbsp;"}</span></span>
    ${F.star(fav, `data-act="fav-station" data-uuid="${esc(s.uuid)}" data-list="${li}"`)}</div>`;
}

// Search: places, channels, programmes, stations.
function renderSearch() {
  stationLists = [];
  $view.innerHTML = `<div class="eyebrow">Search</div><h1>Channels, programmes, stations and places</h1>
    <div class="searchbox">${F.icon("search")}<input id="q" placeholder="VTV, news, jazz, Hanoi…" value="${esc(S.q)}" autocomplete="off" spellcheck="false"></div>
    <div id="results"></div>`;
  const q = document.getElementById("q");
  q.focus();
  q.setSelectionRange(q.value.length, q.value.length);
  let timer = null;
  q.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      S.q = q.value.trim();
      S.search = null; S.searchRadio = null;
      if (S.q) F.send("search", { q: S.q });
      renderSearchResults();
    }, 250);
  });
  renderSearchResults();
}

function renderSearchResults() {
  const el = document.getElementById("results");
  if (!el) return;
  if (!S.q) { el.innerHTML = `<p class="faint">Names fold alike: “Ha Noi”, “Hà Nội” and “Hanoi” all find Vietnam's capital.</p>`; return; }
  const d = S.search;
  if (!d) { el.innerHTML = `<div class="empty">Looking…</div>`; return; }
  const t = Date.now();
  const keys = d.channels.map((c) => c.key);
  const from = { kind: "keys", keys, title: "“" + d.q + "”" };
  let html = "";
  if (d.places.length) html += `<h2>Places</h2><div class="countries">${d.places.map((p) =>
    `<button class="country" data-act="country" data-code="${p.code}"><span class="flag">${p.flag || ""}</span><span class="t"><b>${esc(p.name)}</b><span class="muted">${(S.init.tvCounts[p.code] || 0)} channels${p.capital ? " · " + esc(p.capital) : ""}</span></span></button>`).join("")}</div>`;
  if (d.channels.length) {
    const sched = {};
    for (const k in d.nowNext) sched[k] = Array.isArray(d.nowNext[k]) ? d.nowNext[k].filter(Boolean) : d.nowNext[k];
    html += `<h2>Channels</h2><div class="tiles">${d.channels.slice(0, 40).map((ch) => tile(ch, sched[ch.key], t, from)).join("")}</div>`;
  }
  if (d.programmes.length) html += `<h2>On TV</h2><div class="progs">${d.programmes.map((x) => {
    const live = x.p.s <= t && x.p.e > t;
    return `<button class="prog" data-act="play" data-key="${esc(x.key)}" data-from="${fromAttr({ kind: "country", code: x.ch.country })}">${F.logo(x.ch.logo, x.ch.name)}
      <span class="t"><b>${esc(x.p.t)}</b><span class="muted">${live ? `<span class="chip live">On now</span> ` : F.time(x.p.s) + " · "}${esc(x.ch.name)} · ${place(x.ch.country).flag || ""}</span></span></button>`;
  }).join("")}</div>`;
  if (S.searchRadio && S.searchRadio.length) html += `<h2>Radio</h2><div class="stations">${S.searchRadio.map((s) => stationRow(s, S.searchRadio, "Search")).join("")}</div>`;
  if (!html) html = S.searchRadio === null ? `<div class="empty">Looking…</div>` : `<div class="empty">Nothing found for “${esc(d.q)}”.</div>`;
  el.innerHTML = html;
  markPlaying();
}

function renderSettings() {
  const s = S.init.settings;
  const box = (name, label, help) => `<label><input type="checkbox" data-setting="${name}" ${s[name] ? "checked" : ""}><span>${label}<small>${help}</small></span></label>`;
  $view.innerHTML = `<div class="eyebrow">Settings</div><h1>Faraway</h1><div class="settings">
    ${box("captions", "Show subtitles and captions", "Many streams mark theirs as on; Faraway starts each channel without them unless this is on. The sidebar has a switch for the channel playing.")}
    ${box("showLocked", "Show channels locked to their country", "Some streams only play inside their own country (iptv-org marks them Geo-blocked).")}
    ${box("showPartTime", "Show part-time channels", "Channels that aren't on all day (iptv-org's Not 24/7).")}
    ${box("radioClicks", "Tell Radio Browser which stations I play", "Radio Browser ranks stations by plays and asks apps to report them. Nothing else is sent.")}
    <label><input type="checkbox" data-pref="openAtLaunch" ${S.init.settings.openAtLaunch ? "checked" : ""}><span>Open Faraway when IINA starts<small>Otherwise it's in IINA's Plugin menu: Faraway › Open Faraway (⌥⌘T).</small></span></label>
    <p><button class="btn" data-act="refresh">${F.icon("refresh")}Refresh the lists and guides now</button></p>
    <h2>Where it all comes from</h2>
    <p>TV channels: <a href="#" data-url="https://github.com/iptv-org/iptv">iptv-org</a> (public domain), with its blocklist respected and adult channels left out.
    Radio: <a href="#" data-url="https://www.radio-browser.info">Radio Browser</a>, a community station database with an open API.
    Programme guides: epgshare01.online, open-epg.com and i.mjh.nz, for personal viewing; the schedules belong to the broadcasters.
    Vietnam's guide from epgshare01 is labelled −0600 but is Vietnam time; Faraway reads it as +0700.</p>
    <p>Faraway hosts nothing: every stream plays straight from its source, and favourites stay on this Mac.
    It's an open-source app (MIT) inspired by famelack.com, not affiliated with it.</p></div>`;
}

// ---- What's playing ---------------------------------------------------------------------------------------------------

function renderNow() {
  const n = S.now;
  if (!n) { $now.hidden = true; return; }
  $now.hidden = false;
  const name = n.name || (n.ch && n.ch.name) || (n.station && n.station.name) || "";
  const logo = n.logo || (n.ch && n.ch.logo) || (n.station && n.station.favicon) || null;
  const stateText = n.state === "loading" ? `<span class="dot loading"></span>Tuning in…` : n.state === "off-air" ? `<span class="dot off"></span>Not on air right now`
    : `<span class="dot"></span>${n.kind === "radio" ? (n.title ? esc(n.title) : "Playing") : "Playing"}`;
  $now.innerHTML = `${F.logo(logo, name)}<div class="t"><b>${esc(name)}</b><div class="muted">${stateText}</div></div>
    <div class="ctl"><button data-act="player" data-cmd="prev" title="Previous channel (↑ in the player)">${F.icon("prev")}</button>
    <button data-act="player" data-cmd="next" title="Next channel (↓ in the player)">${F.icon("next")}</button>
    <button data-act="player" data-cmd="stop" title="Stop">${F.icon("stop")}</button></div>`;
}

function markPlaying() {
  const key = S.now && S.now.kind === "tv" ? S.now.key : null;
  for (const el of document.querySelectorAll(".tile")) el.classList.toggle("playing", !!key && el.dataset.key === key);
}

// ---- Clicks ---------------------------------------------------------------------------------------------------------------

document.addEventListener("click", (e) => {
  const link = e.target.closest("a[data-url]");
  if (link) { e.preventDefault(); F.send("open-url", { url: link.dataset.url }); return; }
  const el = e.target.closest("[data-act]");
  if (!el) return;
  const a = el.dataset.act;
  if (a === "fav" || a === "fav-country" || a === "fav-station") e.stopPropagation();
  switch (a) {
    case "back": goBack(); break;
    case "region": show({ v: "region", id: el.dataset.id, radio: S.view.radio }, true); break;
    case "country": show({ v: "country", code: el.dataset.code, tab: "channels" }, true); break;
    case "radio-country": show({ v: "radio-country", code: el.dataset.code }, true); break;
    case "tab": S.view.tab = el.dataset.tab; render(); break;
    case "cat": S.view.cat = el.dataset.cat || null; render(true); break;
    case "genre": S.view.genre = el.dataset.genre || null; render(true); break;
    case "play": F.send("play", { key: el.dataset.key, from: JSON.parse(el.dataset.from || "{}") }); break;
    case "station": {
      const l = stationLists[+el.dataset.list];
      const st = l.list.find((s) => s.uuid === el.dataset.uuid);
      if (st) F.send("play-station", { station: st, list: l.list, title: l.title });
      break;
    }
    case "fav": F.send("fav", { key: el.dataset.fav }); el.classList.toggle("on"); break;
    case "fav-country": F.send("fav-country", { code: el.dataset.code }); el.classList.toggle("on"); break;
    case "fav-station": {
      const l = stationLists[+el.dataset.list];
      const st = l.list.find((s) => s.uuid === el.dataset.uuid);
      if (st) { F.send("fav-station", { station: st }); el.classList.toggle("on"); }
      break;
    }
    case "player": F.send("player", { cmd: el.dataset.cmd }); break;
    case "refresh": F.send("refresh"); S.status = "Refreshing…"; renderStatus(); break;
    case "go-tv": S.back = []; show({ v: "parts" }); break;
  }
});

document.addEventListener("change", (e) => {
  const el = e.target;
  if (el.dataset.setting) F.send("setting", { name: el.dataset.setting, value: el.checked });
  if (el.dataset.pref) F.send("setting", { name: el.dataset.pref, value: el.checked });
});

document.addEventListener("keydown", (e) => {
  if ((e.key === "[" && e.metaKey) || (e.key === "Backspace" && e.target.tagName !== "INPUT") || (e.key === "ArrowLeft" && e.metaKey)) { e.preventDefault(); goBack(); }
  if (e.key === "f" && e.metaKey) { e.preventDefault(); S.back = []; show({ v: "search" }); }
});

// Clocks and progress bars move on their own.
setInterval(() => {
  const v = S.view.v;
  if (v === "country" && S.view.tab !== "guide") render(true);
  else if (v === "favourites" && S.view.tab !== "guide") render(true);
  else if (v === "region") render(true);
}, 60000);

show({ v: "parts" });
F.send("ready");
