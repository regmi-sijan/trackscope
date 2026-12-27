// GDML reader. Follows G4GDMLRead: full lengths in the file, half-lengths in the solid, placement rotations are passive.
import * as THREE from 'three';
import { UNITS, CONSTS, G_CM3 } from './units.js';
import { rotXYZ } from './solids.js';

const FN = { sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: Math.atan2, sqrt: Math.sqrt, exp: Math.exp, log: Math.log, log10: Math.log10, abs: Math.abs, fabs: Math.abs, pow: Math.pow, min: Math.min, max: Math.max, floor: Math.floor, ceil: Math.ceil, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, mod: (a, b) => a % b };
export function evaluate(src, vars) {
  const s = String(src).trim(), n = Number(s); if (s !== '' && !Number.isNaN(n)) return n;
  const t = s.match(/\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?|[A-Za-z_][\w.:]*|\*\*|[<>=!]=|&&|\|\||\S/g) || []; let i = 0;
  const eat = x => t[i] === x && (i++, true), need = x => { if (!eat(x)) throw new Error(`can't read "${s}"`); };
  const add = () => { let a = mul(); for (;;) { if (eat('+')) a += mul(); else if (eat('-')) a -= mul(); else return a; } };
  const cmp = () => { let a = add(); for (;;) { const o = t[i]; if (!['<', '>', '<=', '>=', '==', '!='].includes(o)) return a; i++; const b = add(); a = +(o === '<' ? a < b : o === '>' ? a > b : o === '<=' ? a <= b : o === '>=' ? a >= b : o === '==' ? a === b : a !== b); } };
  const mul = () => { let a = un(); for (;;) { if (eat('*')) a *= un(); else if (eat('/')) a /= un(); else return a; } };
  const un = () => eat('-') ? -un() : eat('+') ? un() : pow();
  const pow = () => { const a = prim(); return eat('^') || eat('**') ? a ** un() : a; };
  const prim = () => {
    if (eat('(')) { const v = cmp(); need(')'); return v; }
    const k = t[i++]; if (k === undefined) throw new Error(`can't read "${s}"`);
    if (/^[\d.]/.test(k)) return Number(k);
    if (eat('(')) { const a = []; if (!eat(')')) { do a.push(cmp()); while (eat(',')); need(')'); } if (!Object.hasOwn(FN, k)) throw new Error(`unknown function ${k}`); return FN[k](...a); }
    if (eat('[')) { const a = []; do a.push(cmp()); while (eat(',')); need(']'); const m = vars['matrix:' + k]; if (!m) throw new Error(`unknown matrix ${k}`); return a.length === 1 ? m.v[a[0] - 1] : m.v[(a[0] - 1) * m.cols + a[1] - 1]; }
    if (k in vars) return vars[k]; if (Object.hasOwn(CONSTS, k)) return CONSTS[k]; if (Object.hasOwn(UNITS, k)) return UNITS[k];
    throw new Error(`"${k}" is not defined`);
  };
  const v = cmp(); if (i < t.length) throw new Error(`can't read "${s}"`); return v;
}
const strip = n => String(n).replace(/0x[0-9a-fA-F]{6,}(?=$|_)/, '');

