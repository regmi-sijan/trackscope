// The tracks part of a saved scene. Only what the original files had is written, so a scene that is opened again shows the same
// thing: a column that was absent stays absent, and files that were kept apart stay apart.
import { NA_ID, parseCSV } from './tracks.js';

const number = x => Number.isFinite(x) ? +x.toPrecision(7) : '', whole = v => v === NA_ID ? '' : v;
const text = s => s === 'NA' ? '' : /[,"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
const COLUMNS = {
  run: ['run', (t, i) => whole(t.run[i])],
  event: ['event', (t, i) => whole(t.evNumber(t.ev[i]))], track: ['track', (t, i) => whole(t.trk[i])], parent: ['parent', (t, i) => whole(t.par[i])], step: ['step', (t, i) => whole(t.step[i])],
  particle: ['particle', (t, i) => text(t.parts[t.part[i]])], process: ['process', (t, i) => text(t.procs[t.proc[i]])], volume: ['volume', (t, i) => text(t.vols[t.vol[i]])],
  x0: ['x0_mm', (t, i) => number(t.x0[i])], y0: ['y0_mm', (t, i) => number(t.y0[i])], z0: ['z0_mm', (t, i) => number(t.z0[i])], x1: ['x1_mm', (t, i) => number(t.x1[i])], y1: ['y1_mm', (t, i) => number(t.y1[i])], z1: ['z1_mm', (t, i) => number(t.z1[i])],
  time: ['t1_ns', (t, i) => number(t.t[i])], ekin0: ['ekin0_MeV', (t, i) => number(t.e0[i])], ekin1: ['ekin1_MeV', (t, i) => number(t.e1[i])], edep: ['edep_MeV', (t, i) => number(t.dep[i])],
};
export function sceneTracks(t, file) {
  const cols = Object.keys(COLUMNS).filter(k => t.mapped.includes(k)).map(k => COLUMNS[k]); if (t.flag.some(f => f & 8)) cols.push(['dironly', (_, i) => t.flag[i] & 8 ? 1 : 0]);
  if (t.files) { const of = new Uint32Array(t.n); t.files.forEach((f, j) => of.fill(j, f.from, f.to)); cols.push(['srcfile', (_, i) => text(t.files[of[i]].file)]); }
  const rows = [cols.map(c => c[0]).join(',')]; for (let i = 0; i < t.n; i++) rows.push(cols.map(c => c[1](t, i)).join(','));
  return { tracks: rows.join('\n'), info: { file, check: t.check, notes: t.notes, oneEvent: t.oneEvent, sameRun: t.sameRun } };
}
export function sceneTable(scene) {
  const t = parseCSV(scene.tracks, 'scene'), info = scene.tracksInfo || {}, names = t.data.srcfile;
  if (names) {
    t.srcs = []; for (let i = 0; i < t.n; i++) { const f = String(names[i]), s = t.srcs[t.srcs.length - 1]; if (s?.file === f) s.to = i + 1; else t.srcs.push({ file: f, fileUnits: {}, from: i, to: i + 1 }); }
    t.columns = t.columns.filter(c => c !== 'srcfile'); delete t.data.srcfile;
  }
  // what the data check said about the original file, which the values alone no longer tell
  const saved = Array.isArray(info.check) ? info.check.filter(c => typeof c?.text === 'string').map(c => ({ ...c, rows: Array.isArray(c.rows) ? c.rows.filter(r => Number.isInteger(r) && r >= 0 && r < t.n) : undefined })) : null;
  return { ...t, file: typeof info.file === 'string' ? info.file : 'scene', note: Array.isArray(info.notes) ? info.notes.map(String) : [], options: { oneEvent: !!info.oneEvent, sameRun: !!info.sameRun }, saved };
}
