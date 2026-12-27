// Tables: which column is what, tables in text files, and tables with a list in each cell.
import { UNITS } from './units.js';

export const own = (o, k) => Object.hasOwn(o, k);
// Missing values. Nothing may replace one: a missing number stays NaN, a missing id is NA_ID and a missing name is 'NA'.
export const NA_ID = -2147483648;
const NA_WORD = /^\s*([-+]?(n\/?a|null|nan(\([^)]*\))?|nil|inf(inity)?|1\.#\w+)|-+|\?+|\*+)?\s*$/i, FORTRAN = /^\s*[-+]?(\d+\.?\d*|\.\d+)[dD][-+]?\d+\s*$/;
export const blank = v => v === undefined || v === null || (typeof v === 'number' ? !Number.isFinite(v) : typeof v === 'string' && (v === 'None' || NA_WORD.test(v)));
export const numOf = v => blank(v) ? NaN : typeof v === 'string' && FORTRAN.test(v) ? Number(v.replace(/d/i, 'E')) : Number(v);
// units named in a title such as "Geant4 steps (mm, ns, MeV)"
export function unitsIn(title) { const o = {}; for (const u of String(title || '').match(/\(([^)]*)\)/)?.[1].split(/[,;\s]+/) || []) { if (/^(nm|um|mm|cm|m)$/.test(u)) o.length = u; if (/^(eV|keV|MeV|GeV)$/.test(u)) o.energy = u; if (/^(ps|ns|us|s)$/.test(u)) o.time = u; } return o; }

// ---------- which column is what ----------
export const ROLES = ['run', 'event', 'track', 'parent', 'particle', 'x1', 'y1', 'z1', 'x0', 'y0', 'z0', 'ekin1', 'ekin0', 'edep', 'process', 'time', 'volume', 'step'];
const RULES = [['run', /^(run(id|no|nr|nb|num|number)?|irun|nrun)$/], ['event', /^(ev(en)?t?(id|no|nr|nb|num|number|index)?|ievt|ievent|nevent)$/], ['parent', /^(parent(track)?(id|no|nb)?|mother(track)?(id)?|pid?parent|ptrackid|idparent|motherid)$/], ['track', /^(track(id|no|nb|num|number)?|trk(id|nb|no)?|tid|itrack|idtrack)$/],
  ['step', /^(step(id|no|nr|nb|num|number|index)?|istep|nstep|currentstep(no|number)?)$/], ['particle', /^(particle(name|id|type|pdg)?|pdg(code|id|encoding)?|partname|pname|part|species|particledef|pdgid)$/], ['process', /^((post)?(step)?proc(ess)?(name|id)?|(post)?processdefinedstep|stepprocess|interaction|procname)$/],
  ['volume', /^((pre)?(step)?vol(ume)?(name|id)?|(track)?volumename|phys(ical)?vol(ume)?(name)?|logicalvol(ume)?(name)?|[pl]vname|detector(name)?|pv)$/],
  ['edep', /^((step|hit|total|tot)?(e|energy)?dep(osit(ed|ion)?)?(e|energy)?|(total|step)?(energy|e)dep(osit(ed|ion)?)?|de|totaledep|totedep|eloss|energyloss|(total)?energydeposit(ed|ion)?|edeposit(ed)?)$/], ['time', /^(t|t1|time|globaltime|gtime|post(step)?(global)?time|tpost|hittime|trackglobaltime|steptime)$/],
  ['ekin0', /^(ekin0|e0|ekinpre|epre|energypre|pre(step)?(ekin|kine|ke|kineticenergy|energy|e)|kinepre|ekpre|vertexe|einit|initialenergy|ekinstart)$/], ['ekin1', /^(ekin|ekin1|e1|kine|kinenergy|(track)?kineticenergy|ke|ek|e|energy|ekinpost|epost|energypost|post(step)?(ekin|kine|ke|kineticenergy|energy|e)|kinpost|trackenergy)$/]];
