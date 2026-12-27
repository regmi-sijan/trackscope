// From files to track segments: step logs, macros, several files at once, units, and the common form that the viewer draws.
import { UNITS } from './units.js';
import { NA_ID, ROLES, blank, numOf, guess, own } from './table.js';
import { MAX_ROWS } from './rootfile.js';
import { pdgName } from './pdg.js';
export { NA_ID, ROLES, guess, parseCSV } from './table.js';
export { readROOT } from './rootfile.js';
export { parseEvents, isEventFile, parseEvents as parseHepMC } from './events.js';
export { pdgName } from './pdg.js';

export const PROCESS = { phot: 'photoelectric absorption', compt: 'Compton scattering', conv: 'pair production', Rayl: 'Rayleigh scattering', eIoni: 'ionisation', eBrem: 'bremsstrahlung', annihil: 'positron annihilation', msc: 'multiple scattering', CoulombScat: 'Coulomb scattering', Transportation: 'crossed a boundary', StepLimiter: 'step limit', hIoni: 'ionisation', ionIoni: 'ionisation', muIoni: 'ionisation', muBrems: 'bremsstrahlung', hadElastic: 'elastic scattering', neutronInelastic: 'neutron inelastic', protonInelastic: 'proton inelastic', nCapture: 'neutron capture', Decay: 'decay', Radioactivation: 'radioactive decay', photonNuclear: 'photonuclear', none: 'start', initStep: 'start', OpAbsorption: 'optical absorption', Scintillation: 'scintillation', Cerenkov: 'Cherenkov light', UserLimit: 'step limit', GammaGeneralProc: 'photon interaction' };


