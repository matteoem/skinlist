// UI: wires catalog, wishlist and cloud together. Plain DOM, re-render on every change.
import { loadCatalog, TIERS, CATEGORIES, TIER_ICON, indicativeVP } from "./catalog.js";
import { buildIndex, parseList } from "./match.js";
import { sanitizeItems, applyChange, mergeItems, sameItems, toBackup, parseBackup, LOCAL_KEY } from "./wishlist.js";
import * as cloud from "./cloud.js";
import { installMode, shouldNag } from "./install.js";

const PAGE = 60; // cards rendered per "Show more": 1400 cards with images at once is slow on phones
const PRIO = ["", "Low", "Medium", "High"];
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const S = {
  skins: [], byId: new Map(), index: null,
  items: {},
  user: null, profile: null, unsub: [], friends: [], names: {}, friendOpen: null,
  f: { q: "", cat: null, wep: null, tiers: new Set(), theme: "", status: "all", sort: "name" },
  shown: PAGE, view: "browse", importRows: [],
};

// ---------- persistence ----------

function loadLocal() {
  try { return sanitizeItems(JSON.parse(localStorage.getItem(LOCAL_KEY))); } catch { return {}; }
}
function saveLocal() {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(S.items)); } catch { toast("Couldn't save in this browser (storage full or blocked).", true); }
}
const synced = () => Boolean(S.user);

function setEntry(id, change) {
  const next = applyChange(S.items[id], change);
  if (next) S.items[id] = next; else delete S.items[id];
  saveLocal();
  if (synced()) cloud.writeItem(id, next).catch(cloudError);
  render();
}

function addMany(items) {
  S.items = mergeItems(S.items, items);
  saveLocal();
  if (synced()) cloud.writeAll(S.items).catch(cloudError);
  render();
}

// ---------- cloud ----------

function cloudError(err) {
  console.error(err);
  toast(err.code === "permission-denied" ? "Not allowed (permission denied)." : `Sync error: ${err.message}`, true);
}

function onCloudState({ user, profile }) {
  S.unsub.forEach((u) => u()); S.unsub = [];
  const signedOut = S.user && !user;
  S.user = user; S.profile = profile; S.friends = []; S.friendOpen = null;
  if (signedOut) {
    // The list lives in the account now: don't leave it on a possibly shared device.
    S.items = {}; saveLocal();
  }
  if (user) {
    let first = true;
    S.unsub.push(cloud.watchWishlist(user.uid, (raw) => {
      const remote = sanitizeItems(raw);
      if (first) {
        first = false;
        // First sync of this session: anything made while signed out joins the account list.
        const merged = mergeItems(remote, S.items);
        S.items = merged;
        if (!sameItems(merged, remote)) cloud.writeAll(merged).catch(cloudError);
      } else {
        S.items = remote;
      }
      saveLocal(); render();
    }, cloudError));
    if (profile) watchFriends();
    else $("#nick-dialog").showModal();
  }
  render();
}

function watchFriends() {
  S.unsub.push(cloud.watchFriendships(async (list) => {
    S.friends = list;
    await Promise.all(list.filter((f) => !(f.other in S.names)).map(async (f) => {
      S.names[f.other] = (await cloud.getProfile(f.other).catch(() => null))?.nick ?? "Unknown player";
    }));
    if (S.friendOpen && !list.some((f) => f.other === S.friendOpen.uid && f.status === "accepted")) S.friendOpen = null;
    render();
  }, cloudError));
}

// ---------- browse ----------

function chip(label, on, attrs = "") {
  return `<button class="chip cut${on ? " on" : ""}" ${attrs}>${label}</button>`;
}

function filtered() {
  const { q, cat, wep, tiers, theme, status, sort } = S.f;
  const ql = q.trim().toLowerCase(), tl = theme.trim().toLowerCase();
  const list = S.skins.filter((s) => {
    const e = S.items[s.id];
    return (!ql || `${s.name} ${s.weapon} ${s.theme ?? ""}`.toLowerCase().includes(ql))
      && (!cat || s.cat === cat) && (!wep || s.weapon === wep)
      && (!tiers.size || tiers.has(s.tier))
      && (!tl || (s.theme ?? "").toLowerCase().includes(tl))
      && (status === "all" || (status === "new" && !e) || (status === "want" && e?.p && !e.o) || (status === "owned" && e?.o));
  });
  const by = {
    name: (a, b) => a.name.localeCompare(b.name),
    tier: (a, b) => TIERS.indexOf(b.tier) - TIERS.indexOf(a.tier) || a.name.localeCompare(b.name),
    weapon: (a, b) => a.weapon.localeCompare(b.weapon) || a.name.localeCompare(b.name),
  };
  return list.sort(by[sort]);
}

