// The wishlist as data: a map skinId -> { p, o }.
// p = priority 0..3 (0 none, 1 low, 2 medium, 3 high), o = owned. An entry with p 0 and not owned is removed.
// Same shape in localStorage, in backup files and in Firestore (wishlists/{uid}.items).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const LOCAL_KEY = "skinlist.wishlist.v1";

/** Keeps only well-formed entries. Use on anything read from storage, a backup file or the cloud. */
export function sanitizeItems(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [id, v] of Object.entries(raw)) {
    if (!UUID.test(id) || !v || typeof v !== "object") continue;
    const p = Number.isInteger(v.p) && v.p >= 0 && v.p <= 3 ? v.p : 0;
    const o = v.o === true;
    if (p || o) out[id] = { p, o };
  }
  return out;
}

/** Returns the new entry for id after a change, or null if it should be removed. */
export function applyChange(entry, change) {
  const next = { p: entry?.p ?? 0, o: entry?.o ?? false, ...change };
  return next.p || next.o ? next : null;
}

/** Union of two lists: the higher priority wins, owned in either means owned. */
export function mergeItems(a, b) {
  const out = { ...a };
  for (const [id, v] of Object.entries(b)) {
    const cur = out[id];
    out[id] = cur ? { p: Math.max(cur.p, v.p), o: cur.o || v.o } : { ...v };
  }
  return out;
}

export function sameItems(a, b) {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => b[k] && b[k].p === a[k].p && b[k].o === a[k].o);
}

export function toBackup(items) {
  return JSON.stringify({ app: "skinlist", version: 1, exportedAt: new Date().toISOString(), items }, null, 1);
}

/** Parses a backup file. Throws with a readable message if it isn't one. */
export function parseBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error("Not a valid backup file (not JSON)."); }
  if (data?.app !== "skinlist" || data.version !== 1) throw new Error("Not a Skinlist backup file.");
  return sanitizeItems(data.items);
}
