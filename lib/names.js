// Names: comparing, folding and matching channel and place names. A port of Faraway's core/Names.kt.
// Plain CommonJS so IINA's require() and Node's tests both load it.

/** "VTV2" before "VTV10": runs of digits compare as numbers, the rest without case. */
function natural(a, b) {
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    const ca = a[i], cb = b[j];
    if (isDigit(ca) && isDigit(cb)) {
      const si = i, sj = j;
      while (i < a.length && isDigit(a[i])) i++;
      while (j < b.length && isDigit(b[j])) j++;
      const na = a.substring(si, i).replace(/^0+/, ""), nb = b.substring(sj, j).replace(/^0+/, "");
      if (na.length !== nb.length) return na.length - nb.length;
      if (na !== nb) return na < nb ? -1 : 1;
    } else {
      const la = ca.toLowerCase(), lb = cb.toLowerCase();
      if (la !== lb) return la < lb ? -1 : 1;
      i++; j++;
    }
  }
  return (a.length - i) - (b.length - j);
}

function isDigit(c) { return c >= "0" && c <= "9"; }

const MARK = /\p{Mn}/u;
const WORDCHAR = /[\p{L}\p{N}]/u;

/** Lower case, no accents (đ → d), only letters, digits and single spaces: "Hà Nội" and "Ha Noi" fold alike. */
function fold(s) {
  if (!s) return "";
  const n = String(s).replace(/đ/g, "d").replace(/Đ/g, "D").normalize("NFD");
  let out = "";
  let space = false;
  for (const ch of n) {
    if (MARK.test(ch)) continue;
    if (WORDCHAR.test(ch)) {
      if (space && out.length) out += " ";
      out += ch.toLowerCase();
      space = false;
    } else space = true;
  }
  return out;
}

/** fold() with the spaces taken out too: "Ha Noi" and "Hanoi" become the same. */
function squash(s) { return fold(s).replace(/ /g, ""); }

const NOISE = new Set(["hd", "sd", "fhd", "uhd", "4k", "hevc", "tv", "channel", "kenh", "live"]);

/**
 * A key for matching a guide's channel to ours by name: folded, picture-quality and filler words out, and a country
 * suffix ("VTV1.HD.vn", "VTV1 HD", "VTV1") all give "vtv1". "TV" only goes as a word of its own, so VTV keeps it.
 */
function matchKey(s, country) {
  let f = fold(String(s).replace(/\./g, " ").replace(/_/g, " "));
  if (country) {
    const suffix = " " + country.toLowerCase();
    if (f.endsWith(suffix)) f = f.substring(0, f.length - suffix.length);
  }
  return f.split(" ").filter((w) => w && !NOISE.has(w)).join("");
}

/** A looser key for a second try: every "tv" taken out, so "HanoiTV1" and "Hà Nội 1" meet. */
function looseKey(s, country) { return matchKey(s, country).replace(/tv/g, ""); }

/** Every word of the query starts a word of the text, or the query (spaces out) is inside the text (spaces out). */
function matches(query, text) {
  const q = fold(query);
  if (!q) return false;
  const t = fold(text);
  if (!t) return false;
  const words = t.split(" ");
  if (q.split(" ").every((qw) => words.some((w) => w.startsWith(qw)))) return true;
  return squash(text).includes(q.replace(/ /g, ""));
}

module.exports = { natural, fold, squash, matchKey, looseKey, matches };