// Not in the list: one explicit "+ Wishlist" button (adds at Medium). In the list: labelled LOW/MED/HIGH plus remove.
function prioCtl(s) {
  const p = S.items[s.id]?.p ?? 0;
  if (!p) return `<button class="add cut" data-prio="2" data-id="${s.id}" aria-label="Add ${esc(s.name)} to wishlist">+ Wishlist</button>`;
  const seg = [1, 2, 3].map((i) => `<button class="${i === p ? "on" : ""}" data-prio="${i}" data-id="${s.id}"
    aria-pressed="${i === p}" aria-label="${PRIO[i]} priority">${["", "Low", "Med", "High"][i]}</button>`).join("");
  return `<div class="seg" role="group" aria-label="Priority">${seg}<button class="rm" data-prio="0" data-id="${s.id}"
    aria-label="Remove from wishlist" title="Remove from wishlist">✕</button></div>`;
}
function ownCtl(s) {
  const o = S.items[s.id]?.o;
  return `<button class="own${o ? " on" : ""}" data-own data-id="${s.id}" aria-pressed="${Boolean(o)}" title="I own it">✓<span class="lbl"> Owned</span></button>`;
}
const playBtn = (s, small) => s.video
  ? `<button class="play${small ? " small" : ""}" data-play="${s.id}" aria-label="Watch ${esc(s.name)} video" title="Watch video">▶${small ? " Video" : ""}</button>` : "";
// ---------- small animations (all skipped with "reduce motion") ----------

const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

