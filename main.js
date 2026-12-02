// Faraway for IINA: the main entry, loaded in every IINA player window. In the window Faraway plays channels in, it
// plays them (a channel's streams one after another, quietly), changes channel with Up and Down, shows a banner with
// what's on, and keeps the Faraway tab in the sidebar: now and next, today's guide and the channel list. In any other
// window the tab just offers to open Faraway.

const { console, core, mpv, event, sidebar, overlay, input, menu, utils } = iina;
const G = iina.global;

const managed = G.getLabel() === "faraway";

// When every stream of a channel has failed (or the one playing drops), mpv moves on to this dark picture instead of
// stopping, so IINA neither closes the window nor shows "Cannot open file". Faraway then says "Not on air right now".
// It's a tiny night-sky gradient in PPM, a text image format, written here once (mpv scales it up smoothly), and shown
// with no end. (mpv refuses av://lavfi pictures from playlists, and IINA's file API writes text more easily than bytes.)
const OFF_AIR = "@tmp/faraway-off-air.ppm";
function offAirPath() {
  if (!iina.file.exists(OFF_AIR)) {
    const top = [16, 28, 51], bottom = [7, 12, 22], w = 16, h = 9;
    let ppm = "P3\n" + w + " " + h + "\n255\n";
    for (let y = 0; y < h; y++) {
      const t = y / (h - 1);
      const px = top.map((c, i) => Math.round(c + (bottom[i] - c) * t)).join(" ");
      ppm += Array(w).fill(px).join(" ") + "\n";
    }
    iina.file.write(OFF_AIR, ppm);
  }
  return utils.resolvePath(OFF_AIR);
}

let testMode = false;    // tools/snapshots.sh: muted, and the window floats so web views keep painting
let state = null;        // { kind, channel | station, list, sched, nowNext, phase, entries, surprise, tries }
let captions = false;    // the Settings choice; each channel starts with it
let captionsNow = false; // this channel's switch
let opened = false;      // the window has had its first file
let pending = null;      // entries waiting for the window to open
let watchdog = null;
let sidebarReady = false, overlayReady = false;
let bannerTimer = null;

// ---- Messages ---------------------------------------------------------------------------------------------------------

