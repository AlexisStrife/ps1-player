"use strict";
/* Memory cards: kept on the device, and copied to the account when signed in.
   The device copy is the one in use, so everything works offline.
   A save record: { id, data, at, dev, uid, base, sent }
     base: the account copy's version this one came from. sent: this exact card is already in the account.
   Nothing is overwritten silently: when both sides changed, the person chooses, and the other card is kept as "previous". */

const CARD = 131072;
const isCard = d => d?.length === CARD && d[0] === 77 && d[1] === 67; // starts with "MC"
// The card's frame 63 is a scratch area for write tests, so it doesn't count as a change
const sameCard = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i] || (i >= 0x1f80 && i < 0x2000));
const blocks = d => { const r = []; for (let i = 1; i < 16; i++) if (d[i * 128] === 0x51) r.push(i); return r; };
const noSaves = d => !isCard(d) || !blocks(d).length;
const titles = d => blocks(d).map(i => { try { return new TextDecoder("shift_jis").decode(d.slice(i * 8192 + 4, i * 8192 + 68)).split("\0")[0].normalize("NFKC").trim(); } catch { return "Save"; } });
const device = () => { const u = navigator.userAgent; return /iPhone/.test(u) ? "iPhone" : /iPad/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1) ? "iPad" : /Android/.test(u) ? "Android" : /Windows/.test(u) ? "Windows PC" : /Mac/.test(u) ? "Mac" : "computer"; };
const when = t => new Date(t).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

// Reads and changes one save record in a single step, so playing and syncing can't undo each other
async function editSave(id, fn) {
  const tx = (await db).transaction("saves", "readwrite"), o = tx.objectStore("saves");
  return new Promise((ok, no) => {
    let out; const r = o.get(id);
    r.onsuccess = () => { out = fn(r.result); if (out) o.put({ ...out, id }); };
    tx.oncomplete = () => ok(out); tx.onerror = tx.onabort = () => no(tx.error);
  });
}
const keepPrevious = async (id, s) => { if (s && !noSaves(s.data)) await editSave(id + "~prev", () => ({ data: s.data, at: s.at, dev: s.dev, uid: s.uid, sent: false })); };
// Replaces the card in use with another one, keeping the current one as "previous"
async function replaceCard(id, data, at) {
  await keepPrevious(id, await get("saves", id));
  await editSave(id, old => ({ ...old, data, at, dev: device(), sent: false }));
}

