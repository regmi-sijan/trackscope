// Step logs (/tracking/verbose 1) and macros.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from '../src/tracks.js';

const log = fs.readFileSync(new URL('./data/verbose.log', import.meta.url), 'utf8'), plain = T.parseVerbose(log);
const columns = t => Object.fromEntries(t.columns.map(c => [c, [...t.data[c]]]));
// one track in the layout that Geant4 prints
const track = (id, z, { parent = 0, from = 0, steps = 1 } = {}) => ['*'.repeat(97), `* G4Track Information:   Particle = gamma,   Track ID = ${id},   Parent ID = ${parent}`, '*'.repeat(97), '', 'Step#    X(mm)    Y(mm)    Z(mm) KinE(MeV)  dE(MeV) StepLeng TrackLeng  NextVolume ProcName',
  ...Array.from({ length: steps + 1 }, (_, i) => `    ${from + i}        0        0     ${z + 10 * i}        1        0       10        ${10 * i}       World ${i ? 'Transportation' : 'initStep'}`), ''].join('\n') + '\n';
const events = t => [...t.data.event], tracks = t => [...t.data.track];

test('a multithreaded log with the thread in front of every line', () => assert.deepEqual(columns(T.parseVerbose(log.split('\n').map(l => 'G4WT0 > ' + l).join('\n'))), columns(plain)));
test('threads whose lines are mixed', () => {
  const a = track(1, 0, { steps: 3 }).split('\n'), b = track(1, 500, { steps: 3 }).split('\n'), mixed = a.flatMap((l, i) => ['G4WT0 > ' + l, 'G4WT1 > ' + b[i]]).join('\n');
  const t = T.parseVerbose(mixed), o = T.toTracks(t, T.guessMap(t)); assert.equal(o.tracks, 2); for (let i = 0; i < o.n; i++) assert.equal(o.z1[i] - o.z0[i], 10); assert.ok(t.check.some(c => /numbered in the order/.test(c.text)));
});
test('threads with printed event numbers', () => {
  const ev = (th, n, z) => (`--> Event ${n} starts with initial seeds (1,2).\n` + track(1, z)).split('\n').map(l => `G4WT${th} > ${l}`).join('\n') + '\n';
  const t = T.parseVerbose(ev(1, 5, 0) + ev(0, 4, 100) + ev(1, 6, 200)); assert.deepEqual(events(t), [5, 4, 6]); assert.equal(t.check.length, 0);
});
test('several primaries per event: Geant4 tracks the last one first', () => {
  const t = T.parseVerbose(track(2, 100) + track(1, 0) + track(2, 300) + track(1, 200)); assert.deepEqual(events(t), [0, 0, 1, 1]); assert.deepEqual(tracks(t), [2, 1, 2, 1]);
});
test('events with different numbers of primaries, and secondaries in between', () => {
  const t = T.parseVerbose(track(1, 0) + track(2, 10, { parent: 1 }) + track(3, 0) + track(4, 10, { parent: 3 }) + track(2, 0) + track(1, 0) + track(2, 0) + track(1, 0)); assert.deepEqual(events(t), [0, 0, 1, 1, 1, 1, 2, 2]);
});
test('a track that was put aside and continued stays in its event', () => {
  const t = T.parseVerbose(track(1, 0, { steps: 2 }) + track(2, 10, { parent: 1 }) + track(1, 20, { from: 2 })); assert.deepEqual(events(t), [0, 0, 0, 0]); assert.deepEqual([...t.data.step], [1, 2, 1, 3]);
});
test('event numbers printed for every tenth event', () => {
  let s = ''; for (let i = 20; i < 33; i++) s += (i % 10 ? '' : `--> Event ${i} starts.\n`) + track(1, i); const t = T.parseVerbose(s); assert.deepEqual(events(t), Array.from({ length: 13 }, (_, i) => 20 + i)); assert.equal(t.check.length, 0);
});
test('two runs in one log are not mixed', () => {
  const run = '--> Event 0 starts.\n' + track(1, 0) + '--> Event 1 starts.\n' + track(1, 0), t = T.parseVerbose(run + run); assert.deepEqual(events(t), [0, 1, 2, 3]); assert.ok(t.check.some(c => /numbered in the order/.test(c.text)));
});
test('a log that stops in the middle of a line says so', () => { const t = T.parseVerbose(track(1, 0) + track(1, 0).trimEnd().slice(0, -45)); assert.ok(t.check.some(c => /incomplete/.test(c.text))); });