/** To a web view: one JSON string, with ` and $ escaped (IINA hands it to the page inside a template literal). */
function send(view, name, obj) {
  view.postMessage(name, { j: JSON.stringify(obj === undefined ? null : obj).replace(/`/g, "\\u0060").replace(/\$/g, "\\u0024") });
}
function toSidebar(name, obj) { if (sidebarReady) send(sidebar, name, obj); }
function toOverlay(name, obj) {
  if (!overlayReady) return;
  // IINA's sidebar lies over the left of the picture: the overlay keeps its cards beside it while Faraway's tab shows.
  // (Neither core.window.sidebar nor the page's visibility reports a plugin tab; Faraway knows when it opened it.)
  if (sidebarVisible !== overlaySide) { overlaySide = sidebarVisible; send(overlay, "layout", { side: sidebarVisible }); }
  send(overlay, name, obj);
}
let overlaySide = null;
let sidebarVisible = false;
// Sent from a fresh timer, never from inside a call: see toPlayer() in global.js (re-entering the other script's
// JavaScriptCore VM mid-call crashes IINA).
function toGlobal(name, data) { setTimeout(() => G.postMessage(name, data || {}), 0); }

function on(name, f) {
  G.onMessage(name, (data) => { try { f(data || {}); } catch (e) { console.error(name + ": " + e + "\n" + (e && e.stack)); } });
}

// ---- Playing ------------------------------------------------------------------------------------------------------------

/** mpv's per-file options, each value length-prefixed (%n%) so commas and quotes in it can't break the list. */
function opts(o) {
  return Object.keys(o).filter((k) => o[k] !== undefined && o[k] !== null)
    .map((k) => k + "=%" + utf8Length(String(o[k])) + "%" + o[k]).join(",");
}
function utf8Length(s) { return unescape(encodeURIComponent(s)).length; }

function entriesFor(state) {
  const out = [];
  if (state.kind === "tv") {
    const ch = state.channel;
    for (const s of ch.streams) {
      // aid=auto and no resume: IINA's "resume playback" remembers settings per file, and the dark picture's would
      // otherwise carry over (a station once loaded with no audio track and failed).
      const o = { "force-media-title": ch.name, aid: "auto", "resume-playback": "no" };
      if (s.ua) o["user-agent"] = s.ua;
      if (s.referrer) o.referrer = s.referrer;
      if (!captionsNow) o.sid = "no";
      out.push({ url: s.url, opts: o });
    }
  } else {
    out.push({ url: state.station.url, opts: { "force-media-title": state.station.name, sid: "no", aid: "auto", "resume-playback": "no" } });
  }
  out.push({ url: offAirPath(), opts: { "force-media-title": state.kind === "tv" ? state.channel.name : state.station.name, "image-display-duration": "inf", "resume-playback": "no" } });
  return out;
}

function load(entries) {
  if (!opened) {
    // The first file opens the window: the dark picture, which the channel replaces as soon as it has loaded.
    opened = true;
    pending = entries;
    mpv.set("image-display-duration", "inf");
    core.open(offAirPath());
    return;
  }
  entries.forEach((e, i) => mpv.command("loadfile", [e.url, i === 0 ? "replace" : "append", "-1", opts(e.opts)]));
}

/**
 * IINA sizes a new window to its first picture, and the dark picture Faraway opens with is tiny, so the window is set to
 * a comfortable size in the middle of its screen (once, while it's still small; the user's own size is kept after).
 */
function comfortableWindow(aspect) {
  try {
    const f = core.window.frame;
    if (!f || f.width >= 640) return;
    const screens = core.window.screens || [];
    const sc = (screens.find((x) => x.current) || screens.find((x) => x.main) || {}).frame;
    const w = 1024, h = Math.round(w / (aspect > 0.5 && aspect < 4 ? aspect : 16 / 9));
    const x = sc ? sc.x + Math.round((sc.width - w) / 2) : f.x;
    const y = sc ? sc.y + Math.round((sc.height - h) / 2) : f.y;
    core.window.frame = { x, y, width: w, height: h };
  } catch (e) { console.warn("window size: " + e); }
  // WebKit stops painting web views in a window that's completely covered (the Faraway window is bigger), which left
  // the sidebar and banner blank in test pictures; in tests the player floats instead.
  if (testMode) try { core.window.ontop = true; } catch (e) { /* not loaded yet */ }
}

function start(s) {
  state = s;
  captionsNow = captions;
  state.phase = "loading";
  hideOffAir();
  state.entries = entriesFor(state);
  load(state.entries);
  armWatchdog();
  tellNow();
  render();
  showBanner();
}

/** A stream that shows nothing for 15 seconds gives way to the next one. */
function armWatchdog() {
  clearTimeout(watchdog);
  watchdog = setTimeout(() => {
    if (!state || state.phase !== "loading") return;
    const pos = mpv.getNumber("playlist-pos");
    if (pos >= 0 && pos < state.entries.length - 1) {
      console.log("nothing for 15 s from stream " + (pos + 1) + "; next");
      mpv.command("playlist-next", ["force"]);
      armWatchdog();
    }
  }, 15000);
}

function playlistMoved() {
  if (!state || !state.entries || pending) return;
  const pos = mpv.getNumber("playlist-pos");
  const last = state.entries.length - 1;
  if (pos === last && state.phase !== "off-air") {
    // Nothing played (or the one playing dropped and the others didn't answer).
    clearTimeout(watchdog);
    if (state.surprise && (state.tries || 0) < 5) {
      state.tries = (state.tries || 0) + 1;
      toGlobal("now", { kind: "tv", key: state.channel.key, state: "off-air", vm: false });
      toGlobal("surprise", {});
      return;
    }
    state.phase = "off-air";
    tellNow();
    render();
    showOffAir();
  } else if (pos >= 0 && pos < last) {
    // Another of the channel's streams: give it its 15 seconds.
    if (state.phase !== "loading") { state.phase = "loading"; render(); }
    armWatchdog();
  }
}

function started() {
  if (!state || state.phase === "playing" || pending) return;
  if ((mpv.getString("path") || "").indexOf("faraway-off-air") >= 0) return; // the dark picture isn't a channel
  const pos = mpv.getNumber("playlist-pos");
  if (pos < 0 || pos >= state.entries.length - 1) return;
  state.phase = "playing";
  state.stream = pos;
  if (state.kind === "tv") comfortableWindow(mpv.getNumber("video-params/aspect"));
  clearTimeout(watchdog);
  hideOffAir();
  tellNow();
  render();
  // Radio Browser and the stream's own titles: the station's song.
  if (state.kind === "radio") titleChanged();
}

function tellNow() {
  if (!state) return;
  if (state.kind === "tv") toGlobal("now", { kind: "tv", key: state.channel.key, state: state.phase, name: state.channel.name, logo: state.channel.logo || null });
  else toGlobal("now", { kind: "radio", station: stationLite(state.station), state: state.phase, title: state.songTitle || "", name: state.station.name, logo: state.station.favicon || null });
}

function stationLite(s) {
  const o = Object.assign({}, s);
  delete o.place; delete o.fav; delete o.flag;
  return o;
}

function titleChanged() {
  if (!state || state.kind !== "radio") return;
  const t = mpv.getString("metadata/by-key/icy-title") || "";
  if (t !== state.songTitle) {
    state.songTitle = t;
    tellNow();
    render();
  }
}

/** Up and Down: the previous or next channel in the list it came from. */
function zap(step) {
  if (!state || !state.list || !state.list.items.length) return;
  const n = state.list.items.length;
  state.list.index = ((state.list.index + step) % n + n) % n;
  const item = state.list.items[state.list.index];
  if (state.kind === "tv") {
    // Shown at once from what the list knows; the channel's streams and guide come from the global entry.
    pendingZap = item.key;
    toGlobal("zap", { key: item.key });
    state.channel = Object.assign({}, item, { streams: [] });
    state.phase = "loading";
    showBanner();
    render();
  } else {
    start(Object.assign({}, state, { station: item, songTitle: "" }));
    toGlobal("now", { kind: "radio", station: stationLite(item), state: "loading", name: item.name });
  }
}
let pendingZap = null;

function setCaptions(onOff) {
  captionsNow = onOff;
  if (onOff) {
    const subs = (core.subtitle.tracks || []);
    if (subs.length) core.subtitle.id = subs[0].id;
  } else mpv.set("sid", "no");
  render();
}

// ---- The banner and "Not on air right now" (the overlay) ----------------------------------------------------------

function showBanner() {
  if (!state || state.kind === "radio") return;
  clearTimeout(bannerTimer);
  toOverlay("banner", bannerData());
  bannerTimer = setTimeout(() => toOverlay("hide-banner", {}), 6000);
}

function bannerData() {
  const l = state.list || { items: [], index: 0, title: "" };
  if (state.kind === "tv") {
    const ch = state.channel;
    const progs = (state.sched || {})[ch.key];
    return { kind: "tv", name: ch.name, logo: ch.logo || null, flag: ch.flag || (ch.place && ch.place.flag) || "", tz: ch.place ? ch.place.tz : null,
      height: ch.height || null, progs: Array.isArray(progs) ? progs : null, ranOut: progs === "ranOut", pos: (l.index + 1) + " of " + l.items.length + (l.title ? " in " + l.title : "") };
  }
  const st = state.station;
  return { kind: "radio", name: st.name, logo: st.favicon || null, flag: st.flag || (st.place && st.place.flag) || "", title: state.songTitle || "", pos: (l.index + 1) + " of " + l.items.length };
}

/** Radio has no picture: a card with the station, its country and the song stays over the dark area. */
function radioCard() {
  if (!state || state.kind !== "radio") return toOverlay("hide-radio", {});
  const st = state.station;
  toOverlay("radio", { name: st.name, logo: st.favicon || null, flag: st.flag || (st.place && st.place.flag) || "",
    where: st.place ? st.place.name : "", tz: st.place ? st.place.tz : null, title: state.songTitle || "", phase: state.phase,
    genres: (st.genres || []).slice(0, 3) });
}

function showOffAir() {
  overlay.setClickable(true);
  toOverlay("off-air", { name: state.kind === "tv" ? state.channel.name : state.station.name, radio: state.kind === "radio" });
}
function hideOffAir() {
  overlay.setClickable(false);
  toOverlay("hide-off-air", {});
}

// ---- The sidebar ------------------------------------------------------------------------------------------------------

function render() {
  radioCard();
  if (!sidebarReady) return;
  const theme = core.getTheme ? core.getTheme() : null;
  if (!state) return toSidebar("render", { managed, empty: true, theme });
  const tracks = state.kind === "tv" ? (core.subtitle.tracks || []).length : 0;
  toSidebar("render", {
    managed, theme, kind: state.kind, phase: state.phase,
    channel: state.channel || null, station: state.station || null, songTitle: state.songTitle || "",
    list: state.list, sched: state.sched || {}, nowNext: state.nowNext || {},
    captions: { available: tracks > 0, on: captionsNow }, sleepAt: sleepAt,
  });
}

// ---- Sleep timer (radio) -----------------------------------------------------------------------------------------------

let sleepAt = 0, sleepTimer = null;
function setSleep(minutes) {
  clearTimeout(sleepTimer);
  sleepAt = minutes ? Date.now() + minutes * 60000 : 0;
  if (minutes) sleepTimer = setTimeout(fadeOut, minutes * 60000);
  render();
}
function fadeOut() {
  const v0 = core.audio.volume;
  let step = 0;
  const t = setInterval(() => {
    step++;
    core.audio.volume = Math.max(0, v0 * (1 - step / 30));
    if (step >= 30) {
      clearInterval(t);
      core.pause();
      core.audio.volume = v0;
      sleepAt = 0;
      render();
    }
  }, 1000);
}

// ---- Messages from the global entry --------------------------------------------------------------------------------

on("play", (d) => {
  if (d.settings) captions = !!d.settings.captions;
  if (d.test) { testMode = true; mpv.set("mute", true); }
  const s = { kind: d.kind, list: d.list, sched: d.sched || {}, nowNext: d.nowNext || {}, surprise: !!d.surprise, tries: state && d.surprise ? state.tries : 0 };
  if (d.kind === "tv") s.channel = d.channel; else s.station = d.station;
  start(s);
  if (!shownSidebar) { shownSidebar = true; setTimeout(() => { sidebar.show(); sidebarVisible = true; }, 1200); }
});
let shownSidebar = false;

on("zapped", (d) => {
  if (!state || state.kind !== "tv" || !d.channel || d.channel.key !== pendingZap) return;
  pendingZap = null;
  state.sched = Object.assign({}, state.sched, d.sched || {});
  start(Object.assign({}, state, { channel: d.channel, surprise: false, tries: 0 }));
  askNowNext();
});

on("sched", (d) => {
  if (!state) return;
  state.sched = Object.assign({}, state.sched, d.sched || {});
  state.nowNext = Object.assign({}, state.nowNext, d.nowNext || {});
  render();
});

on("guide-changed", () => askNowNext(true));
on("fav", (d) => { if (state && state.channel && state.channel.key === d.key) { state.channel.fav = d.on; render(); } });
on("settings", (d) => { captions = !!d.captions; });
on("command", (d) => {
  if (d.cmd === "next") zap(1);
  else if (d.cmd === "prev") zap(-1);
  else if (d.cmd === "stop") core.stop();
  else if (d.cmd === "show") core.window.miniaturized = false;
  else if (d.cmd === "banner") { showBanner(); clearTimeout(bannerTimer); } // tests: keep it up for a picture
  else if (d.cmd === "sidebar") { sidebar.show(); sidebarVisible = true; toSidebar("tab", { tab: d.tab }); }
});

function askNowNext(withCurrent) {
  if (!state || !state.list) return;
  const keys = state.list.items.map((x) => x.key).filter(Boolean);
  toGlobal("sched", { keys: withCurrent && state.channel && state.channel.key ? [state.channel.key] : [], nowNext: keys });
}

// ---- IINA events --------------------------------------------------------------------------------------------------------

event.on("iina.window-loaded", () => {
  sidebar.loadFile("ui/sidebar.html");
  attachViewHandlers(sidebar);
  if (managed) {
    overlay.loadFile("ui/overlay.html");
    // IINA marks the overlay loaded only after loadFile() returns (on the next turn of the main queue), ignores
    // onMessage() and show() until then, and creates it hidden. So a moment later: attach the handlers, show it
    // (transparent, letting clicks through until "Not on air") and ask the page to say it's ready.
    overlayKick(0);
  }
});

if (managed) {
  event.on("mpv.file-loaded", () => {
    if (pending) {
      const e = pending;
      pending = null;
      comfortableWindow(16 / 9);
      load(e);
      return;
    }
  });
  event.on("mpv.playback-restart", started);
  event.on("mpv.playlist-pos.changed", playlistMoved);
  event.on("mpv.metadata.changed", titleChanged);
  event.on("mpv.track-list.changed", () => render());
  event.on("iina.window-will-close", () => {
    clearTimeout(watchdog);
    toGlobal("now", { state: "stopped" });
    toGlobal("closed", {});
    state = null;
  });

  // Up and Down change channel here (IINA's volume keys everywhere else); Page Up and Page Down too.
  const chan = (step) => () => { if (!state) return false; zap(step); return true; };
  input.onKeyDown("UP", chan(-1), input.PRIORITY_HIGH);
  input.onKeyDown("DOWN", chan(1), input.PRIORITY_HIGH);
  input.onKeyDown("PGUP", chan(-1), input.PRIORITY_HIGH);
  input.onKeyDown("PGDWN", chan(1), input.PRIORITY_HIGH);

  menu.addItem(menu.item("Previous Channel", () => zap(-1), { keyBinding: "Meta+UP" }));
  menu.addItem(menu.item("Next Channel", () => zap(1), { keyBinding: "Meta+DOWN" }));
  menu.addItem(menu.item("What's On", () => showBanner(), { keyBinding: "Meta+i" }));
}

/**
 * Until the overlay page says it's ready: (again) attach its handlers, show it and say hello, every second for a while.
 * IINA ignores these until it has marked the overlay loaded, which can take a moment on a busy Mac.
 */
function overlayKick(tries) {
  setTimeout(() => {
    if (overlayReady) return;
    attachViewHandlers(overlay);
    overlay.show();
    overlay.postMessage("hello", {});
    if (tries === 5) console.log("the overlay hasn't answered yet");
    if (tries < 20) overlayKick(tries + 1);
  }, tries ? 1000 : 300);
}

// From the sidebar and the overlay. IINA's loadFile() clears the handlers registered before it, so they're attached
// right after each view is loaded.
const viewHandlers = { sidebar: [], overlay: [] };
function onView(view, name, f) { viewHandlers[view === sidebar ? "sidebar" : "overlay"].push([name, f]); }
function attachViewHandlers(view) {
  for (const [name, f] of viewHandlers[view === sidebar ? "sidebar" : "overlay"]) {
    view.onMessage(name, (data) => { try { f(data || {}); } catch (e) { console.error(name + ": " + e + "\n" + (e && e.stack)); } });
  }
}
onView(sidebar, "ready", () => { sidebarReady = true; render(); if (state) askNowNext(); });

onView(sidebar, "watch", (d) => {
  if (!state || !state.list) return;
  const i = state.list.items.findIndex((x) => (x.key && x.key === d.key) || (x.uuid && x.uuid === d.uuid));
  if (i >= 0) zap(i - state.list.index);
});
onView(sidebar, "fav", () => {
  if (!state) return;
  if (state.kind === "tv") toGlobal("fav", { key: state.channel.key });
  else { state.station.fav = !state.station.fav; toGlobal("fav", { station: stationLite(state.station) }); render(); }
});
onView(sidebar, "captions", (d) => setCaptions(!!d.on));
onView(sidebar, "sleep", (d) => setSleep(d.minutes || 0));
onView(sidebar, "open-window", () => toGlobal("open-window", {}));
onView(sidebar, "surprise", () => toGlobal("surprise", {}));
onView(sidebar, "retry", () => { if (state) start(Object.assign({}, state)); });
onView(sidebar, "zap", (d) => zap(d.step || 1));
onView(overlay, "ready", () => {
  if (overlayReady) return;
  overlayReady = true;
  overlay.show();
  radioCard();
  if (state && state.phase === "off-air") showOffAir();
});
onView(overlay, "retry", () => { if (state) { hideOffAir(); start(Object.assign({}, state)); } });
onView(overlay, "next", () => { hideOffAir(); zap(1); });

toGlobal("hello", { managed });