const account = (() => {
  const on = location.protocol.startsWith("http"); // the key only answers to the online page
  const T = window.PS1_TEST || {}, KEY = "?key=" + FIREBASE.apiKey;
  const AUTH = (T.auth || "https://identitytoolkit.googleapis.com") + "/v1/accounts:", TOKEN = (T.token || "https://securetoken.googleapis.com") + "/v1/token";
  const DB = (T.db || "https://firestore.googleapis.com") + `/v1/projects/${FIREBASE.projectId}/databases/(default)/documents/users/`;
  let user = null, status = "", running = null, again = false, tell = () => {};
  try { user = JSON.parse(localStorage.getItem("ps1player.session")); } catch { /* signed out */ }
  const remember = () => { try { user ? localStorage.setItem("ps1player.session", JSON.stringify(user)) : localStorage.removeItem("ps1player.session"); } catch { /* this visit only */ } };
  const setStatus = s => { status = s; tell(); };
  const WORDS = { INVALID_LOGIN_CREDENTIALS: "The email or password is not right.", EMAIL_NOT_FOUND: "The email or password is not right.", INVALID_PASSWORD: "The email or password is not right.",
    INVALID_EMAIL: "That email address is not valid.", MISSING_PASSWORD: "Enter a password.", TOO_MANY_ATTEMPTS_TRY_LATER: "Too many attempts. Wait a few minutes.", USER_DISABLED: "This account is disabled." };

  async function call(url, opt = {}) {
    let r; try { r = await fetch(url, opt); } catch { throw Object.assign(new Error("No connection."), { offline: true }); }
    const j = await r.json().catch(() => ({}));
    if (r.ok) return j;
    const raw = String(j.error?.message || r.status), code = raw.split(/[ :]/)[0];
    throw Object.assign(new Error(WORDS[code] || (r.status === 403 ? "The account's storage refused access." : "The account service answered: " + raw.slice(0, 120))), { code, status: r.status, state: j.error?.status });
  }
  async function token() {
    if (user.exp - Date.now() > 60000) return user.token;
    const me = user;
    try {
      const j = await call(TOKEN + KEY, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: me.refresh }) });
      Object.assign(me, { token: j.id_token, refresh: j.refresh_token, exp: Date.now() + j.expires_in * 1000 });
      if (user === me) remember();
      return me.token;
    } catch (e) {
      if (/TOKEN_EXPIRED|INVALID_REFRESH_TOKEN|USER_NOT_FOUND|USER_DISABLED/.test(e.code) && user === me) { user = null; remember(); throw new Error("Please sign in again."); }
      throw e;
    }
  }
  const request = async (path, opt = {}) => call(DB + user.uid + "/ps1" + path, { ...opt, headers: { authorization: "Bearer " + await token(), "content-type": "application/json" } });

  /* cards travel compressed: a typical one shrinks from 128 KB to a few KB */
  const through = async (b, s) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(s)).arrayBuffer());
  const b64 = b => { let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  async function fetchCard(id) {
    let j; try { j = await request("/" + encodeURIComponent(id)); } catch (e) { if (e.status === 404) return null; throw e; }
    const f = j.fields, raw = unb64(f.data.bytesValue), data = f.gz?.booleanValue ? await through(raw, new DecompressionStream("gzip")) : raw;
    if (!isCard(data)) throw new Error("The account's copy of a save is damaged. The one on this device is untouched.");
    return { data, at: +f.at.integerValue, dev: f.dev?.stringValue || "", t: j.updateTime };
  }
  // Uploads only if the account copy is still the version we know about. Returns false when it isn't.
  async function upload(id, s, base) {
    const gz = typeof CompressionStream !== "undefined" && typeof DecompressionStream !== "undefined", data = gz ? await through(s.data, new CompressionStream("gzip")) : s.data;
    const body = JSON.stringify({ fields: { data: { bytesValue: b64(data) }, gz: { booleanValue: gz }, at: { integerValue: String(s.at) }, dev: { stringValue: s.dev || device() } } });
    const only = base === undefined ? "" : "?currentDocument." + (base ? "updateTime=" + encodeURIComponent(base) : "exists=false");
    let j;
    try { j = await request("/" + encodeURIComponent(id) + only, { method: "PATCH", body, keepalive: body.length < 60000 }); }
    catch (e) { if (base !== undefined && (/FAILED_PRECONDITION|ALREADY_EXISTS|NOT_FOUND|ABORTED/.test(e.state) || e.status === 409 || e.status === 412)) return false; throw e; }
    await editSave(id, now => now && { ...now, uid: user.uid, base: j.updateTime, sent: sameCard(now.data, s.data) });
    return true;
  }

  const conflicts = new Map();
  async function syncOne(id, cloudTime) {
    const mine = await get("saves", id), playing = window.card?.id === id;
    if (id.endsWith("~prev")) { if (mine && !mine.sent) await upload(id, mine); else if (!mine && cloudTime) { const c = await fetchCard(id); if (c) await editSave(id, () => ({ data: c.data, at: c.at, dev: c.dev, uid: user.uid, base: c.t, sent: true })); } return; }
    const has = mine && !noSaves(mine.data), base = mine?.uid === user.uid ? mine.base : undefined;
    if (!cloudTime) { if (has && !await upload(id, mine, null)) again = true; return; }
    if (has && base === cloudTime) { if (!mine.sent && !await upload(id, mine, base)) again = true; return; }
    if (playing) return; // never swap the card under a running game; settled on Exit
    const c = await fetchCard(id); if (!c) { again = true; return; }
    const take = () => editSave(id, () => ({ data: c.data, at: c.at, dev: c.dev, uid: user.uid, base: c.t, sent: true }));
    if (!has || sameCard(mine.data, c.data)) return void await take();
    if (base && mine.sent) { await keepPrevious(id, mine); return void await take(); }
    conflicts.set(id, c);
  }
  async function pass() {
    const list = new Map(); let page = "";
    do {
      const j = await request("?pageSize=300&mask.fieldPaths=at" + (page && "&pageToken=" + encodeURIComponent(page)));
      for (const d of j.documents || []) list.set(decodeURIComponent(d.name.split("/").pop()), d.updateTime);
      page = j.nextPageToken || "";
    } while (page);
    conflicts.clear();
    for (const id of new Set([...list.keys(), ...(await all("saves")).map(s => s.id)])) if (!id.includes("@")) await syncOne(id, list.get(id));
  }
  function sync() {
    if (!on || !user) return Promise.resolve();
    if (running) { again = true; return running; }
    return running = (async () => {
      setStatus("Syncing saves…");
      try {
        for (let i = 0; i < 4; i++) { again = false; await pass(); if (!again) break; }
        setStatus(conflicts.size ? "Two versions of a save. Choose which one to keep." : "Saves are up to date. Last checked " + new Date().toLocaleTimeString(undefined, { timeStyle: "short" }) + ".");
      } catch (e) { setStatus(e.offline ? "No connection. Your saves are on this device and will sync later." : e.message); }
      finally { running = null; }
    })();
  }
  async function signIn(email, password) {
    const j = await call(AUTH + "signInWithPassword" + KEY, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password, returnSecureToken: true }) });
    // saves that belong to another account are set aside, not mixed into this one
    for (const s of await all("saves")) if (s.uid && s.uid !== j.localId && !s.id.includes("@")) { await put("saves", { ...s, id: s.id + "@" + s.uid }); await del("saves", s.id); }
    for (const s of await all("saves")) if (s.id.endsWith("@" + j.localId)) { await put("saves", { ...s, id: s.id.split("@")[0] }); await del("saves", s.id); }
    user = { uid: j.localId, email: j.email, token: j.idToken, refresh: j.refreshToken, exp: Date.now() + j.expiresIn * 1000 }; remember();
    await sync();
  }
  // Settles a conflict: the chosen card stays in use, the other becomes "previous"
  async function settle(id, useAccount) {
    const c = conflicts.get(id), mine = await get("saves", id); if (!c) return;
    if (useAccount) { await keepPrevious(id, mine); await editSave(id, () => ({ data: c.data, at: c.at, dev: c.dev, uid: user.uid, base: c.t, sent: true })); }
    else { await keepPrevious(id, c); await editSave(id, now => ({ ...now, uid: user.uid, base: c.t, sent: false })); }
    conflicts.delete(id); await sync();
  }
  return { on, sync, signIn, settle, conflicts, get user() { return user; }, get status() { return status; }, onchange(f) { tell = f; },
    signOut() { user = null; conflicts.clear(); remember(); setStatus(""); },
    reset: email => call(AUTH + "sendOobCode" + KEY, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ requestType: "PASSWORD_RESET", email }) }) };
})();

