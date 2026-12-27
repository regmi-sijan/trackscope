// ROOT files: TTree, TNtuple and RNTuple, read with JSROOT.
import { expand, guess, unitsIn } from './table.js';

export const MAX_ROWS = 3e6;
const damaged = () => new Error('This ROOT file is incomplete or damaged, so it was not read. It may have been cut off while copying, or the program that wrote it may have stopped before closing it.');
const isListLike = v => Array.isArray(v) || ArrayBuffer.isView(v), unusual = n => new Error(`"${n}" holds only data of a kind that TrackScope cannot use.`);
// JSROOT can fail inside a step that nobody waits for. Its promise then never ends, and the page would wait forever, so such a failure is caught here.
async function guarded(run) {
  const w = globalThis.window, p = globalThis.process; let stop; const lost = new Promise((_, fail) => { stop = e => { e.preventDefault?.(); fail(e.reason || e); }; });
  if (w?.addEventListener) w.addEventListener('unhandledrejection', stop); else p?.on?.('unhandledRejection', stop);
  try { return await Promise.race([run(), lost]); } finally { if (w?.removeEventListener) w.removeEventListener('unhandledrejection', stop); else p?.off?.('unhandledRejection', stop); }
}
const TUPLE = /^ROOT::(Experimental::)?RNTuple$/, TREE = /^T(Ntuple|NtupleD|Tree|Chain)$/, scalar = v => typeof v === 'bigint' ? Number(v) : typeof v === 'boolean' ? +v : v;
const members = o => Object.keys(o).filter(k => !/^(_typename|fUniqueID|fBits|\$|_)/.test(k) && typeof o[k] !== 'function');
// One entry can be a number, a text, a list, or an object with members. Members, and lists of three coordinates, become columns of their own.
function spread(name, v, put, depth = 0) {
  if (v === null || v === undefined || typeof v !== 'object') return put(name, scalar(v)); if (depth > 5) return;
  if (ArrayBuffer.isView(v)) return put(name, Array.from(v, Number)); if (v instanceof Map) return;
  if (!Array.isArray(v)) { for (const k of members(v)) spread(`${name}.${k}`, v[k], put, depth + 1); return; }
  if (v.length > 2e7) throw new Error('a list this long means the file is damaged');
  const first = v.find(x => x !== null && x !== undefined); if (typeof first !== 'object') return put(name, v.map(scalar));
  if (Array.isArray(first) || ArrayBuffer.isView(first)) { if (v.every(q => q?.length === 3)) ['x', 'y', 'z'].forEach((a, k) => put(`${name}.${a}`, v.map(q => Number(q[k])))); return; }
  for (const k of members(first)) spread(`${name}.${k}`, v.map(o => o?.[k]), put, depth + 1);
}

