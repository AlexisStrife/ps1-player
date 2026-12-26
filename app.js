"use strict";
// Games and BIOS files stay in this browser and are never uploaded. Saves are copied to your account only when you sign in (saves.js).
const $ = id => document.getElementById(id);
const say = t => { $("msg").textContent = t; };

/* ---------- local storage ---------- */
const db = new Promise((ok, no) => {
  const r = indexedDB.open("ps1player", 2);
  r.onupgradeneeded = () => {
    const has = r.result.objectStoreNames;
    for (const [name, keyPath] of [["games", "id"], ["bios", "region"], ["saves", "id"], ["pieces", ["set", "n"]]])
      if (!has.contains(name)) r.result.createObjectStore(name, { keyPath });
  };
  r.onblocked = () => say("Close any other tabs with the player, then reload.");
  r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result); }; r.onerror = () => no(r.error);
});
const run = async (store, mode, fn) => {
  const tx = (await db).transaction(store, mode), req = fn(tx.objectStore(store));
  return new Promise((ok, no) => { tx.oncomplete = () => ok(req.result); tx.onerror = tx.onabort = () => no(tx.error); });
};
const all = s => run(s, "readonly", o => o.getAll());
const put = (s, v) => run(s, "readwrite", o => o.put(v));
const get = (s, k) => run(s, "readonly", o => o.get(k));
const del = (s, k) => run(s, "readwrite", o => o.delete(k));

/* ---------- adding files ---------- */
const latin = async blob => new TextDecoder("latin1").decode(await blob.arrayBuffer());
const REGION = { U: "US", E: "Europe", P: "Japan" };

const REGIONS = ["US", "Europe", "Japan"];
const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer;
const unpack = pack => REGIONS.filter(r => pack.files[r]).map(region => ({ region, data: bytes(pack.files[region]) }));
const isPack = f => /\.ps1bios/i.test(f.name);

// Official BIOS files win when there are any: same region as the game first, then any other region.
// Otherwise OpenBIOS, which is always included. Returns { name, data }; no data means the emulator's own substitute.
function chooseBios(g, bios, choice = biosChoice(g.id)) {
  if (choice === "none") return { name: "Emulator's own" };
  const b = choice === "open" ? null : bios.find(b => b.region === choice) || bios.find(b => b.region === g.region) || bios[0];
  return b ? { name: b.region, data: b.data } : { name: "OpenBIOS", data: bytes(OPENBIOS) };
}

// The BIOS files that came in the private folder (only on your own copy), plus any added by hand
async function getBios() {
  const list = window.BIOS_PACK ? unpack(BIOS_PACK) : [];
  for (const b of await all("bios")) if (!list.some(x => x.region === b.region)) list.push(b);
  return list;
}

async function addBios(files) {
  let n = 0;
  for (const f of files) {
    if (isPack(f)) {
      try { for (const b of unpack(JSON.parse(await f.text()))) { await put("bios", b); n++; } } catch { /* reported below */ }
      continue;
    }
    if (f.size !== 524288) continue;
    const m = (await latin(f)).match(/System ROM Version [\d.]+ [\d/]+ ([A-Z])/);
    const region = { A: "US", E: "Europe", J: "Japan" }[m && m[1]] || "Japan";
    await put("bios", { region, data: await f.arrayBuffer() }); n++;
  }
  say(n ? "BIOS saved. You won't need to add it again on this device." : "That isn't a BIOS pack or a PS1 BIOS file.");
  draw();
}

/* Games unpacked from a .zip or .7z are stored in pieces of a few MB, so they never sit in memory whole */
const PIECE = 8 << 20;
const setRange = set => IDBKeyRange.bound([set, 0], [set, Infinity]);
const dropSet = set => del("pieces", setRange(set));
const discBlob = async t => t instanceof Blob ? t : new Blob((await run("pieces", "readonly", o => o.getAll(setRange(t.set)))).map(p => p.data));
const dropGame = async g => { for (const t of g.tracks) if (!(t instanceof Blob)) await dropSet(t.set); await del("games", g.id); };

