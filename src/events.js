// Event generator files: HepMC 2 and 3, HEPEVT and Les Houches events (LHE). They hold particles and vertices, not steps.
// Every reader below makes the same thing, a list of events { number, parts }. A particle has `from` and `to`: [x, y, z, ct] in mm,
// or null where the file does not say.
import { UNITS } from './units.js';
import { pdgName } from './pdg.js';

const C_LIGHT = 299.792458, real = s => Number(/[dD]/.test(s) ? s.replace(/[dD]/, 'E') : s), reals = a => a.map(real); // Fortran writes 1.0D+02
// Old Fortran files have fixed columns, so numbers can touch: "1-2212"
const numbersIn = l => /[^-+.\deEdDnaNif\s]/.test(l) ? l.split(/\s+/).map(real) : (l.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eEdD][-+]?\d+)?|\S+/g) || []).map(real);
const allFinite = a => a.every(Number.isFinite), hasHepMC = s => /^\s*HepMC::/m.test(s.slice(0, 5000)), isLHE = s => /<LesHouchesEvents|<event>/.test(s.slice(0, 20000));

// Is this one of these formats, whatever the file is called?
export function isEventFile(text) {
  const s = text.slice(0, 20000); if (hasHepMC(s) || isLHE(s)) return true; const l = s.split('\n').map(q => q.trim()).filter(Boolean).slice(0, 4).map(q => /^[-\d]/.test(q) ? numbersIn(q).map(String) : q.split(/\s+/));
  if (l.length < 2) return false; if (l[0][0] === 'E' && /^[UNPVCHFA]$/.test(l[1][0]) && l[0].length > 3) return true; // HepMC whose first lines are missing
  const whole = a => a.slice(0, 4).every(q => /^-?\d+$/.test(q)); return ((l[0].length === 1 && /^\d+$/.test(l[0][0])) || (l[0][0] === 'E' && l[0].length === 3)) && (l[1].length === 8 || l[1].length === 11) && whole(l[1]) && allFinite(reals(l[1]));
}
export function parseEvents(text) {
  const r = isLHE(text) ? readLHE(text) : hasHepMC(text) || /^E\s.*\n(?:[UNCHFAWT]\s.*\n)*[PV]\s/m.test(text.slice(0, 20000)) ? readHepMC(text) : readHEPEVT(text);
  if (!r.events.some(e => e.parts.length)) throw new Error(`No particles were found in this ${r.format} file.`); return table(r);
}

