// Turns Geant4 solid parameters (constructor form: half-lengths, mm, rad) into closed triangle meshes.
import * as THREE from 'three';
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Brush, Evaluator, ADDITION, SUBTRACTION, INTERSECTION } from 'three-bvh-csg';

const TAU = 2 * Math.PI, V = (x, y, z) => new THREE.Vector3(x, y, z);

class Mesh {
  constructor() { this.p = []; }
  tri(a, b, c) { if (same(a, b) || same(b, c) || same(a, c)) return; this.p.push(...a, ...b, ...c); }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }
  poly(pts, flip) { const t = THREE.ShapeUtils.triangulateShape(pts.map(q => new THREE.Vector2(q.u, q.v)), []); for (const [i, j, k] of t) flip ? this.tri(pts[i].p, pts[k].p, pts[j].p) : this.tri(pts[i].p, pts[j].p, pts[k].p); }
  geom() {
    let vol = 0; const p = this.p;
    for (let i = 0; i < p.length; i += 9) vol += p[i] * (p[i + 4] * p[i + 8] - p[i + 5] * p[i + 7]) + p[i + 1] * (p[i + 5] * p[i + 6] - p[i + 3] * p[i + 8]) + p[i + 2] * (p[i + 3] * p[i + 7] - p[i + 4] * p[i + 6]);
    if (vol < 0) for (let i = 0; i < p.length; i += 9) for (let k = 0; k < 3; k++) { const t = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = t; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); return g;
  }
}
const TINY = 1e-13, same = (a, b) => Math.abs(a[0] - b[0]) < TINY && Math.abs(a[1] - b[1]) < TINY && Math.abs(a[2] - b[2]) < TINY;

// Closed (r,z) outline swept in phi: covers tubes, cones, spheres, tori, polycones and polyhedra.
function revolve(rz, sphi, dphi, n) {
  const pts = rz.filter((q, i) => { const o = rz[(i + rz.length - 1) % rz.length]; return Math.hypot(q[0] - o[0], q[1] - o[1]) > TINY; });
  const full = dphi >= TAU - 1e-9, m = new Mesh(), at = (q, i) => { const f = sphi + (full && i === n ? 0 : i * dphi / n); return [q[0] * Math.cos(f), q[0] * Math.sin(f), q[1]]; };
  for (let i = 0; i < n; i++) for (let k = 0; k < pts.length; k++) {
    const a = pts[k], b = pts[(k + 1) % pts.length];
    if (a[0] < TINY && b[0] < TINY) continue;
    m.quad(at(a, i), at(a, i + 1), at(b, i + 1), at(b, i));
  }
  if (!full) { // triangulateShape always returns counter-clockwise triangles, so flip to face outwards
    const ccw = THREE.ShapeUtils.area(pts.map(q => new THREE.Vector2(q[0], q[1]))) > 0;
    m.poly(pts.map(q => ({ u: q[0], v: q[1], p: at(q, 0) })), !ccw);
    m.poly(pts.map(q => ({ u: q[0], v: q[1], p: at(q, n) })), ccw);
  }
  return m;
}
const arc = (r, a0, a1, n, cr = 0, cz = 0) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [Math.max(0, cr + r * Math.sin(a)), cz + r * Math.cos(a)]; });
// 8 corners: 4 at the bottom (counter-clockwise from above) and 4 at the top.
function prism8(c) {
  const m = new Mesh();
  m.quad(c[0], c[3], c[2], c[1]); m.quad(c[4], c[5], c[6], c[7]);
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; m.quad(c[i], c[j], c[4 + j], c[4 + i]); }
  return m;
}
const slabs = (z, rmin, rmax) => [...z.map((v, i) => [rmax[i], v]), ...z.map((v, i) => [rmin[i], v]).reverse()];
// Stack of outlines joined by walls (extrusions, elliptic and twisted shapes).
function loft(rings) {
  const m = new Mesh(), n = rings[0].length;
  for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < n; i++) { const j = (i + 1) % n; m.quad(rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]); }
  const cap = (r, flip) => m.poly(r.map(p => ({ u: p[0], v: p[1], p })), flip);
  const wide = r => Math.abs(THREE.ShapeUtils.area(r.map(p => new THREE.Vector2(p[0], p[1])))) > 1e-9;
  const ccw = THREE.ShapeUtils.area((wide(rings[0]) ? rings[0] : rings[rings.length - 1]).map(p => new THREE.Vector2(p[0], p[1]))) > 0;
  if (wide(rings[0])) cap(rings[0], ccw); if (wide(rings[rings.length - 1])) cap(rings[rings.length - 1], !ccw);
  return m;
}
const ellipse = (a, b, z, n) => Array.from({ length: n }, (_, i) => [a * Math.cos(TAU * i / n), b * Math.sin(TAU * i / n), z]);
function trapCorners(s) {
  const tx = Math.tan(s.theta) * Math.cos(s.phi), ty = Math.tan(s.theta) * Math.sin(s.phi), t1 = Math.tan(s.alp1), t2 = Math.tan(s.alp2), z = s.dz;
  const f = (sg, y, xa, xb, t) => [[-xa - y * t, -y], [xa - y * t, -y], [xb + y * t, y], [-xb + y * t, y]].map(([x, v]) => [x + sg * z * tx, v + sg * z * ty, sg * z]);
  return [...f(-1, s.dy1, s.dx1, s.dx2, t1), ...f(1, s.dy2, s.dx3, s.dx4, t2)];
}
const twist = (ring, a) => ring.map(([x, y, z]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z]);

