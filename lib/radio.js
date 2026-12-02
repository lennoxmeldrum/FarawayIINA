// Radio Browser (radio-browser.info): stations, genres and country counts. A port of Faraway's core/Radio.kt.

const API = "https://all.api.radio-browser.info";

/** Our genres, in the order they're listed, each with the tags that count for it. */
const GENRES = [
  ["News", ["news", "information", "current affairs", "tin tuc", "thoi su"]],
  ["Talk", ["talk", "talk radio", "spoken word", "public radio", "community"]],
  ["Pop", ["pop", "top 40", "hits", "chart", "contemporary", "adult contemporary", "vpop", "kpop", "j-pop", "mandopop"]],
  ["Rock", ["rock", "classic rock", "alternative", "indie", "metal", "punk"]],
  ["Jazz", ["jazz", "smooth jazz", "swing", "big band", "blues", "soul", "funk"]],
  ["Classical", ["classical", "opera", "baroque", "symphony", "orchestral"]],
  ["Dance", ["dance", "electronic", "edm", "house", "techno", "trance", "disco", "lounge", "chillout", "ambient"]],
  ["Hip-hop", ["hip hop", "hip-hop", "rap", "r&b", "rnb", "urban"]],
  ["Country and folk", ["country", "folk", "bluegrass", "americana", "bolero", "traditional"]],
  ["Oldies", ["oldies", "60s", "70s", "80s", "90s", "retro", "golden", "classic hits"]],
  ["World and Latin", ["latin", "salsa", "reggae", "world", "afrobeats", "bollywood", "arabic", "tropical"]],
  ["Religious", ["religious", "christian", "catholic", "gospel", "islamic", "quran", "buddhist", "worship"]],
  ["Sport", ["sport", "sports", "football", "soccer"]],
  ["Children", ["kids", "children", "family"]],
];

function genresOf(tags) {
  const t = new Set((tags || []).map((x) => x.trim().toLowerCase()));
  return GENRES.filter(([, words]) => words.some((w) => t.has(w))).map(([name]) => name);
}

/** Radio Browser writes the United Kingdom as GB; iptv-org (and so Faraway) as UK. */
function code(iso) { return String(iso).toUpperCase() === "GB" ? "UK" : String(iso).toUpperCase(); }
function iso(c) { return c === "UK" ? "GB" : c; }

/** Stations from a Radio Browser list, the same stream listed twice shown once (the more popular entry wins). */
function stations(list) {
  const out = [];
  for (const o of list || []) {
    const url = o.url_resolved || o.url;
    const name = (o.name || "").trim();
    if (!url || !name || o.lastcheckok === 0) continue;
    const tags = (o.tags || "").split(",").map((x) => x.trim()).filter(Boolean);
    out.push({
      uuid: o.stationuuid,
      name,
      url,
      country: code(o.countrycode || ""),
      tags,
      genres: genresOf(tags),
      codec: o.codec && o.codec !== "UNKNOWN" ? o.codec : null,
      bitrate: o.bitrate || 0,
      favicon: o.favicon || null,
      homepage: o.homepage || null,
      votes: o.votes || 0,
      clicks: o.clickcount || 0,
      languages: (o.language || "").split(",").map((x) => x.trim()).filter(Boolean),
    });
  }
  out.sort((a, b) => (b.clicks + b.votes) - (a.clicks + a.votes));
  const seen = new Set();
  return out.filter((s) => { const k = s.url.replace(/\/+$/, ""); if (seen.has(k)) return false; seen.add(k); return true; });
}

/** /json/countries → stations per country (iptv-org codes). */
function countryCounts(list) {
  const out = {};
  for (const o of list || []) {
    if (!o.iso_3166_1) continue;
    const c = code(o.iso_3166_1);
    out[c] = (out[c] || 0) + (o.stationcount || 0);
  }
  return out;
}

module.exports = { API, GENRES, genresOf, code, iso, stations, countryCounts };