// Clears pieces left behind by an import that was interrupted
async function tidy() {
  const used = new Set((await all("games")).flatMap(g => g.tracks.map(t => t.set)));
  const sets = new Set((await run("pieces", "readonly", o => o.getAllKeys())).map(k => k[0]));
  for (const s of sets) if (!used.has(s) && Date.now() - parseInt(s) > 6 * 3600e3) await dropSet(s);
}

const isDisc = n => /\.(bin|img|iso)$/i.test(n), isCue = n => /\.cue$/i.test(n), base = n => n.split(/[\\/]/).pop();

// Returns { cues: [text], discs: [{ name, size, track, blob }] } from a .zip or .7z
async function unpackArchive(file) {
  say(`Opening ${file.name}…`);
  const ar = await Archive.open(file), wanted = ar.entries.filter(e => (isDisc(e.name) || isCue(e.name)) && !/(^|\/)(\._|__MACOSX)/.test(e.name));
  if (!wanted.some(e => isDisc(e.name))) throw new Error("there's no .bin game inside" + (ar.entries.some(e => /\.(chd|ecm|pbp|zip|7z|rar)$/i.test(e.name)) ? ", only a format the player can't read." : "."));
  if (wanted.filter(e => isCue(e.name)).length > 1) throw new Error("it has several discs. Unpack it and add one disc at a time.");
  const need = wanted.reduce((a, e) => a + e.size, 0), room = await navigator.storage?.estimate?.().catch(() => null);
  if (room?.quota && room.quota - room.usage < need) throw Object.assign(new Error(), { name: "QuotaExceededError" });
  const out = new Map(), stamp = Date.now() + "-" + Math.random().toString(36).slice(2, 8);
  const write = async o => { if (o.held) { await put("pieces", { set: o.set, n: o.n++, data: new Blob(o.parts) }); o.parts = []; o.held = 0; } };
  let shown = -1;
  try {
    await ar.extract(wanted, async (e, bytes) => {
      let o = out.get(e);
      if (!o) out.set(e, o = { set: `${stamp}-${out.size}`, n: 0, parts: [], held: 0 });
      o.parts.push(bytes.slice()); o.held += bytes.length;
      if (isDisc(e.name) && o.held >= PIECE) await write(o);
    }, f => { const p = Math.floor(f * 100); if (p !== shown) { shown = p; say(`Unpacking ${file.name}: ${p}%. Keep this page open.`); } });
    const cues = [], discs = [];
    for (const [e, o] of out) {
      if (isCue(e.name)) { cues.push(await new Blob(o.parts).text()); continue; }
      await write(o);
      const track = { set: o.set };
      discs.push({ name: base(e.name), size: e.size, track, blob: await discBlob(track) });
    }
    return { cues, discs, name: wanted.map(e => base(e.name)).find(isCue) || discs[0].name };
  } catch (err) {
    for (const o of out.values()) await dropSet(o.set).catch(() => {});
    throw err;
  }
}

async function addGame(files) {
  files = [...files];
  if (!files.length) return;
  if (files.every(isPack)) return addBios(files);
  let lock = null;
  try { lock = await navigator.wakeLock?.request("screen"); } catch { /* optional */ }
  let src = null;
  try {
    navigator.storage?.persist?.().catch(() => {});
    const zipped = files.find(f => /\.(zip|7z|rar)$/i.test(f.name));
    if (zipped) src = await unpackArchive(zipped);
    else {
      const cues = files.filter(f => isCue(f.name)), discs = files.filter(f => isDisc(f.name));
      if (!discs.length) throw new Error("pick the game's .bin, .zip or .7z file.");
      if (cues.length > 1) throw new Error("that's more than one disc. Add them one at a time.");
      src = { cues: await Promise.all(cues.map(f => f.text())), discs: discs.map(f => ({ name: f.name, size: f.size, track: new Blob([f]), blob: f })), name: (cues[0] || discs[0]).name };
    }
    await storeGame(src);
  } catch (e) {
    for (const d of src?.discs || []) if (d.track.set) await dropSet(d.track.set).catch(() => {});
    say("Couldn't add the game: " + (e?.name === "QuotaExceededError" ? "there isn't enough free space on this device." : e?.message || e));
  } finally { lock?.release?.(); }
  draw();
}

