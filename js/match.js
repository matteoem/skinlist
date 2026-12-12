// Matches free-form lines from an old text list ("reaver op", "oni phanton") to catalog skins.
// No AI: word-by-word prefix or small-typo matching against "skin name + weapon".

// Words people write instead of the catalog's. Italian ones because the old lists are in Italian.
const ALIASES = { op: "operator", knife: "melee", coltello: "melee", pugnale: "melee", specter: "spectre", sheri: "sheriff" };
// Words that carry no information about which skin.
const STOP = new Set(["the", "skin", "skins", "and", "la", "il", "lo", "le", "di", "del", "della", "e", "per", "con"]);
// Past this many candidates a line says nothing useful ("coltello"): treat it as not found.
export const MAX_CANDIDATES = 40;

export function words(s) {
  return s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").split(" ").filter(Boolean);
}

function editDistance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

function tokenMatches(q, w, fuzzy = true) {
  if (q === w) return true;
  if (/^\d+$/.test(q) || q.length < 2) return false; // "1" must not hit "11z"
  if (w.startsWith(q)) return true;
  if (!fuzzy) return false;
  const allowed = q.length >= 8 ? 2 : q.length >= 5 ? 1 : 0;
  return allowed > 0 && Math.abs(q.length - w.length) <= allowed && editDistance(q, w) <= allowed;
}

/** Precomputes the per-skin word lists and the weapon names. Build once per catalog. */
export function buildIndex(skins) {
  const entries = skins.map((s) => ({
    skin: s,
    nameWords: words(s.name),
    hay: [...words(s.name), ...words(s.weapon), ...(s.cat === "Melee" ? ["melee"] : [])],
  }));
  const vocab = new Set(entries.flatMap((e) => e.hay));
  // weapon word -> display name; every weapon name is one word, and all knives count as "Melee"
  const weapons = new Map(skins.map((s) => (s.cat === "Melee" ? ["melee", "Melee"] : [s.weapon.toLowerCase(), s.weapon])));
  return { entries, vocab: [...vocab], weapons };
}

/** Splits pasted text into candidate lines, dropping list bullets and numbering. */
export function splitLines(text) {
  return text.split(/[\n;,]+/)
    .map((l) => l.replace(/^\s*(\d+[.)]|[-*•✓✔x]\s)\s*/i, "").trim())
    .filter((l) => words(l).length > 0);
}

// Words that say "I'm not sure", not which skin. They lower the priority instead.
const HEDGES = new Set(["maybe", "either", "perhaps", "probably", "forse", "magari"]);

const entriesMatching = (tokens, index) =>
  index.entries.filter((e) => tokens.every((t) => e.hay.some((w) => tokenMatches(t.q, w, t.fuzzy))));

/**
 * Promises, for one line: status "found" (ids has 1 skin), "ambiguous" (2..MAX_CANDIDATES ids, user picks)
 * or "none". `ignored` lists words that match nothing in the catalog and were skipped ("figo", "blu").
 * `weapon` (from a header line) is added when the line names no weapon itself. `relaxed`: no skin had every
 * word, so these are the skins that have all words but one.
 */
export function matchLine(line, index, weapon = null) {
  const raw = words(line).map((w) => ALIASES[w] ?? w).filter((w) => !STOP.has(w) && !HEDGES.has(w));
  // Typo tolerance only for words with no exact or prefix hit: "spectrum" must not turn into "spectre".
  const all = raw.map((q) => ({ q, fuzzy: !index.vocab.some((w) => tokenMatches(q, w, false)) }));
  const ignored = all.filter((t) => !index.vocab.some((w) => tokenMatches(t.q, w, t.fuzzy))).map((t) => t.q);
  const tokens = all.filter((t) => !ignored.includes(t.q));
  const isWeapon = (t) => index.weapons.has(t.q);
  const result = (status, list, relaxed = false) => ({ line, status, ids: list.map((e) => e.skin.id), ignored, relaxed });
  if (!tokens.length) return result("none", []);
  if (weapon && !tokens.some(isWeapon)) tokens.push({ q: weapon.toLowerCase(), fuzzy: false });

  const cands = entriesMatching(tokens, index);
  if (cands.length === 0) {
    // "rgx butterfly?" (the RGX butterfly knife is called Firefly): retry without each non-weapon word.
    // The weapon stays as the anchor, and at least one descriptive word must remain.
    const loose = tokens.filter((t) => !isWeapon(t));
    if (loose.length < 2) return result("none", []);
    const union = [...new Set(loose.flatMap((drop) => entriesMatching(tokens.filter((t) => t !== drop), index)))];
    // A guess is never "found", even with a single candidate: the user confirms it.
    return union.length && union.length <= MAX_CANDIDATES ? result("ambiguous", union, true) : result("none", []);
  }
  if (cands.length > MAX_CANDIDATES) return result("none", []);
  if (cands.length === 1) return result("found", cands);
  // "prime vandal" hits both "Prime Vandal" and "Prime//2.0 Vandal": the one whose every name word was typed wins.
  const complete = cands.filter((e) => e.nameWords.every((w) => tokens.some((t) => tokenMatches(t.q, w, t.fuzzy))));
  if (complete.length === 1) return result("found", complete);
  return result("ambiguous", cands);
}

/**
 * Reads a whole pasted list. A line that is just a weapon ("Vandal", "Melee") becomes a header: the lines
 * under it are skins for that weapon. Returns { header: true, weapon } rows and matchLine rows with `weapon`
 * and `priority`: "!"/"!!" -> 2, "!!!"+ -> 3, "maybe" / "?" -> 1, otherwise null (the import default).
 * "A or B or C" offers the skins of every alternative.
 */
export function parseList(text, index) {
  const out = [];
  let weapon = null;
  for (const line of splitLines(text)) {
    const w = words(line).map((x) => ALIASES[x] ?? x).filter((x) => !STOP.has(x));
    if (w.length === 1 && index.weapons.has(w[0])) {
      weapon = index.weapons.get(w[0]);
      out.push({ header: true, weapon });
      continue;
    }
    const bangs = (line.match(/!/g) ?? []).length;
    const unsure = line.includes("?") || words(line).some((x) => HEDGES.has(x));
    const priority = unsure ? 1 : bangs >= 3 ? 3 : bangs ? 2 : null;
    const alts = line.split(/\s+(?:or|oppure)\s+|\//i).filter((a) => words(a).length);
    if (alts.length < 2) { out.push({ ...matchLine(line, index, weapon), line, weapon, priority }); continue; }
    const parts = alts.map((a) => matchLine(a, index, weapon));
    const ids = [...new Set(parts.flatMap((r) => r.ids))];
    out.push({ line, weapon, priority, ids, ignored: parts.flatMap((r) => r.ignored), relaxed: parts.some((r) => r.relaxed),
      status: ids.length === 0 ? "none" : ids.length === 1 && !parts.some((r) => r.relaxed) ? "found" : "ambiguous" });
  }
  return out;
}
