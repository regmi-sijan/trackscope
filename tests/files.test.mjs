// Units, and several files opened together. A wrong unit or a mixed-up run gives a picture that looks fine and is false.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from '../src/tracks.js';

const D = new URL('./data/', import.meta.url).pathname;
const load = (t, more = {}) => T.toTracks(t, { ...T.guessMap(t), ...more });
const csv = (text, file = 'run.csv') => ({ ...T.parseCSV(text, file), file });
const near = (a, b) => assert.ok(Math.abs(a - b) <= 1e-5 * (1 + Math.abs(b)), `${a} should be ${b}`);
const said = (o, re) => assert.ok(o.check.some(c => re.test(c.text)), `no message like ${re}; got ${JSON.stringify(o.check.map(c => c.text))}`);
const silent = (o, re) => assert.ok(!o.check.some(c => re.test(c.text)), `unexpected message like ${re}`);

// ---------- units ----------
for (const [head, row] of [['ekin_MeV,edep_keV', '0.5,162'], ['edep_keV,ekin_MeV', '162,0.5']]) {
  test(`columns with different energy units: ${head}`, () => {
    const o = load(csv(`event,track,step,x_mm,y_mm,z_mm,${head}\n0,1,1,0,0,1,${row}\n`));
    near(o.e1[0], 0.5); near(o.dep[0], 0.162); said(o, /different units/);
  });
}
test('columns with different length units', () => {
  const o = load(csv('event,track,step,x0_cm,y0_cm,z0_cm,x1_mm,y1_mm,z1_mm\n0,1,1,1,2,3,40,50,60\n'));
  assert.deepEqual([o.x0[0], o.y0[0], o.z0[0], o.x1[0], o.y1[0], o.z1[0]], [10, 20, 30, 40, 50, 60]);
});
test('a column without a unit follows the others of its kind and says so', () => {
  const o = load(csv('event,track,step,x_mm,y_mm,z_mm,ekin_keV,edep\n0,1,1,0,0,1,500,162\n'));
  near(o.dep[0], 0.162); said(o, /edep does not name a unit. It is read in keV/);
});
test('a chosen unit is used for every column of that kind', () => {
  const o = load(csv('event,track,step,x_mm,y_mm,z_mm,ekin_MeV,edep_keV\n0,1,1,0,0,1,500,162\n'), { chosen: { energy: 'keV' } });
  near(o.e1[0], 0.5); near(o.dep[0], 0.162);
});
test('no unit anywhere: Geant4 units, and the file is said to be silent', () => {
  const o = load(csv('event,track,step,x,y,z,ekin\n0,1,1,0,0,1,0.5\n'));
  near(o.e1[0], 0.5); said(o, /does not say which units it uses.*length in mm, energy in MeV/);
});

// ---------- several files ----------
const RUN = x => `event,track,step,x,y,z,edep\n0,1,1,${x},0,0,1\n0,1,2,${x},0,1,1\n`;
const noStep = s => s.split('\n').map(l => l.split(',').filter((_, i) => i !== 2).join(',')).join('\n');
const merged = (...files) => { const m = T.mergeTables(files); assert.equal(m.length, 1); return m[0]; };