/** A copy of the skin image flies in an arc to the Wishlist tab, then the counter bumps. */
function flyToWishlist(img) {
  if (reduceMotion.matches || !img?.complete) return;
  const from = img.getBoundingClientRect(), to = document.querySelector('.tabs [data-view="wish"]').getBoundingClientRect();
  if (!from.width) return;
  const ghost = img.cloneNode();
  ghost.className = "fly";
  Object.assign(ghost.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
  document.body.append(ghost);
  const dx = to.left + to.width / 2 - (from.left + from.width / 2), dy = to.top + to.height / 2 - (from.top + from.height / 2);
  ghost.animate([
    { transform: "translate(0, 0) scale(1) rotate(0)" },
    { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - 90}px) scale(.7) rotate(-10deg)`, offset: 0.5 },
    { transform: `translate(${dx}px, ${dy}px) scale(.1) rotate(-28deg)`, opacity: 0.4 },
  ], { duration: 700, easing: "cubic-bezier(.45, 0, .7, .4)" }).finished.then(() => {
    ghost.remove();
    pop(document.querySelector('.tabs [data-view="wish"]'), 1.15);
    pop($("#wish-count"), 1.7);
  });
}

function pop(el, scale = 1.35) {
  if (reduceMotion.matches || !el) return;
  el.animate([{ transform: "scale(1)" }, { transform: `scale(${scale})` }, { transform: "scale(1)" }], { duration: 320, easing: "ease-out" });
}

const vpText = (s) => { const vp = indicativeVP(s); return vp ? `~${vp} VP` : "price varies"; };

function card(s, i) {
  return `<div class="card cut${S.items[s.id]?.o ? " owned" : ""}" style="--tier:var(--${s.tier});--i:${i}">
    <img class="tierico" src="${TIER_ICON[s.tier]}" alt="${s.tier}" title="${s.tier}">
    <div class="img"><img loading="lazy" src="${esc(s.icon)}" alt="">${playBtn(s)}</div>
    <div class="body"><div class="name">${esc(s.name)}</div><div class="meta">${esc(s.weapon)} · ${vpText(s)}</div>
    <div class="acts">${prioCtl(s)}${ownCtl(s)}</div></div></div>`;
}

function renderFilters() {
  const f = S.f;
  // Two-level navigation: category, then one specific weapon inside it ("Shotguns" -> "Bucky").
  $("#w-cat").innerHTML = chip("All", !f.cat, 'data-cat=""')
    + CATEGORIES.map((c) => chip(esc(c), f.cat === c, `data-cat="${esc(c)}"`)).join("");
  const weps = f.cat ? [...new Set(S.skins.filter((s) => s.cat === f.cat).map((s) => s.weapon))].sort() : [];
  $("#w-wep").innerHTML = weps.length > 1 // melee is a single "weapon": no second row
    ? chip(`All ${esc(f.cat.toLowerCase())}`, !f.wep, 'data-wep=""') + weps.map((w) => chip(esc(w), f.wep === w, `data-wep="${esc(w)}"`)).join("")
    : "";
  $("#w-wep").classList.toggle("hide", weps.length <= 1);
  $("#f-tier").innerHTML = TIERS.map((t) =>
    `<button class="chip tier cut${f.tiers.has(t) ? " on" : ""}" style="--c:var(--${t})" data-tier="${t}"><img src="${TIER_ICON[t]}" alt="">${t}</button>`).join("");
  $("#f-status").innerHTML = [["all", "All"], ["new", "Not in list"], ["want", "Wanted"], ["owned", "Owned"]]
    .map(([k, l]) => chip(l, f.status === k, `data-status="${k}"`)).join("");
  const n = f.tiers.size + (f.theme.trim() ? 1 : 0) + (f.status !== "all" ? 1 : 0);
  $("#open-filters").textContent = n ? `Filters (${n})` : "Filters";
}

/** animate: cards slide in, only when the user changed what's shown (not on every wishlist click). */
function renderGrid(animate = false) {
  const list = filtered();
  $("#grid").classList.toggle("enter", animate);
  $("#count").textContent = `${list.length} of ${S.skins.length}`;
  $("#grid").innerHTML = list.length
    ? list.slice(0, S.shown).map(card).join("")
    : `<p class="empty">No skins match these filters.</p>`;
  $("#more").classList.toggle("hide", list.length <= S.shown);
}

// ---------- wishlist ----------

function row(s, readOnly, items) {
  const e = items[s.id];
  const prio = readOnly
    ? `<span class="plabel set">${e.p ? PRIO[e.p].toUpperCase() : ""}</span>`
    : prioCtl(s);
  const own = readOnly ? (e.o ? `<span class="own on">✓<span class="lbl"> Owned</span></span>` : `<span></span>`) : ownCtl(s);
  return `<div class="row cut${readOnly ? " ro" : ""}" style="--tier:var(--${s.tier})">
    <img class="t" loading="lazy" src="${esc(s.icon)}" alt="">
    <div><div class="name">${esc(s.name)}</div><div class="meta">${esc(s.weapon)}${playBtn(s, true)}</div></div>
    <div class="tier"><img src="${TIER_ICON[s.tier]}" alt="">${s.tier}</div><div class="vp">${vpText(s).replace("price ", "")}</div>
    ${prio}${own}</div>`;
}

/** Stats + priority groups for any items map: mine (editable) or a friend's (read-only). */
function wishlistHtml(items, readOnly) {
  const ids = Object.keys(items).filter((id) => S.byId.has(id)); // skins removed from the game are skipped
  const want = ids.filter((id) => items[id].p && !items[id].o);
  const owned = ids.filter((id) => items[id].o);
  const vp = want.reduce((a, id) => a + (indicativeVP(S.byId.get(id)) ?? 0), 0);
  const stats = `<div class="stats"><div class="stat cut"><b>${want.length}</b><span>Wanted</span></div>
    <div class="stat cut"><b>${owned.length}</b><span>Owned</span></div>
    <div class="stat cut"><b>~${vp.toLocaleString("en")}</b><span>VP to complete*</span></div></div>`;
  if (!ids.length) return stats + `<p class="empty">${readOnly ? "Their wishlist is empty." : "Your wishlist is empty. In Browse, tap the bars on a skin to add it."}</p>`;
  const groups = [[3, "High priority"], [2, "Medium"], [1, "Low"], [0, "Owned"]].map(([p, title]) => {
    const list = (p ? want.filter((id) => items[id].p === p) : owned).map((id) => S.byId.get(id)).sort((a, b) => a.name.localeCompare(b.name));
    return `<div class="group p${p}"><h3>${title} <span class="muted">${list.length}</span></h3>
      ${list.length ? list.map((s) => row(s, readOnly, items)).join("") : `<p class="empty">Nothing here.</p>`}</div>`;
  }).join("");
  return stats + groups;
}

function renderWish() {
  const html = wishlistHtml(S.items, false);
  $("#wish-groups").innerHTML = html;
  const n = Object.values(S.items).filter((e) => e.p && !e.o).length;
  $("#wish-count").textContent = n;
  $("#wish-count").classList.toggle("hide", !n);
}

// ---------- friends ----------

function renderFriends() {
  const el = $("#view-friends");
  const incoming = S.friends.filter((f) => f.status === "pending" && f.incoming);
  $("#req-count").textContent = incoming.length;
  $("#req-count").classList.toggle("hide", !incoming.length);

  if (!cloud.cloudConfigured) {
    el.innerHTML = `<h2>Friends</h2><div class="panel"><p>Online accounts aren't set up yet on this site, so friends aren't available.
      Your wishlist works and is saved in this browser.</p><p class="muted">For the site owner: see SETUP.md.</p></div>`;
    return;
  }
  if (!S.user) {
    el.innerHTML = `<h2>Friends</h2><div class="panel"><p>Sign in to save your wishlist online, use it on all your devices and see your friends' lists.</p>
      <button class="btn cut" data-act="signin">Sign in with Google</button></div>`;
    return;
  }
  if (!S.profile) {
    el.innerHTML = `<h2>Friends</h2><div class="panel"><p>Pick a nickname so your friends can find you.</p>
      <button class="btn cut" data-act="nick">Pick nickname</button>
      <button class="ghost cut" data-act="signout">Sign out</button></div>`;
    return;
  }
  if (S.friendOpen) {
    const { uid, items } = S.friendOpen;
    el.innerHTML = `<div class="page-head"><button class="link" data-act="back">← Friends</button></div>
      <h2>${esc(S.names[uid])}</h2>${items ? wishlistHtml(items, true) : `<p class="muted">Loading…</p>`}`;
    return;
  }
  const person = (f, buttons) => `<div class="person">${buttons.nameBtn
    ? `<button class="nm" data-act="open" data-uid="${esc(f.other)}">${esc(S.names[f.other] ?? "…")} →</button>`
    : `<span class="nm">${esc(S.names[f.other] ?? "…")}</span>`}${buttons.html}</div>`;
  const typed = el.querySelector("#add-friend")?.nick.value ?? "";
  const friends = S.friends.filter((f) => f.status === "accepted");
  const outgoing = S.friends.filter((f) => f.status === "pending" && !f.incoming);
  el.innerHTML = `<h2>Friends</h2>
    <div class="panel"><h3>You</h3><div class="person"><span class="mynick">${esc(S.profile.nick)}</span>
      <button class="ghost cut" data-act="copy">Copy</button><button class="ghost cut" data-act="signout">Sign out</button></div></div>
    <div class="panel"><h3>Add a friend</h3>
      <form class="inline-form" id="add-friend"><input class="field" name="nick" placeholder="name#1234" required autocomplete="off"><button class="btn cut">Send</button></form></div>
    ${incoming.length ? `<div class="panel"><h3>Requests</h3>${incoming.map((f) => person(f, { html:
      `<button class="btn cut" data-act="accept" data-id="${esc(f.id)}">Accept</button><button class="ghost cut" data-act="remove" data-id="${esc(f.id)}">Decline</button>` })).join("")}</div>` : ""}
    <div class="panel"><h3>Your friends <span class="muted">${friends.length}</span></h3>
      ${friends.length ? friends.map((f) => person(f, { nameBtn: true, html:
        `<button class="ghost cut" data-act="remove" data-id="${esc(f.id)}" data-confirm="1">Remove</button>` })).join("") : `<p class="muted">No friends yet. Send your nickname to someone, or add theirs.</p>`}</div>
    ${outgoing.length ? `<div class="panel"><h3>Sent</h3>${outgoing.map((f) => person(f, { html:
      `<span class="muted">pending</span><button class="ghost cut" data-act="remove" data-id="${esc(f.id)}">Cancel</button>` })).join("")}</div>` : ""}`;
  el.querySelector("#add-friend").nick.value = typed;
}

function renderAccount() {
  const el = $("#account");
  if (!cloud.cloudConfigured) { el.innerHTML = ""; return; }
  el.innerHTML = S.user
    ? `<button class="who" data-act="goto-friends">${esc(S.profile?.nick ?? "Signed in")}</button>`
    : `<button class="ghost cut" data-act="signin">Sign in</button>`;
}

// ---------- import ----------

// Every line shows the skins it may mean as tiles. Sure matches come pre-selected; when unsure the app says so,
// shows every candidate and lets the user tap the ones they want.
/** Lines the import can't add yet: not found, or unsure with nothing picked. Listed so nobody has to hunt for them. */
const pendingRows = () => S.importRows.map((r, i) => ({ r, i }))
  .filter(({ r }) => !r.header && (r.status === "none" || (r.status === "ambiguous" && !r.choice.length)));
const lineLabel = (r) => `${esc(r.line)}${r.weapon ? ` <span class="muted">(${esc(r.weapon)})</span>` : ""}`;

function attentionHtml() {
  const pending = pendingRows();
  if (!pending.length) return `<div class="iattn done">Every line is matched. Check the picks below, then add them.</div>`;
  return `<div class="iattn"><h3>Needs your attention <span class="muted">${pending.length}</span></h3><ul>${pending.map(({ r, i }) =>
    `<li><button class="jump" data-jump="${i}"><span class="${r.status === "none" ? "no" : "amb"}">●</span> ${lineLabel(r)}
      <span class="why">${r.status === "none" ? "not found" : "pick which one"}</span></button></li>`).join("")}</ul></div>`;
}

function renderImport() {
  const rows = S.importRows;
  $("#import-actions").classList.toggle("hide", !rows.length);
  if (!rows.length) return;
  const items = rows.filter((r) => !r.header);
  const count = (st) => items.filter((r) => r.status === st).length;
  const tile = (r, i, id) => {
    const s = S.byId.get(id), on = r.choice.includes(id);
    return `<button class="tile cut${on ? " on" : ""}" style="--tier:var(--${s.tier})" data-row="${i}" data-pick="${id}" aria-pressed="${on}">
      <img loading="lazy" src="${esc(s.icon)}" alt=""><span class="tn">${esc(s.name)}</span><span class="tick">✓</span></button>`;
  };
  $("#import-results").innerHTML = `<p class="isum"><span class="ok">${count("found")} found</span> ·
    <span class="amb">${count("ambiguous")} to check</span> · <span class="no">${count("none")} not found</span></p>`
    + attentionHtml()
    + rows.map((r, i) => {
      if (r.header) return `<h3 class="ih">${esc(r.weapon)}</h3>`;
      const prio = r.priority ? `<span class="ip">${PRIO[r.priority]}</span>` : "";
      let body;
      if (r.status === "none") body = `<p class="inote no">No match. Search it in Browse.</p>`;
      else {
        let note = "";
        if (r.status === "ambiguous") {
          const themes = new Set(r.ids.map((id) => S.byId.get(id).theme));
          const what = themes.size === 1 && [...themes][0] ? `${r.ids.length} ${esc([...themes][0])} skins` : `${r.ids.length} possible skins`;
          note = `<p class="inote amb">${r.relaxed ? `No skin matches every word: here are the closest ${r.ids.length}.` : `Not sure which one you meant, so here are all ${what}.`}
            Tap the ones you want. <button class="link" data-all="${i}">${r.choice.length === r.ids.length ? "Select none" : "Select all"}</button></p>`;
        }
        body = note + `<div class="tiles">${r.ids.map((id) => tile(r, i, id)).join("")}</div>`;
      }
      return `<div class="ib ${r.status}" id="ib-${i}"><div class="ihead"><span class="q">${esc(r.line)}</span>${prio}</div>${body}</div>`;
    }).join("");
  const n = new Set(items.flatMap((r) => r.choice)).size;
  $("#import-add").textContent = `Add ${n} to wishlist`;
  $("#import-add").disabled = n === 0;
}

// ---------- render + events ----------

function render() {
  document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("on", b.dataset.view === S.view));
  ["browse", "wish", "friends", "import"].forEach((v) => $(`#view-${v}`).classList.toggle("hide", v !== S.view || !S.skins.length));
  renderAccount(); renderWish(); renderFriends();
  if (S.view === "browse") { renderFilters(); renderGrid(); }
  if (S.view === "import") renderImport();
}

let toastTimer;
function toast(msg, error = false) {
  const t = $("#toast");
  t.textContent = msg; t.className = `toast show${error ? " error" : ""}`;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 3200);
}

function openSheet(open) {
  $("#filters").classList.toggle("open", open);
  $("#backdrop").classList.toggle("open", open);
}

// Streams the MP4 from Riot's CDN: nothing is downloaded until the dialog opens, and closing it stops the download.
function openVideo(s) {
  const v = $("#video");
  $("#video-title").textContent = s.name;
  $("#video-err").textContent = "";
  v.src = s.video;
  $("#video-dialog").showModal();
  v.play().catch(() => { /* autoplay refused: the controls are there */ });
}

// ---------- guided tour: dims the page, spotlights one element per step ----------

const TOUR_KEY = "skinlist.tour.v1";
const isMobile = () => matchMedia("(max-width: 760px)").matches;
const TOUR = [
  { title: "Welcome to Skinlist", text: "Build your Valorant skin wishlist, see what your friends want, and stop keeping skin names in a notes file. Quick tour?" },
  { el: "#wnav", title: "Pick a weapon", text: "Choose a category, then a specific weapon: Shotguns → Bucky shows only Bucky skins." },
  { el: "#q", title: "Search", text: "Type a skin, a weapon or a collection: \"prime\" finds every Prime skin." },
  { el: () => (isMobile() ? "#open-filters" : "#filters"), title: "Filters", text: "Narrow down by rarity or collection, or show only what you want or already own." },
  { el: "#grid .add", title: "Add to your wishlist", text: "Tap + Wishlist, then say how much you want it: Low, Med or High. ✓ Owned marks the skins you already have." },
  { el: "#grid .play", title: "Watch it in action", text: "Skins with upgrades have a video of their final, fully upgraded level." },
  { el: '.tabs [data-view="wish"]', title: "Your wishlist", text: "Everything you added, grouped by priority, with an indicative VP total. You can back it up to a file from there." },
  { el: '.tabs [data-view="friends"]', title: "Friends", text: "Sign in with Google to keep your list on every device and to see your friends' wishlists." },
  { el: '.tabs [data-view="import"]', title: "Import your old list", text: "Paste your notes, even messy ones like \"reaver op\": Skinlist finds the skins for you." },
];
let tour = null;

function tourTarget(step) {
  const sel = typeof step.el === "function" ? step.el() : step.el;
  const t = sel && document.querySelector(sel);
  return t && t.getClientRects().length ? t : null;
}

function startTour() {
  if (tour) return;
  S.view = "browse"; S.friendOpen = null; openSheet(false); render(); window.scrollTo(0, 0);
  const mk = (cls) => Object.assign(document.createElement("div"), { className: cls });
  tour = { i: 0, block: mk("tour-block"), hole: mk("tour-hole"), tip: mk("tour-tip") };
  tour.tip.setAttribute("role", "dialog");
  tour.tip.setAttribute("aria-modal", "true");
  tour.tip.setAttribute("aria-labelledby", "tour-title");
  document.body.append(tour.block, tour.hole, tour.tip);
  showStep(0, 1);
}

function endTour() {
  if (!tour) return;
  tour.block.remove(); tour.hole.remove(); tour.tip.remove(); tour = null;
  try { localStorage.setItem(TOUR_KEY, "1"); } catch { /* fine: it shows again next time */ }
  setTimeout(showInstallBar, 1500); // never on top of the tour: offered once it's over
}

function showStep(i, dir) {
  // Steps whose element isn't on screen (e.g. no skin with a video in view) are skipped.
  while (i > 0 && i < TOUR.length && TOUR[i].el && !tourTarget(TOUR[i])) i += dir;
  if (i >= TOUR.length) return endTour();
  i = Math.max(i, 0);
  tour.i = i;
  const step = TOUR[i], last = i === TOUR.length - 1;
  tourTarget(step)?.scrollIntoView({ block: "center" });
  tour.tip.innerHTML = `${i === 0 ? `<img class="tour-logo" src="assets/logo.png" alt="">` : ""}
    <h3 id="tour-title">${step.title}</h3><p>${step.text}</p>
    <div class="tour-nav"><span class="muted">${i + 1} / ${TOUR.length}</span><span class="spacer"></span>
    ${i ? `<button class="link" data-tour="back">Back</button>` : `<button class="link" data-tour="skip">Skip</button>`}
    <button class="btn cut" data-tour="next">${last ? "Done" : i === 0 ? "Show me" : "Next"}</button></div>`;
  placeTour();
  tour.tip.querySelector('[data-tour="next"]').focus({ preventScroll: true });
}

/** Puts the spotlight on the target and the bubble below it, else above, else beside it. */
function placeTour() {
  const { hole, tip } = tour, t = TOUR[tour.i].el ? tourTarget(TOUR[tour.i]) : null;
  const W = innerWidth, H = innerHeight, w = tip.offsetWidth, h = tip.offsetHeight, pad = 6, gap = 14;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
  if (!t) {
    Object.assign(hole.style, { left: `${W / 2}px`, top: `${H / 2}px`, width: "0px", height: "0px" });
    hole.classList.add("none");
    Object.assign(tip.style, { left: `${(W - w) / 2}px`, top: `${(H - h) / 2}px` });
    return;
  }
  hole.classList.remove("none");
  const r = t.getBoundingClientRect();
  Object.assign(hole.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + 2 * pad}px`, height: `${r.height + 2 * pad}px` });
  let left = clamp(r.left + r.width / 2 - w / 2, 8, W - w - 8), top;
  if (r.bottom + pad + gap + h <= H - 8) top = r.bottom + pad + gap;
  else if (r.top - pad - gap - h >= 8) top = r.top - pad - gap - h;
  else { // tall target (the filter sidebar): beside it
    top = clamp(r.top, 8, H - h - 8);
    left = r.right + gap + w <= W - 8 ? r.right + gap : clamp(r.left - gap - w, 8, W - w - 8);
  }
  Object.assign(tip.style, { left: `${left}px`, top: `${top}px` });
}

// ---------- install the app ----------

const INSTALL_KEY = "skinlist.install.v1";
let installPrompt = null; // Chrome's deferred install dialog, when it offers one
const readInstall = () => { try { return JSON.parse(localStorage.getItem(INSTALL_KEY)) ?? {}; } catch { return {}; } };
const writeInstall = (v) => { try { localStorage.setItem(INSTALL_KEY, JSON.stringify(v)); } catch { /* it just shows again */ } };
const currentInstallMode = () => installMode({
  ua: navigator.userAgent, touch: navigator.maxTouchPoints > 1, hasPrompt: Boolean(installPrompt),
  standalone: matchMedia("(display-mode: standalone)").matches || navigator.standalone === true,
});

const INSTALL_STEPS = {
  ios: `<ol class="steps"><li>Tap the <b>Share</b> button <span class="ico">⬆︎</span> (on newer iPhones it's inside the <b>⋯</b> menu).</li>
    <li>Scroll and tap <b>Add to Home Screen</b> <span class="ico">⊞</span>.</li><li>Tap <b>Add</b>. Skinlist is now on your home screen.</li></ol>`,
  android: `<ol class="steps"><li>Open the browser menu <span class="ico">⋮</span>.</li>
    <li>Tap <b>Install app</b> or <b>Add to Home screen</b>.</li><li>Confirm. Skinlist is now on your home screen.</li></ol>`,
  inapp: `<p>You opened this page inside another app, and those can't install anything.</p>
    <ol class="steps"><li>Copy the link with the button below, or tap the app's menu and choose <b>Open in browser</b>.</li>
    <li>Open it in <b>Safari</b> (iPhone) or <b>Chrome</b> (Android) and install from there.</li></ol>`,
};

async function runInstall(mode) {
  if (mode === "prompt") {
    installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    installPrompt = null;
    if (outcome === "accepted") { writeInstall({ installed: true }); hideInstallBar(); }
    return;
  }
  $("#install-body").innerHTML = INSTALL_STEPS[mode];
  $("#install-copy").classList.toggle("hide", mode !== "inapp");
  $("#install-dialog").showModal();
}

function showInstallBar() {
  const mode = currentInstallMode();
  if (!mode || tour || !shouldNag(readInstall(), Date.now()) || $("#install-bar")) return;
  const bar = Object.assign(document.createElement("div"), { id: "install-bar", className: "install-bar" });
  bar.innerHTML = `<img src="assets/logo.png" alt=""><p><b>Install Skinlist</b><span>${mode === "inapp" ? "Open it in your browser to install" : "Opens full screen from your home screen"}</span></p>
    <button class="btn cut" data-install="go">${mode === "prompt" ? "Install" : "How?"}</button>
    <button class="x" data-install="close" aria-label="Not now">✕</button>`;
  document.body.append(bar);
}
function hideInstallBar() { $("#install-bar")?.remove(); }

async function openFriend(uid) {
  S.friendOpen = { uid, items: null }; render();
  try {
    const items = sanitizeItems(await cloud.getWishlist(uid));
    if (S.friendOpen?.uid === uid) { S.friendOpen.items = items; render(); }
  } catch (err) { S.friendOpen = null; cloudError(err); }
}

async function act(el) {
  const a = el.dataset.act;
  try {
    if (a === "signin") await cloud.signIn();
    else if (a === "signout") await cloud.signOut();
    else if (a === "nick") $("#nick-dialog").showModal();
    else if (a === "goto-friends") { S.view = "friends"; render(); }
    else if (a === "copy") { await navigator.clipboard.writeText(S.profile.nick); toast("Nickname copied."); }
    else if (a === "accept") await cloud.acceptFriend(el.dataset.id);
    else if (a === "remove") { if (!el.dataset.confirm || confirm("Remove this friend? They'll stop seeing your wishlist.")) await cloud.removeFriend(el.dataset.id); }
    else if (a === "open") openFriend(el.dataset.uid);
    else if (a === "back") { S.friendOpen = null; render(); }
    else if (a === "tour") startTour();
    else if (a === "help") {
      // On a phone "?" offers the guide and the install steps; elsewhere it's just the guide.
      if (!currentInstallMode()) return startTour();
      $("#help-menu").classList.toggle("hide");
    }
    else if (a === "install") { $("#help-menu").classList.add("hide"); runInstall(currentInstallMode()); }
  } catch (err) { cloudError(err); }
}

function bind() {
  document.querySelector(".tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-view]"); if (!b) return;
    S.view = b.dataset.view; if (S.view !== "friends") S.friendOpen = null;
    render(); window.scrollTo(0, 0);
  });
  // priority bars and owned toggles anywhere in the page
  document.body.addEventListener("click", (e) => {
    const v = e.target.closest("[data-play]");
    if (v) return openVideo(S.byId.get(v.dataset.play));
    const p = e.target.closest("[data-prio]");
    if (p && !p.disabled) {
      const id = p.dataset.id, v = Number(p.dataset.prio), adding = v > 0 && !S.items[id]?.p;
      // Launch before setEntry: the re-render replaces the card, and a detached image measures 0x0.
      if (adding) flyToWishlist(p.closest(".card")?.querySelector(".img img"));
      setEntry(id, { p: v });
      return pop(document.querySelector(`.seg button.on[data-id="${id}"]`), 1.2);
    }
    const o = e.target.closest("[data-own]");
    if (o) { const id = o.dataset.id; setEntry(id, { o: !S.items[id]?.o }); return pop(document.querySelector(`[data-own][data-id="${id}"]`), 1.4); }
    const ins = e.target.closest("[data-install]");
    if (ins) {
      const mode = currentInstallMode();
      hideInstallBar();
      return ins.dataset.install === "go" && mode ? runInstall(mode) : writeInstall({ ...readInstall(), dismissed: Date.now() });
    }
    if (!e.target.closest("#help-menu, [data-act=help]")) $("#help-menu").classList.add("hide");
    const a = e.target.closest("[data-act]");
    if (a) return act(a);
  });
  $("#filters").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const f = S.f, d = b.dataset;
    if (d.tier) f.tiers.has(d.tier) ? f.tiers.delete(d.tier) : f.tiers.add(d.tier);
    else if (d.status) f.status = d.status;
    else if (b.id === "reset-filters") { Object.assign(f, { q: "", tiers: new Set(), theme: "", status: "all" }); $("#q").value = ""; $("#f-theme").value = ""; }
    else if (b.id === "close-filters") return openSheet(false);
    else return;
    S.shown = PAGE; renderFilters(); renderGrid(true);
  });
  $("#wnav").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const f = S.f, d = b.dataset;
    if (d.cat !== undefined) { f.cat = d.cat || null; f.wep = null; }
    else if (d.wep !== undefined) f.wep = d.wep || null;
    else return;
    S.shown = PAGE; renderFilters(); renderGrid(true);
  });
  $("#q").addEventListener("input", (e) => { S.f.q = e.target.value; S.shown = PAGE; renderGrid(); });
  $("#f-theme").addEventListener("input", (e) => { S.f.theme = e.target.value; S.shown = PAGE; renderFilters(); renderGrid(); });
  $("#sort").addEventListener("change", (e) => { S.f.sort = e.target.value; renderGrid(true); });
  $("#more").addEventListener("click", () => { S.shown += PAGE; renderGrid(); });
  $("#open-filters").addEventListener("click", () => openSheet(true));
  $("#backdrop").addEventListener("click", () => openSheet(false));

  $("#backup").addEventListener("click", () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([toBackup(S.items)], { type: "application/json" }));
    a.download = `skinlist-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click(); URL.revokeObjectURL(a.href);
  });
  $("#restore").addEventListener("change", async (e) => {
    const file = e.target.files[0]; e.target.value = "";
    if (!file) return;
    try {
      const items = parseBackup(await file.text());
      addMany(items); // merge, never replace: a wrong file can't wipe the list
      toast(`Restored ${Object.keys(items).length} skins (merged with your list).`);
    } catch (err) { toast(err.message, true); }
  });

  $("#import-run").addEventListener("click", () => {
    S.importRows = parseList($("#import-text").value, S.index)
      .map((r) => (r.header ? r : { ...r, choice: r.status === "found" ? [...r.ids] : [] }));
    renderImport();
    $("#import-results").scrollIntoView({ block: "start", behavior: reduceMotion.matches ? "auto" : "smooth" });
  });
  $("#import-results").addEventListener("click", (e) => {
    const j = e.target.closest("[data-jump]");
    if (j) {
      const block = document.getElementById(`ib-${j.dataset.jump}`);
      block.scrollIntoView({ block: "center", behavior: reduceMotion.matches ? "auto" : "smooth" });
      block.classList.remove("flash"); void block.offsetWidth; block.classList.add("flash"); // restart the highlight
      return;
    }
    const t = e.target.closest("[data-pick], [data-all]"); if (!t) return;
    const r = S.importRows[t.dataset.row ?? t.dataset.all];
    if (t.dataset.all !== undefined) r.choice = r.choice.length === r.ids.length ? [] : [...r.ids];
    else { const id = t.dataset.pick; r.choice = r.choice.includes(id) ? r.choice.filter((x) => x !== id) : [...r.choice, id]; }
    renderImport();
  });
  $("#import-add").addEventListener("click", () => {
    const def = Number($("#import-prio").value);
    const add = {};
    // "!!!" in the old list wins over the default; the same skin on two lines keeps the higher priority.
    for (const r of S.importRows) for (const id of r.choice ?? []) {
      const p = r.priority ?? def;
      add[id] = { p: Math.max(p, add[id]?.p ?? 0), o: false };
    }
    addMany(add);
    const n = Object.keys(add).length, skipped = pendingRows();
    toast(`Added ${n} skins to your wishlist.`);
    S.importRows = [];
    $("#import-results").innerHTML = `<div class="iattn ${skipped.length ? "" : "done"}"><h3>Added ${n} skins</h3>${skipped.length
      ? `<p>These lines were <b>not</b> added. Search them in Browse, or fix them in the text above and press Match again:</p>
        <ul>${skipped.map(({ r }) => `<li><span class="${r.status === "none" ? "no" : "amb"}">●</span> ${lineLabel(r)}</li>`).join("")}</ul>`
      : `<p>Every line of your list made it in.</p>`}</div>`;
    renderImport();
  });

  // The friends view is re-rendered, so listen on the section rather than on the form itself.
  $("#view-friends").addEventListener("submit", async (e) => {
    if (e.target.id !== "add-friend") return;
    e.preventDefault();
    const input = e.target.nick;
    try { toast(await cloud.sendFriendRequest(input.value)); input.value = ""; }
    catch (err) { toast(err.message, true); }
  });

  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-tour]"); if (!b || !tour) return;
    const d = b.dataset.tour;
    if (d === "skip") endTour();
    else if (d === "back") showStep(tour.i - 1, -1);
    else if (tour.i === TOUR.length - 1) endTour();
    else showStep(tour.i + 1, 1);
  });
  document.addEventListener("keydown", (e) => {
    if (!tour) return;
    if (e.key === "Escape") endTour();
    else if (e.key === "ArrowRight") showStep(tour.i + 1, 1);
    else if (e.key === "ArrowLeft") showStep(tour.i - 1, -1);
  });
  addEventListener("resize", () => tour && placeTour());

  const vd = $("#video-dialog"), video = $("#video");
  vd.addEventListener("close", () => { video.pause(); video.removeAttribute("src"); video.load(); });
  vd.addEventListener("click", (e) => { if (e.target === vd || e.target.id === "video-close") vd.close(); });
  $("#install-copy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(location.href.split("#")[0]); toast("Link copied. Paste it in Safari or Chrome."); }
    catch { toast("Couldn't copy: use the app's menu → Open in browser.", true); }
  });
  video.addEventListener("error", () => {
    if (video.getAttribute("src")) $("#video-err").textContent = "This video isn't available right now (it may have moved after a game patch).";
  });

  $("#nick-form").addEventListener("submit", async (e) => {
    if (e.submitter?.value !== "ok") return;
    e.preventDefault();
    const name = $("#nick-input").value.trim();
    if (!cloud.NICK_NAME.test(name)) { $("#nick-err").textContent = "3-16 letters, digits or _ (no spaces)."; return; }
    $("#nick-ok").disabled = true; $("#nick-err").textContent = "";
    try {
      S.profile = await cloud.claimNickname(name);
      $("#nick-dialog").close();
      watchFriends(); render();
      toast(`You're ${S.profile.nick}.`);
    } catch (err) { $("#nick-err").textContent = err.message; }
    finally { $("#nick-ok").disabled = false; }
  });
}

