// Readers for particle data. Every format becomes a table of columns first, then one common set of track segments.
import { UNITS } from './units.js';

export const PDG = { 22: 'gamma', 11: 'e-', '-11': 'e+', 13: 'mu-', '-13': 'mu+', 12: 'nu_e', '-12': 'anti_nu_e', 14: 'nu_mu', '-14': 'anti_nu_mu', 15: 'tau-', '-15': 'tau+', 111: 'pi0', 211: 'pi+', '-211': 'pi-', 321: 'kaon+', '-321': 'kaon-', 130: 'kaon0L', 310: 'kaon0S', 2112: 'neutron', '-2112': 'anti_neutron', 2212: 'proton', '-2212': 'anti_proton', 1000010020: 'deuteron', 1000010030: 'triton', 1000020030: 'He3', 1000020040: 'alpha', 0: 'opticalphoton', '-22': 'opticalphoton', 23: 'Z0', 24: 'W+', '-24': 'W-', 25: 'H', 21: 'gluon' };
const EL = 'n H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm'.split(' ');
export function pdgName(c) { c = Number(c); if (PDG[c]) return PDG[c]; if (c > 1e9) { const Z = Math.floor(c / 1e4) % 1000, A = Math.floor(c / 10) % 1000; return `${EL[Z] || 'Z' + Z}${A}`; } return `PDG ${c}`; }
export const PROCESS = { phot: 'photoelectric absorption', compt: 'Compton scattering', conv: 'pair production', Rayl: 'Rayleigh scattering', eIoni: 'ionisation', eBrem: 'bremsstrahlung', annihil: 'positron annihilation', msc: 'multiple scattering', CoulombScat: 'Coulomb scattering', Transportation: 'crossed a boundary', StepLimiter: 'step limit', hIoni: 'ionisation', ionIoni: 'ionisation', muIoni: 'ionisation', muBrems: 'bremsstrahlung', hadElastic: 'elastic scattering', neutronInelastic: 'neutron inelastic', protonInelastic: 'proton inelastic', nCapture: 'neutron capture', Decay: 'decay', Radioactivation: 'radioactive decay', photonNuclear: 'photonuclear', none: 'start', initStep: 'start', OpAbsorption: 'optical absorption', Scintillation: 'scintillation', Cerenkov: 'Cherenkov light', UserLimit: 'step limit', GammaGeneralProc: 'photon interaction' };

// Missing values. Nothing in this file may replace one: a missing number stays NaN, a missing id is NA_ID and a missing name is 'NA'.
export const NA_ID = -2147483648;
const NA_WORD = /^\s*(n\/?a|null|nan|nil|-+|\?+)?\s*$/i;
const blank = v => v === undefined || v === null || (typeof v === 'number' ? !Number.isFinite(v) : typeof v === 'string' && NA_WORD.test(v));
const numOf = v => blank(v) ? NaN : Number(v);

// units named in a title such as "Geant4 steps (mm, ns, MeV)"
function unitsIn(title) { const o = {}; for (const u of String(title || '').match(/\(([^)]*)\)/)?.[1].split(/[,;\s]+/) || []) { if (/^(nm|um|mm|cm|m)$/.test(u)) o.length = u; if (/^(eV|keV|MeV|GeV)$/.test(u)) o.energy = u; if (/^(ps|ns|us|s)$/.test(u)) o.time = u; } return o; }