/* ---------- screens ---------- */
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
// Shows a small window with buttons; answers with the chosen button's value, or null
function choose(title, text, options) {
  return new Promise(done => {
    const d = el("dialog", {}, el("h2", { textContent: title }), ...text.map(t => el("p", { textContent: t })),
      ...options.map(([value, label, quiet]) => el("button", { textContent: label, className: quiet ? "q" : "", onclick: () => { d.returnValue = value; d.close(value); } })));
    d.onclose = () => { d.remove(); done(d.returnValue || null); };
    document.body.append(d); d.showModal();
  });
}
const describe = s => `${when(s.at)}${s.dev ? ", " + s.dev : ""}`;

let asking = null;
const askConflicts = () => asking ||= settleAll().finally(() => { asking = null; });
async function settleAll() {
  for (const [id, c] of [...account.conflicts]) {
    const mine = await get("saves", id), name = (await get("games", id))?.title || id;
    if (!mine) continue;
    const pick = await choose(`Which ${name} save?`, ["It was played on two devices without syncing in between.", `This device: ${describe(mine)}. ${titles(mine.data).join(", ")}`, `Account: ${describe(c)}. ${titles(c.data).join(", ")}`, "The other one is kept as the previous save."],
      [["mine", "Use this device's"], ["cloud", "Use the account's"], ["", "Decide later", true]]);
    if (pick) await account.settle(id, pick === "cloud");
  }
}