// Chrome fires this when the page is installable; keep it so our own button can open its dialog.
addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault(); installPrompt = e;
  const go = document.querySelector('#install-bar [data-install="go"]'); if (go) go.textContent = "Install";
});
addEventListener("appinstalled", () => { writeInstall({ installed: true }); hideInstallBar(); });

async function start() {
  S.items = loadLocal();
  bind();
  try {
    S.skins = await loadCatalog();
  } catch (err) {
    console.error(err);
    $("#loading").innerHTML = `Couldn't load the skin catalog from valorant-api.com.<br><br><button class="btn cut" onclick="location.reload()">Retry</button>`;
    return;
  }
  S.byId = new Map(S.skins.map((s) => [s.id, s]));
  S.index = buildIndex(S.skins);
  $("#themes").innerHTML = [...new Set(S.skins.map((s) => s.theme).filter(Boolean))].sort()
    .map((t) => `<option value="${esc(t)}">`).join("");
  $("#loading").remove();
  render();
  let seen = true;
  try { seen = Boolean(localStorage.getItem(TOUR_KEY)); } catch { /* storage blocked: don't nag every visit */ }
  if (!seen) setTimeout(startTour, 500);
  else setTimeout(showInstallBar, 3000);
  cloud.initCloud(onCloudState).catch((err) => { console.error(err); toast("Online features unavailable right now.", true); });
}

start();