const B = {
  Box: s => prism8([[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([x, y]) => [[x * s.dx, y * s.dy, -s.dz]]).concat([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [x * s.dx, y * s.dy, s.dz]))),
  Tubs: (s, n) => revolve([[s.rmin, -s.dz], [s.rmax, -s.dz], [s.rmax, s.dz], [s.rmin, s.dz]], s.sphi, s.dphi, seg(s, n)),
  Cons: (s, n) => revolve([[s.rmin1, -s.dz], [s.rmax1, -s.dz], [s.rmax2, s.dz], [s.rmin2, s.dz]], s.sphi, s.dphi, seg(s, n)),
  CutTubs: (s, n) => { const m = B.Tubs(s, n), p = m.p; for (let i = 0; i < p.length; i += 3) { const N = p[i + 2] < 0 ? s.low : s.high; p[i + 2] = (p[i + 2] < 0 ? -s.dz : s.dz) - (N[0] * p[i] + N[1] * p[i + 1]) / N[2]; } return m; },
  Orb: (s, n) => revolve(arc(s.r, 0, Math.PI, n >> 1), 0, TAU, n),
  Sphere: (s, n) => { const k = Math.max(2, Math.ceil(n / 2 * s.dtheta / Math.PI)), e = s.stheta + s.dtheta; return revolve([...arc(s.rmax, s.stheta, e, k), ...(s.rmin > 0 ? arc(s.rmin, e, s.stheta, k) : s.dtheta >= Math.PI - 1e-9 ? [] : [[0, 0]])], s.sphi, s.dphi, seg(s, n)); },
  Torus: (s, n) => { // outer and inner surfaces are separate shells, so a hollow full torus stays closed
    const ring = (r) => Array.from({ length: 24 }, (_, i) => [s.rtor + r * Math.sin(TAU * i / 24), r * Math.cos(TAU * i / 24)]);
    const full = s.dphi >= TAU - 1e-9, N = seg(s, n), m = revolve(ring(s.rmax), s.sphi, s.dphi, N);
    if (!(s.rmin > 0)) return m;
    const a = new Mesh(), at = (q, i) => { const f = s.sphi + (full && i === N ? 0 : i * s.dphi / N); return [q[0] * Math.cos(f), q[0] * Math.sin(f), q[1]]; }, O = ring(s.rmax), I = ring(s.rmin);
    for (let i = 0; i < N; i++) for (let k = 0; k < 24; k++) { const j = (k + 1) % 24; a.quad(at(O[k], i), at(O[k], i + 1), at(O[j], i + 1), at(O[j], i)); a.quad(at(I[k], i), at(I[j], i), at(I[j], i + 1), at(I[k], i + 1)); }
    if (!full) for (let k = 0; k < 24; k++) { const j = (k + 1) % 24; a.quad(at(O[k], 0), at(O[j], 0), at(I[j], 0), at(I[k], 0)); a.quad(at(O[k], N), at(I[k], N), at(I[j], N), at(O[j], N)); }
    return a;
  },
  Polycone: (s, n) => revolve(s.rz || slabs(s.z, s.rmin, s.rmax), s.sphi, s.dphi, seg(s, n)),
  Polyhedra: s => { const k = s.rz ? 1 : 1 / Math.cos(s.dphi / s.nsides / 2); return revolve((s.rz || slabs(s.z, s.rmin, s.rmax)).map(([r, z]) => [r * k, z]), s.sphi, s.dphi, s.nsides); },
  Trd: s => prism8([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [x * s.dx1, y * s.dy1, -s.dz]).concat([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [x * s.dx2, y * s.dy2, s.dz]))),
  Trap: s => prism8(trapCorners(s)),
  Para: s => prism8(trapCorners({ dz: s.dz, theta: s.theta, phi: s.phi, dy1: s.dy, dx1: s.dx, dx2: s.dx, alp1: s.alpha, dy2: s.dy, dx3: s.dx, dx4: s.dx, alp2: s.alpha })),
  Arb8: s => { let v = s.v; if (THREE.ShapeUtils.area(v.slice(0, 4).map(q => new THREE.Vector2(...q))) + THREE.ShapeUtils.area(v.slice(4).map(q => new THREE.Vector2(...q))) < 0) v = [v[0], v[3], v[2], v[1], v[4], v[7], v[6], v[5]]; return prism8(v.map(([x, y], i) => [x, y, i < 4 ? -s.dz : s.dz])); },
  Tet: s => { const m = new Mesh(), [a, b, c, d] = s.v; const o = V(...b).sub(V(...a)).cross(V(...c).sub(V(...a))).dot(V(...d).sub(V(...a))) > 0; const f = (x, y, z) => o ? m.tri(x, z, y) : m.tri(x, y, z); f(a, b, c); f(a, c, d); f(a, d, b); f(b, d, c); return m; },
  Xtru: s => { let v = s.poly; if (THREE.ShapeUtils.area(v.map(q => new THREE.Vector2(...q))) < 0) v = [...v].reverse(); return loft(s.sections.map(q => v.map(([x, y]) => [x * q.scale + q.x, y * q.scale + q.y, q.z]))); },
  Ellipsoid: (s, n) => { const c = s.cz, lo = s.zcut1 || s.zcut2 ? Math.max(-c, s.zcut1) : -c, hi = s.zcut1 || s.zcut2 ? Math.min(c, s.zcut2 || c) : c, a0 = Math.acos(hi / c), a1 = Math.acos(lo / c), k = n >> 1, m = revolve([...(a0 > 1e-6 ? [[0, Math.cos(a0)]] : []), ...arc(1, a0, a1, k), ...(a1 < Math.PI - 1e-6 ? [[0, Math.cos(a1)]] : [])], 0, TAU, n); for (let i = 0; i < m.p.length; i += 3) { m.p[i] *= s.ax; m.p[i + 1] *= s.by; m.p[i + 2] *= c; } return m; },
  EllipticalTube: (s, n) => loft([ellipse(s.dx, s.dy, -s.dz, n), ellipse(s.dx, s.dy, s.dz, n)]),
  EllipticalCone: (s, n) => loft([-s.zcut, s.zcut].map(z => ellipse(s.dx * (s.zmax - z), s.dy * (s.zmax - z), z, n))),
  Paraboloid: (s, n) => { const k = 16, out = Array.from({ length: k + 1 }, (_, i) => { const z = -s.dz + 2 * s.dz * i / k; return [Math.sqrt(s.r1 ** 2 + (s.r2 ** 2 - s.r1 ** 2) * i / k), z]; }); return revolve([[0, -s.dz], ...out, [0, s.dz]], 0, TAU, n); },
  Hype: (s, n) => { const k = 16, side = (r, st) => Array.from({ length: k + 1 }, (_, i) => { const z = -s.dz + 2 * s.dz * i / k; return [Math.sqrt(r * r + (z * Math.tan(st)) ** 2), z]; }); return revolve([...side(s.rmax, s.stout), ...(s.rmin > 0 || s.stin ? side(s.rmin, s.stin).reverse() : [[0, s.dz], [0, -s.dz]])], 0, TAU, n); },
  TwistedTrd: s => loft(Array.from({ length: 25 }, (_, i) => { const f = i / 24, x = s.dx1 + (s.dx2 - s.dx1) * f, y = s.dy1 + (s.dy2 - s.dy1) * f, z = -s.dz + 2 * s.dz * f; return twist([[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]], s.twist * (f - 0.5)); })),
  TwistedTrap: s => { const c = trapCorners(s); return loft(Array.from({ length: 25 }, (_, i) => { const f = i / 24; return twist([0, 1, 2, 3].map(k => c[k].map((a, q) => a + (c[4 + k][q] - a) * f)), s.twist * (f - 0.5)); })); },
  TwistedTubs: (s, n) => { const k = Math.max(3, seg({ dphi: s.dphi }, n)), N = 24; return loft(Array.from({ length: N + 1 }, (_, i) => { const f = i / N - 0.5, z = 2 * s.dz * f, ring = []; for (let j = 0; j <= k; j++) { const a = s.dphi * (j / k - 0.5); ring.push([s.rmax * Math.cos(a), s.rmax * Math.sin(a), z]); } for (let j = k; j >= 0; j--) { const a = s.dphi * (j / k - 0.5); ring.push([s.rmin * Math.cos(a), s.rmin * Math.sin(a), z]); } return twist(ring, s.twist * f); })); },
  Tessellated: s => { const m = new Mesh(); for (const f of s.facets) f.length === 4 ? m.quad(...f) : m.tri(...f); return m; },
};
const seg = (s, n) => Math.max(3, Math.ceil(n * Math.min(1, s.dphi / TAU)));
export const SOLID_TYPES = [...Object.keys(B), 'Boolean', 'MultiUnion', 'Displaced', 'Scaled'];

const ev = new Evaluator(); ev.attributes = ['position', 'normal']; ev.useGroups = false;
const OPS = { union: ADDITION, subtraction: SUBTRACTION, intersection: INTERSECTION };
function brush(g) { const b = new Brush(g); b.updateMatrixWorld(); return b; }
// The libraries compare lengths with fixed limits that suit things a few units across. DNA models are 1e-6 mm and air showers 1e8 mm, so shapes are
// brought to a common size first and back afterwards.
const extent = g => { g.computeBoundingBox(); const b = g.boundingBox; return Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z) || 1; }, usual = d => d > 0.5 && d < 1e6 ? 1 : 100 / d;
function resized(gs, f) { const k = usual(extent(gs[0])); if (k === 1) return f(gs); const r = f(gs.map(g => g.clone().scale(k, k, k))); return r.scale(1 / k, 1 / k, 1 / k); }
function csg(a, b, op) { return resized([a, b], ([p, q]) => { const r = ev.evaluate(brush(p), brush(q), OPS[op]).geometry, g = new THREE.BufferGeometry(); g.setAttribute('position', r.attributes.position.clone()); return g; }); }
function flipIfMirror(g, m) { g.applyMatrix4(m); if (m.determinant() < 0) { const p = g.attributes.position.array; for (let i = 0; i < p.length; i += 9) for (let k = 0; k < 3; k++) { const t = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = t; } g.attributes.position.needsUpdate = true; } return g; }
function raw(s, n) {
  if (s.type === "Boolean") { if (!s.a || !s.b) throw new Error("part of its shape is NA"); const a = raw(s.a, n), b = flipIfMirror(raw(s.b, n), s.matrix); [a, b].forEach(g => g.computeVertexNormals()); return csg(a, b, s.op); }
  if (s.type === 'MultiUnion') { let g = null; for (const { solid, matrix } of s.nodes) { const b = flipIfMirror(raw(solid, n), matrix); b.computeVertexNormals(); g = g ? csg((g.computeVertexNormals(), g), b, 'union') : b; } return g; }
  if (s.type === 'Displaced' || s.type === 'Scaled') return flipIfMirror(raw(s.a, n), s.matrix);
  if (s.type === 'NA') throw new Error(s.why);
  if (!B[s.type]) throw new Error(`the shape ${s.type} is not supported`);
  for (const k in s) if (typeof s[k] === 'number' && !Number.isFinite(s[k])) throw new Error(`size "${k}" is NA`);
  const g = B[s.type](s, n).geom(); if (!g.attributes.position.count) throw new Error('its size is zero'); if (Math.abs(meshVolume(g)) < 1e-12 * extent(g) ** 3 * 1e-3) throw new Error('its size is zero'); return g;
}
export function solidGeometry(s, n = 48) { return resized([raw(s, n)], ([g]) => toCreasedNormals(g, 0.5)); }
export function meshVolume(g) { const p = g.attributes.position.array; let v = 0; for (let i = 0; i < p.length; i += 9) v += p[i] * (p[i + 4] * p[i + 8] - p[i + 5] * p[i + 7]) + p[i + 1] * (p[i + 5] * p[i + 6] - p[i + 3] * p[i + 8]) + p[i + 2] * (p[i + 3] * p[i + 7] - p[i + 4] * p[i + 6]); return v / 6; }

