// Gets from a file on disk to its contents: unpacks .gz and .zip, and finds out how text is encoded.
const starts = (b, ...bytes) => bytes.every((x, i) => b[i] === x);
async function inflate(bytes, format) { // what comes out, and whether the end was reached
  const out = []; let whole = true; const r = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format)).getReader();
  try { for (;;) { const { done, value } = await r.read(); if (done) break; out.push(value); } } catch { whole = false; } return { bytes: new Uint8Array(await new Blob(out).arrayBuffer()), whole };
}
function zipList(b) { // the table of contents at the end of a .zip
  const v = new DataView(b.buffer, b.byteOffset, b.length); let e = b.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) return null;
  const list = []; let p = v.getUint32(e + 16, true); for (let i = v.getUint16(e + 10, true); i > 0 && p + 46 <= b.length && v.getUint32(p, true) === 0x02014b50; i--) { const n = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true), name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + n)); if (at + 30 <= b.length) list.push({ name, method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), from: at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true) }); p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true); } return list;
}
// One file can hold several. Every result is { name, bytes, cut }; cut means that the packed file stops too early.
export async function unpack(name, buffer) {
  const b = new Uint8Array(buffer);
  if (starts(b, 0x1f, 0x8b)) { const { bytes, whole } = await inflate(b, 'gzip'); if (!bytes.length) throw new Error('This compressed file is damaged and could not be unpacked.'); const inner = name.replace(/\.gz$/i, '').replace(/\.tgz$/i, '.tar'); if (/\.tar$/i.test(inner)) throw new Error('This is a packed folder. Unpack it first, then open the files in it.'); return [{ name: inner, bytes, cut: !whole }]; }
  if (starts(b, 0x50, 0x4b, 3, 4)) { const list = zipList(b); if (!list) throw new Error('This .zip file is incomplete or damaged.'); const out = []; for (const f of list) { if (/\/$|(^|\/)(__MACOSX|\.)/.test(f.name) || ![0, 8].includes(f.method)) continue; const raw = b.subarray(f.from, f.from + f.size), r = f.method ? await inflate(raw, 'deflate-raw') : { bytes: raw, whole: true }; out.push({ name: f.name.split('/').pop(), path: f.name, bytes: r.bytes, cut: !r.whole }); } return out; }
  if (starts(b, 0x42, 0x5a, 0x68) || starts(b, 0xfd, 0x37, 0x7a, 0x58) || starts(b, 0x28, 0xb5, 0x2f, 0xfd) || starts(b, 0x37, 0x7a, 0xbc, 0xaf)) throw new Error('This kind of compression (.bz2, .xz, .zst, .7z) cannot be unpacked here. Unpack the file first. TrackScope opens .gz and .zip itself.');
  return [{ name, bytes: b, cut: false }];
}
export function toText(bytes) {
  let kind = starts(bytes, 0xff, 0xfe) ? 'utf-16le' : starts(bytes, 0xfe, 0xff) ? 'utf-16be' : null; const n = Math.min(bytes.length, 2000);
  if (!kind) { let zero = 0; for (let i = 0; i < n; i++) if (bytes[i] === 0) zero++; if (zero > n * 0.3 && zero < n * 0.6) kind = bytes[0] === 0 ? 'utf-16be' : 'utf-16le'; else if (zero) throw new Error('This is a binary file, not one TrackScope reads.'); } // text from Windows can have two bytes per letter
  let s; if (kind) s = new TextDecoder(kind).decode(bytes); else try { s = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { s = new TextDecoder('windows-1252').decode(bytes); }
  return s.includes('\r') ? s.replace(/\r\n?/g, '\n') : s;
}

// ---------- a folder that holds several detectors ----------
const CONSTRUCT = /(?:(\w+)\s*::\s*|\*\s*)Construct\s*\(\s*(?:void)?\s*\)\s*(?:const|override|final|\s)*\{/g, PARTS = /^(src|source|sources|include|inc|headers?|geometry|detector|det)$/i;
// The folder that a file's program lives in: "B1/src/Det.cc" belongs to "B1"
const home = path => { const d = path.split('/').slice(0, -1), k = d.findIndex(q => PARTS.test(q)); return (k < 0 ? d : d.slice(0, k)).join('/'); };
const inside = (path, dir) => dir === '' || path.startsWith(dir + '/'), shared = (a, b) => { const p = a.split('/'), q = b.split('/'); let n = 0; while (n < p.length && p[n] === q[n]) n++; return n; };
// A repository often holds several programs, each with its own DetectorConstruction.cc. Put together by name, they would give a detector
// that nobody wrote. `code` is [{ path, text }] with the C++ and GDML files. The answer is null if all files belong together, or else
// the folder of every detector and a function that says which files go with it.
export function detectorsIn(code) {
  const name = p => p.split('/').pop(), seen = new Map(), classes = new Map(), found = { cpp: new Set(), gdml: new Set() }; let clash = false;
  for (const { path, text } of code) {
    const n = name(path); if (seen.has(n) && seen.get(n) !== text) clash = true; seen.set(n, text); if (/<gdml[\s>]/.test(text.slice(0, 20000))) { if (/<structure/.test(text)) found.gdml.add(home(path)); continue; }
    for (const m of text.matchAll(CONSTRUCT)) { found.cpp.add(home(path)); if (!m[1]) continue; if (classes.has(m[1]) && classes.get(m[1]) !== path) clash = true; classes.set(m[1], path); }
  }
  const dirs = [...(found.cpp.size ? found.cpp : found.gdml)].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })); if (!clash || dirs.length < 2) return null;
  const owner = path => dirs.filter(d => inside(path, d)).sort((a, b) => b.length - a.length)[0];
  // a file that belongs to no detector is common to all, unless the detector has one of that name, or another one is closer
  const filesOf = (dir, paths) => { const own = paths.filter(p => owner(p) === dir), have = new Set(own.map(name)), rest = paths.filter(p => owner(p) === undefined || (owner(p) !== dir && inside(dir, owner(p)))).sort((a, b) => shared(b, dir) - shared(a, dir)); for (const p of rest) if (!have.has(name(p))) { have.add(name(p)); own.push(p); } return new Set(own); };
  return { dirs, filesOf };
}