// ---------- CSV ----------
export function parseCSV(text, file = 'table') {
  const cols = []; let sep = null, vsep = ';', i = 0, title = file, names = null;
  while (text[i] === '#' || text[i] === '\n' || text[i] === '\r') { const e = text.indexOf('\n', i), l = text.slice(i, e < 0 ? undefined : e).trim(); i = e < 0 ? text.length : e + 1; let m; if ((m = l.match(/^#separator (\d+)/))) sep = String.fromCharCode(m[1]); else if ((m = l.match(/^#vector_separator (\d+)/))) vsep = String.fromCharCode(m[1]); else if ((m = l.match(/^#title (.*)/))) title = m[1]; else if ((m = l.match(/^#column (\S+) (.*)/))) cols.push({ name: m[2], str: /string/.test(m[1]) }); else if (l.length > 1 && /[,;\t]/.test(l) && !cols.length) names = l.slice(1).trim(); if (i >= text.length) break; }
  if (/^#class tools::histo|^#class tools::wcsv::histo/.test(text)) throw new Error('This CSV holds a histogram, not particle steps.');
  const eol = text.indexOf('\n', i), first = names || text.slice(i, eol < 0 ? undefined : eol).trim();
  if (!sep) sep = [',', '\t', ';', ' '].map(s => [s, first.split(s === ' ' ? /\s+/ : s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const split = l => { if (sep === ' ') return l.trim().split(/\s+/); if (!l.includes('"')) return l.split(sep); const o = []; let c = '', q = false; for (let k = 0; k < l.length; k++) { const h = l[k]; if (h === '"') { if (q && l[k + 1] === '"') { c += '"'; k++; } else q = !q; } else if (h === sep && !q) { o.push(c); c = ''; } else c += h; } o.push(c); return o; };
  if (!cols.length) { const h = split(first).map(s => s.trim()), head = names || h.some(s => s && Number.isNaN(Number(s)) && /[a-z]/i.test(s)) && !h.every((s, k) => k && !Number.isNaN(Number(s))) && h.filter(s => !Number.isNaN(Number(s)) && s !== '').length < h.length / 3; h.forEach((s, k) => cols.push({ name: head ? s : `column ${k + 1}` })); if (head && !names) i = eol < 0 ? text.length : eol + 1; }
  const data = cols.map(() => []); let n = 0, broken = 0, brokenEnd = false;
  while (i < text.length) { let e = text.indexOf('\n', i); if (e < 0) e = text.length; const l = text.slice(i, text[e - 1] === '\r' ? e - 1 : e); i = e + 1; if (!l || l[0] === '#') continue; const f = split(l); if (f.length !== cols.length && !(f.length === cols.length + 1 && f[cols.length].trim() === '')) { broken++; brokenEnd = i >= text.length; continue; } for (let k = 0; k < cols.length; k++) data[k].push(f[k]); n++; }
  if (!n) throw new Error('This CSV file has columns but no rows.');
  cols.forEach((c, k) => { const d = data[k], num = !c.str && d.slice(0, 5000).every(v => blank(v) || !Number.isNaN(Number(v))); if (num) { const a = new Float64Array(n); for (let r = 0; r < n; r++) a[r] = numOf(d[r]); data[k] = a; } else if (!c.str && d.slice(0, 50).some(v => v?.includes(vsep) && v.split(vsep).every(x => x === '' || !Number.isNaN(Number(x))))) data[k] = d.map(v => v ? v.split(vsep).filter(Boolean).map(Number) : []); else data[k] = d.map(v => (v ?? '').trim()); });
  const check = broken ? [{ n: broken, text: brokenEnd && broken === 1 ? 'The last row is incomplete, so the file was probably cut off. That row is left out.' : `${broken.toLocaleString()} rows do not have the same number of values as there are columns. They are left out, because it is not clear which value is missing.` }] : [];
  const fileUnits = unitsIn(title);
  return expand({ name: title, check, fileUnits, columns: cols.map(c => c.name), data: Object.fromEntries(cols.map((c, k) => [c.name, data[k]])), n });
}
// One row per event with vector columns -> one row per step.
export function expand(t) {
  const vec = t.columns.filter(c => Array.isArray(t.data[c]) && t.data[c].some(v => Array.isArray(v) || ArrayBuffer.isView(v))); if (!vec.length) return t;
  const len = Array.from({ length: t.n }, (_, r) => Math.max(...vec.map(c => t.data[c][r]?.length || 0))), n = len.reduce((a, b) => a + b, 0), out = {}, columns = [...t.columns];
  for (const c of t.columns) { const s = t.data[c], v = vec.includes(c), a = new Array(n); let k = 0; for (let r = 0; r < t.n; r++) for (let j = 0; j < len[r]; j++) a[k++] = v ? s[r]?.[j] ?? NaN : s[r]; out[c] = typeof a[0] === 'number' ? Float64Array.from(a) : a; }
  if (!columns.some(c => guess(c).role === 'event')) { const a = new Float64Array(n); let k = 0; for (let r = 0; r < t.n; r++) for (let j = 0; j < len[r]; j++) a[k++] = r; out.event = a; columns.unshift('event'); }
  return { ...t, columns, data: out, n };
}

// ---------- /tracking/verbose log ----------
export function parseVerbose(text) {
  const C = ['event', 'track', 'parent', 'particle', 'x0', 'y0', 'z0', 'x1', 'y1', 'z1', 'ekin0', 'ekin1', 'edep', 'volume', 'process', 'step'], d = Object.fromEntries(C.map(c => [c, []])); let ev = -1, cur = null, prev = null, unitsInHead = true;
  const len = s => UNITS[s] ?? 1;
  for (const l of text.split('\n')) {
    const h = l.match(/G4Track Information:\s*Particle = ([^,]+),\s*Track ID = (\d+),\s*Parent ID = (-?\d+)/); if (h) { cur = { p: h[1].trim(), t: +h[2], q: +h[3] }; if (cur.t === 1 && cur.q === 0) ev++; prev = null; continue; }
    if (!cur) continue; if (/^\s*Step#/.test(l)) { unitsInHead = /\(/.test(l); continue; }
    const w = l.trim().split(/\s+/); if (!/^\d+$/.test(w[0]) || w.length < 9) { if (/^\s*$/.test(l) && prev) cur = null; continue; }
    let v, rest; if (unitsInHead) { v = w.slice(1, 8).map(Number); rest = w.slice(8); } else { v = []; let k = 1; while (v.length < 7) { v.push(Number(w[k]) * len(w[k + 1])); k += 2; } rest = w.slice(k); } if (v.some(Number.isNaN)) continue;
    const [x, y, z, e, de] = v; if (prev) { const row = { event: Math.max(0, ev), track: cur.t, parent: cur.q, particle: cur.p, x0: prev.x, y0: prev.y, z0: prev.z, x1: x, y1: y, z1: z, ekin0: prev.e, ekin1: e, edep: de, volume: prev.v, process: rest[rest.length - 1], step: Number(w[0]) }; for (const c of C) d[c].push(row[c]); } prev = { x, y, z, e, v: rest[0] };
  }
  const n = d.event.length; if (!n) throw new Error('No Geant4 step tables were found in this text. They appear in the log when the macro has /tracking/verbose 1.');
  for (const c of C) if (typeof d[c][0] === 'number') d[c] = Float64Array.from(d[c]); return { name: 'step log', fileUnits: { length: 'mm', energy: 'MeV', time: 'ns' }, columns: C, data: d, n, note: 'Geant4 logs print about 3 digits, so positions are rounded.' };
}

// ---------- HepMC ----------
export function parseHepMC(text) { // ASCII versions 2 (IO_GenEvent) and 3 (Asciiv3)
  const parts = [], v3 = /Asciiv3/.test(text.slice(0, 2000)); let bad = 0, ev = -1, V = {}, eu = 1000, lu = 1, base = [0, 0, 0, 0], hv = null, inc = 0; const evs = [];
  const flush = () => { if (ev < 0) return; evs.push({ V, P: parts.splice(0) }); };
  for (const l of text.split('\n')) { const w = l.trim().split(/\s+/);
    if (w[0] === 'E') { flush(); ev++; V = {}; hv = null; inc = 0; base = [0, 0, 0, 0]; const a = w.indexOf('@'); if (v3 && a > 0) base = w.slice(a + 1, a + 5).map(Number); }
    else if (w[0] === 'U') { eu = UNITS[w[1][0].toUpperCase() === 'M' ? 'MeV' : 'GeV']; lu = /cm/i.test(w[2]) ? 10 : 1; }
    else if (w[0] === 'V') { if (v3) { const a = w.indexOf('@'), p = a > 0 ? w.slice(a + 1, a + 5).map(Number) : null; V[w[1]] = { p }; const q = l.match(/\[([^\]]*)\]/); V[w[1]].in = q ? q[1].split(',').filter(Boolean).map(Number) : []; } else { hv = w[1]; inc = Number(w[7]); V[hv] = { p: w.slice(3, 7).map(Number), in: [] }; } }
    else if (w[0] === 'P') { if (w.length < (v3 ? 10 : 12)) { bad++; continue; } if (v3) { const [, id, pv, pid, px, py, pz, e, m] = w; parts.push({ id: +id, pv: +pv, pid: +pid, p: [+px, +py, +pz], e: +e, m: +m }); } else { const [, id, pid, px, py, pz, e, m, , , , end] = w, q = { id: +id, pid: +pid, p: [+px, +py, +pz], e: +e, m: +m, end: end !== '0' ? end : null }; if (inc > 0) { inc--; q.end = hv; q.pv = 0; } else q.pv = hv; parts.push(q); } }
  } flush();
  const C = ['event', 'track', 'parent', 'particle', 'x0', 'y0', 'z0', 'x1', 'y1', 'z1', 't1', 'ekin0', 'ekin1', 'process', 'dironly'], d = Object.fromEntries(C.map(c => [c, []])); let ext = 0, open = 0, lost = 0; for (const e of evs) for (const v of Object.values(e.V)) if (v.p) ext = Math.max(ext, Math.hypot(...v.p.slice(0, 3)) * lu); const ray = Math.max(ext * 0.08, 10);
  evs.forEach((E, n) => { const by = new Map(E.P.map(p => [p.id, p])), at = p => { if (v3) { if (p.pv < 0) return E.V[p.pv]?.p || null; return p.pv > 0 ? by.get(p.pv)?.endp ?? null : p.endp || base; } return p.pv ? E.V[p.pv]?.p || null : p.end && E.V[p.end]?.p || base; };
    if (v3) { for (const k in E.V) for (const i of E.V[k].in) if (by.has(i)) { by.get(i).end = k; if (E.V[k].p) by.get(i).endp = E.V[k].p; } }
    for (const p of E.P) { const s = at(p) || [NaN, NaN, NaN, NaN], par = v3 ? (p.pv > 0 ? p.pv : E.V[p.pv]?.in[0] || 0) : E.P.find(q => q.end === p.pv && q !== p)?.id || 0, m = Math.hypot(...p.p) || 1, ep = p.end && E.V[p.end]?.p; if (Number.isNaN(s[0])) lost++; else if (!ep) open++; const a = s.map(x => x * lu), b = ep ? ep.map(x => x * lu) : [0, 1, 2].map(k => a[k] + ray * p.p[k] / m).concat(a[3]); const ek = Math.max(0, (p.e - Math.max(0, p.m || 0)) * eu); const row = { event: n, track: p.id, parent: par, particle: pdgName(p.pid), x0: a[0], y0: a[1], z0: a[2], x1: b[0], y1: b[1], z1: b[2], t1: ep ? b[3] / 299.792458 : NaN, ekin0: ek, ekin1: ek, process: ep ? 'vertex' : '', dironly: ep ? 0 : 1 }; for (const c of C) d[c].push(row[c]); } });
  const n = d.event.length; if (!n) throw new Error('No particles were found in this HepMC file.'); for (const c of C) if (typeof d[c][0] === 'number') d[c] = Float64Array.from(d[c]);
  const check = []; if (lost) check.push({ n: lost, text: `${lost} particles come from a vertex with no position (NA), so they are not drawn.` }); if (open) check.push({ n: open, text: `${open} particles have no end point (NA). Only a short arrow shows their direction. Its length has no meaning.` }); if (bad) check.push({ n: bad, text: `${bad} particle lines are incomplete and are left out.` }); if (/START_EVENT_LISTING/.test(text) && !/END_EVENT_LISTING/.test(text)) check.push({ n: 1, text: 'The end marker is missing, so the file was probably cut off.' });
  return { name: 'HepMC particles', fileUnits: { length: 'mm', energy: 'MeV', time: 'ns' }, columns: C, data: d, n, check, note: 'HepMC stores particles and vertices, not steps or energy deposits.' };
}

// ---------- ROOT ----------
export async function readROOT(buf, { maxRows = 3e6, progress = () => {} } = {}) {
  const { openFile, TSelector, treeProcess } = await import('./root.js'), hurt = () => new Error(`This ROOT file is incomplete or damaged, so it was not read. It may have been cut off while copying, or the program that wrote it may have stopped before closing it.`); let f; try { f = await openFile(buf); if (!f?.fKeys) throw new Error('no keys'); } catch (e) { throw hurt(); } const tables = [], notes = [];
  const walk = async (dir, pre, keys) => { const seen = new Set(); for (const k of keys) { const id = pre + k.fName; if (seen.has(id)) continue; seen.add(id); if (/^T(Ntuple|NtupleD|Tree|Chain)$/.test(k.fClassName)) tables.push({ id, name: k.fName, tree: () => f.readObject(id) }); else if (/^TDirectory/.test(k.fClassName)) { const d = await f.readObject(id); await walk(d, id + '/', d.fKeys || []); } } };
  await walk(f, '', f.fKeys); if (!tables.length) throw new Error('This ROOT file has no TTree or ntuple in it.');
  const leaf = b => b.fBranches?.arr?.length ? b.fBranches.arr.flatMap(leaf) : [b];
  for (const t of tables) { let tree; try { tree = await t.tree(); if (!tree?.fBranches) throw 0; } catch { throw hurt(); } t.tree = tree; t.entries = tree.fEntries; t.columns = tree.fBranches.arr.flatMap(leaf).map(b => b.fName.replace(/\[.*$/, '').replace(/\.$/, '')); }
  tables.forEach(t => { t.load = async () => {
    const names = t.columns, d = names.map(() => []), sel = new TSelector(); names.forEach((c, i) => sel.addBranch(c, 'b' + i)); const lim = Math.min(maxRows, t.entries); let seen = 0;
    sel.Begin = () => {}; sel.Process = function () { for (let i = 0; i < names.length; i++) { const v = this.tgtobj['b' + i]; d[i].push(typeof v === 'bigint' ? Number(v) : ArrayBuffer.isView(v) || Array.isArray(v) ? Array.from(v, Number) : v); } if (++seen % 200000 === 0) progress(seen, lim); }; sel.Terminate = () => {};
    try { await treeProcess(t.tree, sel, { numentries: lim }); } catch { throw hurt(); } if (seen < lim) throw hurt(); const n = d[0]?.length || 0; if (!n) throw new Error(`"${t.name}" has no entries.`);
    const o = expand({ name: t.name, fileUnits: unitsIn(t.tree.fTitle), columns: names, data: Object.fromEntries(names.map((c, i) => [c, typeof d[i][0] === 'number' ? Float64Array.from(d[i]) : d[i]])), n }); if (lim < t.entries) o.note = `Read the first ${lim.toLocaleString()} of ${t.entries.toLocaleString()} rows.`; return o; }; });
  return tables;
}

// ---------- which column is what ----------
export const ROLES = ['event', 'track', 'parent', 'particle', 'x1', 'y1', 'z1', 'x0', 'y0', 'z0', 'ekin1', 'ekin0', 'edep', 'process', 'time', 'volume', 'step'];
const RULES = [['event', /^(ev(en)?t?(id|no|nr|num|number|index)?|ievt|ievent|nevent)$/], ['parent', /^(parent(track)?(id|no)?|mother(id)?|pid?parent|ptrackid|idparent|motherid)$/], ['track', /^(track(id|no|num|number)?|trk(id)?|tid|itrack)$/],
  ['step', /^(step(id|no|nr|num|number|index)?|istep|nstep|currentstep(no|number)?)$/], ['particle', /^(particle(name|id|type|pdg)?|pdg(code|id|encoding)?|partname|pname|part|species|particledef|pdgid)$/], ['process', /^(proc(ess)?(name|id)?|post(step)?proc(ess)?(name)?|creatorprocess|stepprocess|interaction|procname)$/], ['volume', /^(vol(ume)?(name)?|pre(step)?vol(ume)?(name)?|physvol|detector(name)?|pv)$/],
  ['edep', /^(e?dep(osit(ed)?)?(e|energy)?|edep(osit)?|energydep(osit(ed)?)?|de|totaledep|totedep|eloss|energyloss|edeposit(ed)?)$/], ['time', /^(t|t1|time|globaltime|gtime|posttime|tpost|hittime)$/],
  ['ekin0', /^(ekin0|e0|ekinpre|preekin|prekine|prekineticenergy|kinepre|ekpre|vertexe|einit|initialenergy|ekinstart|prestepkineticenergy)$/], ['ekin1', /^(ekin|ekin1|e1|kine|kineticenergy|ke|ek|e|energy|ekinpost|postekin|postkine|postkineticenergy|kinpost|poststepkineticenergy|trackenergy)$/]];
const AXIS = [[/^(?:pre(?:step)?(?:point|pos(?:ition)?)?|start|begin|vertex|vtx|v)([xyz])$/, '0'], [/^([xyz])(?:pre(?:step)?|start|begin|0|i|in|init|initial|vtx|vertex)$/, '0'], [/^(?:post(?:step)?(?:point|pos(?:ition)?)?|end|pos(?:ition)?|hit(?:pos)?|step(?:pos)?|global(?:pos)?)?([xyz])$/, '1'], [/^([xyz])(?:post(?:step)?|end|stop|1|f|out|final|pos|hit|coord|global)$/, '1']];
export function guess(name) {
  let s = String(name).trim(), unit = null; const m = s.match(/[\s_[(]+(nm|um|mm|cm|m|km|eV|keV|MeV|GeV|TeV|ps|ns|us|ms|s)[\])]?$/i); if (m && s.length > m[0].length) { const u = Object.keys(UNITS).find(k => k === m[1]) || Object.keys(UNITS).find(k => k.toLowerCase() === m[1].toLowerCase() && /^(mm|cm|kev|mev|gev|ev|ns|ps|um|nm)$/i.test(k)); if (u) { unit = u; s = s.slice(0, -m[0].length); } }
  let k = s.replace(/^.*[./]/, ''); if (/^f[A-Z]/.test(k)) k = k.slice(1); k = k.toLowerCase().replace(/[^a-z0-9]/g, ''); for (const [r, re] of RULES) if (re.test(k)) return { role: r, unit }; for (const [re, e] of AXIS) { const q = k.match(re); if (q) return { role: q[1] + e, unit }; } return { role: null, unit };
}
export function guessMap(t) {
  const map = {}, units = { length: 'mm', energy: 'MeV', time: 'ns', ...t.fileUnits }, known = { length: !!t.fileUnits?.length, energy: !!t.fileUnits?.energy, time: !!t.fileUnits?.time };
  for (const c of t.columns) { const g = guess(c); if (!g.role) continue; if (map[g.role]) { const str = q => typeof t.data?.[q]?.[0] === 'string'; if (!((g.role === 'particle' || g.role === 'process') && str(c) && !str(map[g.role]))) continue; } map[g.role] = c; if (g.unit) { const k = /^[xyz]/.test(g.role) ? 'length' : /^e/.test(g.role) && g.role !== 'event' ? 'energy' : g.role === 'time' ? 'time' : null; if (k) { units[k] = g.unit; known[k] = true; } } }
  if (!map.x1 && map.x0) for (const a of 'xyz') { map[a + '1'] = map[a + '0']; delete map[a + '0']; } return { map, units, known, score: ['x1', 'y1', 'z1'].filter(k => map[k]).length * 3 + ['event', 'track', 'edep', 'particle', 'ekin1', 'process', 'x0'].filter(k => map[k]).length };
}

// ---------- to segments ----------
// flag bits of a row: 1 = a value is missing, 2 = steps are missing before it, 4 = steps are missing after it, 8 = direction only
const LABEL = { event: 'event number', track: 'track number', parent: 'parent track', particle: 'particle', ekin1: 'energy after the step', ekin0: 'energy before the step', edep: 'deposited energy', process: 'process', time: 'time', volume: 'volume', step: 'step number' };
const EFFECT = { event: 'They are listed under event NA and not joined to other steps.', track: 'They are not joined to other steps.', parent: 'The parent shows as NA.', particle: 'The particle shows as NA, in cyan.', ekin1: 'The energy shows as NA, in cyan.', ekin0: 'The energy shows as NA, in cyan.', edep: 'The deposit shows as NA.', process: 'The process shows as NA.', time: 'They cannot be placed in time, so Play leaves them out. They show under All times.', volume: 'The volume shows as NA.', step: 'They are not joined to other steps.' };
export function toTracks(t, { map, units, known, oneEvent }) {
  if (!['x1', 'y1', 'z1'].every(k => map[k])) throw new Error('Choose which columns hold the x, y and z positions.');
  const n = t.n, L = UNITS[units.length] || 1, En = UNITS[units.energy] || 1, Ti = UNITS[units.time] || 1, check = [...(t.check || [])], flag = new Uint8Array(n), say = (text, rows, k = rows?.length || 0) => check.push({ text, n: k, rows: rows?.slice(0, 2000) }), num = x => x.toLocaleString(), rowsN = k => `${num(k)} ${k === 1 ? 'row' : 'rows'}`;
  const F = (k, s = 1) => { const c = map[k] && t.data[map[k]], a = new Float32Array(n); if (!c) return a.fill(NaN); for (let i = 0; i < n; i++) { const v = numOf(c[i]) * s; a[i] = Number.isFinite(v) ? v : NaN; } return a; };
  const I = k => { const c = map[k] && t.data[map[k]], a = new Int32Array(n).fill(NA_ID); if (c) for (let i = 0; i < n; i++) { const v = numOf(c[i]); if (Number.isFinite(v)) a[i] = v; } return a; };
  const dict = (k, f) => { const c = map[k] && t.data[map[k]], names = [], ix = new Map(), a = new Uint16Array(n); for (let i = 0; i < n; i++) { const b = !c || blank(c[i]), v = b ? '\u0000' : c[i]; let j = ix.get(v); if (j === undefined) { j = names.length; names.push(b ? 'NA' : f(v)); ix.set(v, j); } a[i] = j; } return { names, a, na: ix.get('\u0000') }; };
  const P = dict('particle', v => typeof v === 'number' || /^-?\d+$/.test(v) ? pdgName(v) : String(v)), Q = dict('process', String), Vo = dict('volume', String);
  const o = { n, ev: I('event'), trk: I('track'), par: I('parent'), step: I('step'), part: P.a, parts: P.names, proc: Q.a, procs: Q.names, vol: Vo.a, vols: Vo.names, x1: F('x1', L), y1: F('y1', L), z1: F('z1', L), e1: F('ekin1', En), dep: F('edep', En), t: F('time', Ti), seg: new Uint8Array(n), flag, check };
  const pre = ['x0', 'y0', 'z0'].every(k => map[k]); o.x0 = pre ? F('x0', L) : new Float32Array(n).fill(NaN); o.y0 = pre ? F('y0', L) : new Float32Array(n).fill(NaN); o.z0 = pre ? F('z0', L) : new Float32Array(n).fill(NaN); o.e0 = F('ekin0', En);
  // energies below zero are placeholders such as -1 or -999, not energies
  for (const [k, a] of [['ekin0', o.e0], ['ekin1', o.e1], ['edep', o.dep]]) { const r = []; for (let i = 0; i < n; i++) if (a[i] < -1e-9) { a[i] = NaN; r.push(i); } if (r.length) say(`${rowsN(r.length)} have a negative ${LABEL[k]}, which is not possible. It is treated as NA.`, r); }
  const any = a => { for (let i = 0; i < n; i++) if (a[i] === a[i] && a[i] !== NA_ID) return true; return false; }, anyN = d => map[d === P ? 'particle' : d === Q ? 'process' : 'volume'] && !(d.names.length === 1 && d.na === 0);
  o.has = { track: any(o.trk), energy: any(o.e1) || any(o.e0), dep: any(o.dep), time: any(o.t), process: !!anyN(Q), volume: !!anyN(Vo), particle: !!anyN(P), parent: any(o.par), event: any(o.ev), step: any(o.step) }; o.oneEvent = !!oneEvent && !o.has.event;
  // blank cells in columns that otherwise have values
  const src = { event: o.ev, track: o.trk, parent: o.par, step: o.step, ekin0: o.e0, ekin1: o.e1, edep: o.dep, time: o.t }, absent = [];
  for (const k of Object.keys(LABEL)) { const D = { particle: P, process: Q, volume: Vo }[k], isNA = D ? i => D.a[i] === D.na : i => src[k][i] !== src[k][i] || src[k][i] === NA_ID; if (!map[k]) { if (k !== 'step') absent.push(k); continue; } const r = []; for (let i = 0; i < n; i++) if (isNA(i) && !(t.data.dironly?.[i] && (k === 'time' || k === 'process'))) r.push(i); if (!r.length) continue; if (r.length === n) { absent.push(k); continue; } if (/^e/.test(k) && k !== 'event' && check.some(c => c.text.includes(`negative ${LABEL[k]}`) && c.n === r.length)) { for (const i of r) flag[i] |= 1; continue; } if (r.length < n / 2) for (const i of r) flag[i] |= 1; say(`${rowsN(r.length)} of ${num(n)} have no ${LABEL[k]} (NA). ${EFFECT[k]}`, r); }
  const noEnd = [], noStart = [], fin = (a, b, c, i) => a[i] + b[i] + c[i] === a[i] + b[i] + c[i]; for (let i = 0; i < n; i++) { if (!fin(o.x1, o.y1, o.z1, i)) { noEnd.push(i); flag[i] |= 1; } else if (pre && !fin(o.x0, o.y0, o.z0, i)) { noStart.push(i); flag[i] |= 1; } } if (noEnd.length === n) throw new Error('The chosen position columns do not hold numbers.');
  if (noEnd.length && !t.data.dironly) say(`${rowsN(noEnd.length)} have no complete position (NA), so no line is drawn for them.`, noEnd); if (noStart.length) say(`${rowsN(noStart.length)} have no start position (NA). Only the end point is shown, without a line.`, noStart);

  // Follow each track. Two rows are joined only if the file supports it.
  const joinable = o.has.track && (o.has.event || oneEvent); let tracks = 0; o.prev = new Int32Array(n).fill(-1);
  if (joinable) {
    let ord = null; if (o.has.step) { ord = new Uint32Array(n); for (let i = 0; i < n; i++) ord[i] = i; let sorted = true; const lastS = new Map(); for (let i = 0; i < n && sorted; i++) { const k = o.ev[i] * 2097152 + o.trk[i], q = lastS.get(k); if (q !== undefined && o.step[i] < q) sorted = false; lastS.set(k, o.step[i]); } if (!sorted) ord.sort((a, b) => o.ev[a] - o.ev[b] || o.trk[a] - o.trk[b] || o.step[a] - o.step[b] || a - b); }
    const last = new Map(), gaps = [], late = []; const close = (a, b) => Math.abs(a - b) <= 2e-4 * (1 + Math.max(Math.abs(a), Math.abs(b)));
    for (let q = 0; q < n; q++) {
      const i = ord ? ord[q] : q; if (o.trk[i] === NA_ID || (o.has.event && o.ev[i] === NA_ID)) continue; const k = o.ev[i] * 2097152 + o.trk[i], p = last.get(k); last.set(k, i);
      if (p === undefined) { tracks++; if (o.step[i] > 1) { late.push(i); flag[i] |= 2; } continue; }
      let gap = false; if (o.step[i] !== NA_ID && o.step[p] !== NA_ID) gap = o.step[i] !== o.step[p] + 1; else if (o.has.step) gap = true;
      if (pre && fin(o.x0, o.y0, o.z0, i)) gap ||= !fin(o.x1, o.y1, o.z1, p) || !(close(o.x0[i], o.x1[p]) && close(o.y0[i], o.y1[p]) && close(o.z0[i], o.z1[p]));
      if (map.ekin0 && o.e0[i] === o.e0[i] && o.e1[p] === o.e1[p]) gap ||= Math.abs(o.e0[i] - o.e1[p]) > 2e-3 * Math.max(o.e0[i], o.e1[p]) + 1e-6;
      if (gap) { gaps.push(i); flag[i] |= 2; flag[p] |= 4; continue; }
      o.prev[i] = p; if (!pre && fin(o.x1, o.y1, o.z1, p)) { o.x0[i] = o.x1[p]; o.y0[i] = o.y1[p]; o.z0[i] = o.z1[p]; } if (!map.ekin0) o.e0[i] = o.e1[p]; // the end of one step is the start of the next
    }
    if (gaps.length) say(`Steps are missing in ${num(gaps.length)} ${gaps.length === 1 ? 'place' : 'places'} along the tracks. The gap is left open and both ends are marked.`, gaps);
    if (late.length) say(`${num(late.length)} ${late.length === 1 ? 'track does' : 'tracks do'} not begin at step 1, so the beginning is missing.`, late);
    if (!pre && !o.has.step && !map.ekin0) say('There is no step number and no start position, so TrackScope cannot tell whether steps are missing. Each line joins two rows that follow each other in the file.');
    if (o.has.parent) { const r = []; for (let i = 0; i < n; i++) if (o.par[i] > 0 && o.prev[i] < 0 && !(flag[i] & 2) && !last.has(o.ev[i] * 2097152 + o.par[i])) r.push(i); if (r.length) say(`${num(r.length)} ${r.length === 1 ? 'track comes' : 'tracks come'} from a parent track that is not in the file.`, r); }
  } else if (o.has.track) say(`There is no event number, so steps from different events cannot be told apart. ${pre ? 'Each step is drawn on its own and is not linked to the next.' : 'The steps are shown as points and are not joined.'}`), check[check.length - 1].fix = 'oneEvent';
  else say(`There is no track number, so steps cannot be linked to each other. ${pre ? 'Each step is drawn on its own.' : 'They are shown as points, without lines.'}`);
  if (absent.length) say(`Not in this file, shown as NA: ${absent.map(k => LABEL[k]).join(', ')}.`);
  const guessU = Object.entries({ length: true, energy: o.has.energy || o.has.dep, time: o.has.time }).filter(([k, v]) => v && known && !known[k]).map(([k]) => `${k} in ${units[k]}`); if (guessU.length) say(`The file does not say which units it uses. It is read with Geant4's own units: ${guessU.join(', ')}. You can change this under Columns and units.`), check[check.length - 1].info = true;
  for (let i = 0; i < n; i++) { o.seg[i] = fin(o.x0, o.y0, o.z0, i) && fin(o.x1, o.y1, o.z1, i) ? 1 : 0; if (t.data.dironly?.[i]) flag[i] |= 8; }
  if (joinable && !pre) { const c = tracks; if (c) check.push({ n: 0, info: true, text: 'The file has one point per step, so the first step of each track is shown as a point without the line leading to it.' }); }
  o.joinable = joinable; o.tracks = joinable ? tracks : NaN; o.notes = [t.note].filter(Boolean); o.pre = pre;
  return o;
}

// ---------- macro (particle gun and GPS) ----------
export function parseMacro(text) {
  const src = [], al = {}; let g = { particle: 'gamma', pos: [0, 0, 0], dir: [0, 0, 1], energy: null }, n = null, used = false; const vec = (a, u) => a.slice(0, 3).map(v => Number(v) * (u ? UNITS[u] ?? 1 : 1));
  for (let l of text.split('\n')) { l = l.replace(/#.*/, '').trim().replace(/\{(\w+)\}/g, (q, k) => al[k] ?? q); if (l[0] !== '/') continue; const [c, ...a] = l.split(/\s+/);
    if (c === '/control/alias') al[a[0]] = a.slice(1).join(' '); else if (/^\/(gun|gps)\/particle$/.test(c)) { g.particle = a[0]; used = true; } else if (/^\/(gun\/energy|gps\/energy|gps\/ene\/mono)$/.test(c)) { g.energy = Number(a[0]) * (UNITS[a[1]] ?? 1); used = true; } else if (/^\/(gun\/position|gps\/position|gps\/pos\/centre)$/.test(c)) { g.pos = vec(a, a[3] || (c.includes('gps') ? 'cm' : 'cm')); used = true; } else if (/^\/(gun|gps)\/direction$/.test(c)) { g.dir = vec(a); used = true; } else if (c === '/gps/source/add') { if (used) src.push(g); g = { ...g }; } else if (c === '/run/beamOn') n = Number(a[0]); else if (c === '/gps/ang/type' && a[0] === 'iso') g.iso = true; }
  src.push(g); if (!used) throw new Error('This macro has no /gun or /gps commands, so it has no particle source to show.'); return { sources: src, events: n };
}