export async function readROOT(buf, { maxRows = MAX_ROWS, progress = () => {} } = {}) {
  const { openFile, TSelector, treeProcess, rntupleProcess, readHeaderFooter } = await import('./root.js'); let f; if (new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(4, buf.byteLength))) !== 'root') throw new Error('This is not a ROOT file, although its name says so.'); try { f = await openFile(buf); if (!f?.fKeys) throw new Error('no keys'); } catch { throw damaged(); }
  const cut = () => buf.byteLength < f.fEND, tables = [], others = new Set(), walk = async (dir, pre, keys, depth) => { const seen = new Set(); for (const k of keys) { const id = pre + k.fName; if (seen.has(id)) continue; seen.add(id); if (TREE.test(k.fClassName) || TUPLE.test(k.fClassName)) tables.push({ id, name: k.fName, tuple: TUPLE.test(k.fClassName) }); else if (/^TDirectory/.test(k.fClassName) && depth < 20) { let d = null; try { d = await f.readObject(id); } catch { /* one damaged folder does not hide the rest */ } if (d) await walk(d, id + '/', d.fKeys || [], depth + 1); } else others.add(k.fClassName); } };
  await walk(f, '', f.fKeys, 0);
  // uproot (Python) leaves the description of this class out of the file. It is always the same: four short numbers and seven long ones.
  if (tables.some(t => t.tuple) && !f.findStreamerInfo('ROOT::RNTuple', 2)) f.fStreamers['ROOT::RNTuple$ver2'] = [{ name: '$file', func(b, o) { o.$kind = 'ROOT::RNTuple'; o.$file = b.fFile; for (const k of ['Epoch', 'Major', 'Minor', 'Patch']) o[`fVersion${k}`] = b.ntou2(); for (const k of ['SeekHeader', 'NBytesHeader', 'LenHeader', 'SeekFooter', 'NBytesFooter', 'LenFooter', 'MaxKeySize']) o[`f${k}`] = b.ntou8(); } }];
  if (!tables.length) throw new Error(`This ROOT file has no TTree or ntuple in it.${others.has('TGeoManager') ? ' It holds a ROOT geometry, which TrackScope does not read. Export GDML instead.' : [...others].some(c => /^T(H[123]|Profile|Graph|Canvas)/.test(c)) ? ' It holds histograms or plots.' : ''}`);
  const leaves = b => b.fBranches?.arr?.length ? b.fBranches.arr.flatMap(leaves) : [b], good = [], failed = [];
  for (const t of tables) try {
    const o = await guarded(() => f.readObject(t.id)); if (!o) throw damaged();
    if (t.tuple) { const h = await guarded(() => readHeaderFooter(o)); t.fields = h.fieldDescriptors.filter((d, i) => d.parentFieldId === i).map(d => ({ name: d.fieldName, ref: d.fieldName })); t.entries = h.clusterSummaries.reduce((a, c) => a + Number(c.numEntries), 0); t.title = h.description || ''; t.run = (s, more) => rntupleProcess(o, s, more); }
    else { if (!o.fBranches) throw damaged(); const all = o.fBranches.arr.flatMap(leaves).filter(b => !/(^|\.)(fUniqueID|fBits)$/.test(b.fName)), tidy = b => b.fName.replace(/\[.*$/, '').replace(/\.$/, ''), used = new Map(); t.fields = all.map(b => { const n = tidy(b), c = (used.get(n) || 0) + 1; used.set(n, c); return { name: c > 1 ? `${n} (${c})` : n, ref: b }; }); t.entries = Number(o.fEntries); t.title = o.fTitle; t.run = (s, more) => treeProcess(o, s, more); }
    t.columns = t.fields.map(q => q.name); good.push(t);
  } catch { failed.push(t.name); }
  if (!good.length) throw cut() ? damaged() : unusual(failed.join(', '));
  const read = async (t, fields, take, more) => { const s = new TSelector(); fields.forEach((q, i) => s.addBranch(q.ref, 'b' + i)); s.Begin = () => {}; s.Terminate = () => {}; s.Process = function () { take(this.tgtobj, s); }; await guarded(() => t.run(s, more)); };
  for (const t of good) t.load = async (cap = maxRows) => {
    if (!t.entries) throw new Error(`"${t.name}" has no entries.`); const check = failed.length ? [{ n: failed.length, text: `${failed.join(', ')} in this file could not be read.` }] : [], notes = [], entries = Math.min(cap, t.entries);
    // Try every branch on its own first. One that holds something unusual must not take the others with it.
    const fine = [], odd = []; for (const q of t.fields) { if (/^(std::)?(unordered_)?(multi)?map</.test(q.ref.fClassName || '')) { odd.push(q.name); continue; } /* a list of pairs is no table column, and a damaged one can fill the whole memory */ let v, seen = false; try { await read(t, [q], o => { if (!seen) { v = o.b0; seen = true; } }, { numentries: 1 }); } catch { seen = false; } if (seen) { let any = false; spread(q.name, v, () => { any = true; }); if (any || v === null || v === undefined || (isListLike(v) && !v.length)) { fine.push(q); continue; } } odd.push(q.name); }
    if (!fine.length) throw t.fields.length && t.fields.every(q => q.ref.fTotBytes === 0) ? new Error(`"${t.name}" has no entries.`) : cut() ? damaged() : unusual(t.name);
    if (odd.length) check.push({ n: odd.length, info: true, text: `${odd.length > 6 ? `${odd.slice(0, 5).join(', ')} and ${odd.length - 5} more` : odd.join(', ')} ${odd.length === 1 ? 'holds' : 'hold'} data of a kind that TrackScope cannot use.` });
    let use = fine; if (fine.length * entries > 6e7) { use = fine.filter(q => guess(q.name).role || guess(`${q.name}x`).role); if (!use.length) use = fine.slice(0, 40); else notes.push(`This table is very large, so only the ${use.length} columns that TrackScope recognises were read.`); }
    const columnsOf = async list => { // list of branches -> their columns, up to `cap` values
      const d = new Map(); let n = 0, cells = 0, full = false, longest = 0; const put = (c, v) => { let a = d.get(c); if (!a) d.set(c, a = new Array(n).fill(undefined)); a[n] = v; if (isListLike(v) && v.length > longest) longest = v.length; };
      try { await read(t, list, (o, s) => { if (full) return; longest = 1; list.forEach((q, i) => { const v = o['b' + i]; typeof v === 'number' ? put(q.name, v) : spread(q.name, v, put); }); n++; cells += longest; if (cells >= cap) { full = true; s.Abort?.(); } if (n % 200000 === 0) progress(n, entries); }, { numentries: entries }); } catch (e) { if (!full) throw e; }
      if (!full && n < entries) throw new Error('entries are missing'); return { d, n };
    };
    let got; try { got = await columnsOf(use); } catch { // one branch goes wrong further on: read them one by one and leave that one out
      if (cut()) throw damaged(); const lost = []; for (const q of use) try { const r = await columnsOf([q]); if (!got) got = r; else if (r.n === got.n) for (const [c, a] of r.d) got.d.set(c, a); else lost.push(q.name); } catch { lost.push(q.name); }
      if (!got) throw unusual(t.name); check.push({ n: lost.length, text: `${lost.slice(0, 5).join(', ')}${lost.length > 5 ? ` and ${lost.length - 5} more` : ''} could not be read to the end and ${lost.length === 1 ? 'is' : 'are'} left out.` });
    }
    const { d, n } = got; if (n < t.entries) notes.push(`Read the first ${n.toLocaleString()} of ${t.entries.toLocaleString()} rows.`);
    const columns = [...d.keys()], data = {}; for (const [c, a] of d) { while (a.length < n) a.push(undefined); data[c] = a.every(v => typeof v === 'number' || v === undefined) ? Float64Array.from(a, v => v ?? NaN) : a; }
    // GATE writes times in seconds (GateToRoot, GateToTree) and does not say so in the file
    let fileUnits = unitsIn(t.title); if (['nPhantomCompton', 'comptonPhantom', 'trackLocalTime', 'comptVolName'].some(c => columns.includes(c)) && columns.includes('time')) { fileUnits = { length: 'mm', energy: 'MeV', time: 's', ...fileUnits }; notes.push("This looks like a GATE file, so it is read in GATE's units: mm, MeV and s."); }
    return expand({ name: t.name, fileUnits, columns, data, n, check, note: notes });
  };
  return good.map(({ id, name, entries, columns, load }) => ({ id, name, entries, columns, load }));
}