test('two runs with the same event numbers are kept apart', () => {
  const o = load(merged(csv(RUN(0), 'run1.csv'), csv(RUN(50), 'run2.csv')));
  assert.equal(o.tracks, 2); assert.equal(o.events.length, 2); silent(o, /Steps are missing/); said(o, /run1.csv and run2.csv use the same event numbers/);
  assert.deepEqual(o.events.map(o.evLabel), ['0 in run1.csv', '0 in run2.csv']); assert.deepEqual([...o.ev].map(o.evNumber), [0, 0, 0, 0]);
});
test('two runs without step numbers: no line from one run to the other', () => {
  const o = load(merged(csv(noStep(RUN(0)), 'run1.csv'), csv(noStep(RUN(50)), 'run2.csv')));
  assert.equal(o.tracks, 2); assert.deepEqual([...o.seg], [0, 1, 0, 1]);
});
test('two parts of one run, if the person says so', () => {
  const a = 'event,track,step,x,y,z\n0,1,1,0,0,0\n0,1,2,0,0,1\n', b = 'event,track,step,x,y,z\n0,1,3,0,0,2\n';
  const o = load(merged(csv(a, 'a.csv'), csv(b, 'b.csv')), { sameRun: true });
  assert.equal(o.tracks, 1); assert.deepEqual([...o.seg], [0, 1, 1]); assert.ok(o.check.some(c => c.fix === 'separate'));
});
test('threads of one run have different events and are simply joined', () => {
  const o = load(merged(csv(RUN(0), 't0.csv'), csv(RUN(50).replace(/^0,/gm, '1,'), 't1.csv')));
  assert.equal(o.tracks, 2); assert.deepEqual(o.events.map(o.evLabel), ['0', '1']); silent(o, /same event numbers/);
});
test('files without event numbers, each a single event', () => {
  const f = x => csv(`track,step,x,y,z\n1,1,${x},0,0\n1,2,${x},0,1\n`, `ev${x}.csv`), t = merged(f(0), f(5));
  assert.equal(load(t).joinable, false); const o = load(t, { oneEvent: true });
  assert.equal(o.tracks, 2); assert.deepEqual([...o.seg], [0, 1, 0, 1]); assert.deepEqual(o.events.map(o.evLabel), ['ev0.csv', 'ev5.csv']);
});
test('a message about the second file is not lost', () => {
  const o = load(merged(csv(RUN(0), 'run1.csv'), csv(RUN(50) + '1,1,1,5', 'run2.csv')));
  said(o, /^run2.csv: The last row is incomplete/);
});
test('each file keeps its own unit', () => {
  const g = (u, x, ev) => `#class tools::wcsv::ntuple\n#title steps (${u}, ns, MeV)\n#separator 44\n#column int event\n#column double x\n#column double y\n#column double z\n${ev},${x},1,1\n`;
  const o = load(merged(csv(g('mm', 1, 0), 'a.csv'), csv(g('cm', 1, 1), 'b.csv')));
  assert.deepEqual([...o.x1], [1, 10]); said(o, /different length units \(mm and cm\)/);
});
test('the same file name twice stays two files', () => {
  const o = load(merged(csv(RUN(0), 'steps.csv'), csv(RUN(50), 'steps.csv')));
  assert.deepEqual(o.events.map(o.evLabel), ['0 in steps.csv', '0 in steps.csv (2)']);
});
test('volume names that are numbers in one file and text in the other', () => {
  const f = (v, ev) => csv(`event,track,step,x,y,z,volume\n${ev},1,1,0,0,0,${v}\n`, `${v}.csv`);
  const o = load(merged(f(7, 0), f('Plate', 1))); assert.deepEqual([...o.vol].map(i => o.vols[i]), ['7', 'Plate']);
});
test('ROOT files of several threads or runs load as one table', async () => {
  const b = fs.readFileSync(D + 'tracks.root'), open = async file => (await T.readROOT(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))).map(t => ({ ...t, file }));
  const t = merged(...await open('t0.root'), ...await open('t1.root')); assert.ok(!t.data); Object.assign(t, await t.load());
  const one = load(csv(fs.readFileSync(D + 'tracks_nt_steps.csv', 'utf8'))), o = load(t); assert.equal(o.n, 2 * one.n); assert.equal(o.tracks, 2 * one.tracks); assert.equal(o.events.length, 300); silent(o, /Steps are missing/);
});
test('tables with other columns stay separate', () => assert.equal(T.mergeTables([csv(RUN(0)), csv('event,x,y,z\n0,1,2,3\n')]).length, 2));

// ---------- numbers and names ----------
test('very large track numbers do not run into the next event', () => {
  const o = load(csv('event,track,step,x,y,z\n0,2097153,1,0,0,0\n1,1,2,5,5,5\n')); assert.equal(o.tracks, 2); assert.deepEqual([...o.seg], [0, 0]);
});
test('event numbers beyond 32 bits keep their value', () => {
  const o = load(csv('event,track,step,x,y,z\n5000000001,1,1,0,0,0\n705032705,1,2,0,0,1\n')); assert.deepEqual([...o.ev], [5000000001, 705032705]); assert.equal(o.tracks, 2);
});
test('text that starts late in a column is kept', () => {
  let s = 'event,track,step,x,y,z,volume\n'; for (let i = 0; i < 6000; i++) s += `0,1,${i + 1},0,0,${i},${i < 5500 ? 7 : 'Plate'}\n`;
  const o = load(csv(s)); assert.deepEqual(o.vols, ['7', 'Plate']); silent(o, /no volume/);
});
test('more than 65,536 different names', () => {
  let s = 'event,track,step,x,y,z,volume\n'; for (let i = 0; i < 70000; i++) s += `0,1,${i + 1},0,0,${i},v${i}\n`;
  const o = load(csv(s)); for (const i of [0, 65535, 65536, 69999]) assert.equal(o.vols[o.vol[i]], `v${i}`);
});
test('a gap inside a vector cell does not shift the values after it', () => {
  const o = load(csv('event;track;x;y;z\n'.replace(/;/g, ',') + '0,1;1;1,1;2;3,0;0;0,5;;7\n')); assert.deepEqual([...o.z1].map(z => Number.isNaN(z) ? 'NA' : z), [5, 'NA', 7]);
});