async function storeGame({ cues, discs, name }) {
  let text = cues[0], note = "";
  const h = new Uint8Array(await discs[0].blob.slice(0, 16).arrayBuffer());
  const raw = h[0] === 0 && h[1] === 255 && h[11] === 0; // raw 2352-byte sectors start with a sync mark
  if (text) {
    const need = [...text.matchAll(/FILE\s+"?(.+?)"?\s+BINARY/gi)].map(m => base(m[1]));
    if (need.length === 1 && discs.length === 1) text = text.replace(/FILE\s+.+?\s+BINARY/i, 'FILE "track0.bin" BINARY');
    else {
      const order = need.map(n => { const i = discs.findIndex(d => d.name.toLowerCase() === n.toLowerCase()); if (i < 0) throw new Error("this file is missing: " + n); return i; });
      let k = 0; text = text.replace(/FILE\s+"?.+?"?\s+BINARY/gi, () => `FILE "track${k++}.bin" BINARY`);
      const extra = discs.filter((_, i) => !order.includes(i));
      discs = order.map(i => discs[i]);
      for (const d of extra) if (d.track.set) await dropSet(d.track.set);
    }
  } else {
    if (discs.length > 1) throw new Error("this game has several .bin files, so it needs its .cue too. The easiest way is to add its .zip or .7z.");
    text = `FILE "track0.bin" BINARY\n  TRACK 01 ${raw ? "MODE2/2352" : "MODE1/2048"}\n    INDEX 01 00:00:00\n`;
    // The disc says how long its data track is. Anything well beyond that is music, which only the .cue can locate.
    const size = raw ? 2352 : 2048, d = await discs[0].blob.slice(16 * size + (raw ? 24 : 0), 16 * size + (raw ? 24 : 0) + 84).arrayBuffer();
    if (d.byteLength === 84 && String.fromCharCode(...new Uint8Array(d, 1, 5)) === "CD001" && discs[0].size / size > new DataView(d).getUint32(80, true) + 450)
      note = " It seems to have music tracks, and those need the .cue. For music, add its .zip or .7z, or the .bin and .cue together.";
  }
  // The serial in the disc's boot file identifies the game the same way on every device
  let m = null;
  for (let at = 0; !m && at < Math.min(discs[0].size, 16e6); at += 1e6)
    m = (await latin(discs[0].blob.slice(at, at + 1e6 + 32))).match(/S([CL])([UEP])([SMD])_(\d{3})\.(\d{2})/);
  const plain = name.replace(/\.\w+$/, "");
  const id = m ? `S${m[1]}${m[2]}${m[3]}-${m[4]}${m[5]}` : plain.replace(/[^\w-]+/g, "_");
  const title = plain.replace(/\s*[\[(][^\])]*[\])]\s*/g, " ").trim() || id;
  say(`Saving ${title} on this device…`);
  const old = await get("games", id);
  await put("games", { id, title, region: m ? REGION[m[2]] : "US", cue: text, tracks: discs.map(d => d.track), size: discs.reduce((a, d) => a + d.size, 0) });
  if (old) for (const t of old.tracks) if (t.set) await dropSet(t.set);
  say(`${title} is ready.${note}`);
}

