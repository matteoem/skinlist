// Benchmark: a real old list (tests/fixtures/friend-list.txt), written by weapon headers with "!" for priority.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildIndex, parseList } from "../../js/match.js";

const skins = JSON.parse(readFileSync(new URL("../fixtures/catalog.json", import.meta.url)));
const index = buildIndex(skins);
const name = (id) => skins.find((s) => s.id === id).name;
const text = readFileSync(new URL("../fixtures/friend-list.txt", import.meta.url), "utf8");
const rows = parseList(text, index);
const items = rows.filter((r) => !r.header);
const row = (weapon, line) => items.find((r) => r.weapon === weapon && r.line.trim() === line);

// [header weapon, line as written, expected skin, expected priority (null = the import default)]
const FOUND = [
  ["Classic", "Divergence", "Divergence Classic", null],
  ["Classic", "Dolmir’s Revenge", "Dolmir's Revenge Classic", null],
  ["Classic", "Nocturnum", "Nocturnum Classic", null],
  ["Classic", "Prime", "Prime Classic", null],
  ["Classic", "Rgx", "RGX 11z Pro Classic", null],
  ["Classic", "Spectrum", "Spectrum Classic", null],
  ["Shorty", "Araxys !!!", "Araxys Shorty", 3],
  ["Ghost", "Ayakashi !!!", "Ayakashi Ghost", 3],
  ["Ghost", "Kuronami !!!", "Kuronami Ghost", 3],
  ["Sheriff", "Bubblegum Deathwish !", "Bubblegum Deathwish Sheriff", 2],
  ["Sheriff", "Imperium", "Imperium Sheriff", null],
  ["Sheriff", "Kuronami", "Kuronami Sheriff", null],
  ["Sheriff", "Mystbloom", "Mystbloom Sheriff", null],
  ["Bucky", "Overdrive !", "Overdrive Bucky", 2],
  ["Bucky", "Prime", "Prime//2.0 Bucky", null],
  ["Bucky", "Rogue", "Rogue Bucky", null],
  ["Judge", "Divergence !", "Divergence Judge", 2],
  ["Judge", "Holo Meridian", "Holo Meridian Judge", null],
  ["Judge", "Imperium", "Imperium Judge", null],
  ["Bulldog", "Protocol", "Protocol 781-A Bulldog", null],
  ["Guardian", "Cyrax !!!!", "CYRAX Guardian", 3],
  ["Guardian", "Prime", "Prime Guardian", null],
  ["Guardian", "Solarstride", "Solarstride Guardian", null],
  ["Phantom", "Ayakashi", "Ayakashi Phantom", null],
  ["Phantom", "Protocol", "Protocol 781-A Phantom", null],
  ["Phantom", "Radian Entertainment", "Radiant Entertainment System Phantom", null],
  ["Vandal", "Cyrax", "CYRAX Vandal", null],
  ["Vandal", "Dolmir", "Dolmir's Revenge Vandal", null],
  ["Vandal", "Gaia", "Gaia's Vengeance Vandal", null],
  ["Vandal", "Kuronami", "Kuronami Vandal", null],
  ["Vandal", "Oni", "Oni Vandal", null],
  ["Vandal", "Prime", "Prime Vandal", null],
  ["Operator", "Imperium", "Imperium Operator", null],
  ["Operator", "Valiant hero", "Valiant Hero Operator", null],
  ["Melee", "Kogitsune", "Kogitsune", null],
  ["Melee", "Kuronami naru-kami", "Kuronami Naru-Kami", null],
  ["Melee", "kuronami no yaiba", "Kuronami no Yaiba", null],
  ["Melee", "onimaru kunitsuna", "Onimaru Kunitsuna", null],
  ["Melee", "Raver karambit", "Reaver Karambit", null],
];

for (const [weapon, line, expected, prio] of FOUND) {
  test(`${weapon} > "${line}" -> ${expected}`, () => {
    const r = row(weapon, line);
    assert.ok(r, "row missing");
    assert.equal(r.status, "found", JSON.stringify(r.ids.map(name)));
    assert.equal(name(r.ids[0]), expected);
    assert.equal(r.priority, prio);
  });
}

test("weapon lines become headers, not results", () => {
  assert.deepEqual(rows.filter((r) => r.header).map((r) => r.weapon),
    ["Classic", "Shorty", "Ghost", "Sheriff", "Bucky", "Judge", "Bulldog", "Guardian", "Phantom", "Vandal", "Operator", "Melee"]);
  assert.equal(items.length, 41);
});

test('"maybe either A or B or C": the three alternatives for the header weapon, low priority', () => {
  const r = row("Bulldog", "maybe either oni or araxys or radiant entertainment");
  assert.equal(r.status, "ambiguous");
  assert.deepEqual(r.ids.map(name).sort(), ["Araxys Bulldog", "Oni Bulldog", "Radiant Entertainment System Bulldog"]);
  assert.equal(r.priority, 1);
});

test('"rgx butterfly?": no skin has both words, so drop one and offer the RGX knives', () => {
  const r = row("Melee", "rgx butterfly?");
  assert.equal(r.status, "ambiguous");
  assert.ok(r.ids.map(name).includes("RGX 11z Pro Firefly"));
  assert.equal(r.priority, 1);
});

test("without a header a collection name offers the whole collection", () => {
  const [r] = parseList("Spectrum", index);
  assert.equal(r.status, "ambiguous"); // was "none": the typo tolerance read "spectrum" as the Spectre weapon
  assert.deepEqual(r.ids.map(name).sort(), ["Spectrum Bulldog", "Spectrum Classic", "Spectrum Guardian", "Spectrum Phantom"]);
});

test("a weapon written in the line beats the header", () => {
  const r = parseList("Vandal\nPrime Phantom", index).find((x) => !x.header);
  assert.equal(name(r.ids[0]), "Prime//2.0 Phantom");
});