const AXIS = [[/^(?:pre(?:step)?(?:point|pos(?:ition)?)?|start(?:pos(?:ition)?)?|begin|vertex(?:pos(?:ition)?)?|vtx|v)([xyz])$/, '0'], [/^([xyz])(?:pre(?:step)?|start|begin|0|i|in|init|initial|vtx|vertex)$/, '0'], [/^(?:post(?:step)?(?:point|pos(?:ition)?)?|end(?:pos(?:ition)?)?|pos(?:ition)?|hit(?:pos(?:ition)?)?|step(?:pos)?|global(?:pos(?:ition)?)?|point|xyz|coord(?:s|inates?)?)?([xyz])$/, '1'], [/^([xyz])(?:post(?:step)?|end|stop|1|f|out|final|pos(?:ition)?|hit|coord|global)$/, '1']];
// "momentum.x" and "size.x" are not positions
const NOT_PLACE = /(mom(entum)?|dir(ection)?|vel(ocity)?|pol(ari[sz]ation)?|field|force|size|half|sigma|err(or)?|local|source|normal|p[34]|^p|spin)$/;
const plain = s => (/^f[A-Z]/.test(s) ? s.slice(1) : s).toLowerCase().replace(/[^a-z0-9]/g, '');
function roleOf(k) { for (const [r, re] of RULES) if (re.test(k)) return r; for (const [re, e] of AXIS) { const q = k.match(re); if (q) return q[1] + e; } return null; }
export function guess(name) {
  let s = String(name).trim().replace(/\u00b5|\u03bc/g, 'u'), unit = null; const m = s.match(/[\s_[(/]+(nm|um|mm|cm|m|km|eV|keV|MeV|GeV|TeV|ps|ns|us|ms|s)[\])]?$/i); if (m && s.length > m[0].length) { const u = Object.keys(UNITS).find(k => k === m[1]) || Object.keys(UNITS).find(k => k.toLowerCase() === m[1].toLowerCase() && /^(mm|cm|kev|mev|gev|ev|ns|ps|um|nm)$/i.test(k)); if (u) { unit = u; s = s.slice(0, -m[0].length); } }
  // "preStep.x" is read as a whole first, then only its last part, unless the first part says that it is something else
  const path = s.split(/[./]+/).filter(Boolean), end = path.pop() || '', last = plain(end), before = plain(path.pop() || ''), role = before && roleOf(before + last) || (before && /^[xyz]$/.test(last) && NOT_PLACE.test(before) ? null : roleOf(last)); if (role) return { role, unit, loose: last === 'nstep' };
  // "step_trackID", "hits_edep": a word for the whole list in front of the name. Only used when no other column fits better.
  const g = end.match(/^f?(?:steps?|hits?|trk|tracks?|mc|g4|geant4|sim|truth|sd)_(.+)$/i); return { role: g && roleOf(plain(g[1])), unit, loose: true };
}

