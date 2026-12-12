// Security rules against the Firestore emulator. Run with: npm run test:rules (needs Java).
import { test, before, beforeEach, after } from "node:test";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, deleteDoc, writeBatch, collection, query, where, getDocs } from "firebase/firestore";

let env;
const pair = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
const as = (uid) => env.authenticatedContext(uid).firestore();
const anon = () => env.unauthenticatedContext().firestore();
const ITEMS = { "89be9866-4807-6235-2a95-499cd23828df": { p: 3, o: false } };

async function seed(fn) {
  await env.withSecurityRulesDisabled((ctx) => fn(ctx.firestore()));
}
async function profile(db, uid, nick) {
  await setDoc(doc(db, "nicknames", nick.toLowerCase()), { uid });
  await setDoc(doc(db, "users", uid), { nick, nickKey: nick.toLowerCase() });
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-skinlist",
    firestore: { rules: readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8"), host: "127.0.0.1", port: 8080 },
  });
});
beforeEach(async () => {
  await env.clearFirestore();
  await seed(async (db) => {
    await profile(db, "alice", "Alice#0001");
    await profile(db, "bob", "Bob#0002");
    await profile(db, "carol", "Carol#0003");
    await setDoc(doc(db, "wishlists", "alice"), { items: ITEMS });
  });
});
after(() => env.cleanup());

// --- nicknames and profiles ---

function claim(db, uid, nick, key = nick.toLowerCase()) {
  const b = writeBatch(db);
  b.set(doc(db, "nicknames", key), { uid });
  b.set(doc(db, "users", uid), { nick, nickKey: key });
  return b.commit();
}

test("new user claims a free nickname together with the profile", () => assertSucceeds(claim(as("dave"), "dave", "Dave#1234")));
test("a taken nickname can't be claimed", () => assertFails(claim(as("dave"), "dave", "Alice#0001")));
test("nickname format is enforced", () => assertFails(claim(as("dave"), "dave", "Dave Smith#12")));
test("profile nick must match the reserved key", () => assertFails(claim(as("dave"), "dave", "Dave#1234", "dave#9999")));
test("profile needs its reservation", () => assertFails(setDoc(doc(as("dave"), "users", "dave"), { nick: "Dave#1234", nickKey: "dave#1234" })));
test("profile can't be written for someone else", () => assertFails(claim(as("dave"), "eve", "Eve#1234")));
test("a second nickname after the profile exists is refused", () =>
  assertFails(setDoc(doc(as("alice"), "nicknames", "alice2#0001"), { uid: "alice" })));
test("profiles are immutable", () => assertFails(updateDoc(doc(as("alice"), "users", "alice"), { nick: "Boss#0001" })));
test("signed-out users read nothing", () => assertFails(getDoc(doc(anon(), "users", "alice"))));

// --- wishlists ---

test("owner reads and writes own wishlist", async () => {
  await assertSucceeds(getDoc(doc(as("alice"), "wishlists", "alice")));
  await assertSucceeds(setDoc(doc(as("bob"), "wishlists", "bob"), { items: ITEMS }));
});
test("nobody writes someone else's wishlist", () => assertFails(setDoc(doc(as("bob"), "wishlists", "alice"), { items: {} })));
test("wishlist accepts only items and updatedAt", () =>
  assertFails(setDoc(doc(as("bob"), "wishlists", "bob"), { items: {}, admin: true })));
test("non-friends can't read a wishlist", () => assertFails(getDoc(doc(as("bob"), "wishlists", "alice"))));
test("a pending request doesn't open the wishlist", async () => {
  await seed((db) => setDoc(doc(db, "friendships", pair("alice", "bob")), { users: ["bob", "alice"], from: "bob", to: "alice", status: "pending" }));
  await assertFails(getDoc(doc(as("bob"), "wishlists", "alice")));
});

// --- friendships ---

const request = (db, from, to, extra = {}) =>
  setDoc(doc(db, "friendships", pair(from, to)), { users: [from, to], from, to, status: "pending", ...extra });

test("full flow: request, accept, read, unfriend", async () => {
  await assertSucceeds(request(as("bob"), "bob", "alice"));
  await assertFails(updateDoc(doc(as("bob"), "friendships", pair("alice", "bob")), { status: "accepted" })); // sender can't accept
  await assertSucceeds(updateDoc(doc(as("alice"), "friendships", pair("alice", "bob")), { status: "accepted" }));
  await assertSucceeds(getDoc(doc(as("bob"), "wishlists", "alice")));
  await assertSucceeds(getDocs(query(collection(as("bob"), "friendships"), where("users", "array-contains", "bob"))));
  await assertFails(getDoc(doc(as("carol"), "wishlists", "alice")));
  await assertSucceeds(deleteDoc(doc(as("bob"), "friendships", pair("alice", "bob"))));
  await assertFails(getDoc(doc(as("bob"), "wishlists", "alice")));
});
test("can't create an already accepted friendship", () => assertFails(request(as("bob"), "bob", "alice", { status: "accepted" })));
test("can't send a request in someone else's name", () => assertFails(request(as("carol"), "bob", "alice")));
test("doc id must be the sorted pair", () =>
  assertFails(setDoc(doc(as("bob"), "friendships", "whatever"), { users: ["bob", "alice"], from: "bob", to: "alice", status: "pending" })));
test("can't befriend a user without a profile", () => assertFails(request(as("bob"), "bob", "ghost")));
test("can't befriend yourself", () => assertFails(request(as("bob"), "bob", "bob")));
test("outsiders can't see or delete a friendship", async () => {
  await seed((db) => setDoc(doc(db, "friendships", pair("alice", "bob")), { users: ["bob", "alice"], from: "bob", to: "alice", status: "accepted" }));
  await assertFails(getDoc(doc(as("carol"), "friendships", pair("alice", "bob"))));
  await assertFails(deleteDoc(doc(as("carol"), "friendships", pair("alice", "bob"))));
  await assertFails(getDocs(query(collection(as("carol"), "friendships"), where("users", "array-contains", "bob"))));
});
test("checking a not-yet-existing friendship with me is allowed", () =>
  assertSucceeds(getDoc(doc(as("bob"), "friendships", pair("bob", "carol")))));
