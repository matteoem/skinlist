import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizeCatalog, indicativeVP } from "../../js/catalog.js";

const fx = (f) => JSON.parse(readFileSync(new URL(`../fixtures/${f}`, import.meta.url))).data;
const skins = normalizeCatalog(fx("weapons.json"), fx("contenttiers.json"), fx("themes.json"));
const byName = (n) => skins.find((s) => s.name === n);

test("drops free Standard and Random Favorite entries", () => {
  assert.ok(!skins.some((s) => s.name.startsWith("Standard ") || s.name === "Random Favorite Skin" || s.name === "Melee"));
  assert.equal(skins.length, 16); // fixture: 5 Vandal + 4 Classic + 7 melee
});

test("maps weapon, category, tier and collection", () => {
  assert.deepEqual(
    { ...byName("Prime Vandal"), id: undefined, icon: undefined, video: undefined },
    { id: undefined, name: "Prime Vandal", weapon: "Vandal", cat: "Rifles", tier: "Premium", theme: "Prime", icon: undefined, video: undefined },
  );
  assert.equal(byName("Glitchpop Axe").cat, "Melee");
});

test("falls back to chroma or level image when displayIcon is missing", () => {
  for (const n of ["Aristocrat Vandal", "Kingdom Classic", "Blade of Serket"]) assert.match(byName(n).icon, /^https:/, n);
});

test("indicative price only for guns with a fixed tier price", () => {
  assert.equal(indicativeVP(byName("Prime Vandal")), 1775);
  assert.equal(indicativeVP(byName("Prime Axe")), null);
  assert.equal(indicativeVP(byName("Glitchpop Vandal")), null);
});

test("video is the one of the highest level that has one", () => {
  const raw = fx("weapons.json").flatMap((w) => w.skins);
  const lastVideo = (n) => raw.find((s) => s.displayName === n).levels.findLast((l) => l.streamedVideo).streamedVideo;
  assert.equal(byName("Prime Vandal").video, lastVideo("Prime Vandal"));       // level 4 of 4
  assert.equal(byName("RGX 11z Pro Vandal").video, lastVideo("RGX 11z Pro Vandal")); // level 5 of 5
  assert.match(byName("Prime Vandal").video, /\.mp4$/);
  assert.equal(byName("Aristocrat Vandal").video, null); // no upgrades, no video
});