// ---------- CSV and other tables in text ----------
// The column as numbers, or null if any value in it is text. Every row is looked at: judging by the first rows would turn later text into NA.
function allNumbers(d) {
  const a = new Float64Array(d.length);
  for (let r = 0; r < d.length; r++) { const x = Number(d[r]); if (x && x === x) a[r] = x; else if (blank(d[r])) a[r] = NaN; else if (x === 0) a[r] = 0; else if (FORTRAN.test(d[r])) a[r] = numOf(d[r]); else return null; }
  return a;
}
// Values with a unit behind each number, such as "12.5 cm", as G4BestUnit prints them
const QUANTITY = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)\s*([a-zA-Z]+)\s*$/, BASE = { mm: /^(nm|um|mm|cm|m|km|fm|pm|Ang)$/, MeV: /^[kMGTP]?eV$|^meV$/, ns: /^(ps|ns|us|ms|s)$/ };
function allQuantities(d) {
  let base = null; const a = new Float64Array(d.length); for (let r = 0; r < d.length; r++) { if (blank(d[r])) { a[r] = NaN; continue; } const m = String(d[r]).replace(/[\u00b5\u03bc]/, 'u').match(QUANTITY); if (!m) return null; const b = Object.keys(BASE).find(k => BASE[k].test(m[2])); if (!b || (base && b !== base)) return null; base = b; a[r] = Number(m[1]) * UNITS[m[2]]; } return base && { a, base };
}
// Cells such as "1.5;2.5;3" hold one value per step
const toList = (v, sep) => v?.trim() ? v.trim().replace(new RegExp(`\\${sep}$`), '').split(sep).map(numOf) : [];
const allLists = (d, sep) => d.some(v => v?.includes(sep)) && d.every(v => !v || v.split(sep).every(x => blank(x) || !Number.isNaN(Number(x))));
const isNumber = s => s.trim() !== '' && !Number.isNaN(Number(s)), UNIT_CELL = /^[[(]?\s*(nm|um|µm|mm|cm|m|km|eV|keV|MeV|GeV|TeV|ps|ns|us|µs|ms|s|deg|rad|-|1|none)?\s*[\])]?$/;
const splitter = sep => l => { if (sep === ' ') return l.trim().split(/\s+/); if (!l.includes('"')) return l.split(sep); const o = []; let c = '', q = false; for (let k = 0; k < l.length; k++) { const h = l[k]; if (h === '"') { if (q && l[k + 1] === '"') { c += '"'; k++; } else q = !q; } else if (h === sep && !q) { o.push(c); c = ''; } else c += h; } o.push(c); return o; };
const mostOften = a => { const n = new Map(); for (const v of a) n.set(v, (n.get(v) || 0) + 1); return [...n].sort((p, q) => q[1] - p[1] || q[0] - p[0])[0] || [0, 0]; };