// ---------- HepMC ----------
function readHepMC(text) {
  const events = [], check = []; let v3 = null, e = null, bad = 0, energy = 1000, length = 1, units = false, current = null, orphans = 0;
  const finish = () => { if (e) events.push(e.v3 ? resolve3(e) : resolve2(e)); e = null; };
  let from = 0; while (from < text.length) {
    let to = text.indexOf('\n', from); if (to < 0) to = text.length; const c = text[from]; if (c !== 'E' && c !== 'U' && c !== 'V' && c !== 'P' && c !== 'H') { from = to + 1; continue; }
    const l = text.slice(from, to), w = l.trim().split(/\s+/); from = to + 1;
    if (w[0].startsWith('HepMC::')) { if (/START_EVENT_LISTING/.test(w[0])) v3 = /Asciiv3/.test(w[0]); continue; }
    if (w[0] === 'E') { finish(); const at = w.indexOf('@'), p = at > 0 ? reals(w.slice(at + 1, at + 5)) : []; e = { number: Number(w[1]), v3, at: p.length === 4 && allFinite(p) ? p.map(x => x * length) : [0, 0, 0, 0], P: [], V: new Map() }; current = null; orphans = 0; }
    else if (!e) continue;
    else if (w[0] === 'U') { energy = /^M/i.test(w[1]) ? 1 : 1000; length = /^CM/i.test(w[2]) ? 10 : 1; units = true; }
    else if (w[0] === 'V') {
      if (e.v3 ?? /[[\]@]/.test(l)) { const at = w.indexOf('@'), p = at > 0 ? reals(w.slice(at + 1, at + 5)) : null, q = l.match(/\[([^\]]*)\]/); if (p && !(p.length === 4 && allFinite(p))) { bad++; continue; } e.V.set(Number(w[1]), { p: p && p.map(x => x * length), in: q ? q[1].split(',').filter(Boolean).map(Number) : [] }); }
      else { const p = reals(w.slice(3, 7)); if (w.length < 9 || !allFinite(p)) { bad++; current = null; continue; } current = Number(w[1]); orphans = Number(w[7]) || 0; e.V.set(current, { p: p.map(x => x * length), in: [] }); }
    } else if (w[0] === 'P') {
      const three = e.v3 ??= w.length < 12, q = three ? { id: w[1], pv: w[2], pid: w[3], p: w.slice(4, 7), e: w[7], m: w[8] } : { id: w[1], pid: w[2], p: w.slice(3, 6), e: w[6], m: w[7], end: w[11] };
      const n = { id: Number(q.id), pid: Number(q.pid), p: reals(q.p), e: real(q.e ?? ''), m: real(q.m ?? '') }; if (w.length < (three ? 10 : 12) || !allFinite([n.id, n.pid, ...n.p, n.e])) { bad++; if (orphans) orphans--; continue; }
      n.p = n.p.map(x => x * energy); n.e *= energy; n.m *= energy; if (three) n.pv = Number(q.pv); else { n.end = Number(q.end); if (orphans) { orphans--; n.end = current; n.pv = 0; } else n.pv = current; } e.P.push(n);
    }
  } finish();
  if (bad) check.push({ n: bad, text: `${bad} ${bad === 1 ? 'line is' : 'lines are'} incomplete or cannot be read and ${bad === 1 ? 'is' : 'are'} left out.` });
  if ((text.match(/START_EVENT_LISTING/g) || []).length > (text.match(/END_EVENT_LISTING/g) || []).length) check.push({ n: 1, text: 'The end marker is missing, so the file was probably cut off.' });
  if (!units) check.push({ n: 0, info: true, text: 'The file does not say which units it uses. It is read in GeV and mm, the units HepMC uses unless told otherwise.' });
  const follow = events.reduce((a, q) => a + q.follow, 0); if (follow) check.push({ n: follow, info: true, text: `${follow.toLocaleString()} ${follow === 1 ? 'vertex has' : 'vertices have'} no position of ${follow === 1 ? 'its' : 'their'} own. HepMC defines that as the position of the vertex before, so that is where they are drawn.` });
  return { format: 'HepMC', events, check };
}
// HepMC 3: a particle names the vertex (below 0) or the particle (above 0) it comes from. A vertex without a position is where the vertex
// before it is, and at the start of that chain is the position of the event (GenVertex::position in HepMC3).
function resolve3(e) {
  const by = new Map(e.P.map(p => [p.id, p])), place = new Map(), into = new Map(), mother = new Set(); let follow = 0;
  for (const [k, v] of e.V) for (const i of v.in) into.set(i, k); for (const p of e.P) if (p.pv > 0) mother.add(p.pv);
  const start = p => { // position of the vertex that p comes from; walks back instead of calling itself, because chains can be long
    const path = []; let q = p, at; for (;;) { const k = q.pv; if (!k) { at = e.at; break; } if (place.has(k)) { at = place.get(k); break; } const v = k < 0 ? e.V.get(k) : null; if (k < 0 && !v) { at = null; place.set(k, null); break; } if (v?.p) { at = v.p; place.set(k, at); break; } path.push(k); place.set(k, e.at); follow++; q = by.get(k < 0 ? v.in[0] : k); if (!q) { at = k < 0 ? e.at : null; break; } } // e.at stops a loop in a damaged file
    for (const k of path) place.set(k, at); return at;
  };
  const parts = e.P.map(p => { const from = start(p), k = into.get(p.id), v = k === undefined ? null : e.V.get(k); let to = null; if (v) { if (v.p) to = v.p; else if (place.has(k)) to = place.get(k); else { const f = by.get(v.in[0]); to = f ? start(f) : e.at; } } else if (mother.has(p.id)) to = from; return { ...p, from: !p.pv && to ? to : from, to, /* where a beam particle started is not in the file, so it has no length */ parent: p.pv > 0 ? p.pv : e.V.get(p.pv)?.in[0] || 0 }; });
  return { number: e.number, parts, follow };
}
function resolve2(e) {
  const ends = new Map(); for (const p of e.P) if (p.end && !ends.has(p.end)) ends.set(p.end, p.id);
  return { number: e.number, follow: 0, parts: e.P.map(p => { const to = p.end ? e.V.get(p.end)?.p || null : null, from = p.pv ? e.V.get(p.pv)?.p || null : to || e.at, q = p.pv ? ends.get(p.pv) : 0; return { ...p, from, to, parent: q && q !== p.id ? q : 0 }; }) };
}