// ---------- /tracking/verbose log ----------
// Multithreaded Geant4 puts the thread in front of every line ("G4WT3 > "), and the lines of different threads are mixed,
// so each thread is followed on its own.
const THREAD = /^([A-Za-z_]\w*\d) > ?/, EVENT_START = /-->\s*Event\s+(\d+)\s+starts/;
// The table header says which columns follow. Geant4, its best-unit version and many programs of their own print different ones.
const HEAD = /(?:Direction|dir\.?)\s*[xyz]|\b([XYZ])\b|\b(Kine?E|Ek)|\b(dE(?:Step)?)|\bTra(?:ck|k)(?:Leng)?|\bStep(?:Leng)?(?!#)|\bSafety|\b(Material)|\b(Proc(?:ess|Name))|\b(Next\s?Volu\w*|Volume)/gi;
const STANDARD = readHead('Step# X(mm) Y(mm) Z(mm) KinE(MeV) dE(MeV) StepLeng TrackLeng NextVolume ProcName');
function readHead(l) {
  const numbers = [], words = [], units = /\(\s*(mm|MeV)\s*\)/.test(l); let m; HEAD.lastIndex = 0;
  while ((m = HEAD.exec(l))) { const w = m[4] ? 'material' : m[5] ? 'process' : m[6] ? 'volume' : null; if (w) words.push(w); else numbers.push(m[1] ? m[1].toLowerCase() : m[2] ? 'e' : m[3] ? 'de' : /^dir/i.test(m[0]) ? 'direction' : ''); }
  return ['x', 'y', 'z', 'e', 'de'].every(k => numbers.includes(k)) && words.includes('volume') ? { numbers, words, units } : null;
}
// One line of the table, or null if it does not fit the header. Values can touch each other, as in "60.2 MeV4.2e-17 meV".
const VALUE = /\s*\|?\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|[-+]?nan|[-+]?inf|N\/A)/iy, UNIT = /\s*([A-Za-z]+)/y;
function readStep(l, head) {
  const s = l.match(/^\s*(\d+)\s/); if (!s) return null; const row = { step: +s[1] }; let at = s[0].length - 1;
  for (const k of head.numbers) { VALUE.lastIndex = at; const v = VALUE.exec(l); if (!v) return null; at = VALUE.lastIndex; let x = Number(v[1]); if (!head.units && k !== 'direction') { UNIT.lastIndex = at; const u = UNIT.exec(l); if (!u || !own(UNITS, u[1])) return null; at = UNIT.lastIndex; x *= UNITS[u[1]]; } if (k && k !== 'direction') row[k] = x; }
  const w = l.slice(at).replace(/^\s*\|/, '').trim().split(/\s+/).filter(Boolean);
  if (w.length === head.words.length - 1 && head.words[w.length] === 'process') { const last = w.pop() || '', p = Object.keys(PROCESS).filter(q => last.endsWith(q) && last !== q).sort((a, b) => b.length - a.length)[0]; w.push(...(p ? [last.slice(0, -p.length), p] : [last])); } // "OutOfWorldTransportation"
  if (w.length < head.words.length) return null;
  const spare = w.length - head.words.length, name = spare && head.words[0] === 'volume' && !w.slice(1).some(q => /^[-+\d.]/.test(q)) ? [w.slice(0, spare + 1).join(' '), ...w.slice(spare + 1)] : w; // a volume name with spaces in it
  head.words.forEach((k, i) => { row[k] = name[i]; }); return ['x', 'y', 'z', 'e', 'de'].some(k => Number.isNaN(row[k])) ? null : row;
}
export function parseVerbose(text) {
  const C = ['event', 'track', 'parent', 'particle', 'x0', 'y0', 'z0', 'x1', 'y1', 'z1', 'ekin0', 'ekin1', 'edep', 'volume', 'process', 'step'];
  const d = Object.fromEntries(C.map(c => [c, []])), threads = new Map(), events = []; let bad = 0, unnamed = 0, st = null;
  const thread = name => { let q = threads.get(name); if (!q) threads.set(name, q = { cur: null, prev: null, head: STANDARD, event: -1, primaryOne: false, seen: new Set(), marked: null }); return q; };
  // "--> Event 7 starts" is printed for every n-th event (/run/printProgress n). Two numbers in a row mean that no event is without one.
  const marks = new Set(Array.from(text.matchAll(new RegExp(EVENT_START, 'g')), m => +m[1])), allMarked = [...marks].some(v => marks.has(v + 1));

  // Geant4 numbers the primaries 1..n and tracks the last one first, so track 1 is the last primary of its event.
  // A primary that starts after it belongs to the next event, and so does any track number that starts a second time.
  const startsEvent = (c, step) => st.event < 0 || st.marked !== null || (!allMarked && step === 0 && (st.seen.has(c.track) || (c.parent === 0 && st.primaryOne)));
  const place = (c, step) => {
    if (startsEvent(c, step)) { st.event = events.length; events.push(st.marked); st.marked = null; st.seen.clear(); st.primaryOne = false; }
    if (c.track === c.track) st.seen.add(c.track); if (c.parent === 0 && c.track === 1) st.primaryOne = true; c.event = st.event;
  };

  for (const raw of text.split('\n')) {
    const th = raw.match(THREAD); if (th || !st) st = thread(th ? th[1] : ''); const l = th ? raw.slice(th[0].length) : raw;
    const mark = l.match(EVENT_START); if (mark) { st.marked = +mark[1]; st.cur = null; continue; }
    const h = l.match(/G4Track Information:\s*Particle = ([^,]+),\s*Track ID = (\d+),\s*Parent ID = (-?\d+)/);
    if (h) { st.cur = { particle: h[1].trim(), track: +h[2], parent: +h[3], event: -1 }; st.prev = null; continue; }
    if (/^\s*Step#/.test(l)) { st.head = readHead(l) || st.head; if (!st.cur) { st.cur = { particle: 'NA', track: NaN, parent: NaN, event: -1 }; st.prev = null; unnamed++; } continue; }
    if (!st.cur) continue; if (/^\s*$/.test(l)) { if (st.prev) st.cur = null; continue; }
    const row = readStep(l, st.head), p = st.prev; if (!row) { if (p && Number(l.match(/^\s*(\d+)\s+[-+\d.]/)?.[1]) === p.step + 1) { bad++; st.prev = null; } continue; }
    const c = st.cur; if (c.event < 0) place(c, row.step);
    if (p) { const q = { event: c.event, track: c.track, parent: c.parent, particle: c.particle, x0: p.x, y0: p.y, z0: p.z, x1: row.x, y1: row.y, z1: row.z, ekin0: p.e, ekin1: row.e, edep: row.de, volume: p.volume, process: row.process ?? 'NA', step: row.step }; for (const k of C) d[k].push(q[k]); }
    st.prev = row;
  }
  const n = d.event.length; if (!n) throw new Error('No Geant4 step tables were found in this text. They appear in the log when the macro has /tracking/verbose 1.');
  const check = [], num = eventNumbers(events, threads.size > 1);
  if (num) d.event = d.event.map(e => num[e]); else check.push({ n: 0, info: true, text: 'The log does not give every event its number, so events are numbered in the order they appear, starting at 0.' });
  if (bad) check.push({ n: bad, text: `${bad.toLocaleString()} step ${bad === 1 ? 'line is' : 'lines are'} incomplete or cannot be read and ${bad === 1 ? 'is' : 'are'} left out.` });
  if (unnamed) check.push({ n: unnamed, text: `${unnamed.toLocaleString()} step ${unnamed === 1 ? 'table has' : 'tables have'} no line that says which track it is (NA).` });
  for (const c of C) if (typeof d[c][0] === 'number') d[c] = Float64Array.from(d[c]);
  return { name: 'step log', fileUnits: { length: 'mm', energy: 'MeV', time: 'ns' }, columns: C, data: d, n, check, note: 'Geant4 logs print about 3 digits, so positions are rounded.' };
}
// The real event numbers, or null if the log leaves any doubt. One thread runs its events in order, so numbers between two printed ones are known.
function eventNumbers(marks, threaded) {
  const out = []; for (const m of marks) { const next = out.length && !threaded ? out[out.length - 1] + 1 : null; if (m === null && next === null || m !== null && next !== null && m !== next) return null; out.push(m ?? next); }
  return new Set(out).size === out.length ? out : null;
}

// ---------- which column is what ----------
export function guessMap(t) {
  const map = {}, str = q => typeof t.data?.[q]?.[0] === 'string';
  for (const c of [...t.columns].sort((a, b) => !!guess(a).loose - !!guess(b).loose)) { const { role } = guess(c); if (!role) continue; const post = q => /post|end|final/i.test(q); if (map[role] && !((role === 'particle' || role === 'process') && str(c) && !str(map[role])) && !(/^(ekin1|time|[xyz]1)$/.test(role) && post(c) && !post(map[role]))) continue; map[role] = c; }
  if (!map.x1 && map.x0) for (const a of 'xyz') { map[a + '1'] = map[a + '0']; delete map[a + '0']; }
  return { map, chosen: {}, score: ['x1', 'y1', 'z1'].filter(k => map[k]).length * 3 + ['event', 'track', 'edep', 'particle', 'ekin1', 'process', 'x0'].filter(k => map[k]).length };
}

// ---------- units ----------
const G4UNIT = { length: 'mm', energy: 'MeV', time: 'ns' }, UNIT_KIND = { length: /^(nm|um|mm|cm|m|km)$/, energy: /^[kMGT]?eV$/, time: /^(ps|ns|us|ms|s)$/ };
const kindOf = role => /^[xyz][01]$/.test(role) ? 'length' : /^(ekin[01]|edep)$/.test(role) ? 'energy' : role === 'time' ? 'time' : null;
// The unit of every column, in every file it comes from. In this order: what the person chose, the column's own name, the title of
// the file, the unit that the other columns of the same kind name, and Geant4's own unit.
export function unitsOf(t, map, chosen = {}) {
  const files = t.srcs || [{ fileUnits: t.fileUnits }], out = {};
  for (const kind of Object.keys(G4UNIT)) {
    const roles = ROLES.filter(r => map[r] && kindOf(r) === kind), named = r => { const u = guess(map[r]).unit; return u && UNIT_KIND[kind].test(u) ? u : null; };
    const names = [...new Set(roles.map(named).filter(Boolean))], by = {}, like = [], silent = new Set();
    for (const r of roles) by[r] = files.map((f, j) => { const said = chosen[kind] || named(r) || f.fileUnits?.[kind]; if (said) return said; if (names.length === 1) { if (!like.includes(r)) like.push(r); return names[0]; } silent.add(j); return G4UNIT[kind]; });
    out[kind] = { by, like, silent: [...silent], all: [...new Set(Object.values(by).flat())] };
  }
  return out;
}

// ---------- several files with the same columns ----------
// Threads of one run, or several runs. The rows are put after each other, and each file keeps its own units and its own messages.
export function mergeTables(tables) {
  const groups = [];
  for (const t of tables) {
    const g = groups.find(([q, ...more]) => !q.load === !t.load && q.columns.join() === t.columns.join() && (!t.load || q.name === t.name && [q, ...more].every(p => p.file !== t.file)));
    if (g) g.push(t); else groups.push([t]);
  }
  return groups.map(g => g.length === 1 ? g[0] : g[0].load ? { name: g[0].name, columns: g[0].columns, file: g.map(t => t.file).join(', '), n: g.reduce((a, t) => a + (t.entries || 0), 0), load: () => loadAll(g) } : combine(g));
}
async function loadAll(parts) {
  const got = []; let left = MAX_ROWS; for (const p of parts) if (left > 0) { const t = { ...p, ...await p.load(left) }; got.push(t); left -= t.n; }
  const t = combine(got); if (got.length < parts.length) t.note = [t.note, `TrackScope reads up to ${MAX_ROWS.toLocaleString()} rows, so these files were not read: ${parts.slice(got.length).map(p => p.file).join(', ')}.`].flat().filter(Boolean); return t;
}
function combine(parts) {
  const n = parts.reduce((a, t) => a + t.n, 0), used = new Map(), srcs = [], check = [], notes = new Set(), data = {}; let from = 0;
  for (const t of parts) {
    const k = (used.get(t.file) || 0) + 1, file = k > 1 ? `${t.file} (${k})` : t.file; used.set(t.file, k); const at = from;
    srcs.push({ file, fileUnits: t.fileUnits || {}, from, to: from += t.n }); for (const c of t.check || []) check.push({ ...c, text: `${file}: ${c.text}`, rows: c.rows?.map(r => r + at) }); for (const m of [t.note].flat()) if (m) notes.add(m);
  }
  for (const c of parts[0].columns) {
    const cols = parts.map(t => t.data[c]), numbers = cols.every(a => ArrayBuffer.isView(a)), out = numbers ? new Float64Array(n) : new Array(n); let k = 0;
    // a column can be all numbers in one file and text in another, for example volume names
    for (const a of cols) { if (numbers) { out.set(a, k); k += a.length; } else for (const v of a) out[k++] = typeof v === 'number' ? Number.isNaN(v) ? '' : String(v) : v; } data[c] = out;
  }
  return { name: parts[0].name, file: parts.map(t => t.file).join(', '), columns: parts[0].columns, data, n, srcs, check, note: [...notes] };
}

// ---------- to segments ----------
// flag bits of a row: 1 = a value is missing, 2 = steps are missing before it, 4 = steps are missing after it, 8 = direction only
const LABEL = { event: 'event number', track: 'track number', parent: 'parent track', particle: 'particle', ekin1: 'energy after the step', ekin0: 'energy before the step', edep: 'deposited energy', process: 'process', time: 'time', volume: 'volume', step: 'step number' };
const EFFECT = { event: 'They are listed under event NA and not joined to other steps.', track: 'They are not joined to other steps.', parent: 'The parent shows as NA.', particle: 'The particle shows as NA, in cyan.', ekin1: 'The energy shows as NA, in cyan.', ekin0: 'The energy shows as NA, in cyan.', edep: 'The deposit shows as NA.', process: 'The process shows as NA.', time: 'They cannot be placed in time, so Play leaves them out. They show under All times.', volume: 'The volume shows as NA.', step: 'They are not joined to other steps.' };
const num = x => x.toLocaleString(), have = k => `${num(k)} ${k === 1 ? 'row has' : 'rows have'}`, list = a => a.length < 2 ? a.join() : a.length > 4 ? `${a.slice(0, 3).join(', ')} and ${a.length - 3} more` : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
const finite3 = (a, b, c, i) => Number.isFinite(a[i] + b[i] + c[i]);

// Rows of one file and one run belong together. Groups that repeat each other's event numbers must not be mixed.
function groupsOf(files, run, n) {
  const at = new Int32Array(n), names = [], several = files.length > 1; const runs = run && new Set(run).size > 1;
  files.forEach(f => { if (!runs) { at.fill(names.length, f.from, f.to); names.push(f.file); return; } const seen = new Map(); for (let i = f.from; i < f.to; i++) { let q = seen.get(run[i]); if (q === undefined) { seen.set(run[i], q = names.length); const r = run[i] === NA_ID ? 'run NA' : `run ${run[i]}`; names.push(several ? `${r}, ${f.file}` : r); } at[i] = q; } });
  return { at, names };
}
function sharingEvents(ev, { at, names }) {
  const first = new Map(), shared = new Set(); for (let i = 0; i < ev.length; i++) { if (ev[i] === NA_ID) continue; const q = first.get(ev[i]); if (q === undefined) first.set(ev[i], at[i]); else if (q !== at[i]) shared.add(q).add(at[i]); }
  return [...shared].sort((a, b) => a - b).map(j => names[j]);
}
// Gives every (group, event) pair its own number, so event 0 of one run is never mixed with event 0 of another
function separateRuns(ev, { at, names }, whole) {
  const ids = new Int32Array(ev.length).fill(NA_ID), labels = [], numbers = [], seen = names.map(() => new Map());
  for (let i = 0; i < ev.length; i++) { if (ev[i] === NA_ID && !whole) continue; const m = seen[at[i]]; let q = m.get(ev[i]); if (q === undefined) { m.set(ev[i], q = labels.length); labels.push(whole ? names[at[i]] : `${ev[i]} in ${names[at[i]]}`); numbers.push(ev[i]); } ids[i] = q; }
  return { ids, labels, numbers };
}
// Numbers the tracks 0, 1, 2 ... Two tracks can never share a number, however large the event and track numbers in the file are.
function numberTracks(ev, trk, usable) {
  const n = ev.length, evs = new Map(), trks = new Map(), keys = new Map(), tid = new Int32Array(n).fill(-1), dense = (m, v) => { let q = m.get(v); if (q === undefined) m.set(v, q = m.size); return q; };
  for (let i = 0; i < n; i++) if (usable(i) && (i === 0 || trk[i] !== trk[i - 1])) dense(trks, trk[i]); for (let i = 1; i < n; i++) if (usable(i) && !usable(i - 1)) dense(trks, trk[i]);
  const N = trks.size; let p = -1; for (let i = 0; i < n; i++) { if (!usable(i)) continue; if (p >= 0 && ev[p] === ev[i] && trk[p] === trk[i]) tid[i] = tid[p]; else tid[i] = dense(keys, dense(evs, ev[i]) * N + trks.get(trk[i])); p = i; }
  return { tid, count: keys.size, has: (e, k) => evs.has(e) && trks.has(k) && keys.has(evs.get(e) * N + trks.get(k)) };
}

export function toTracks(t, { map, chosen, oneEvent = false, sameRun = false }) {
  if (!['x1', 'y1', 'z1'].every(k => map[k])) throw new Error('Choose which columns hold the x, y and z positions.');
  const n = t.n, files = t.srcs || [{ from: 0, to: n }], units = unitsOf(t, map, chosen), check = [...(t.check || [])], flag = new Uint8Array(n), dir = t.data.dironly;
  const say = (text, rows, more) => check.push({ text, n: rows?.length || 0, rows: rows?.slice(0, 2000), ...more }), column = k => map[k] && t.data[map[k]];
  const amounts = k => { const c = column(k), a = new Float32Array(n).fill(NaN); if (c) files.forEach((f, j) => { const s = UNITS[units[kindOf(k)].by[k][j]]; for (let i = f.from; i < f.to; i++) { const v = Math.fround(numOf(c[i]) * s); if (Number.isFinite(v)) a[i] = v; } }); return a; };
  const ids = k => { const c = column(k); let a = new Int32Array(n).fill(NA_ID); if (c) for (let i = 0; i < n; i++) { const v = Math.trunc(numOf(c[i])); if (!Number.isFinite(v)) continue; if (Math.abs(v) > 2147483647 && a instanceof Int32Array) a = Float64Array.from(a); a[i] = v; } return a; };
  const dict = (k, f) => { const c = column(k), names = [], ix = new Map(); let a = new Uint16Array(n); for (let i = 0; i < n; i++) { const b = !c || blank(c[i]), v = b ? '\u0000' : c[i]; let j = ix.get(v); if (j === undefined) { j = names.length; if (j === 65536) a = Uint32Array.from(a); names.push(b ? 'NA' : f(v)); ix.set(v, j); } a[i] = j; } return { names, a, na: ix.get('\u0000') }; };
  const P = dict('particle', v => typeof v === 'number' || /^-?\d+$/.test(v) ? pdgName(v) : String(v)), Q = dict('process', String), Vo = dict('volume', String);
  const o = { n, run: ids('run'), ev: ids('event'), trk: ids('track'), par: ids('parent'), step: ids('step'), part: P.a, parts: P.names, proc: Q.a, procs: Q.names, vol: Vo.a, vols: Vo.names, x1: amounts('x1'), y1: amounts('y1'), z1: amounts('z1'), e0: amounts('ekin0'), e1: amounts('ekin1'), dep: amounts('edep'), t: amounts('time'), seg: new Uint8Array(n), flag, check };
  let pre = ['x0', 'y0', 'z0'].every(k => map[k]); for (const k of ['x0', 'y0', 'z0']) o[k] = pre ? amounts(k) : new Float32Array(n).fill(NaN);
  // Some programs write where the track began next to every step. That is the start of its first step only.
  let born = false; if (pre) { const same = (a, b) => o.ev[a] === o.ev[b] && o.trk[a] === o.trk[b] && o.trk[a] !== NA_ID, still = i => o.x0[i] === o.x0[i - 1] && o.y0[i] === o.y0[i - 1] && o.z0[i] === o.z0[i - 1], moved = i => o.x1[i] !== o.x1[i - 1] || o.y1[i] !== o.y1[i - 1] || o.z1[i] !== o.z1[i - 1]; const near = (a, b) => Math.abs(a - b) <= 1e-3 * (1 + Math.abs(b)); let yes = 0, no = 0, chain = 0; for (let i = 1; i < n; i++) if (same(i, i - 1)) { if (!still(i)) no++; else if (moved(i)) yes++; if (near(o.x0[i], o.x1[i - 1]) && near(o.y0[i], o.y1[i - 1]) && near(o.z0[i], o.z1[i - 1])) chain++; }
    if (yes && !no) { born = true; pre = false; for (let i = n - 1; i > 0; i--) if (same(i, i - 1)) o.x0[i] = o.y0[i] = o.z0[i] = NaN; say(`${map.x0}, ${map.y0} and ${map.z0} hold where each track began, so they are used for its first step only.`, null, { info: true }); }
    else if (no && !chain && /^f?v_?x$/i.test(map.x0)) { pre = false; for (const k of ['x0', 'y0', 'z0']) o[k].fill(NaN); say(`${map.x0}, ${map.y0} and ${map.z0} do not match the positions, so they are probably velocities. They are not used.`, null, { info: true }); } }
  // energies below zero are placeholders such as -1 or -999, not energies
  const negative = {}; for (const [k, a] of [['ekin0', o.e0], ['ekin1', o.e1], ['edep', o.dep]]) { const r = []; for (let i = 0; i < n; i++) if (a[i] < -1e-9) { a[i] = NaN; r.push(i); } negative[k] = r.length; if (r.length) say(`${have(r.length)} a negative ${LABEL[k]}, which is not possible. It is treated as NA.`, r); }
  const any = a => { for (let i = 0; i < n; i++) if (a[i] === a[i] && a[i] !== NA_ID) return true; return false; }, anyN = (d, k) => !!map[k] && !(d.names.length === 1 && d.na === 0);
  o.has = { track: any(o.trk), energy: any(o.e1) || any(o.e0), dep: any(o.dep), time: any(o.t), process: anyN(Q, 'process'), volume: anyN(Vo, 'volume'), particle: anyN(P, 'particle'), parent: any(o.par), event: any(o.ev), step: any(o.step) }; o.oneEvent = oneEvent && !o.has.event;
  // blank cells in columns that otherwise have values
  const src = { event: o.ev, track: o.trk, parent: o.par, step: o.step, ekin0: o.e0, ekin1: o.e1, edep: o.dep, time: o.t }, absent = [];
  for (const k of Object.keys(LABEL)) { const D = { particle: P, process: Q, volume: Vo }[k], isNA = D ? i => D.a[i] === D.na : i => src[k][i] !== src[k][i] || src[k][i] === NA_ID; if (!map[k]) { if (k !== 'step') absent.push(k); continue; } const r = []; for (let i = 0; i < n; i++) if (isNA(i) && !(dir?.[i] && (k === 'time' || k === 'process'))) r.push(i); if (!r.length) continue; if (r.length === n) { absent.push(k); continue; } if (r.length === negative[k]) { for (const i of r) flag[i] |= 1; continue; } if (r.length < n / 2) for (const i of r) flag[i] |= 1; say(`${num(r.length)} ${r.length === 1 ? 'row' : 'rows'} of ${num(n)} ${r.length === 1 ? 'has' : 'have'} no ${LABEL[k]} (NA). ${EFFECT[k]}`, r); }
  const noEnd = [], noStart = []; for (let i = 0; i < n; i++) { if (!finite3(o.x1, o.y1, o.z1, i)) { noEnd.push(i); flag[i] |= 1; } else if (pre && !finite3(o.x0, o.y0, o.z0, i)) { noStart.push(i); flag[i] |= 1; } } if (noEnd.length === n) throw new Error('The chosen position columns do not hold numbers.');
  const lostEnd = dir ? noEnd.filter(i => !dir[i]) : noEnd; if (lostEnd.length) say(`${have(lostEnd.length)} no complete position (NA), so no line is drawn for ${lostEnd.length === 1 ? 'it' : 'them'}.`, lostEnd); if (noStart.length) say(`${have(noStart.length)} no start position (NA). Only the end point is shown, without a line.`, noStart);

  // Files that use the same event numbers are separate runs, unless the person says otherwise
  const groups = groupsOf(files, map.run ? o.run : null, n), sharing = groups.names.length > 1 ? o.has.event ? sharingEvents(o.ev, groups) : groups.names : []; let runs = null;
  if (sharing.length && !sameRun && (o.has.event || oneEvent)) { runs = separateRuns(o.ev, groups, !o.has.event); o.ev = runs.ids; }
  if (sharing.length && o.has.event) sameRun ? say(`${list(sharing)} use the same event numbers and are read as one run.`, null, { info: true, fix: 'separate', fixText: 'Keep them apart' }) : say(`${list(sharing)} use the same event numbers, so they are kept apart as separate runs.`, null, { info: true, fix: 'sameRun', fixText: 'They are one run' });
  o.evLabel = e => e === NA_ID || e === undefined ? 'NA' : runs ? runs.labels[e] : String(e); o.evNumber = e => runs && e !== NA_ID ? runs.numbers[e] : e; // the number in the file
  o.events = o.has.event || runs ? [...new Set(o.ev)].sort((a, b) => a - b) : [];

  // Follow each track. Two rows are joined only if the file supports it.
  const joinable = o.has.track && (o.has.event || oneEvent); o.prev = new Int32Array(n).fill(-1); o.tid = new Int32Array(n).fill(-1); let tracks = NaN;
  if (joinable) {
    const T = numberTracks(o.ev, o.trk, i => o.trk[i] !== NA_ID && !(o.has.event && o.ev[i] === NA_ID)), tid = o.tid = T.tid; tracks = T.count;
    let ord = null; if (o.has.step) { const lastStep = new Float64Array(tracks).fill(-Infinity); let sorted = true; for (let i = 0; i < n && sorted; i++) if (tid[i] >= 0) { sorted = o.step[i] >= lastStep[tid[i]]; lastStep[tid[i]] = o.step[i]; } if (!sorted) ord = Uint32Array.from({ length: n }, (_, i) => i).sort((a, b) => tid[a] - tid[b] || o.step[a] - o.step[b] || a - b); }
    const last = new Int32Array(tracks).fill(-1), gaps = [], late = [], close = (a, b) => Math.abs(a - b) <= 2e-4 * (1 + Math.max(Math.abs(a), Math.abs(b)));
    for (let q = 0; q < n; q++) {
      const i = ord ? ord[q] : q, k = tid[i]; if (k < 0) continue; const p = last[k]; last[k] = i;
      if (p < 0) { if (o.step[i] > 1) { late.push(i); flag[i] |= 2; } continue; }
      let gap = false; if (o.step[i] !== NA_ID && o.step[p] !== NA_ID) gap = o.step[i] !== o.step[p] + 1; else if (o.has.step) gap = true;
      if (pre && finite3(o.x0, o.y0, o.z0, i)) gap ||= !finite3(o.x1, o.y1, o.z1, p) || !(close(o.x0[i], o.x1[p]) && close(o.y0[i], o.y1[p]) && close(o.z0[i], o.z1[p]));
      if (map.ekin0 && o.e0[i] === o.e0[i] && o.e1[p] === o.e1[p]) gap ||= Math.abs(o.e0[i] - o.e1[p]) > 2e-3 * Math.max(o.e0[i], o.e1[p]) + 1e-6;
      if (gap) { gaps.push(i); flag[i] |= 2; flag[p] |= 4; continue; }
      o.prev[i] = p; if (!pre && finite3(o.x1, o.y1, o.z1, p)) { o.x0[i] = o.x1[p]; o.y0[i] = o.y1[p]; o.z0[i] = o.z1[p]; } if (!map.ekin0) o.e0[i] = o.e1[p]; // the end of one step is the start of the next
    }
    if (gaps.length) say(`Steps are missing in ${num(gaps.length)} ${gaps.length === 1 ? 'place' : 'places'} along the tracks. The gap is left open and both ends are marked.`, gaps);
    if (late.length) say(`${num(late.length)} ${late.length === 1 ? 'track does' : 'tracks do'} not begin at step 1, so the beginning is missing.`, late);
    if (!pre && !o.has.step && !map.ekin0) say('There is no step number and no start position, so TrackScope cannot tell whether steps are missing. Each line joins two rows that follow each other in the file.');
    if (o.has.parent) { const r = []; for (let i = 0; i < n; i++) if (tid[i] >= 0 && o.par[i] > 0 && o.prev[i] < 0 && !(flag[i] & 2) && !T.has(o.ev[i], o.par[i])) r.push(i); if (r.length) say(`${num(r.length)} ${r.length === 1 ? 'track comes' : 'tracks come'} from a parent track that is not in the file.`, r); }
  } else if (o.has.track) say(`There is no event number, so steps from different events cannot be told apart. ${pre ? 'Each step is drawn on its own and is not linked to the next.' : 'The steps are shown as points and are not joined.'}`, null, { fix: 'oneEvent', fixText: groups.names.length > 1 ? `Each ${files.length > 1 ? 'file' : 'run'} is a single event` : 'This file is a single event' });
  else say(`There is no track number, so steps cannot be linked to each other. ${pre ? 'Each step is drawn on its own.' : 'They are shown as points, without lines.'}`);
  if (absent.length) say(`Not in this file, shown as NA: ${absent.map(k => LABEL[k]).join(', ')}.`);
  sayUnits(t, map, units, files, { length: true, energy: o.has.energy || o.has.dep, time: o.has.time }, text => say(text, null, { info: true }));
  for (let i = 0; i < n; i++) { o.seg[i] = finite3(o.x0, o.y0, o.z0, i) && finite3(o.x1, o.y1, o.z1, i) ? 1 : 0; if (dir?.[i]) flag[i] |= 8; }
  if (joinable && !pre && !born && tracks) say('The file has one point per step, so the first step of each track is shown as a point without the line leading to it.', null, { info: true });
  o.joinable = joinable; o.tracks = tracks; o.notes = [t.note].flat().filter(Boolean); o.pre = pre; o.mapped = Object.keys(map).filter(k => map[k]); o.files = files.length > 1 ? files : null; o.sameRun = sameRun;
  return o;
}
function sayUnits(t, map, units, files, present, info) {
  const kinds = Object.keys(units).filter(k => present[k]), silent = kinds.filter(k => units[k].silent.length), who = [...new Set(silent.flatMap(k => units[k].silent))].map(j => files[j].file);
  if (silent.length) info(`${files.length > 1 && who.length < files.length ? `${list(who)} ${who.length === 1 ? 'does' : 'do'} not say which units ${who.length === 1 ? 'it uses. It is' : 'they use. They are'}` : files.length > 1 ? 'The files do not say which units they use. They are' : 'The file does not say which units it uses. It is'} read with Geant4's own units: ${silent.map(k => `${k} in ${G4UNIT[k]}`).join(', ')}. You can change this under Columns and units.`);
  for (const k of kinds) {
    const { by, like, all } = units[k], cols = r => map[r]; if (like.length) info(`${list(like.map(cols))} ${like.length === 1 ? 'does' : 'do'} not name a unit. ${like.length === 1 ? 'It is' : 'They are'} read in ${by[like[0]].find(Boolean)}, like the other ${k} columns.`);
    if (all.length > 1) info(files.length > 1 && files.some((f, j) => Object.values(by).some(u => u[j] !== u[0])) ? `The files use different ${k} units (${list(all)}). Each is read in its own.` : `The ${k} columns use different units: ${Object.entries(by).map(([r, u]) => `${map[r]} in ${u[0]}`).join(', ')}. Each is read in its own.`);
  }
}

// ---------- macro (particle gun and GPS) ----------
// The units that Geant4 itself assumes when a command gives none (G4ParticleGunMessenger, G4GeneralParticleSourceMessenger)
const ENERGY_COMMAND = { '/gun/energy': 'GeV', '/gps/energy': 'GeV', '/gps/ene/mono': 'keV' };
export function parseMacro(text) {
  const src = [], al = new Map(); let g = { particle: 'gamma', pos: [0, 0, 0], dir: [0, 0, 1], energy: null }, n = null, used = false;
  const unit = u => { if (!own(UNITS, u)) throw new Error(`This macro uses the unit "${u}", which TrackScope does not know.`); return UNITS[u]; }, vec = (a, f = 1) => a.slice(0, 3).map(v => Number(v) * f);
  for (let l of text.split('\n')) {
    l = l.replace(/#.*/, '').trim().replace(/\{(\w+)\}/g, (q, k) => al.get(k) ?? q); if (l[0] !== '/') continue; const [c, ...a] = l.split(/\s+/);
    if (c === '/control/alias') al.set(a[0], a.slice(1).join(' '));
    else if (/^\/(gun|gps)\/particle$/.test(c)) { g.particle = a[0]; used = true; }
    else if (own(ENERGY_COMMAND, c)) { g.energy = Number(a[0]) * unit(a[1] || ENERGY_COMMAND[c]); used = true; }
    else if (/^\/(gun\/position|gps\/position|gps\/pos\/centre)$/.test(c)) { g.pos = vec(a, unit(a[3] || 'cm')); used = true; }
    else if (/^\/(gun|gps)\/direction$/.test(c)) { g.dir = vec(a); used = true; }
    else if (c === '/gps/source/add') { if (used) src.push(g); g = { ...g }; }
    else if (c === '/run/beamOn') n = Number(a[0]);
    else if (c === '/gps/ang/type' && a[0] === 'iso') g.iso = true;
  }
  src.push(g); if (!used) throw new Error('This macro has no /gun or /gps commands, so it has no particle source to show.'); return { sources: src, events: n };
}
