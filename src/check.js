// Finds volumes whose position is missing. In GDML a volume without a position sits at the centre of its mother, and Geant4
// itself writes centred volumes that way, so this alone is fine. It only counts as missing if the volume would then sit
// inside a neighbour, which no valid geometry has.
import * as THREE from 'three';
import { solidGeometry } from './solids.js';
export function inside(tri, p) {
  const d0 = 0.5377, d1 = 0.1834, d2 = 0.8229; let c = 0;
  for (let i = 0; i < tri.length; i += 9) { const ax = tri[i], ay = tri[i + 1], az = tri[i + 2], ex = tri[i + 3] - ax, ey = tri[i + 4] - ay, ez = tri[i + 5] - az, fx = tri[i + 6] - ax, fy = tri[i + 7] - ay, fz = tri[i + 8] - az, hx = d1 * fz - d2 * fy, hy = d2 * fx - d0 * fz, hz = d0 * fy - d1 * fx, det = ex * hx + ey * hy + ez * hz; if (Math.abs(det) < 1e-14) continue; const sx = p.x - ax, sy = p.y - ay, sz = p.z - az, u = (sx * hx + sy * hy + sz * hz) / det; if (u < 0 || u > 1) continue; const qx = sy * ez - sz * ey, qy = sz * ex - sx * ez, qz = sx * ey - sy * ex, v = (d0 * qx + d1 * qy + d2 * qz) / det; if (v < 0 || u + v > 1) continue; if ((fx * qx + fy * qy + fz * qz) / det > 0) c++; }
  return (c & 1) === 1;
}
export function missingPositions(root) {
  const na = [], seen = new Set(), geo = new Map(), get = s => { if (!geo.has(s)) { let g = null; try { g = solidGeometry(s, 24); g.computeBoundingBox(); } catch { /* reported elsewhere */ } geo.set(s, g); } return geo.get(s); }; let work = 0;
  const visit = lv => { if (seen.has(lv)) return; seen.add(lv); const drop = new Set();
    if (lv.children.length <= 500) for (const c of lv.children) { if (!c.noPos || !c.lv.solid || drop.has(c)) continue; const g = get(c.lv.solid); if (!g) continue; const T = g.attributes.position.array, bb = g.boundingBox, box = bb.clone().applyMatrix4(c.matrix);
      for (const s of lv.children) { if (s === c || drop.has(s) || !s.lv.solid || work > 3000) continue; const h = get(s.lv.solid); if (!h || !h.boundingBox.clone().applyMatrix4(s.matrix).intersectsBox(box)) continue; work++; const U = h.attributes.position.array, R = s.matrix.clone().invert().multiply(c.matrix), p = new THREE.Vector3(); let a = 0, b = 0, seed = 7; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        for (let i = 0; i < 1500 && a < 150; i++) { p.set(bb.min.x + (bb.max.x - bb.min.x) * r(), bb.min.y + (bb.max.y - bb.min.y) * r(), bb.min.z + (bb.max.z - bb.min.z) * r()); if (!inside(T, p)) continue; a++; if (inside(U, p.applyMatrix4(R))) b++; } if (!(b > a * 0.03 && b > 2)) continue;
        if (s.noPos) { // both lack a position and cannot both be at the centre: the file does not say which one is wrong, so neither is placed
          for (const [q, o] of [[c, s], [s, c]]) if (!drop.has(q)) { drop.add(q); na.push({ name: q.name, why: `its position is NA (not in the file). "${o.name}" has no position either, and they cannot both be at the centre`, lost: true }); }
        } else { drop.add(c); na.push({ name: c.name, why: `its position is NA (not in the file). Placed at the centre, it would sit inside "${s.name}"`, lost: true }); }
        break; } }
    if (drop.size) lv.children = lv.children.filter(c => !drop.has(c)); lv.children.forEach(c => visit(c.lv)); }; visit(root.lv); return na;
}
