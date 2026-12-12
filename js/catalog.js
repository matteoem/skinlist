// Skin catalog from valorant-api.com (free, no key). Normalized once, cached in localStorage.

const API = "https://valorant-api.com/v1";
// v2: skins gained `video`; bumping the key makes old caches refetch instead of showing no videos.
const CACHE_KEY = "skinlist.catalog.v2";
// shortcut: fixed 24h refresh; switch to comparing /v1/version if new patches show up late.
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export const TIERS = ["Select", "Deluxe", "Premium", "Ultra", "Exclusive"];
export const CATEGORIES = ["Pistols", "SMGs", "Shotguns", "Rifles", "Sniper Rifles", "Heavy Weapons", "Melee"];

// Indicative gun prices per tier. The API has no prices: Exclusive and melee skins vary, so null.
const TIER_VP = { Select: 875, Deluxe: 1275, Premium: 1775, Ultra: 2475, Exclusive: null };

/** Indicative VP price of a skin, or null when it can't be inferred from the tier. */
export function indicativeVP(skin) {
  return skin.cat === "Melee" ? null : TIER_VP[skin.tier] ?? null;
}

/**
 * Turns the raw API payloads into a flat list of buyable skins.
 * Skins without a content tier are the free "Standard X" and "Random Favorite Skin" entries: dropped.
 */
export function normalizeCatalog(weapons, tiers, themes) {
  const tierName = new Map(tiers.map((t) => [t.uuid, t.devName]));
  const themeName = new Map(themes.map((t) => [t.uuid, t.displayName]));
  const skins = [];
  for (const w of weapons) {
    const cat = w.shopData?.category ?? "Melee";
    for (const s of w.skins) {
      const tier = tierName.get(s.contentTierUuid);
      if (!tier) continue;
      // 47 skins have no displayIcon at the top level; the image lives on the first chroma or level.
      const icon = s.displayIcon || s.chromas?.[0]?.fullRender || s.chromas?.[0]?.displayIcon || s.levels?.[0]?.displayIcon || null;
      // The highest upgrade level is the one people want to see (VFX, animation, finisher all on).
      // No skin has chroma videos without level videos (checked on the 13.11 catalog), so levels only.
      const video = s.levels?.findLast((l) => l.streamedVideo)?.streamedVideo ?? null;
      skins.push({
        id: s.uuid,
        name: s.displayName,
        weapon: w.displayName,
        cat,
        tier,
        theme: themeName.get(s.themeUuid) ?? null,
        icon,
        video,
      });
    }
  }
  skins.sort((a, b) => a.name.localeCompare(b.name));
  return skins;
}

async function fetchData(path) {
  const r = await fetch(`${API}/${path}`);
  if (!r.ok) throw new Error(`valorant-api ${path}: HTTP ${r.status}`);
  return (await r.json()).data;
}

/** Returns the skin list: fresh cache, else network, else stale cache. Throws only if all three fail. */
export async function loadCatalog(storage = localStorage) {
  let cached = null;
  try { cached = JSON.parse(storage.getItem(CACHE_KEY)); } catch { /* corrupt cache: refetch */ }
  if (cached?.skins?.length && Date.now() - cached.at < MAX_AGE_MS) return cached.skins;
  try {
    const [weapons, tiers, themes] = await Promise.all([
      fetchData("weapons?language=en-US"), fetchData("contenttiers"), fetchData("themes?language=en-US"),
    ]);
    const skins = normalizeCatalog(weapons, tiers, themes);
    try { storage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), skins })); } catch { /* quota: run uncached */ }
    return skins;
  } catch (err) {
    if (cached?.skins?.length) return cached.skins;
    throw err;
  }
}

/** Content tier icons, keyed by tier name. Static URLs on the API's CDN. */
export const TIER_ICON = {
  Deluxe: "https://media.valorant-api.com/contenttiers/0cebb8be-46d7-c12a-d306-e9907bfc5a25/displayicon.png",
  Exclusive: "https://media.valorant-api.com/contenttiers/e046854e-406c-37f4-6607-19a9ba8426fc/displayicon.png",
  Premium: "https://media.valorant-api.com/contenttiers/60bca009-4182-7998-dee7-b8a2558dc369/displayicon.png",
  Select: "https://media.valorant-api.com/contenttiers/12683d76-48d7-84a3-4e09-6985794f0445/displayicon.png",
  Ultra: "https://media.valorant-api.com/contenttiers/411e4a55-4e59-7757-41f0-86a53f101bb5/displayicon.png",
};