// ---------- HEPEVT ----------
// "E number n" or only "n", then n particles: status, id, mothers, daughters, px, py, pz, E, m and a second line with x, y, z, ct;
// or the short form that Geant4's G4HEPEvtInterface reads: status, id, daughters, px, py, pz, m. GeV and mm.
function readHEPEVT(text) {
  const rows = text.split('\n').map(l => l.trim()).filter(l => l && l[0] !== '#').map(l => l[0] === 'E' ? ['E', ...numbersIn(l.slice(1).trim())] : numbersIn(l)), events = [], check = []; let i = 0, short = false, bad = 0;
  while (i < rows.length) {
    const h = rows[i], n = Number(h[0] === 'E' ? h[2] : h[0]); if (!(h[0] === 'E' ? h.length >= 3 : h.length === 1) || !Number.isInteger(n) || n < 0) { bad++; i++; continue; } i++;
    const ev = { number: h[0] === 'E' ? Number(h[1]) : NaN, parts: [] }, L = []; for (let k = 0; k < n && i < rows.length; k++) {
      const a = rows[i]; if (a.length >= 11 && allFinite(a.slice(0, 11))) { const x = rows[i + 1] || []; if (x.length < 4 || !allFinite(x)) { bad++; i++; continue; } L.push({ id: k + 1, pid: a[1], parent: a[2], da: a[4], db: a[5], p: a.slice(6, 9), e: a[9], m: a[10], from: x.slice(0, 4) }); i += 2; }
      else if (a.length === 8 && allFinite(a)) { short = true; L.push({ id: k + 1, pid: a[1], parent: 0, da: a[2], db: a[3], p: a.slice(4, 7), e: Math.hypot(a[4], a[5], a[6], a[7]), m: a[7], from: null }); i++; } else break;
    }
    if (L.length < n) bad++; const by = new Map(L.map(p => [p.id, p])); for (const p of L) if (p.da > 0) for (let k = p.da; k <= Math.max(p.da, p.db); k++) { const q = by.get(k); if (q && !q.parent) q.parent = p.id; }
    for (const p of L) { const kid = p.da > 0 ? by.get(p.da) : null; ev.parts.push({ ...p, p: p.p.map(x => x * 1000), e: p.e * 1000, m: p.m * 1000, to: kid ? kid.from : null, ended: !!kid }); } events.push(ev);
  }
  if (bad) check.push({ n: bad, text: `${bad} ${bad === 1 ? 'place in the file does' : 'places in the file do'} not follow the HEPEVT layout and ${bad === 1 ? 'is' : 'are'} left out.` });
  return { format: 'HEPEVT', events, check, noPlaces: short };
}