// Rotation helper with CLHEP's order: rotateX, then rotateY, then rotateZ, each about the fixed axes.
export const rotXYZ = (x, y, z) => new THREE.Matrix4().makeRotationZ(z).multiply(new THREE.Matrix4().makeRotationY(y)).multiply(new THREE.Matrix4().makeRotationX(x));

// Expands the volume tree into world-space copies, grouped by logical volume so each group draws as one instanced mesh.
export function flatten(root, limit = 300000) {
  const groups = new Map(); let count = 0, truncated = false;
  const visit = (pv, M, depth, path) => {
    if (count >= limit) { truncated = true; return; }
    const lv = pv.lv, W = M.clone().multiply(pv.matrix);
    if (!lv.assembly) { count++; let g = groups.get(lv); if (!g) groups.set(lv, g = { lv, matrices: [], names: [], copies: [], depth }); g.matrices.push(W); g.names.push(path ? path + '/' + pv.name : pv.name); g.copies.push(pv.copyNo || 0); path = g.names[g.names.length - 1]; }
    for (const c of lv.children) visit(c, W, depth + (lv.assembly ? 0 : 1), path);
  };
  visit(root, new THREE.Matrix4(), 0, '');
  return { groups: [...groups.values()], count, truncated };
}

// Outline edges. Boolean results have triangles that meet part-way along an edge, which EdgesGeometry would draw as
// stray lines, so there edges are compared along whole lines and kept only where two differently facing surfaces meet.
const isCut = s => s && (s.type === 'Boolean' || s.type === 'MultiUnion' || isCut(s.a));
export function solidEdges(s, g, angle = 28) { return resized([g], ([q]) => edgesOf(s, q, angle)); }
function edgesOf(s, g, angle) {
  if (!isCut(s)) return new THREE.EdgesGeometry(g, angle);
  const p = g.attributes.position.array, cos = Math.cos(angle * Math.PI / 180), lines = new Map(); g.computeBoundingBox(); const q = g.boundingBox.getSize(V(0, 0, 0)).length() * 1e-3, r = (x, e) => Math.floor(x / e + 0.3717);
  for (let i = 0; i < p.length; i += 9) {
    const v = [0, 3, 6].map(k => V(p[i + k], p[i + k + 1], p[i + k + 2])), n = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])); if (n.length() < q * q * 1e-4) continue; n.normalize();
    for (let k = 0; k < 3; k++) { const a = v[k], b = v[(k + 1) % 3], d = b.clone().sub(a), L = d.length(); if (L < q * 0.5) continue; d.divideScalar(L); const lead = Math.abs(d.x) > 1e-2 ? d.x : Math.abs(d.y) > 1e-2 ? d.y : d.z; if (lead < 0) d.negate(); const o = a.clone().addScaledVector(d, -a.dot(d)), key = [r(d.x, 4e-3), r(d.y, 4e-3), r(d.z, 4e-3), r(o.x, q * 3), r(o.y, q * 3), r(o.z, q * 3)].join(); let l = lines.get(key); if (!l) lines.set(key, l = { d, o, s: [] }); const t0 = a.dot(d), t1 = b.dot(d); l.s.push([Math.min(t0, t1), Math.max(t0, t1), n]); }
  }
  const out = []; for (const l of lines.values()) {
    const ts = [...new Set(l.s.flatMap(x => [x[0], x[1]]))].sort((a, b) => a - b); let from = null; const end = t => { if (from !== null) { out.push(...l.o.clone().addScaledVector(l.d, from).toArray(), ...l.o.clone().addScaledVector(l.d, t).toArray()); from = null; } };
    for (let i = 0; i + 1 < ts.length; i++) { const m = (ts[i] + ts[i + 1]) / 2, ns = l.s.filter(x => x[0] <= m && x[1] >= m).map(x => x[2]), edge = ts[i + 1] - ts[i] < q * 0.2 ? from !== null : ns.some(n => n.dot(ns[0]) < cos); if (edge) from ??= ts[i]; else end(ts[i]); } end(ts[ts.length - 1]);
  }
  const e = new THREE.BufferGeometry(); e.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); return e;
}
