// The channel catalogue, built from iptv-org's API lists (iptv-org.github.io/api, public domain).
// A port of Faraway's core/Catalog.kt: the same feeds, blocklist, quality and ordering rules.

const Names = require("./names.js");

const QUALITY_FEEDS = new Set(["sd", "hd", "fhd", "uhd", "4k", "hdr", "1080p", "720p", "576p", "480p"]);
const QUALITY_SUFFIX = /(HD|SD|FHD|UHD|4K)$/i;

/**
 * Builds the catalogue from the parsed lists. Each channel:
 * { key, id, name, country, countries, categories, languages, alt, logo, streams: [{ url, referrer, ua, height, geo, part }] }
 * key is "VTV1.vn", or "France24.fr@English" for a feed listed on its own.
 */
function build(lists) {
  const blocked = new Set((lists.blocklist || []).map((b) => b.channel).filter(Boolean));

  const chans = new Map();
  for (const o of lists.channels || []) {
    const id = o.id;
    if (!id || blocked.has(id) || o.is_nsfw || o.closed || o.replaced_by || !o.country) continue;
    chans.set(id, { name: o.name || id, country: o.country, categories: o.categories || [], alt: o.alt_names || [] });
  }

  const feedsBy = new Map();
  for (const o of lists.feeds || []) {
    if (!o.channel || !chans.has(o.channel) || !o.id) continue;
    let l = feedsBy.get(o.channel);
    if (!l) feedsBy.set(o.channel, (l = []));
    l.push({ id: o.id, name: o.name || o.id, main: !!o.is_main, areas: o.broadcast_area || [], languages: o.languages || [] });
  }

  // channel id → group ("" for the main listing) → streams
  const groups = new Map();
  for (const o of lists.streams || []) {
    if (!o.channel || !chans.has(o.channel) || !o.url) continue;
    const group = groupOf(o.feed, feedsBy.get(o.channel) || []);
    let byGroup = groups.get(o.channel);
    if (!byGroup) groups.set(o.channel, (byGroup = new Map()));
    let list = byGroup.get(group);
    if (!list) byGroup.set(group, (list = []));
    const labels = (o.labels || []).map((l) => String(l).toLowerCase());
    const m = o.quality ? /(\d+)/.exec(o.quality) : null;
    const s = { url: o.url };
    if (o.referrer) s.referrer = o.referrer;
    if (o.user_agent) s.ua = o.user_agent;
    if (m) s.height = parseInt(m[1], 10);
    if (labels.includes("geo-blocked")) s.geo = true;
    if (labels.includes("not 24/7")) s.part = true;
    list.push(s);
  }

  const logosBy = new Map();
  for (const o of lists.logos || []) {
    if (!o.channel || !groups.has(o.channel) || !o.url) continue;
    let l = logosBy.get(o.channel);
    if (!l) logosBy.set(o.channel, (l = []));
    l.push({ feed: o.feed || null, url: o.url, w: o.width || 0, h: o.height || 0, inUse: o.in_use !== false, svg: /svg/i.test(o.format || "") });
  }

  const out = [];
  for (const [chId, byGroup] of groups) {
    const c = chans.get(chId);
    const chFeeds = feedsBy.get(chId) || [];
    const several = byGroup.size > 1;
    const mainFeed = chFeeds.find((f) => f.main);
    for (const [group, list] of byGroup) {
      const members = chFeeds.filter((f) => groupOf(f.id, chFeeds) === group);
      let suffix = null;
      if (group) {
        const f = chFeeds.find((x) => x.id === group);
        suffix = f ? f.name : group;
      } else if (several && mainFeed && !QUALITY_FEEDS.has(mainFeed.id.toLowerCase())) suffix = mainFeed.name;

      // A feed made for other countries (BBC Earth · Czechia) is listed there, not at home; the main listing and feeds
      // for whole regions (France 24 · English) stay with the channel's own country.
      const areas = unique(members.flatMap((f) => f.areas.map(areaCountry).filter(Boolean)));
      const countries = [];
      if (!group || !areas.length || areas.includes(c.country)) countries.push(c.country);
      for (const a of areas) if (!countries.includes(a)) countries.push(a);

      const feedIds = new Set(members.map((f) => f.id));
      const ls = logosBy.get(chId) || [];
      let pick = ls.filter((l) => l.feed && feedIds.has(l.feed));
      if (!pick.length) pick = ls.filter((l) => !l.feed);
      if (!pick.length) pick = ls;
      pick = pick.slice().sort((a, b) => (b.inUse - a.inUse) || (a.svg - b.svg) || (logoScore(a.w, a.h) - logoScore(b.w, b.h)));

      const seen = new Set();
      const streams = order(list.filter((s) => (seen.has(s.url) ? false : (seen.add(s.url), true))));
      const ch = {
        key: group ? chId + "@" + group : chId,
        id: chId,
        name: suffix ? c.name + " · " + suffix : c.name,
        country: countries[0],
        categories: c.categories,
        languages: unique(members.flatMap((f) => f.languages)),
        streams,
      };
      if (countries.length > 1) ch.countries = countries;
      if (c.alt.length) ch.alt = c.alt;
      if (pick.length) ch.logo = pick[0].url;
      out.push(ch);
    }
  }

  const categories = {};
  for (const o of lists.categories || []) if (o.id && o.name) categories[o.id] = o.name;
  const languages = {};
  for (const o of lists.languages || []) if (o.code && o.name) languages[o.code] = o.name;
  return { channels: out, categories, languages };
}

