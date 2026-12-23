"use strict";
// Opens .zip and .7z files piece by piece, so a whole game never has to fit in memory.
// Nothing is uploaded. The .7z decoder is Igor Pavlov's public domain LZMA SDK, compiled to WebAssembly.
const Archive = (() => {
  const UNPACK = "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IBg2AjwgACAZNgI4IAAgGjYCNCAAIB82AjAgACADNgIoIAAgBTYCGAJAIAAoAiwNACADIAAoAgQiBkkNACAAIAY2AiwLICFB/wNLC/sBAQh/I4CAgIAAQRBrIgckgICAgAAgBCgCACEIIAIoAgAhCSACQQA2AgAgBEEANgIAA0AgByAINgIMAkAgACgCGCIKIAAoAhQiC0cNAEEAIQogAEEANgIYCyAAIAsgCiAJaiAJIAsgCmtLIgwbIAMgB0EMakEAIAUgDBsgBhCLgICAACENIAQgBCgCACAHKAIMIgxqNgIAIAEgACgCECAKaiAAKAIYIg4gCmsiCxCBgICAABogAiACKAIAIAtqNgIAAkAgDQ0AIA4gCkYNACADIAxqIQMgCCAMayEIIAEgC2ohASAJIAtrIgkNAQsLIAdBEGokgICAgAAgDQuWAwEEf0EEIQQCQCACQQVJDQAgAS0AACICQeABSw0AIAEoAAEhBEGABiACQf8BcUEJbiIBQQVwIgUgAiABQQlsayIGakH/AXF0QcAPaiEBIAJBLW4hBwJAAkAgACgCCCICRQ0AIAEgACgCSEYNAQsgAyACIAMoAgQRgICAgAAAIABBADYCCCAAIAMgAUEBdCADKAIAEYGAgIAAACICNgIIAkAgAg0AQQIPCyAAIAE2AkggACACQYAaajYCDAtB////AUH//z9B/x8gBEH///8BSxsgBEH/////A0sbIgIgBEGAICAEQYAgSxsiBGogAkF/c3EiAiAEIAIgBEsbIQICQAJAIAAoAhAiAUUNACACIAAoAhRGDQELIAMgASADKAIEEYCAgIAAACAAQQA2AhAgACADIAIgAygCABGBgICAAAAiATYCECABDQAgAyAAKAIIIAMoAgQRgICAgAAAIABBADYCCEECDwsgACACNgIUIAAgB61CEIYgBK1CIIaEIAWtQgiGhCAGrUL/AYOENwIAQQAhBAsgBAuTAQECfyOAgICAAEEQayIDJICAgIAAQQQhBAJAIAFBKEsNAEF/IQQCQCABQShGDQAgAUEBcUECciABQQF2QQtqdCEECyADQQQ6AAsgAyAEOgAMIAMgBEEYdjoADyADIARBEHY6AA4gAyAEQQh2OgANIABBEGogA0ELakEFIAIQj4CAgAAhBAsgA0EQaiSAgICAACAECyMAIABBADYCDCAAQeABOwAFIABBADYCACAAQRBqEIqAgIAAC/sFAQt/I4CAgIAAQRBrIgYkgICAgAAgBUEANgIAIAMoAgAhByADQQA2AgAgAEEQaiEIAkACQAJAAkADQAJAIAAoAgAiCUF4ag4CAgQACyAAKAIoIQoCQCAEDQAgASAKRw0AIAVBAjYCAAwDCwJAIAlBfnFBBkYNAAJAIAMoAgAiCSAHRw0AIAVBAzYCAAwECyADIAlBAWo2AgAgACAAIAItAAAQk4CAgAAiCTYCACACQQFqIQIgASAKRw0BIAlBCEYNAQwECyAGIAcgAygCACILayIMNgIMIAEgCmsiDSAAKAIMIg4gDSAOSRshDwJAIAAsAAQiEEEASA0AAkAgByALRw0AIAVBAzYCAAwECwJAIAlBBkcNACAIIBBBAUZBABCJgICAACAGKAIMIQwLAkAgDCAPTQ0AIAYgDzYCDCAPIQwLIAxFDQQgACgCICAAKAIoaiACIAwQgYCAgAAaIAAgACgCKCAMajYCKAJAAkAgACgCPEUNACAAKAI4IQkMAQsgACgCFCIKIAAoAjgiCWsgDEsNACAAIAo2AjwLIAAgCSAMajYCOCADIAMoAgAgBigCDCIJajYCACAAIAAoAgwiCiAJazYCDCAAQQBBByAKIAlGGzYCACACIAlqIQIMAQsCQCAJQQZHDQAgCCAQQV9LIBBBn39LEImAgIAAIABBBzYCACAGKAIMIQwLIA0gDk8hCQJAIAwgACgCCCINTQ0AIAYgDTYCDAsgCCAPIApqIAIgBkEMaiAJIAUQi4CAgAAhDCADIAMoAgAgBigCDCIJajYCACAAIAAoAggiDSAJazYCCCAAIAogACgCKCIPayAAKAIMaiIONgIMIAwNAwJAIAUoAgAiDEEDRw0AIA0gCUYNBAwDCwJAIAkNACAKIA9HDQAgDEEERw0EIA4NBCANDQQgAEEANgIACyAFQQA2AgAgAiAJaiECDAALCyAFQQE2AgALQQAhAAwBCyAFQQA2AgAgAEEJNgIAQQEhAAsgBkEQaiSAgICAACAAC8sCAQN/QQkhAgJAAkACQAJAAkACQAJAIAAoAgAOBgABAgMEBQYLIAAgAToABCAAQQA6AAYCQCABDQBBCA8LAkACQCABwEEASA0AAkAgAUEBRw0AIABBwAE6AAVBAQ8LIAFBAksNByAALQAFQeABRw0BDAcLIAAtAAUgAUsNBiAAQQA6AAUgACABQRB0QYCA/ABxNgIMC0EBDwsgACAAKAIMIAFBCHRyNgIMQQIPCyAAIAAoAgwgAXJBAWo2AgxBBkEDIAAsAARBf0obDwsgACABQQh0NgIIQQQPCyAAIAAoAgggAXJBAWo2AghBBUEGIAAtAARBwABxGw8LIAFB4AFLDQAgAEESaiABQS1uOgAAQQkhAiABQQluIgNBBXAiBCABIANBCWxrIgFqQf8BcUEESw0AIAAgAToAECAAQRFqIAQ6AABBBiECCyACC/0BAQh/I4CAgIAAQRBrIgckgICAgAAgBCgCACEIIAIoAgAhCSACQQA2AgAgBEEANgIAA0AgByAINgIMAkAgACgCKCIKIAAoAiQiC0cNAEEAIQogAEEANgIoCyAAIAsgCmsiCyAJIAsgCUkiCxsgCmogAyAHQQxqQQAgBSALGyAGEJKAgIAAIQwgBCAEKAIAIAcoAgwiDWo2AgAgASAAKAIgIApqIAAoAigiDiAKayILEIGAgIAAGiACIAIoAgAgC2o2AgACQCAMDQAgDiAKRg0AIAMgDWohAyAIIA1rIQggASALaiEBIAkgC2siCQ0BCwsgB0EQaiSAgICAACAMCwsPAQBBgAgLCAEAAAACAAAA";
  const wasm = () => WebAssembly.instantiate(Uint8Array.from(atob(UNPACK), c => c.charCodeAt(0))).then(r => r.instance.exports);
  const read = async (blob, at, len) => {
    if (at < 0 || at + len > blob.size) throw new Error("the file is incomplete or damaged.");
    return new Uint8Array(await blob.slice(at, at + len).arrayBuffer());
  };
  const fail = m => { throw new Error(m); };
  const STEP = 1 << 20;

  // Checks each extracted file against the checksum stored in the archive
  async function checker() {
    const w = await wasm(), p = w.alloc(STEP); let c = 0;
    return {
      reset() { c = 0; },
      add(b) { for (let i = 0; i < b.length; i += STEP) { const s = b.subarray(i, i + STEP); new Uint8Array(w.memory.buffer, p, s.length).set(s); c = w.crc(c, p, s.length) >>> 0; } },
      ok: want => want === undefined || want === c
    };
  }

  /* ---------- .zip ---------- */
  async function openZip(file) {
    const tailAt = Math.max(0, file.size - 65557), tail = await read(file, tailAt, file.size - tailAt), tv = new DataView(tail.buffer);
    let e = tail.length - 22;
    while (e >= 0 && tv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) fail("the .zip is incomplete or damaged.");
    let count = tv.getUint16(e + 10, true), size = tv.getUint32(e + 12, true), at = tv.getUint32(e + 16, true);
    if ((count === 0xffff || size === 0xffffffff || at === 0xffffffff) && e >= 20 && tv.getUint32(e - 20, true) === 0x07064b50) {
      const z = new DataView((await read(file, Number(tv.getBigUint64(e - 12, true)), 56)).buffer);
      count = Number(z.getBigUint64(32, true)); size = Number(z.getBigUint64(40, true)); at = Number(z.getBigUint64(48, true));
    }
    const d = await read(file, at, size), v = new DataView(d.buffer), entries = [];
    for (let p = 0, i = 0; i < count; i++) {
      if (v.getUint32(p, true) !== 0x02014b50) fail("the .zip is damaged.");
      const flags = v.getUint16(p + 8, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true);
      const n = { name: new TextDecoder().decode(d.subarray(p + 46, p + 46 + nl)), method: v.getUint16(p + 10, true), crc: v.getUint32(p + 16, true),
        packed: v.getUint32(p + 20, true), size: v.getUint32(p + 24, true), at: v.getUint32(p + 42, true), locked: !!(flags & 1) };
      for (let x = p + 46 + nl, end = x + xl; x + 4 <= end; x += 4 + v.getUint16(x + 2, true)) {
        if (v.getUint16(x, true) !== 1) continue;
        let q = x + 4;
        for (const k of ["size", "packed", "at"]) if (n[k] === 0xffffffff) { n[k] = Number(v.getBigUint64(q, true)); q += 8; }
      }
      if (!n.name.endsWith("/")) entries.push(n);
      p += 46 + nl + xl + cl;
    }
    return { entries, async extract(want, sink, progress) {
      const check = await checker(), total = want.reduce((a, n) => a + n.size, 0); let done = 0;
      for (const n of want) {
        if (n.locked) fail("the .zip has a password. Unpack it first.");
        if (n.method !== 0 && n.method !== 8) fail("this .zip uses an unusual compression type. Unpack it first.");
        if (n.method === 8 && typeof DecompressionStream === "undefined") fail("this browser is too old to open .zip files. Update it, or add the .bin instead.");
        const h = new DataView((await read(file, n.at, 30)).buffer), from = n.at + 30 + h.getUint16(26, true) + h.getUint16(28, true);
        let s = file.slice(from, from + n.packed).stream();
        if (n.method === 8) s = s.pipeThrough(new DecompressionStream("deflate-raw"));
        const r = s.getReader(); let got = 0; check.reset();
        for (;;) {
          const { done: end, value } = await r.read(); if (end) break;
          check.add(value); got += value.length; await sink(n, value); progress((done + got) / total);
        }
        if (got !== n.size || !check.ok(n.crc)) fail("the .zip is damaged.");
        done += got;
      }
    } };
  }

  /* ---------- .7z ---------- */
  function reader(b) {
    let p = 0;
    const o = {
      byte: () => p < b.length ? b[p++] : fail("the .7z is damaged."),
      num() { const f = o.byte(); let m = 128, v = 0; for (let i = 0; i < 8; i++) { if (!(f & m)) return v + (f & (m - 1)) * 2 ** (8 * i); v += o.byte() * 2 ** (8 * i); m >>= 1; } return v; },
      u32() { const v = new DataView(b.buffer, b.byteOffset + p, 4).getUint32(0, true); p += 4; return v; },
      take(n) { const s = b.subarray(p, p + n); if (s.length !== n) fail("the .7z is damaged."); p += n; return s; },
      bits(n) { const r = []; let v = 0, m = 0; for (let i = 0; i < n; i++) { if (!m) { v = o.byte(); m = 128; } r.push(!!(v & m)); m >>= 1; } return r; },
      defined: n => o.byte() ? Array(n).fill(true) : o.bits(n)
    };
    return o;
  }
  const crcs = (r, n) => r.defined(n).map(d => d ? r.u32() : undefined);

  function streams(r) {
    const s = { packAt: 0, packed: [], folders: [] }; let id = r.byte();
    if (id === 6) {
      s.packAt = r.num(); const n = r.num();
      while ((id = r.byte()) !== 0) { if (id === 9) for (let i = 0; i < n; i++) s.packed.push(r.num()); else if (id === 10) crcs(r, n); else fail("unknown data in the .7z."); }
      id = r.byte();
    }
    if (id === 7) {
      if (r.byte() !== 11) fail("the .7z is damaged.");
      const n = r.num(); if (r.byte()) fail("this kind of .7z isn't supported. Unpack it first.");
      for (let i = 0; i < n; i++) {
        const f = { coders: [], sizes: [] }; let ins = 0, outs = 0;
        for (let k = r.num(); k > 0; k--) {
          const a = r.byte(), c = { id: [...r.take(a & 15)].map(x => x.toString(16).padStart(2, "0")).join("") }; let ci = 1, co = 1;
          if (a & 16) { ci = r.num(); co = r.num(); }
          c.props = a & 32 ? r.take(r.num()).slice() : new Uint8Array(0);
          ins += ci; outs += co; f.coders.push(c);
        }
        for (let k = 0; k < outs - 1; k++) { r.num(); r.num(); }
        f.packs = ins - (outs - 1); if (f.packs > 1) for (let k = 0; k < f.packs; k++) r.num();
        f.outs = outs; s.folders.push(f);
      }
      if (r.byte() !== 12) fail("the .7z is damaged.");
      for (const f of s.folders) for (let k = 0; k < f.outs; k++) f.sizes.push(r.num());
      while ((id = r.byte()) !== 0) if (id === 10) { const c = crcs(r, n); s.folders.forEach((f, i) => f.crc = c[i]); } else fail("unknown data in the .7z.");
      id = r.byte();
    }
    for (const f of s.folders) { f.size = f.sizes[f.sizes.length - 1]; f.files = [{ size: f.size, crc: f.crc }]; }
    if (id === 8) {
      id = r.byte();
      if (id === 13) { for (const f of s.folders) f.files = Array.from({ length: r.num() }, () => ({})); id = r.byte(); }
      for (const f of s.folders) {
        let left = f.size;
        f.files.forEach((x, i) => { if (i < f.files.length - 1) { if (id === 9) x.size = r.num(); left -= x.size; } else x.size = left; });
      }
      if (id === 9) id = r.byte();
      while (id !== 0) {
        if (id !== 10) fail("unknown data in the .7z.");
        const open = s.folders.flatMap(f => f.files.length === 1 && f.crc !== undefined ? (f.files[0].crc = f.crc, []) : f.files), c = crcs(r, open.length);
        open.forEach((x, i) => x.crc = c[i]); id = r.byte();
      }
      id = r.byte();
    }
    let at = 32 + s.packAt, k = 0;
    for (const f of s.folders) { f.at = at; f.packed = 0; for (let i = 0; i < f.packs; i++) f.packed += s.packed[k++]; at += f.packed; }
    return s;
  }

  async function unpackFolder(file, f, out) {
    const c = f.coders[0], kind = { "00": 0, "030101": 1, "21": 2 }[c.id];
    if (f.coders.some(x => x.id === "06f10701")) fail("the .7z has a password. Unpack it first.");
    if (f.coders.length !== 1 || kind === undefined) fail("this .7z uses a compression type the player can't open. Unpack it first.");
    if (kind === 0) { for (let p = 0; p < f.size; p += STEP) if (await out(await read(file, f.at + p, Math.min(STEP, f.size - p))) === false) return; return; }
    const w = await wasm(), pp = w.alloc(16), inP = w.alloc(STEP), outP = w.alloc(STEP);
    new Uint8Array(w.memory.buffer, pp, c.props.length).set(c.props);
    if (!inP || !outP || w.start(kind, pp, c.props.length)) fail("there isn't enough memory to open this .7z here. Unpack it first.");
    let pos = 0, have = 0, off = 0, made = 0;
    while (made < f.size) {
      if (off === have && pos < f.packed) { const b = await read(file, f.at + pos, Math.min(STEP, f.packed - pos)); new Uint8Array(w.memory.buffer, inP, b.length).set(b); pos += b.length; have = b.length; off = 0; }
      const e = w.run(inP + off, have - off, outP, Math.min(STEP, f.size - made)), n = w.produced(), u = w.consumed(); off += u;
      if (e || (!n && !u)) fail("the .7z is incomplete or damaged.");
      if (n) { made += n; if (await out(new Uint8Array(w.memory.buffer, outP, n).slice()) === false) return; }
    }
  }

  async function open7z(file) {
    const h = new DataView((await read(file, 0, 32)).buffer), size = Number(h.getBigUint64(20, true));
    let head = await read(file, 32 + Number(h.getBigUint64(12, true)), size), r = reader(head), id = r.byte();
    while (id === 23) {
      const parts = []; await unpackFolder(file, streams(r).folders[0], b => { parts.push(b); });
      head = new Uint8Array(await new Blob(parts).arrayBuffer()); r = reader(head); id = r.byte();
    }
    if (id !== 1) fail("the .7z is empty or damaged.");
    let s = { folders: [] }; const names = []; let empty = [];
    id = r.byte();
    if (id === 2) fail("this kind of .7z isn't supported. Unpack it first.");
    if (id === 4) { s = streams(r); id = r.byte(); }
    if (id === 5) {
      const n = r.num(); empty = Array(n).fill(false);
      while ((id = r.byte()) !== 0) {
        const len = r.num(), b = r.take(len);
        if (id === 14) empty = reader(b).bits(n);
        if (id === 17 && !b[0]) { const t = new TextDecoder("utf-16le").decode(b.subarray(1)).split("\0"); for (let i = 0; i < n; i++) names.push(t[i]); }
      }
    }
    const real = names.filter((_, i) => !empty[i]), entries = [];
    for (const f of s.folders) for (const x of f.files) { x.name = real[entries.length] || "file"; x.folder = f; entries.push(x); }
    return { entries, async extract(want, sink, progress) {
      const check = await checker(), folders = s.folders.filter(f => f.files.some(x => want.includes(x)));
      const total = folders.reduce((a, f) => a + f.size, 0); let done = 0;
      for (const f of folders) {
        let i = 0, got = 0; check.reset(); const last = Math.max(...f.files.map((x, k) => want.includes(x) ? k : -1));
        await unpackFolder(file, f, async b => {
          done += b.length;
          while (b.length) {
            while (i < f.files.length && !f.files[i].size) i++;
            const x = f.files[i], part = b.subarray(0, x.size - got); b = b.subarray(part.length); got += part.length;
            if (want.includes(x)) { check.add(part); await sink(x, part); }
            if (got === x.size) { if (want.includes(x) && !check.ok(x.crc)) fail("the .7z is damaged."); check.reset(); got = 0; if (++i > last) return false; }
          }
          progress(done / total);
        });
      }
    } };
  }

  return { async open(file) {
    const b = new Uint8Array(await file.slice(0, 6).arrayBuffer());
    if (b[0] === 0x37 && b[1] === 0x7a && b[2] === 0xbc) return open7z(file);
    if (b[0] === 0x50 && b[1] === 0x4b) return openZip(file);
    fail(b[0] === 0x52 && b[1] === 0x61 ? ".rar files can't be opened here. Use .zip or .7z, or unpack it first." : "this isn't a .zip or .7z file.");
  } };
})();