// ---------- Les Houches events ----------
function readLHE(text) {
  const events = [], check = []; let bad = 0; for (const m of text.matchAll(/<event\b[^>]*>([\s\S]*?)(?:<\/event>|$)/g)) {
    const rows = m[1].split('\n').map(l => l.replace(/#.*/, '').trim()).filter(l => /^[-+.\d]/.test(l)).map(numbersIn), n = rows[0]?.[0] || 0, parts = [];
    rows.slice(1, n + 1).forEach((a, k) => { if (a.length < 11 || !allFinite(a.slice(0, 11))) { bad++; return; } parts.push({ id: k + 1, pid: a[0], parent: a[2], p: a.slice(6, 9).map(x => x * 1000), e: a[9] * 1000, m: a[10] * 1000, from: null, to: null, ended: a[1] !== 1 }); }); if (rows.length - 1 < n) bad++; events.push({ number: NaN, parts });
  }
  if (bad) check.push({ n: bad, text: `${bad} particle ${bad === 1 ? 'line is' : 'lines are'} incomplete and ${bad === 1 ? 'is' : 'are'} left out.` }); if (!/<\/LesHouchesEvents>/.test(text)) check.push({ n: 1, text: 'The end of the file is missing, so it was probably cut off.' });
  return { format: 'LHE', events, check, noPlaces: true };
}

// ---------- common table ----------
const COLUMNS = ['event', 'track', 'parent', 'particle', 'x0', 'y0', 'z0', 'x1', 'y1', 'z1', 't1', 'ekin0', 'ekin1', 'process', 'dironly'];
function table({ format, events, check, noPlaces }) {
  const n = events.reduce((a, e) => a + e.parts.length, 0), d = Object.fromEntries(COLUMNS.map(c => [c, c === 'particle' || c === 'process' ? new Array(n) : new Float64Array(n)])); let k = 0, far = 0, open = 0, lost = 0;
  for (const e of events) for (const p of e.parts) for (const q of [p.from, p.to]) if (q) far = Math.max(far, Math.hypot(q[0], q[1], q[2])); const arrow = Math.max(far * 0.08, 10);
  // the numbers in the file, unless they are absent or repeat: then two events would be mixed
  const own = new Set(events.map(e => e.number)), numbered = own.size === events.length && events.every(e => Number.isInteger(e.number)); if (!numbered && events.length > 1) check.push({ n: 0, info: true, text: `${events.some(e => Number.isInteger(e.number)) ? 'Event numbers repeat in this file' : 'The file has no event numbers'}, so events are numbered in the order they appear, starting at 0.` });
  events.forEach((e, i) => { for (const p of e.parts) {
    const from = p.from || (noPlaces ? [0, 0, 0, NaN] : [NaN, NaN, NaN, NaN]), to = p.to || (p.ended ? from : null), m = Math.hypot(...p.p) || 1, b = to || [0, 1, 2].map(j => from[j] + arrow * p.p[j] / m).concat(NaN), ek = Math.max(0, p.e - Math.max(0, p.m || 0)); if (Number.isNaN(from[0])) lost++; else if (!to) open++;
    d.event[k] = numbered ? e.number : i; d.track[k] = p.id; d.parent[k] = p.parent || 0; d.particle[k] = pdgName(p.pid); d.x0[k] = from[0]; d.y0[k] = from[1]; d.z0[k] = from[2]; d.x1[k] = b[0]; d.y1[k] = b[1]; d.z1[k] = b[2]; d.t1[k] = b[3] / C_LIGHT; d.ekin0[k] = d.ekin1[k] = ek; d.process[k] = to ? 'vertex' : ''; d.dironly[k] = to && !noPlaces ? 0 : 1; k++;
  } });
  if (noPlaces) check.push({ n: open, text: `This ${format} file has no positions (NA). Every particle is shown as an arrow from the origin. Only the directions mean something.` });
  else if (open) check.push({ n: open, text: `${open.toLocaleString()} ${open === 1 ? 'particle has' : 'particles have'} no end point (NA). Only a short arrow shows ${open === 1 ? 'its' : 'their'} direction. Its length has no meaning.` });
  if (lost) check.push({ n: lost, text: `${lost.toLocaleString()} ${lost === 1 ? 'particle comes' : 'particles come'} from a vertex that is not in the file (NA), so ${lost === 1 ? 'it is' : 'they are'} not drawn.` });
  return { name: `${format} particles`, fileUnits: { length: 'mm', energy: 'MeV', time: 'ns' }, columns: COLUMNS, data: d, n, check, note: `${format} stores particles and vertices, not steps or energy deposits.` };
}
