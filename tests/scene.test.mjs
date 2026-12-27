// A saved scene must show the same thing when it is opened again.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from '../src/tracks.js';
import { sceneTracks, sceneTable } from '../src/scene.js';

const S = new URL('../samples/', import.meta.url).pathname, D = new URL('./data/', import.meta.url).pathname, rd = f => fs.readFileSync(f, 'utf8');
const load = (t, more = {}) => T.toTracks(t, { ...T.guessMap(t), ...more }), csv = (s, file) => ({ ...T.parseCSV(s, file), file });
const reopen = o => { const { tracks, info } = sceneTracks(o, 'original.csv'), t = sceneTable(JSON.parse(JSON.stringify({ tracks, tracksInfo: info }))); return { t, o: load(t, t.options) }; };
function same(a, b) {
  assert.equal(b.n, a.n); assert.deepEqual(b.has, a.has); assert.equal(b.tracks, a.tracks); assert.equal(b.joinable, a.joinable); assert.deepEqual(b.events.map(b.evLabel), a.events.map(a.evLabel));
  for (const k of ['ev', 'trk', 'par', 'step', 'seg', 'flag', 'tid', 'prev']) assert.deepEqual([...b[k]], [...a[k]], k);
  for (const k of ['x0', 'y0', 'z0', 'x1', 'y1', 'z1', 'e0', 'e1', 'dep', 't']) for (let i = 0; i < a.n; i++) assert.ok(Object.is(a[k][i], b[k][i]) || Math.abs(a[k][i] - b[k][i]) <= 1e-6 * (1 + Math.abs(a[k][i])), `${k} of row ${i}: ${a[k][i]} became ${b[k][i]}`);
  for (const [l, q] of [['parts', 'part'], ['procs', 'proc'], ['vols', 'vol']]) for (let i = 0; i < a.n; i++) assert.equal(b[l][b[q][i]], a[l][a[q][i]]);
}
const point = 'event,track,step,x,y,z,ekin\n0,1,1,0,0,,1\n0,1,2,0,0,1,0.8\n0,1,3,0,0,2,0.7\n0,1,4,0,', run = x => `event,track,step,x,y,z,edep\n0,1,1,${x},0,0,1\n0,1,2,${x},0,1,1\n`;
const cases = {
  'the sample': () => load(csv(rd(S + 'plates_steps.csv'))), 'the sample with missing data': () => load(csv(rd(S + 'missing_data_tracks.csv'))),
  'one point per step, with a blank and a broken row': () => load(csv(point)), 'a step log': () => load(T.parseVerbose(rd(D + 'verbose.log'))), HepMC: () => load(T.parseHepMC(rd(S + 'pair_production.hepmc'))),
  'two runs kept apart': () => load(T.mergeTables([csv(run(0), 'a, b.csv'), csv(run(5), 'c.csv')])[0]), 'two files read as one run': () => load(T.mergeTables([csv(run(0), 'a.csv'), csv(run(5), 'c.csv')])[0], { sameRun: true }),
  'a file that is one event': () => load(csv(run(0).split('\n').map(l => l.replace(/^[^,]*,/, '')).join('\n')), { oneEvent: true }),
};
for (const [name, make] of Object.entries(cases)) test(name, () => { const a = make(), { t, o } = reopen(a); same(a, o); assert.deepEqual(t.saved.map(c => c.text), a.check.map(c => c.text)); assert.equal(t.file, 'original.csv'); });
test('scenes saved by the first version still open', () => {
  const old = 'event,track,parent,step,particle,process,volume,x0_mm,y0_mm,z0_mm,x1_mm,y1_mm,z1_mm,t1_ns,ekin0_MeV,ekin1_MeV,edep_MeV,dironly\n0,1,0,1,gamma,compt,World,0,0,0,0,0,5,1,1,0.5,0.1,0\n0,1,0,2,gamma,phot,World,0,0,5,,,,2,0.5,0,0.5,0';
  const t = sceneTable({ tracks: old }), o = load(t, t.options); assert.equal(t.saved, null); assert.equal(o.n, 2); assert.deepEqual([...o.seg], [1, 0]); assert.ok(o.check.some(c => /no complete position/.test(c.text)), 'a missing position is reported');
});
