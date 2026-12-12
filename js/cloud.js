// Firebase: Google sign-in, wishlist sync, friends. Loaded only when firebase-config.js is filled in.
// Firestore layout (enforced by firestore.rules):
//   nicknames/{key}        { uid }                         key = "name#1234" lowercased, unique
//   users/{uid}            { nick, nickKey }               public to signed-in users, immutable
//   wishlists/{uid}        { items, updatedAt }            owner writes, owner + accepted friends read
//   friendships/{a_b}      { users:[from,to], from, to, status: "pending"|"accepted" }  a_b = sorted uids

import { firebaseConfig } from "./firebase-config.js";

const SDK = "https://www.gstatic.com/firebasejs/13.5.0";
// Dev only: "?emulator" on localhost talks to the local Firebase emulators (npm run emulators), never to the real project.
const EMULATOR = new URLSearchParams(location.search).has("emulator") && ["localhost", "127.0.0.1"].includes(location.hostname);
const config = EMULATOR ? { apiKey: "demo-key", projectId: "demo-skinlist", authDomain: location.hostname } : firebaseConfig;
export const cloudConfigured = Boolean(config);
export const NICK_NAME = /^[A-Za-z0-9_]{3,16}$/;

let auth, db, A, F; // auth instance, firestore instance, auth module, firestore module

export const pairId = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
export const nickKey = (nick) => nick.trim().toLowerCase();

/** Starts Firebase and reports every sign-in change as onState({ user, profile }). No-op when not configured. */
export async function initCloud(onState) {
  if (!cloudConfigured) return;
  const [appMod, authMod, fsMod] = await Promise.all([
    import(`${SDK}/firebase-app.js`), import(`${SDK}/firebase-auth.js`), import(`${SDK}/firebase-firestore.js`),
  ]);
  A = authMod; F = fsMod;
  const app = appMod.initializeApp(config);
  auth = A.getAuth(app);
  // Offline cache: edits made without network are queued and synced later.
  db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
  if (EMULATOR) {
    A.connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    F.connectFirestoreEmulator(db, "127.0.0.1", 8080);
  }
  A.onAuthStateChanged(auth, async (user) => {
    onState({ user, profile: user ? await getProfile(user.uid) : null });
  });
}

export async function signIn() {
  if (EMULATOR) {
    // The emulator accepts an unsigned fake Google token: lets tests sign in as any user without a popup.
    const name = prompt("Emulator: sign in as (e.g. alice)");
    if (!name) return;
    const token = JSON.stringify({ sub: name, email: `${name}@example.com`, email_verified: true });
    await A.signInWithCredential(auth, A.GoogleAuthProvider.credential(token));
    return;
  }
  const provider = new A.GoogleAuthProvider();
  try {
    await A.signInWithPopup(auth, provider);
  } catch (err) {
    // Some mobile browsers block popups: fall back to a full-page redirect.
    if (err.code === "auth/popup-blocked" || err.code === "auth/operation-not-supported-in-this-environment") {
      await A.signInWithRedirect(auth, provider);
    } else if (err.code !== "auth/popup-closed-by-user" && err.code !== "auth/cancelled-popup-request") {
      throw err;
    }
  }
}

export const signOut = () => A.signOut(auth);
const me = () => auth.currentUser.uid;

export async function getProfile(uid) {
  const snap = await F.getDoc(F.doc(db, "users", uid));
  return snap.exists() ? snap.data() : null;
}

/** Reserves "name#1234" with a random free tag and creates the profile. Returns the profile. */
export async function claimNickname(name) {
  if (!NICK_NAME.test(name)) throw new Error("3-16 letters, digits or _");
  for (let attempt = 0; attempt < 5; attempt++) {
    const nick = `${name}#${String(Math.floor(Math.random() * 10000)).padStart(4, "0")}`;
    const key = nickKey(nick);
    const created = await F.runTransaction(db, async (tx) => {
      const taken = await tx.get(F.doc(db, "nicknames", key));
      if (taken.exists()) return false;
      tx.set(F.doc(db, "nicknames", key), { uid: me() });
      tx.set(F.doc(db, "users", me()), { nick, nickKey: key });
      return true;
    });
    if (created) return { nick, nickKey: key };
  }
  throw new Error("Couldn't find a free tag for this name, try another name.");
}

/** Live wishlist of uid. cb gets the raw items map (sanitize it before use). */
export function watchWishlist(uid, cb, onError) {
  return F.onSnapshot(F.doc(db, "wishlists", uid), (snap) => cb(snap.exists() ? snap.data().items ?? {} : {}), onError);
}

/** Sets or (entry null) removes one skin in the signed-in user's wishlist. */
export function writeItem(id, entry) {
  return F.setDoc(F.doc(db, "wishlists", me()),
    { items: { [id]: entry ?? F.deleteField() }, updatedAt: F.serverTimestamp() }, { merge: true });
}

export function writeAll(items) {
  return F.setDoc(F.doc(db, "wishlists", me()), { items, updatedAt: F.serverTimestamp() });
}

export async function getWishlist(uid) {
  const snap = await F.getDoc(F.doc(db, "wishlists", uid));
  return snap.exists() ? snap.data().items ?? {} : {};
}

/** Live list of my friendships: [{ id, other, status, incoming }]. */
export function watchFriendships(cb, onError) {
  const q = F.query(F.collection(db, "friendships"), F.where("users", "array-contains", me()));
  return F.onSnapshot(q, (snap) => cb(snap.docs.map((d) => {
    const f = d.data();
    return { id: d.id, other: f.from === me() ? f.to : f.from, status: f.status, incoming: f.to === me() };
  })), onError);
}

/** Sends a request to "name#1234". If they already asked me, accepts instead. Returns a message for the user. */
export async function sendFriendRequest(nickInput) {
  const snap = await F.getDoc(F.doc(db, "nicknames", nickKey(nickInput)));
  if (!snap.exists()) throw new Error("No player with that nickname. Include the #tag.");
  const other = snap.data().uid;
  if (other === me()) throw new Error("That's you.");
  const ref = F.doc(db, "friendships", pairId(me(), other));
  const existing = await F.getDoc(ref);
  if (existing.exists()) {
    const f = existing.data();
    if (f.status === "accepted") return "Already friends.";
    if (f.to === me()) { await F.updateDoc(ref, { status: "accepted" }); return "They had already asked you: now you're friends."; }
    return "Request already sent.";
  }
  await F.setDoc(ref, { users: [me(), other], from: me(), to: other, status: "pending" });
  return "Request sent.";
}

export const acceptFriend = (id) => F.updateDoc(F.doc(db, "friendships", id), { status: "accepted" });
export const removeFriend = (id) => F.deleteDoc(F.doc(db, "friendships", id));