async function giveCard(name, data) {
  const f = new File([data], name.replace(/[^\p{L}\p{N} ._-]/gu, "") + ".mcd", { type: "application/octet-stream" });
  if (matchMedia("(any-pointer: coarse)").matches && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === "AbortError") return; } }
  const a = el("a", { href: URL.createObjectURL(f), download: f.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const pickFile = () => new Promise(ok => { const i = el("input", { type: "file" }); i.style.display = "none"; document.body.append(i); i.onchange = () => { ok(i.files[0]); i.remove(); }; i.oncancel = () => { ok(null); i.remove(); }; i.click(); });

async function saveMenu(g) {
  const s = await get("saves", g.id), prev = await get("saves", g.id + "~prev"), has = s && !noSaves(s.data);
  const text = [has ? `Last saved ${describe(s)}. ${titles(s.data).join(", ")}` : "No saves yet. Save inside the game and it appears here."];
  if (has && account.user) text.push(s.sent ? "Copied to your account." : "Not in your account yet.");
  if (prev) text.push(`Previous save: ${describe(prev)}.`);
  const pick = await choose(`${g.title} save`, text, [...(has ? [["get", "Download save file"]] : []), ["load", "Load a save file"], ...(prev ? [["prev", "Go back to previous save"]] : []), ["", "Close", true]]);
  if (pick === "get") await giveCard(g.title, s.data);
  if (pick === "prev") { await replaceCard(g.id, prev.data, Date.now()); say("Previous save restored. The one it replaced is kept as the previous save."); await account.sync(); }
  if (pick === "load") {
    const f = await pickFile(); if (!f) return;
    const d = new Uint8Array(await f.slice(0, CARD + 1).arrayBuffer());
    if (!isCard(d)) return say("That isn't a PS1 memory card file. It should be a .mcd, .mcr or .srm of exactly 128 KB.");
    await replaceCard(g.id, d, Date.now()); say(`Save loaded for ${g.title}.` + (has ? " The one it replaced is kept as the previous save." : "")); await account.sync();
  }
}

function drawAccount() {
  const box = $("account"), u = account.user;
  if (!account.on) return box.replaceChildren(el("p", {}, "Signing in works in the ", el("a", { href: "https://alexisstrife.github.io/ps1-player/", textContent: "online version" }), ". From this folder, use the Save button on a game to move its save by file."));
  if (u) {
    if (box.dataset.for !== u.uid) {
      box.dataset.for = u.uid;
      box.replaceChildren(el("p", { textContent: u.email }), el("p", { id: "syncing" }), el("button", { textContent: "Sync now", onclick: () => account.sync().then(askConflicts) }),
        el("button", { textContent: "Sign out", className: "q", onclick: async () => { if (await choose("Sign out?", ["Your saves stay on this device and in your account."], [["yes", "Sign out"], ["", "Cancel", true]])) account.signOut(); } }));
    }
    $("syncing").textContent = account.status; return;
  }
  if (box.dataset.for === "out") return;
  box.dataset.for = "out";
  const email = el("input", { type: "email", id: "email", autocomplete: "username", required: true }), pass = el("input", { type: "password", id: "password", autocomplete: "current-password", required: true }), err = el("p", { id: "err" }), go = el("button", { textContent: "Sign in" });
  err.setAttribute("role", "alert");
  box.replaceChildren(el("p", { textContent: "Sign in to keep your saves safe and use them on every device. It's the same account as Riftbinder." }),
    el("form", { onsubmit: async e => {
      e.preventDefault(); go.disabled = true; err.textContent = "";
      try { await account.signIn(email.value.trim(), pass.value); await askConflicts(); } catch (x) { err.textContent = x.message; } finally { go.disabled = false; }
    } }, el("label", {}, "Email", email), el("label", {}, "Password", pass), err, go,
      el("button", { type: "button", textContent: "Forgot password", className: "q", onclick: async () => { if (!email.reportValidity()) return; try { await account.reset(email.value.trim()); err.textContent = "If that account exists, a reset email is on its way."; } catch (x) { err.textContent = x.message; } } })));
}
account.onchange(drawAccount);
