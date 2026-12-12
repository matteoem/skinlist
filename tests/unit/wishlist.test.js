import { test } from "node:test";
import assert from "node:assert/strict";
import { sanitizeItems, applyChange, mergeItems, sameItems, toBackup, parseBackup } from "../../js/wishlist.js";

const A = "89be9866-4807-6235-2a95-499cd23828df";
const B = "0f2ba6c2-4bdb-1a4f-64c8-6f88a3c5c69a";

test("sanitize keeps valid entries and drops the rest", () => {
  const out = sanitizeItems({
    [A]: { p: 3, o: false }, [B]: { p: 9, o: "yes" }, "not-a-uuid": { p: 1 }, "11111111-1111-1111-1111-111111111111": null,
  });
  assert.deepEqual(out, { [A]: { p: 3, o: false } }); // B: bad p becomes 0, bad o false -> empty -> dropped
  assert.deepEqual(sanitizeItems([1, 2]), {});
  assert.deepEqual(sanitizeItems(null), {});
});

test("applyChange removes an entry with no priority and not owned", () => {
  assert.deepEqual(applyChange(undefined, { p: 2 }), { p: 2, o: false });
  assert.deepEqual(applyChange({ p: 2, o: false }, { o: true }), { p: 2, o: true });
  assert.equal(applyChange({ p: 2, o: false }, { p: 0 }), null);
  assert.deepEqual(applyChange({ p: 2, o: true }, { p: 0 }), { p: 0, o: true });
});

test("merge: higher priority wins, owned is sticky", () => {
  const m = mergeItems({ [A]: { p: 1, o: true } }, { [A]: { p: 3, o: false }, [B]: { p: 2, o: false } });
  assert.deepEqual(m, { [A]: { p: 3, o: true }, [B]: { p: 2, o: false } });
  assert.ok(sameItems(m, { [B]: { p: 2, o: false }, [A]: { p: 3, o: true } }));
  assert.ok(!sameItems(m, { [A]: { p: 3, o: true } }));
});

test("backup round trip and rejection of other files", () => {
  const items = { [A]: { p: 2, o: false } };
  assert.deepEqual(parseBackup(toBackup(items)), items);
  assert.throws(() => parseBackup("nope"), /not JSON/);
  assert.throws(() => parseBackup('{"items":{}}'), /Not a Skinlist/);
});
