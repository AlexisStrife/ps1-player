"use strict";
// Games, BIOS and saves live only in this browser. Nothing is uploaded.
const $ = id => document.getElementById(id);
const say = t => { $("msg").textContent = t; };

/* ---------- local storage ---------- */
const db = new Promise((ok, no) => {
  const r = indexedDB.open("ps1player", 1);
  r.onupgradeneeded = () => { r.result.createObjectStore("games", { keyPath: "id" }); r.result.createObjectStore("bios", { keyPath: "region" }); r.result.createObjectStore("saves", { keyPath: "id" }); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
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

async function addGame(files) {
  files = [...files];
  if (!files.length) return;
  if (files.every(isPack)) return addBios(files);
  if (files.some(f => /\.(7z|zip|rar|chd|ecm)$/i.test(f.name))) return say("Unzip the game first, then pick the .bin file.");
  const cue = files.find(f => /\.cue$/i.test(f.name));
  const discs = files.filter(f => /\.(bin|img|iso)$/i.test(f.name));
  if (!discs.length) return say("Pick the game's .bin file.");
  if (!cue && discs.length > 1) return say("This game has several .bin files, so pick its .cue too.");
  let text;
  if (cue) {
    text = await cue.text();
    const need = [...text.matchAll(/FILE\s+"?(.+?)"?\s+BINARY/gi)].map(m => m[1].split(/[\\/]/).pop());
    if (need.length === 1 && discs.length === 1) text = text.replace(/FILE\s+.+?\s+BINARY/i, 'FILE "track0.bin" BINARY');
    else for (const name of need) {
      const i = discs.findIndex(d => d.name.toLowerCase() === name.toLowerCase());
      if (i < 0) return say("Missing file: " + name);
      text = text.replace(new RegExp('FILE\\s+"?' + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + '"?\\s+BINARY', "i"), () => `FILE "track${i}.bin" BINARY`);
    }
  } else {
    const h = new Uint8Array(await discs[0].slice(0, 16).arrayBuffer());
    const raw = h[0] === 0 && h[1] === 255 && h[11] === 0; // raw 2352-byte sectors start with a sync mark
    text = `FILE "track0.bin" BINARY\n  TRACK 01 ${raw ? "MODE2/2352" : "MODE1/2048"}\n    INDEX 01 00:00:00\n`;
  }
  // The serial in the disc's boot file identifies the game the same way on every device
  let m = null;
  for (let at = 0; !m && at < Math.min(discs[0].size, 16e6); at += 1e6)
    m = (await latin(discs[0].slice(at, at + 1e6 + 32))).match(/S([CL])([UEP])([SMD])_(\d{3})\.(\d{2})/);
  const id = m ? `S${m[1]}${m[2]}${m[3]}-${m[4]}${m[5]}` : discs[0].name.replace(/\.\w+$/, "").replace(/[^\w-]+/g, "_");
  const title = (cue || discs[0]).name.replace(/\.\w+$/, "").replace(/\s*[\[(][^\])]*[\])]\s*/g, " ").trim() || id;
  say(`Copying ${title} to this device…`);
  try {
    navigator.storage?.persist?.().catch(() => {});
    await put("games", { id, title, region: m ? REGION[m[2]] : "US", cue: text, tracks: discs.map(f => new Blob([f])), size: discs.reduce((a, f) => a + f.size, 0) });
    say(`${title} is ready.`);
  } catch (e) { say("Couldn't save the game: " + (e?.name === "QuotaExceededError" ? "not enough free space." : e?.message || e)); }
  draw();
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
    x.onclick = async () => { if (x.dataset.sure) { await del("games", g.id); say(g.title + " removed. Its saves are kept."); draw(); } else { x.dataset.sure = 1; x.textContent = "Sure?"; } };
    const l = document.createElement("label"), pick = document.createElement("select");
    l.className = "pick"; l.textContent = "BIOS ";
    const option = (value, text) => { const o = new Option(text, value); pick.append(o); };
    option("", `Automatic (${chooseBios(g, bios, "").name})`);
    ready.forEach(r => option(r, r)); option("open", "OpenBIOS"); option("none", "Emulator's own");
    pick.value = biosChoice(g.id); if (pick.selectedIndex < 0) pick.value = "";
    pick.onchange = () => biosChoice(g.id, pick.value);
    l.append(pick);
    d.append(b, s, l); row.append(d, x, p); return row;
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

let card = null; // { id, last }: the running game and its last stored memory card
async function play(g, bios) {
  const saved = await get("saves", g.id);
  await offlinePaths();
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
        g.tracks.forEach((t, i) => mountDisc(FS, `track${i}.bin`, t));
        FS.mkdir("/data/saves/PCSX-ReARMed");
        if (saved) FS.writeFile(`/data/saves/PCSX-ReARMed/${g.id}.srm`, saved.data);
      });
    }
  });
  const s = document.createElement("script"); s.src = "data/loader.js"; document.body.append(s);
}
// Stores the memory card if it changed, and resolves once it is safely written
async function flush() {
  if (!card || !window.EJS_emulator?.started) return;
  const data = EJS_emulator.gameManager.getSaveFile();
  if (!data || data.length !== 131072 || (card.last && data.every((v, i) => v === card.last[i]))) return;
  await put("saves", { id: card.id, data, at: Date.now() });
  card.last = data;
}
setInterval(() => { if (!document.hidden) flush().catch(console.warn); }, 15000);
document.addEventListener("visibilitychange", () => { if (document.hidden) flush().catch(console.warn); });
$("exit").onclick = async () => {
  $("exit").textContent = "Saving…";
  await Promise.race([flush().catch(console.warn), new Promise(r => setTimeout(r, 5000))]);
  location.reload();
};

$("addGame").onchange = e => addGame(e.target.files).catch(x => say("Couldn't add it: " + x.message)).finally(() => { e.target.value = ""; });
$("addBios").onchange = e => addBios(e.target.files).finally(() => { e.target.value = ""; });
draw().catch(() => say("This browser isn't letting the page store files. Turn off private browsing."));