export function parseCSV(text, file = 'table') {
  if (text[0] === '\uFEFF') text = text.slice(1); if (text.includes('\r')) text = text.replace(/\r\n?/g, '\n');
  const cols = [], notes = [], check = []; let sep = null, vsep = ';', i = 0, title = file, names = [];
  if (/^#class tools::histo|^#class tools::wcsv::histo/.test(text)) throw new Error('This CSV holds a histogram, not particle steps.');
  const COMMENT = /^\s*(#|%|\/\/|!)/, lineAt = p => { const e = text.indexOf('\n', p); return e < 0 ? text.length : e; };
  while (i < text.length) { // comments and empty lines at the top; the last comment can hold the column names
    const e = lineAt(i), l = text.slice(i, e).trim(); let m; if (l && !COMMENT.test(l) && !/^"?sep=.{1,2}"?$/i.test(l)) break; i = e + 1;
    if ((m = l.match(/^"?sep=(.)/i))) sep = m[1]; else if ((m = l.match(/^#separator (\d+)/))) sep = String.fromCharCode(m[1]); else if ((m = l.match(/^#vector_separator (\d+)/))) vsep = String.fromCharCode(m[1]); else if ((m = l.match(/^#title (.*)/))) title = m[1]; else if ((m = l.match(/^#column (\S+) (.*)/))) cols.push({ name: m[2], str: /string/.test(m[1]) }); else if (l && !/^#(class|vector|end)/.test(l)) names.push(l.replace(COMMENT, '').trim());
  }
  // The separator is the one that cuts most of the first lines into the same number of pieces
  const peek = []; for (let p = i; p < text.length && peek.length < 60;) { const e = lineAt(p), l = text.slice(p, e); p = e + 1; if (l.trim() && !COMMENT.test(l)) peek.push(l); } if (!peek.length) throw new Error('This table has no rows.');
  if (!sep) { let best = [0, 0]; for (const s of [',', '\t', ';', '|', ' ']) { const [k, times] = mostOften(peek.map(l => splitter(s)(l).length)), score = k < 2 ? 0 : times / peek.length * (s === ' ' ? 0.9 : 1) + Math.min(k, 50) * 1e-3; if (score > best[1]) best = [s, score]; } sep = best[0] || ','; }
  const split = splitter(sep), width = cols.length || mostOften(peek.map(l => split(l).length))[0];
  if (!cols.length) { // free text above the table
    let skipped = 0; while (i < text.length && skipped < 40) { const e = lineAt(i), l = text.slice(i, e); if (l.trim() && !COMMENT.test(l) && Math.abs(split(l).length - width) <= (sep === ' ' ? 0 : 1)) break; if (l.trim()) skipped++; i = e + 1; } if (skipped) notes.push(`${skipped} ${skipped === 1 ? 'line' : 'lines'} of text above the table ${skipped === 1 ? 'is' : 'are'} not shown.`);
    const e = lineAt(i), h = split(text.slice(i, e)).map(s => s.trim()), words = h.filter(s => s && !isNumber(s) && !blank(s) && /[a-z]/i.test(s)).length, numbers = h.filter(isNumber).length, second = split(text.slice(e + 1, lineAt(e + 1))).filter(isNumber).length, head = words && numbers < h.length / 3 && !(numbers && second <= numbers);
    const above = names.reverse().map(l => [split(l), l.split(/[\s,;|]+/)].find(q => q.length === h.length && q.filter(isNumber).length === 0)).find(Boolean); names = head ? h : above ? above.map(s => s.trim()) : h.map(() => ''); if (head) i = e + 1;
    const f = lineAt(i), u = split(text.slice(i, f)).map(s => s.trim()); if ((head || above) && u.length === names.length && u.some(s => /[a-zµ]/i.test(s)) && u.every(s => UNIT_CELL.test(s))) { names = names.map((n, k) => { const q = u[k].replace(/[[\]()\s]/g, '').replace('µ', 'u'); return n && own(UNITS, q) && !guess(n).unit ? `${n} [${q}]` : n; }); i = f + 1; } // a line of units under the names
    const used = new Map(); names.forEach((n, k) => { n = n.replace(/^["']|["']$/g, '') || `column ${k + 1}`; const c = (used.get(n) || 0) + 1; used.set(n, c); cols.push({ name: c > 1 ? `${n} (${c})` : n }); });
  }
  const data = cols.map(() => []); let n = 0, broken = 0, brokenEnd = false;
  while (i < text.length) { const e = lineAt(i), l = text.slice(i, e); i = e + 1; if (!l || l[0] === '#' || !l.trim()) continue; const f = split(l); if (f.length !== cols.length && !(f.length === cols.length + 1 && f[cols.length].trim() === '')) { if (COMMENT.test(l)) continue; broken++; brokenEnd = i >= text.length; continue; } for (let k = 0; k < cols.length; k++) data[k].push(f[k]); n++; }
  if (!n) throw new Error('This CSV file has columns but no rows.');
  // 1,5 for one and a half, as many European programs write it
  if (sep !== ',') { const COMMA = /^\s*[-+]?\d*,\d+([eE][-+]?\d+)?\s*$/, first = data.map(d => d.slice(0, 200)); if (first.some(d => d.some(v => COMMA.test(v))) && !first.some(d => d.some(v => /^\s*[-+]?\d*\.\d+/.test(v)))) { data.forEach((d, k) => { if (d.every(v => blank(v) || COMMA.test(v) || isNumber(v))) data[k] = d.map(v => v.replace(',', '.')); }); notes.push('Numbers in this file have a decimal comma.'); } }
  cols.forEach((c, k) => {
    const d = data[k], a = c.str ? null : allNumbers(d), q = !a && !c.str ? allQuantities(d) : null; if (q) { data[k] = q.a; if (!guess(c.name).unit) c.name = `${c.name} [${q.base}]`; return; }
    data[k] = a || (!c.str && allLists(d, vsep) ? d.map(v => toList(v, vsep)) : d.map(v => (v ?? '').trim()));
  });
  if (broken) check.push({ n: broken, text: brokenEnd && broken === 1 ? 'The last row is incomplete, so the file was probably cut off. That row is left out.' : `${broken.toLocaleString()} ${broken === 1 ? 'row does' : 'rows do'} not have the same number of values as there are columns. ${broken === 1 ? 'It is' : 'They are'} left out, because it is not clear which value is missing.` });
  return expand({ name: title, check, fileUnits: unitsIn(title), columns: cols.map(c => c.name), data: Object.fromEntries(cols.map((c, k) => [c.name, data[k]])), n, note: notes });
}

// ---------- lists in cells ----------
const isList = v => Array.isArray(v) || ArrayBuffer.isView(v), few = a => a.length > 6 ? `${a.slice(0, 5).join(', ')} and ${a.length - 5} more` : a.join(', ');
// One row per event with a list in each column becomes one row per step
export function expand(t) {
  let columns = [...t.columns]; const data = { ...t.data }, check = [...(t.check || [])], has = c => Array.isArray(data[c]) && data[c].some(isList); if (!columns.some(has)) return t;
  for (const c of columns.filter(has)) { // [x, y, z] in one cell is one position, not three steps
    if (!/^[xyz][01]$/.test(guess(`${c}x`).role || '') || !data[c].every(v => !isList(v) || v.length === 3 || v.length === 0)) continue; const u = guess(c).unit, names = ['x', 'y', 'z'].map(a => `${c}.${a}${u ? ` [${u}]` : ''}`); names.forEach((m, k) => { data[m] = Float64Array.from(data[c], v => numOf(v?.[k])); }); columns.splice(columns.indexOf(c), 1, ...names); delete data[c];
  }
  const lists = columns.filter(has), counts = c => /^n/i.test(c) && lists.some(l => { for (let r = 0; r < t.n; r++) if (data[c][r] !== (data[l][r]?.length || 0)) return false; return true; }); if (lists.length && t.n > 1) columns = columns.filter(c => lists.includes(c) || !counts(c)); // "nhits", how long the lists are
  const place = c => /^[xyz][01]$/.test(guess(c).role || ''); let group = [], out = columns.filter(c => !lists.includes(c));
  if (lists.length && !(out.some(place) && !lists.some(place))) { // the lists that belong together have equally many values in every row, and the positions decide which
    const long = (c, r) => isList(data[c][r]) ? data[c][r].length : 0, alike = (a, b) => { for (let r = 0; r < t.n; r++) if (long(a, r) !== long(b, r)) return false; return true; }, groups = []; for (const c of lists) { const g = groups.find(q => alike(q[0], c)); g ? g.push(c) : groups.push([c]); }
    const filled = g => data[g[0]].some(v => isList(v) && v.length); group = groups.filter(filled).sort((a, b) => b.filter(place).length - a.filter(place).length || b.length - a.length)[0] || [];
  }
  const left = lists.filter(c => !group.includes(c)); if (left.length) check.push({ n: left.length, info: true, text: `${few(left)} ${left.length === 1 ? 'holds a list that does' : 'hold lists that do'} not have one value per position, so ${left.length === 1 ? 'it is' : 'they are'} not used.` });
  if (!group.length && !out.length) throw new Error('The lists in this table are all empty.'); if (!group.length) return { ...t, columns: out, data: Object.fromEntries(out.map(c => [c, data[c]])), check };
  const len = Array.from({ length: t.n }, (_, r) => data[group[0]][r]?.length || 0), n = len.reduce((a, b) => a + b, 0), wide = {}; columns = columns.filter(c => !left.includes(c));
  for (const c of columns) { const s = data[c], v = group.includes(c), a = new Array(n); let k = 0, numbers = true; for (let r = 0; r < t.n; r++) for (let j = 0; j < len[r]; j++) { let x = v ? s[r][j] : s[r]; if (typeof x === 'bigint') x = Number(x); if (typeof x !== 'number') numbers = false; a[k++] = x; } wide[c] = numbers ? Float64Array.from(a) : a; }
  if (!columns.some(c => guess(c).role === 'event')) { const a = new Float64Array(n); let k = 0; for (let r = 0; r < t.n; r++) for (let j = 0; j < len[r]; j++) a[k++] = r; wide.event = a; columns.unshift('event'); }
  return { ...t, columns, data: wide, n, check };
}