/* ---------- shelf ---------- */
// BIOS choice per game, kept apart from the game so changing it doesn't rewrite the whole disc
const biosChoice = (id, value) => {
  try {
    if (value === undefined) return localStorage.getItem("ps1player.bios." + id) || "";
    localStorage.setItem("ps1player.bios." + id, value);
  } catch { return ""; }
};
async function draw() {
  const [games, bios] = [await all("games"), await getBios()];
  const ready = REGIONS.filter(r => bios.some(b => b.region === r));
  $("bios").textContent = ready.length
    ? `Official BIOS ready: ${ready.join(", ")}. Each game uses the best match.`
    : "Using OpenBIOS, a free one that's included. If a game doesn't start, add BIOS-pack-for-phone.ps1bios here once and games switch to the official BIOS.";
  $("addBiosBtn").hidden = ready.length === 3;
  $("games").replaceChildren(...games.map(g => {
    const row = document.createElement("div"), d = document.createElement("div"), b = document.createElement("b"), s = document.createElement("small"), p = document.createElement("button"), x = document.createElement("button");
    row.className = "g"; b.textContent = g.title; s.textContent = `${g.id} · ${g.region} · ${Math.round(g.size / 1e6)} MB`;
    p.textContent = "Play"; p.onclick = () => play(g, bios).catch(e => say("Couldn't start: " + e.message));
    x.textContent = "Remove"; x.className = "q";
    x.onclick = async () => { if (x.dataset.sure) { await dropGame(g); say(g.title + " removed. Its saves are kept."); draw(); } else { x.dataset.sure = 1; x.textContent = "Sure?"; } };
    const l = document.createElement("label"), pick = document.createElement("select");
    l.className = "pick"; l.textContent = "BIOS ";
    const option = (value, text) => { const o = new Option(text, value); pick.append(o); };
    option("", `Automatic (${chooseBios(g, bios, "").name})`);
    ready.forEach(r => option(r, r)); option("open", "OpenBIOS"); option("none", "Emulator's own");
    pick.value = biosChoice(g.id); if (pick.selectedIndex < 0) pick.value = "";
    pick.onchange = () => biosChoice(g.id, pick.value);
    l.append(pick);
    const v = document.createElement("button"); v.className = "q"; v.textContent = "Save"; v.onclick = () => saveMenu(g).catch(e => say("Couldn't do that: " + e.message));
    d.append(b, s, l); row.append(d, x, v, p); return row;
  }));
}

/* ---------- reading the disc in pieces ----------
   The emulator reads files synchronously, so each piece is fetched with a
   synchronous request on a blob: URL. Only a few MB are ever in memory. */
const CHUNK = 262144, KEEP = 96;
function pieceReader(blob) {
  const cache = new Map();
  const piece = i => {
    let c = cache.get(i);
    if (c) { cache.delete(i); cache.set(i, c); return c; }
    const url = URL.createObjectURL(blob.slice(i * CHUNK, (i + 1) * CHUNK));
    try {
      const x = new XMLHttpRequest();
      x.open("GET", url, false);
      x.overrideMimeType("text/plain; charset=x-user-defined");
      x.send();
      const t = x.responseText; c = new Uint8Array(t.length);
      for (let k = 0; k < t.length; k++) c[k] = t.charCodeAt(k);
    } finally { URL.revokeObjectURL(url); }
    cache.set(i, c);
    if (cache.size > KEEP) cache.delete(cache.keys().next().value);
    return c;
  };
  return (out, at, len, pos) => {
    len = Math.max(0, Math.min(len, blob.size - pos));
    for (let done = 0; done < len;) {
      const i = Math.floor((pos + done) / CHUNK), off = pos + done - i * CHUNK, part = piece(i).subarray(off, off + len - done);
      if (!part.length) return done;
      out.set(part, at + done); done += part.length;
    }
    return len;
  };
}
function mountDisc(FS, name, blob) {
  FS.writeFile("/" + name, new Uint8Array(1));
  const node = FS.lookupPath("/" + name).node, read = pieceReader(blob);
  node.usedBytes = blob.size;
  node.stream_ops = { ...node.stream_ops, read: (stream, buffer, offset, length, position) => read(buffer, offset, length, position) };
}

/* ---------- playing ---------- */
const btn = (text, input_value, location, left, top, extra) => ({ type: "button", id: "b" + input_value, text, input_value, location, left, top, bold: true, ...extra });
const small = { fontSize: 15, block: true };
const PAD = [
  btn("△", 9, "right", 40, 0), btn("□", 1, "right", 0, 40), btn("○", 8, "right", 80, 40), btn("✕", 0, "right", 40, 80),
  { type: "dpad", id: "dpad", location: "left", left: "50%", top: "50%", joystickInput: false, inputValues: [4, 5, 6, 7] },
  btn("L1", 10, "left", 3, -50, small), btn("L2", 12, "left", 70, -50, small),
  btn("R2", 13, "right", 3, -50, small), btn("R1", 11, "right", 70, -50, small),
  btn("Select", 2, "center", -5, 0, small), btn("Start", 3, "center", 60, 0, small)
];
// Opened from a folder (file://), the browser refuses to load the emulator's files, so they come from offline.js
const loadScript = src => new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(new Error("Missing file: " + src)); document.body.append(s); });
async function offlinePaths() {
  if (location.protocol !== "file:") return;
  if (!window.PACK) await loadScript("offline.js");
  window.EJS_paths = Object.fromEntries(Object.entries(PACK).map(([name, b64]) =>
    [name, URL.createObjectURL(new Blob([bytes(b64)]))]));
}