export function parseGDML(text, { parser, files = {} } = {}) {
  const warnings = [], na = [], dict = () => Object.create(null), ents = dict();
  // <!ENTITY name SYSTEM "file"> pulls in another file, which a browser will not do by itself
  for (const m of text.matchAll(/<!ENTITY\s+(\w+)\s+(?:SYSTEM\s+)?"([^"]*)"\s*>/g)) { const f = files[m[2]] ?? files[m[2].split('/').pop()]; if (/SYSTEM/.test(m[0])) { if (f === undefined) warnings.push(`This file includes "${m[2]}", which was not opened. Open it together with this file.`); ents[m[1]] = (f || '').replace(/<\?xml[^>]*\?>/, ''); } else ents[m[1]] = m[2]; }
  text = text.replace(/<!DOCTYPE[^>[]*(\[[\s\S]*?\])?\s*>/, '').replace(/&(\w+);/g, (q, k) => k in ents ? ents[k] : q);
  const doc = (parser || new DOMParser()).parseFromString(text, 'application/xml');
  const bad = doc.getElementsByTagName('parsererror')[0]; if (bad) { const l = bad.textContent.match(/line (\d+)/)?.[1]; throw new Error(`This GDML file is ${/<\/gdml/.test(text) ? 'damaged' : 'cut off'}${l ? ` at line ${l}` : ''}, so its geometry was not drawn.`); }
  const kids = (e, tag) => { const r = []; for (let c = e?.firstChild; c; c = c.nextSibling) if (c.nodeType === 1 && (!tag || c.nodeName === tag)) r.push(c); return r; };
  const root = doc.documentElement; if (!/^gdml/.test(root.nodeName)) throw new Error('This file has no <gdml> element.');
  const vars = dict(), pos = dict(), rot = dict(), scl = dict(), solids = dict(), mats = dict(), vols = dict();
  const E = s => evaluate(s, vars), u = (e, k, d) => { const s = e.getAttribute(k); if (!s) return d; return Object.hasOwn(UNITS, s) ? UNITS[s] : E(s); };
  const num = (e, k, d = 0) => { const s = e.getAttribute(k); return s === null || s === '' ? d : E(s); };
  const vec = (e, d = 1, dv = 0) => { const q = u(e, 'unit', d); return ['x', 'y', 'z'].map(k => num(e, k, dv) * q); };
  const loops = (e, fn) => { // <loop for="i" to="n" step="1"> repeats its children
    const v = e.getAttribute('for'), to = num(e, 'to'), st = num(e, 'step', 1); let c = 0; if (e.getAttribute('from')) vars[v] = num(e, 'from');
    while (vars[v] <= to && c++ < 100000) { fn(e); vars[v] += st; }
  };
  const name = e => { let s = e.getAttribute('name') || ''; return s.replace(/\[([^\]]+)\]/g, (_, x) => `_${E(x)}`); }, ref = e => name({ getAttribute: () => e.getAttribute('ref') });
  const define = e => { for (const c of kids(e)) { const n = c.getAttribute('name'); try {
    switch (c.nodeName) {
      case 'constant': case 'variable': vars[n] = num(c, 'value'); break;
      case 'quantity': vars[n] = num(c, 'value') * u(c, 'unit', 1); break;
      case 'expression': vars[n] = E(c.textContent); break;
      case 'position': pos[name(c)] = vec(c); break; case 'rotation': rot[name(c)] = vec(c); break; case 'scale': scl[name(c)] = vec(c, 1, 1); break;
      case 'matrix': vars['matrix:' + n] = { cols: num(c, 'coldim', 1), v: (c.getAttribute('values') || '').trim().split(/\s+/).map(E) }; break;
      case 'loop': loops(c, define);
    } } catch (x) { warnings.push(`<${c.nodeName} name="${n}">: ${x.message}`); } } };
  kids(root, 'define').forEach(define);
  for (const m of kids(root, 'materials')) for (const c of kids(m)) if (c.nodeName === 'material') {
    const d = kids(c, 'D')[0]; let g; if (d) { const un = (d.getAttribute('unit') || 'g/cm3').replace(/\s/g, ''); try { g = num(d, 'value') * E(un) / G_CM3; } catch { g = num(d, 'value'); } }
    mats[c.getAttribute('name')] = { name: strip(c.getAttribute('name')), density: g };
  } else if (c.nodeName === 'define') define(c);
  const tr = (e, pre = '') => { let p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]; for (const c of kids(e)) { const k = c.nodeName; if (k === pre + 'position') p = vec(c); else if (k === pre + 'positionref') { p = pos[ref(c)]; if (!p) throw new Error(`its position "${ref(c)}" is NA (not in the file)`); } else if (k === pre + 'rotation') r = vec(c); else if (k === pre + 'rotationref') { r = rot[ref(c)]; if (!r) throw new Error(`its rotation "${ref(c)}" is NA (not in the file)`); } else if (k === 'scale') s = vec(c, 1, 1); else if (k === 'scaleref') { s = scl[ref(c)]; if (!s) throw new Error(`its scale "${ref(c)}" is NA (not in the file)`); } } return { p, r, s }; };
  const mat4 = ({ p, r, s }, passive) => { let m = rotXYZ(...r); if (passive) m.invert(); m.setPosition(...p); return m.multiply(new THREE.Matrix4().makeScale(...s)); };
  const zp = (e, l) => { const z = kids(e, 'zplane'); return { z: z.map(c => num(c, 'z') * l), rmin: z.map(c => num(c, 'rmin') * l), rmax: z.map(c => num(c, 'rmax') * l) }; };
  // sizes GDML lets a file leave out, where leaving them out means zero; any other missing size is NA and the solid is not drawn
  const OPT = /^(rmin\d?|rlo|startphi|starttheta|alpha\d?|theta|phi|zcut\d?|inst|dx|dy|dz|r[xyz]|Theta|Phi|Alph)$/;
  const readSolid = e => {
    const must = k => { if (e.getAttribute(k) === null || e.getAttribute(k) === '') { if (!OPT.test(k) || (/^d[xyz]$/.test(k) && e.nodeName !== 'reflectedSolid')) throw new Error(`size "${k}" is NA (not in the file)`); } }, l = u(e, 'lunit', 1), a = u(e, 'aunit', 1), L = k => (must(k), num(e, k) * l), H = k => L(k) / 2, A = k => (must(k), num(e, k) * a), phi = () => ({ sphi: A('startphi'), dphi: Math.min(2 * Math.PI, A('deltaphi')) });
    const get = c => { const s = solids[ref(c)]; if (!s) throw new Error(`solid "${ref(c)}" is missing`); return s; };
    switch (e.nodeName) {
      case 'box': return { type: 'Box', dx: H('x'), dy: H('y'), dz: H('z') };
      case 'tube': return { type: 'Tubs', rmin: L('rmin'), rmax: L('rmax'), dz: H('z'), ...phi() };
      case 'cutTube': return { type: 'CutTubs', rmin: L('rmin'), rmax: L('rmax'), dz: H('z'), ...phi(), low: ['lowX', 'lowY', 'lowZ'].map(k => num(e, k)), high: ['highX', 'highY', 'highZ'].map(k => num(e, k)) };
      case 'cone': return { type: 'Cons', rmin1: L('rmin1'), rmax1: L('rmax1'), rmin2: L('rmin2'), rmax2: L('rmax2'), dz: H('z'), ...phi() };
      case 'orb': return { type: 'Orb', r: L('r') };
      case 'sphere': return { type: 'Sphere', rmin: L('rmin'), rmax: L('rmax'), ...phi(), stheta: A('starttheta'), dtheta: A('deltatheta') };
      case 'torus': return { type: 'Torus', rmin: L('rmin'), rmax: L('rmax'), rtor: L('rtor'), ...phi() };
      case 'trd': return { type: 'Trd', dx1: H('x1'), dx2: H('x2'), dy1: H('y1'), dy2: H('y2'), dz: H('z') };
      case 'trap': return { type: 'Trap', dz: H('z'), theta: A('theta'), phi: A('phi'), dy1: H('y1'), dx1: H('x1'), dx2: H('x2'), alp1: A('alpha1'), dy2: H('y2'), dx3: H('x3'), dx4: H('x4'), alp2: A('alpha2') };
      case 'para': return { type: 'Para', dx: H('x'), dy: H('y'), dz: H('z'), alpha: A('alpha'), theta: A('theta'), phi: A('phi') };
      case 'polycone': return { type: 'Polycone', ...phi(), ...zp(e, l) };
      case 'polyhedra': return { type: 'Polyhedra', ...phi(), nsides: num(e, 'numsides'), ...zp(e, l) };
      case 'genericPolycone': return { type: 'Polycone', ...phi(), rz: kids(e, 'rzpoint').map(c => [num(c, 'r') * l, num(c, 'z') * l]) };
      case 'genericPolyhedra': return { type: 'Polyhedra', ...phi(), nsides: num(e, 'numsides'), rz: kids(e, 'rzpoint').map(c => [num(c, 'r') * l, num(c, 'z') * l]) };
      case 'xtru': return { type: 'Xtru', poly: kids(e, 'twoDimVertex').map(c => [num(c, 'x') * l, num(c, 'y') * l]), sections: kids(e, 'section').sort((p, q) => num(p, 'zOrder') - num(q, 'zOrder')).map(c => ({ z: num(c, 'zPosition') * l, x: num(c, 'xOffset') * l, y: num(c, 'yOffset') * l, scale: num(c, 'scalingFactor', 1) })) };
      case 'ellipsoid': return { type: 'Ellipsoid', ax: L('ax'), by: L('by'), cz: L('cz'), zcut1: L('zcut1'), zcut2: L('zcut2') };
      case 'eltube': return { type: 'EllipticalTube', dx: L('dx'), dy: L('dy'), dz: L('dz') };
      case 'elcone': return { type: 'EllipticalCone', dx: num(e, 'dx'), dy: num(e, 'dy'), zmax: L('zmax'), zcut: L('zcut') };
      case 'paraboloid': return { type: 'Paraboloid', r1: L('rlo'), r2: L('rhi'), dz: L('dz') };
      case 'hype': return { type: 'Hype', rmin: L('rmin'), rmax: L('rmax'), stin: A('inst'), stout: A('outst'), dz: H('z') };
      case 'tet': return { type: 'Tet', v: [1, 2, 3, 4].map(i => pos[e.getAttribute('vertex' + i)]) };
      case 'arb8': return { type: 'Arb8', dz: L('dz'), v: [1, 2, 3, 4, 5, 6, 7, 8].map(i => [L(`v${i}x`), L(`v${i}y`)]) };
      case 'twistedbox': return { type: 'TwistedTrd', dx1: H('x'), dx2: H('x'), dy1: H('y'), dy2: H('y'), dz: H('z'), twist: A('PhiTwist') };
      case 'twistedtrd': return { type: 'TwistedTrd', dx1: H('x1'), dx2: H('x2'), dy1: H('y1'), dy2: H('y2'), dz: H('z'), twist: A('PhiTwist') };
      case 'twistedtrap': return { type: 'TwistedTrap', twist: A('PhiTwist'), dz: H('z'), theta: A('Theta'), phi: A('Phi'), dy1: H('y1'), dx1: H('x1'), dx2: H('x2'), dy2: H('y2'), dx3: H('x3'), dx4: H('x4'), alp1: A('Alph'), alp2: A('Alph') };
      case 'twistedtubs': return { type: 'TwistedTubs', twist: A('twistedangle'), rmin: L('endinnerrad'), rmax: L('endouterrad'), dz: L('zlen') / 2, dphi: A('phi') };
      case 'tessellated': return { type: 'Tessellated', facets: kids(e).filter(c => /angular$/.test(c.nodeName)).map(c => { const v = [1, 2, 3, 4].map(i => pos[c.getAttribute('vertex' + i)]).filter(Boolean); if (c.getAttribute('type') === 'RELATIVE') for (let i = 1; i < v.length; i++) v[i] = v[i].map((x, k) => x + v[0][k]); return v; }) };
      case 'union': case 'subtraction': case 'intersection': {
        let s1 = get(kids(e, 'first')[0]); const f = tr(e, 'first'); if ([...f.p, ...f.r].some(Boolean)) s1 = { type: 'Displaced', a: s1, matrix: mat4({ ...f, s: [1, 1, 1] }) };
        return { type: 'Boolean', op: e.nodeName, a: s1, b: get(kids(e, 'second')[0]), matrix: mat4({ ...tr(e), s: [1, 1, 1] }) };
      }
      case 'multiUnion': return { type: 'MultiUnion', nodes: kids(e, 'multiUnionNode').map(c => ({ solid: get(kids(c, 'solid')[0]), matrix: mat4({ ...tr(c), s: [1, 1, 1] }) })) };
      case 'scaledSolid': return { type: 'Scaled', a: get(kids(e, 'solidref')[0]), matrix: mat4(tr(e)) };
      case 'reflectedSolid': return { type: 'Scaled', a: solids[e.getAttribute('solid')], matrix: mat4({ p: ['dx', 'dy', 'dz'].map(k => L(k)), r: ['rx', 'ry', 'rz'].map(k => A(k)), s: ['sx', 'sy', 'sz'].map(k => num(e, k, 1)) }) };
    }
    return undefined;
  };
  const readSolids = p => { for (const e of kids(p)) { if (e.nodeName === 'loop') { loops(e, readSolids); continue; } if (e.nodeName === 'define') { define(e); continue; } if (/surface|property/i.test(e.nodeName)) continue;
    const n = name(e); try { const s = readSolid(e); if (!s) solids[n] = { type: 'NA', name: strip(n), why: `the shape <${e.nodeName}> is not supported` }; else solids[n] = Object.assign(s, { name: strip(n) }); } catch (x) { solids[n] = { type: 'NA', name: strip(n), why: x.message }; } } };
  kids(root, 'solids').forEach(readSolids);
  const placed = (e, vol) => {
    const c = kids(e), vr = c.find(q => q.nodeName === 'volumeref'), fr = c.find(q => q.nodeName === 'file'); let lv;
    if (fr) { const f = fr.getAttribute('name'), t = files[f] || files[f.split('/').pop()]; if (!t) { warnings.push(`"${f}" is placed here but was not opened. Open it together with this file.`); return; } const sub = parseGDML(t, { parser, files }); warnings.push(...sub.warnings); na.push(...sub.na); lv = sub.volumes[fr.getAttribute('volname')] || sub.root.lv; }
    else lv = vols[vr && ref(vr)]; if (!lv) { na.push({ name: strip((vr && ref(vr)) || name(e) || 'A volume'), why: 'its description is NA (not in the file)', lost: true }); return; }
    const nm = strip(name(e) || lv.name); let m; try { m = mat4(tr(e), true); } catch (x) { na.push({ name: nm, why: x.message, lost: true }); return; } vol.children.push({ name: nm, lv, matrix: m, copyNo: num(e, 'copynumber'), noPos: !c.some(q => /^position(ref)?$/.test(q.nodeName)) });
  };
  const replicate = (vol, lv, axis, n, width, offset) => replicas(lv, axis, n, width, offset).forEach(c => vol.children.push(c));
  const axisOf = d => { const q = d && ['x', 'y', 'z', 'phi', 'rho'].find(k => Number(d.getAttribute(k)) === 1); return 'k' + (q === 'phi' ? 'Phi' : q === 'rho' ? 'Rho' : (q || 'z').toUpperCase() + 'Axis'); };
  const qty = e => e ? num(e, 'value') * u(e, 'unit', 1) : 0;
  const content = (e, vol) => { for (const c of kids(e)) { try {
    if (c.nodeName === 'physvol') placed(c, vol);
    else if (c.nodeName === 'loop') loops(c, q => content(q, vol));
    else if (c.nodeName === 'replicavol') { const r = kids(c, 'replicate_along_axis')[0]; replicate(vol, vols[ref(kids(c, 'volumeref')[0])], axisOf(kids(r, 'direction')[0]), num(c, 'number'), qty(kids(r, 'width')[0]), qty(kids(r, 'offset')[0])); }
    else if (c.nodeName === 'divisionvol') { const q = u(c, 'unit', 1); const d = divide(vol.solid, vols[ref(kids(c, 'volumeref')[0])], c.getAttribute('axis'), num(c, 'number'), num(c, 'width') * q, num(c, 'offset') * q); if (d) vol.children.push(...d); else warnings.push(`The division of "${vol.name}" splits a shape this reader cannot divide, so it is not drawn.`); }
    else if (c.nodeName === 'paramvol') { const base = vols[ref(kids(c, 'volumeref')[0])]; kids(kids(c, 'parameterised_position_size')[0], 'parameters').forEach((p, i) => {
      const dim = kids(p).find(q => /_dimensions$/.test(q.nodeName)); let lv = base;
      if (dim) { const t = dim.nodeName.replace('_dimensions', ''), l = u(dim, 'lunit', 1), a = u(dim, 'aunit', 1), g = (k, s) => num(dim, k) * s; const s = { ...base.solid };
        // lengths along x, y and z are full lengths in the file
        if (t === 'box') Object.assign(s, { dx: g('x', l / 2), dy: g('y', l / 2), dz: g('z', l / 2) }); else if (t === 'tube') Object.assign(s, { rmin: g('InR', l), rmax: g('OutR', l), dz: g('hz', l / 2), sphi: g('StartPhi', a), dphi: g('DeltaPhi', a) }); else if (t === 'orb') s.r = g('r', l); else warnings.push(`Parameterised ${t} sizes in "${vol.name}" are drawn at the base size.`);
        lv = { ...base, solid: s }; }
      vol.children.push({ name: base.name, lv, matrix: mat4(tr(p), true), copyNo: i }); }); }
  } catch (x) { warnings.push(`In volume "${vol.name}": ${x.message}`); } } };
  const readVols = p => { for (const e of kids(p)) {
    if (e.nodeName === 'loop') { loops(e, readVols); continue; } if (e.nodeName !== 'volume' && e.nodeName !== 'assembly') continue;
    const n = name(e), sr = kids(e, 'solidref')[0], mr = kids(e, 'materialref')[0], v = { name: strip(n), solid: sr && solids[ref(sr)], material: mr ? mats[ref(mr)] || { name: strip(ref(mr)) || 'NA', undefined: true } : { name: 'NA' }, children: [], assembly: e.nodeName === 'assembly' };
    for (const a of kids(e, 'auxiliary')) if (/^colou?r$/i.test(a.getAttribute('auxtype'))) { const h = a.getAttribute('auxvalue').replace('#', ''); if (/^[0-9a-f]{6}/i.test(h)) { v.color = '#' + h.slice(0, 6); if (h.length === 8) v.alpha = parseInt(h.slice(6), 16) / 255; } }
    vols[n] = v; content(e, v);
  } };
  kids(root, 'structure').forEach(readVols);
  const w = kids(kids(root, 'setup')[0], 'world')[0]; if (!w || !vols[ref(w)]) warnings.push('The file does not say which volume is the world. The last volume in the file is used.'); const lv = vols[w && ref(w)] || Object.values(vols).pop();
  if (!lv) throw new Error('This GDML file has no volumes.');
  return { root: { name: lv.name, lv, matrix: new THREE.Matrix4(), copyNo: 0 }, volumes: vols, warnings, na };
}
export function replicas(lv, axis, n, width, offset = 0) {
  const out = [];
  for (let i = 0; i < n; i++) { const m = new THREE.Matrix4(), d = -width * (n - 1) / 2 + i * width; let v = lv;
    if (axis === 'kXAxis') m.setPosition(d, 0, 0); else if (axis === 'kYAxis') m.setPosition(0, d, 0); else if (axis === 'kZAxis') m.setPosition(0, 0, d);
    else if (axis === 'kPhi') m.makeRotationZ(offset + (i + 0.5) * width); else if (axis === 'kRho') v = { ...lv, solid: { ...lv.solid, rmin: offset + i * width, rmax: offset + (i + 1) * width } };
    out.push({ name: lv.name, lv: v, matrix: m, copyNo: i }); }
  return out;
}
// G4PVDivision: splits the mother shape itself. Give the number, the width or both (0 = work it out).
export function divide(mother, lv, axis, n, width, offset) {
  const s = mother; if (!s) return null; const phi = axis === 'kPhi', rho = axis === 'kRho', key = { kXAxis: 'dx', kYAxis: 'dy', kZAxis: 'dz' }[axis];
  if (!(s.type === 'Box' && key) && !(s.type === 'Tubs' && (phi || rho || key === 'dz'))) return null;
  const lo = phi ? s.sphi : rho ? s.rmin : -s[key], len = phi ? s.dphi : rho ? s.rmax - s.rmin : 2 * s[key]; if (!width) width = (len - offset) / n; if (!n) n = Math.floor((len - offset) / width + 1e-9);
  return Array.from({ length: Math.min(n, 1e5) }, (_, i) => { const m = new THREE.Matrix4(), a = lo + offset + i * width, q = { ...s, name: lv.solid?.name || s.name }; if (phi) { m.makeRotationZ(a - s.sphi); q.dphi = width; } else if (rho) { q.rmin = a; q.rmax = a + width; } else { m.setPosition(...['dx', 'dy', 'dz'].map(k => k === key ? a + width / 2 : 0)); q[key] = width / 2; } return { name: lv.name, lv: { ...lv, solid: q }, matrix: m, copyNo: i }; });
}