test('macro energies without a unit use the unit Geant4 assumes', () => {
  const e = s => T.parseMacro(s).sources[0].energy; assert.equal(e('/gun/energy 5'), 5000); assert.equal(e('/gps/energy 5'), 5000); assert.ok(Math.abs(e('/gps/ene/mono 5') - 0.005) < 1e-12); assert.ok(Math.abs(e('/gun/energy 662 keV') - 0.662) < 1e-12);
  assert.deepEqual(T.parseMacro('/gun/position 1 2 3').sources[0].pos, [10, 20, 30]); assert.throws(() => T.parseMacro('/gun/energy 5 kev'), /unit "kev"/);
});

// ---------- step tables as other examples and older versions print them ----------
const head = (id, parent = 0) => `* G4Track Information:   Particle = e-,   Track ID = ${id},   Parent ID = ${parent}\n\n`, row = (t, i) => Object.fromEntries(t.columns.map(c => [c, t.data[c][i]]));
const near = (a, b) => assert.ok(Math.abs(a - b) <= 1e-9 * (1 + Math.abs(b)), `${a} should be ${b}`);
test('columns with a unit behind every number', () => {
  const r = row(T.parseVerbose(head(1) + 'Step#      X         Y         Z        KineE    dEStep  StepLeng  TrakLeng    Volume     Process\n    0      1 cm      2 mm      0 fm      1 MeV     0 eV      0 fm      0 fm     World   initStep\n    1      2 cm      2 mm     50 um    900 keV   100 keV     1 cm      1 cm    Target      eIoni\n'), 0);
  [['x0', 10], ['x1', 20], ['y1', 2], ['z1', 0.05], ['ekin0', 1], ['ekin1', 0.9], ['edep', 0.1]].forEach(([k, v]) => near(r[k], v)); assert.deepEqual([r.volume, r.process], ['World', 'eIoni']);
});
test('extra columns with the direction and the material', () => {
  const r = row(T.parseVerbose(head(1) + ' Step#   X (mm)   Y (mm)   Z (mm)  Ek (MeV)  dE (MeV)  Step(mm)  Track(mm)  Safety(mm) |  Dir.x  Dir.y  Dir.z | Material   Process   NextVolu\n   0   0.0  0.0  -5.0  1.0  0.0  0.0  0.0  0.0 |  0.0  0.0  1.0 | G4_AIR  initStep  World\n   1   0.0  0.0  7.0  0.8  0.2  12.0  12.0  1.0 |  0.0  0.1  0.9 | G4_WATER  msc  Phantom\n'), 0);
  assert.deepEqual([r.z0, r.z1, r.ekin1, r.edep, r.process], [-5, 7, 0.8, 0.2, 'msc']);
});
test('names that touch: OutOfWorldTransportation', () => { const t = T.parseVerbose(track(1, 0, { steps: 2 }).replace(/World Transportation\n\n$/, 'OutOfWorldTransportation\n\n')); assert.equal(t.n, 2); assert.equal(t.data.process.at(-1), 'Transportation'); });
test('a step table without the line that names the track is NA, not track 1', () => { const t = T.parseVerbose(track(1, 0).split('\n').slice(4).join('\n')); assert.equal(t.data.particle[0], 'NA'); assert.ok(Number.isNaN(t.data.track[0])); assert.ok(t.check.some(c => /no line that says which track/.test(c.text))); });