window.card = null; // { id, last, seen }: the running game and its last stored memory card
async function play(g, bios) {
  if (account.user) {
    say("Checking your account for a newer save…");
    await Promise.race([account.sync(), new Promise(r => setTimeout(r, 6000))]); say("");
    if (account.conflicts.has(g.id)) await askConflicts();
  }
  const saved = await get("saves", g.id);
  await offlinePaths();
  const discs = await Promise.all(g.tracks.map(discBlob));
  card = { id: g.id, last: saved?.data };
  $("play").style.display = "block"; document.querySelector("main").hidden = true;
  const b = chooseBios(g, bios);
  Object.assign(window, {
    EJS_player: "#game", EJS_core: "psx", EJS_pathtodata: "data/",
    EJS_gameName: g.title, EJS_color: "#c8274a", EJS_startOnLoaded: true,
    EJS_DEBUG_XX: true,            // uses the readable source files and skips the emulator's own copy of the game
    EJS_disableAutoLang: false, EJS_language: "en-US",
    EJS_gameUrl: new File([g.cue], g.id + ".cue"),
    EJS_biosUrl: b.data ? new File([b.data], "scph5501.bin") : "",
    EJS_defaultOptions: { ...(document.createElement("canvas").getContext("webgl2") && { webgl2Enabled: "enabled" }), "save-save-interval": "0", "virtual-gamepad": matchMedia("(any-pointer: coarse)").matches ? "enabled" : "disabled" },
    EJS_VirtualGamepadSettings: PAD, EJS_Buttons: { exitEmulation: false, cacheManager: false },
    EJS_ready: () => {
      // EmulatorJS 4.2.3's own save storage can delete a save while it is still loading it,
      // so the memory card is kept in this page's database instead.
      EJS_GameManager.prototype.mountFileSystems = async function () { this.mkdir("/data"); this.mkdir("/data/saves"); };
      EJS_emulator.on("saveDatabaseLoaded", FS => {
        discs.forEach((t, i) => mountDisc(FS, `track${i}.bin`, t));
        FS.mkdir("/data/saves/PCSX-ReARMed");
        if (saved) FS.writeFile(`/data/saves/PCSX-ReARMed/${g.id}.srm`, saved.data);
      });
    }
  });
  const s = document.createElement("script"); s.src = "data/loader.js"; document.body.append(s);
}
// Stores the memory card if it changed, and resolves once it is safely written.
// While playing it waits until the card holds still, so a save is never copied half-written.
async function flush(settled) {
  if (!card || !window.EJS_emulator?.started) return;
  const data = EJS_emulator.gameManager.getSaveFile();
  if (!isCard(data) || sameCard(data, card.last)) return;
  if (settled && !sameCard(data, card.seen)) { card.seen = data; return; }
  await editSave(card.id, old => ({ ...old, data, at: Date.now(), dev: device(), sent: false }));
  card.last = data;
  if (!noSaves(data)) account.sync();
}
setInterval(() => { if (!document.hidden) flush(true).catch(console.warn); }, 4000);
document.addEventListener("visibilitychange", () => { if (document.hidden) flush().catch(console.warn); else if (!card) account.sync().then(askConflicts); });
addEventListener("online", () => account.sync());
$("exit").onclick = async () => {
  $("exit").textContent = "Saving…";
  await Promise.race([flush().then(() => account.sync()).catch(console.warn), new Promise(r => setTimeout(r, 6000))]);
  location.reload();
};

$("addGame").onchange = e => addGame(e.target.files).catch(x => say("Couldn't add it: " + x.message)).finally(() => { e.target.value = ""; });
$("addBios").onchange = e => addBios(e.target.files).finally(() => { e.target.value = ""; });
draw().catch(() => say("This browser isn't letting the page store files. Turn off private browsing."));
tidy().catch(() => {});
drawAccount();
account.sync().then(askConflicts);
