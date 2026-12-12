// Runs against the full real catalog (fixture made from valorant-api.com, 1401 buyable skins).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildIndex, matchLine, splitLines, MAX_CANDIDATES } from "../../js/match.js";

const skins = JSON.parse(readFileSync(new URL("../fixtures/catalog.json", import.meta.url)));
const index = buildIndex(skins);
const name = (id) => skins.find((s) => s.id === id).name;
const m = (line) => matchLine(line, index);

for (const [line, expected] of [
  ["Prime Vandal", "Prime Vandal"],
  ["prime vandal", "Prime Vandal"],
  ["reaver op", "Reaver Operator"],
  ["oni phanton", "Oni Phantom"],          // typo
  ["glitchpop vandl", "Glitchpop Vandal"], // typo
  ["rgx karambit", "RGX 11z Pro Karambit"],
  ["la reaver vandal", "Reaver Vandal"],   // stop word
]) {
  test(`found: "${line}" -> ${expected}`, () => {
    const r = m(line);
    assert.equal(r.status, "found", JSON.stringify(r.ids.map(name)));
    assert.equal(name(r.ids[0]), expected);
  });
}

test("collection only: ambiguous, every skin of it offered", () => {
  const r = m("glitchpop");
  assert.equal(r.status, "ambiguous");
  assert.ok(r.ids.map(name).every((n) => n.startsWith("Glitchpop")));
  assert.ok(r.ids.map(name).includes("Glitchpop Vandal"));
});

test("noise words are ignored, not fatal", () => {
  const r = m("reaver vandal bellissima");
  assert.equal(name(r.ids[0]), "Reaver Vandal");
  assert.deepEqual(r.ignored, ["bellissima"]);
});

test("too vague or unknown: none", () => {
  assert.equal(m("coltello figo quello blu").status, "none"); // > MAX_CANDIDATES melee skins
  assert.equal(m("xerofang").status, "none");
  assert.equal(m("!!!").status, "none");
  assert.ok(MAX_CANDIDATES < skins.filter((s) => s.cat === "Melee").length);
});

test("a number must match exactly", () => {
  const r = m("rgx 1 vandal"); // "1" is not "11z": no exact match, only a guess without the "1" to confirm
  assert.equal(r.status, "ambiguous");
  assert.ok(r.relaxed);
  assert.equal(m("vol 1 knife").status, "found");
});

test("splitLines drops bullets, numbering and empty lines", () => {
  assert.deepEqual(splitLines("- prime vandal\n\n1. reaver op\n* oni, glitchpop;  ✓ \n  "), [
    "prime vandal", "reaver op", "oni", "glitchpop",
  ]);
});
