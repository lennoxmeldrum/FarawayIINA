// Helpers shared by the Faraway window, the sidebar and the banner.
/* global iina */

const F = (window.F = {});

/** Messages from the plugin come as { j: "<JSON>" } (see global.js post()). */
F.on = function (name, f) {
  iina.onMessage(name, (d) => {
    let v = d;
    try { if (d && typeof d.j === "string") v = JSON.parse(d.j); } catch (e) { v = null; }
    try { f(v); } catch (e) { console.error(name, e); }
  });
};
F.send = function (name, data) { iina.postMessage(name, data || {}); };

F.esc = function (s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
};

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
F.time = function (ms) { return timeFmt.format(new Date(ms)); };
F.clock = function (tz) {
  if (!tz) return "";
  try { return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZone: tz }).format(new Date()); }
  catch (e) { return ""; }
};
F.minutesLeft = function (p, t) {
  const m = Math.max(0, Math.round((p.e - t) / 60000));
  return m >= 60 ? Math.floor(m / 60) + " h " + (m % 60) + " min left" : m + " min left";
};
F.progress = function (p, t) { return Math.max(0, Math.min(1, (t - p.s) / Math.max(1, p.e - p.s))); };

/** Now and next from a channel's programmes (sorted). */
F.nowNext = function (progs, t) {
  if (!Array.isArray(progs)) return [null, null];
  let now = null, next = null;
  for (const p of progs) {
    if (p.s <= t && p.e > t) now = p;
    else if (p.s >= t && !next) next = p;
  }
  return [now, next];
};

F.initials = function (name) {
  const words = String(name || "").replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || "?").substring(0, 3)).toUpperCase();
};

/**
 * A channel logo on its card. White logos with see-through backgrounds vanish on the light card, so each logo is looked
 * at once (when its server allows it) and gets a dark card when 40% or more of its visible pixels are near-white.
 */
const lightCache = new Map();
F.logo = function (url, name, size) {
  const style = size ? ` style="width:${size[0]}px;height:${size[1]}px"` : "";
  if (!url) return `<div class="logo"${style}><span class="initials" style="font-size:${size ? Math.round(size[1] * 0.32) : 14}px">${F.esc(F.initials(name))}</span></div>`;
  const known = lightCache.get(url);
  return `<div class="logo${known ? " dark" : ""}" data-name="${F.esc(name)}"${style}><img loading="lazy" data-logo="${F.esc(url)}" alt="" src="${F.esc(url)}"` +
    ` crossorigin="anonymous" onload="F.looked(this)" onerror="F.logoFailed(this)"></div>`;
};
F.looked = function (img) {
  const url = img.getAttribute("data-logo");
  if (lightCache.has(url)) { if (lightCache.get(url)) img.parentNode.classList.add("dark"); return; }
  try {
    const c = document.createElement("canvas");
    const w = 32, h = Math.max(1, Math.round(32 * img.naturalHeight / Math.max(1, img.naturalWidth)));
    c.width = w; c.height = h;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data;
    let visible = 0, white = 0, clear = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 40) { clear++; continue; }
      visible++;
      if (d[i] > 220 && d[i + 1] > 220 && d[i + 2] > 220) white++;
    }
    const light = clear > 0 && visible > 0 && white / visible >= 0.4;
    lightCache.set(url, light);
    if (light) img.parentNode.classList.add("dark");
  } catch (e) { lightCache.set(url, false); }
};
F.logoFailed = function (img) {
  if (img.hasAttribute("crossorigin")) {
    // The server doesn't allow a look at the pixels: show the logo without one.
    img.removeAttribute("crossorigin");
    img.onload = null;
    img.src = img.getAttribute("data-logo");
    return;
  }
  const card = img.parentNode;
  const name = card.getAttribute("data-name") || "";
  img.remove();
  card.insertAdjacentHTML("beforeend", `<span class="initials">${F.esc(F.initials(name))}</span>`);
};

/** Small line icons, drawn for Faraway. */
const P = {
  heart: '<path d="M12 20s-7-4.4-9.2-8.6C1.4 8.6 3.1 5 6.6 5c2 0 3.3 1.1 4.1 2.4h2.6C14.1 6.1 15.4 5 17.4 5c3.5 0 5.2 3.6 3.8 6.4C19 15.6 12 20 12 20z" transform="translate(0 -.5)"/>',
  tv: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M8 21h8M9 3l3 3 3-3"/>',
  radio: '<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M7 8 17 3"/><circle cx="15.5" cy="14" r="2.5"/><path d="M6 12h4M6 15h4"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r=".9" fill="currentColor"/><circle cx="15" cy="15" r=".9" fill="currentColor"/><circle cx="15" cy="9" r=".9" fill="currentColor"/><circle cx="9" cy="15" r=".9" fill="currentColor"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>',
  star: '<path d="m12 3.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  prev: '<path d="M7 5v14M19 5 9 12l10 7z"/>',
  next: '<path d="M17 5v14M5 5l10 7-10 7z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
  play: '<path d="M7 4.5v15L19.5 12z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3z"/>',
  cc: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M10.5 10.2a2.2 2.2 0 1 0 0 3.6M17 10.2a2.2 2.2 0 1 0 0 3.6"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  window: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/>',
};
F.icon = function (name, cls) {
  return `<svg class="${cls || ""}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${P[name] || ""}</svg>`;
};
F.star = function (on, attrs) {
  return `<button class="star${on ? " on" : ""}" ${attrs || ""} title="${on ? "Remove from Favourites" : "Add to Favourites"}">${F.icon("star")}</button>`;
};

F.quality = function (h) { return h ? `<span class="chip">${h >= 2000 ? "4K" : h + "p"}</span>` : ""; };
