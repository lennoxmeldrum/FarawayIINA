// Reads XMLTV guides (the format every free guide uses). A port of Faraway's core/Xmltv.kt, written for whole files
// held in memory: it scans with indexOf rather than character by character, and can work in slices so IINA stays
// responsive while a big country file is read.

/**
 * "20261128190000 -0600" → epoch milliseconds; null when it can't be read. A fix ({ whenLabelled, use }) reads a
 * known-wrong zone as another: epgshare01's VN1 writes Vietnam clock times with its server's zone (-0600).
 */
function time(s, fix) {
  if (!s) return null;
  const t = String(s).trim();
  if (t.length < 14) return null;
  const y = +t.substring(0, 4), mo = +t.substring(4, 6), d = +t.substring(6, 8);
  const h = +t.substring(8, 10), mi = +t.substring(10, 12), se = +t.substring(12, 14);
  if ([y, mo, d, h, mi, se].some((n) => isNaN(n))) return null;
  let zone = t.substring(14).trim() || "+0000";
  if (fix && zone === fix.whenLabelled) zone = fix.use;
  const m = /^([+-])(\d\d):?(\d\d)$/.exec(zone);
  if (!m) return null;
  const off = (m[1] === "-" ? -1 : 1) * (parseInt(m[2], 10) * 60 + parseInt(m[3], 10));
  return Date.UTC(y, mo - 1, d, h, mi, se) - off * 60000;
}

const ATTR = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function attrs(tag) {
  const out = {};
  ATTR.lastIndex = 0;
  let m;
  while ((m = ATTR.exec(tag))) out[m[1]] = decode(m[2] != null ? m[2] : m[3]);
  return out;
}

/** Entities and CDATA. */
function decode(s) {
  if (!s) return s;
  if (s.indexOf("<![CDATA[") >= 0) s = s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  if (s.indexOf("&") < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (all, e) => {
    switch (e) {
      case "amp": return "&";
      case "lt": return "<";
      case "gt": return ">";
      case "quot": return "\"";
      case "apos": return "'";
    }
    const code = e[1] === "x" || e[1] === "X" ? parseInt(e.substring(2), 16) : parseInt(e.substring(1), 10);
    try { return String.fromCodePoint(code); } catch (err) { return all; }
  });
}

/** The text of the first <name …>…</name> in an element's body, or null. (Searching the body, not the whole file,
 * keeps a missing <desc> from scanning to the end of the file.) */
function firstText(body, name) {
  const open = body.indexOf("<" + name);
  if (open < 0) return null;
  const gt = body.indexOf(">", open);
  if (gt < 0) return null;
  if (body[gt - 1] === "/") return "";
  const close = body.indexOf("</" + name + ">", gt);
  if (close < 0) return null;
  return decode(body.substring(gt + 1, close)).trim();
}

/** Every <channel id="…"> with its display names. */
function channels(xml) {
  const out = [];
  let pos = 0;
  for (;;) {
    const open = xml.indexOf("<channel", pos);
    if (open < 0) break;
    const gt = xml.indexOf(">", open);
    if (gt < 0) break;
    const c = xml[open + 8];
    if (c !== " " && c !== "\t" && c !== "\n" && c !== "\r") { pos = gt; continue; }
    const a = attrs(xml.substring(open, gt));
    const close = xml[gt - 1] === "/" ? gt : xml.indexOf("</channel>", gt);
    const end = close < 0 ? gt : close;
    const names = [];
    let p = gt;
    for (;;) {
      const dn = xml.indexOf("<display-name", p);
      if (dn < 0 || dn >= end) break;
      const dgt = xml.indexOf(">", dn);
      const dclose = xml.indexOf("</display-name>", dgt);
      if (dgt < 0 || dclose < 0 || dclose > end) break;
      const n = decode(xml.substring(dgt + 1, dclose)).trim();
      if (n) names.push(n);
      p = dclose;
    }
    if (a.id) out.push({ id: a.id, names });
    pos = end + 1;
  }
  return out;
}

/**
 * Scans programmes, calling onProgramme(channelId, { start, stop, title, desc, category }) for channels keep() accepts
 * that overlap [from, until). Works in slices of about budgetMs (0: all at once) and calls done() at the end.
 */
function programmes(xml, opts, onProgramme, done) {
  const keep = opts.keep, fix = opts.fix || null;
  const from = opts.from != null ? opts.from : -Infinity, until = opts.until != null ? opts.until : Infinity;
  const budget = opts.budgetMs || 0;
  const later = opts.later || ((f) => setTimeout(f, 0));
  let pos = 0;
  function step() {
    const t0 = Date.now();
    let n = 0;
    for (;;) {
      if (budget && (++n & 127) === 0 && Date.now() - t0 > budget) return later(step);
      const open = xml.indexOf("<programme", pos);
      if (open < 0) { pos = xml.length; break; }
      const gt = xml.indexOf(">", open);
      if (gt < 0) { pos = xml.length; break; }
      const selfClosing = xml[gt - 1] === "/";
      const close = selfClosing ? gt : xml.indexOf("</programme>", gt);
      if (close < 0) { pos = xml.length; break; }
      pos = close + 1;
      if (selfClosing) continue;
      const a = attrs(xml.substring(open, gt));
      const ch = a.channel;
      if (!ch || !keep(ch)) continue;
      const start = time(a.start, fix);
      if (start == null) continue;
      const stop = time(a.stop, fix) || start + 30 * 60000;
      if (stop <= from || start >= until) continue;
      const body = xml.substring(gt + 1, close);
      const title = firstText(body, "title");
      if (!title) continue;
      const p = { start, stop, title };
      const desc = firstText(body, "desc");
      if (desc) p.desc = desc;
      const cat = firstText(body, "category");
      if (cat) p.category = cat;
      onProgramme(ch, p);
    }
    if (done) done();
  }
  step();
}

module.exports = { time, decode, channels, programmes };