/**
 * "" (the main listing) for no feed, the main feed and quality-only feeds; a feed that only adds a quality to another
 * ("EnglishHD", "UKHD") goes with that one; otherwise the feed's own id.
 */
function groupOf(feedId, feeds) {
  if (!feedId || QUALITY_FEEDS.has(feedId.toLowerCase())) return "";
  const feed = feeds.find((f) => f.id === feedId);
  if (feed && feed.main) return "";
  const base = feedId.replace(QUALITY_SUFFIX, "");
  if (base !== feedId && base) {
    const f = feeds.find((x) => x.id.toLowerCase() === base.toLowerCase());
    if (f) return groupOf(f.id, feeds);
  }
  return feedId;
}

/** c/VN → VN, s/US-CA → US; regions (r/…) and cities stay out of country lists. */
function areaCountry(area) {
  if (area.startsWith("c/")) return area.substring(2).toUpperCase();
  if (area.startsWith("s/")) return area.substring(2).split("-")[0].toUpperCase();
  return null;
}

/** Lower is better: a landscape logo about 300–600 px wide. */
function logoScore(w, h) {
  if (w <= 0 || h <= 0) return 5000;
  const size = w < 120 ? 600 - w : w > 1000 ? w - 1000 : Math.abs(450 - w) / 4;
  return size + (w >= h ? 0 : 200);
}

/** Best first: no DRM, then streams that work everywhere and all day, then the picture closest to 1080p. */
function order(list) {
  const drm = (s) => (/drm/i.test(s.url) ? 1 : 0);
  return list
    .map((s, i) => ({ s, i }))
    .sort((a, b) => drm(a.s) - drm(b.s) || (a.s.geo ? 1 : 0) - (b.s.geo ? 1 : 0) || (a.s.part ? 1 : 0) - (b.s.part ? 1 : 0) ||
      heightRank(a.s.height) - heightRank(b.s.height) || a.i - b.i)
    .map((x) => x.s);
}

function heightRank(h) {
  if (h == null) return 2;
  if (h === 1080) return 0;
  if (h >= 700 && h < 1080) return 1;
  if (h > 1080 && h <= 1440) return 3;
  if (h < 700) return 4;
  return 5;
}

function unique(a) { return Array.from(new Set(a)); }

/** All of a channel's countries. */
function countriesOf(ch) { return ch.countries || [ch.country]; }

/** Channels by country, each list in Faraway's order: the country's own first (by name, VTV2 before VTV10). */
function byCountry(channels) {
  const m = new Map();
  for (const ch of channels) for (const cc of countriesOf(ch)) {
    let l = m.get(cc);
    if (!l) m.set(cc, (l = []));
    l.push(ch);
  }
  for (const [cc, l] of m) l.sort((a, b) => (a.country === cc ? 0 : 1) - (b.country === cc ? 0 : 1) || Names.natural(a.name, b.name));
  return m;
}

/** Whole picture height for a channel: the best up to 1080p, else whatever it has. */
function height(ch) {
  const hs = ch.streams.map((s) => s.height).filter((h) => h);
  const ok = hs.filter((h) => h <= 1080);
  return ok.length ? Math.max.apply(null, ok) : hs[0] || null;
}

function geoBlocked(ch) { return ch.streams.length > 0 && ch.streams.every((s) => s.geo); }
function partTime(ch) { return ch.streams.length > 0 && ch.streams.every((s) => s.part); }

module.exports = { build, order, byCountry, countriesOf, height, geoBlocked, partTime, areaCountry };
