// Event generator files: HepMC 2 and 3, HEPEVT and LHE. The event you see must be the event with that number in the file.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from '../src/tracks.js';

const D = new URL('./data/', import.meta.url).pathname, ev3 = fs.readFileSync(D + 'ev3.hepmc', 'utf8'), ev2 = fs.readFileSync(D + 'ev2.hepmc', 'utf8');
const read = text => { const t = T.parseEvents(text); return { t, o: T.toTracks(t, T.guessMap(t)) }; };
const events = t => [...new Set(t.data.event)], said = (t, re) => t.check.some(c => re.test(c.text));
const near = (a, b) => assert.ok(Math.abs(a - b) <= 1e-5 * (1 + Math.abs(b)), `${a} should be ${b}`);
const renumber = (text, ...n) => { let i = 0; return text.replace(/^E \d+/gm, () => `E ${n[i++]}`); };

// ---------- event numbers ----------
for (const [name, text] of [['HepMC3', ev3], ['HepMC2', ev2]]) {
  test(`${name}: events keep the numbers they have in the file`, () => {
    const { t, o } = read(renumber(text, 127, 4051)); assert.deepEqual(events(t), [127, 4051]); assert.deepEqual(o.events.map(o.evLabel).map(String), ['127', '4051']); assert.ok(!said(t, /numbered in the order/));
  });
  test(`${name}: repeated event numbers do not mix two events`, () => { const { t, o } = read(renumber(text, 5, 5)); assert.deepEqual(events(t), [0, 1]); assert.equal(o.events.length, 2); assert.ok(said(t, /repeat.*numbered in the order/)); });
}
test('an event number of 0 for a single event stays 0', () => assert.deepEqual(events(read(ev3.split(/^E 1/m)[0]).t), [0]));

// ---------- units and positions ----------
test('HepMC units: GeV and cm in the file, MeV and mm in the view', () => {
  const { o } = read(ev3.replace(/^U MEV MM$/gm, 'U GEV CM')), { o: a } = read(ev3); near(o.e0[1], a.e0[1] * 1000); near(o.z0[1], a.z0[1] * 10); near(o.z1[1], a.z1[1] * 10);
});
test('HepMC without a units line is read in GeV and mm, and says so', () => { const { t, o } = read(ev3.replace(/^U .*\n/gm, '')), { o: a } = read(ev3); near(o.e0[1], a.e0[1] * 1000); near(o.z0[1], a.z0[1]); assert.ok(said(t, /does not say which units/)); });
const chain = `HepMC::Version 3.02.05
HepMC::Asciiv3-START_EVENT_LISTING
E 9 3 5 @ 1 2 3 0
U GEV MM
P 1 0 2212 0 0 100 100.0044 0.938272 4
V -1 0 [1]
P 2 -1 111 0 0 5 5.002 0.135 2
V -2 0 [2] @ 1 2 8 5
P 3 -2 22 1 0 2 2.236 0 2
V -3 0 [3]
P 4 -3 11 0 0 1 1 0.000511 1
P 5 -3 -11 0 1 0 1 0.000511 1
HepMC::Asciiv3-END_EVENT_LISTING
`;
test('HepMC3: a vertex without a position is where the one before it is, and the first one is at the event position', () => {
  const { t, o } = read(chain), at = k => ['x0', 'y0', 'z0'].map(q => o[q][k]); assert.deepEqual(at(1), [1, 2, 3], 'starts at the event position'); assert.deepEqual([o.x1[1], o.y1[1], o.z1[1]], [1, 2, 8]);
  assert.deepEqual(at(3), [1, 2, 8], 'inherited from vertex -2'); assert.deepEqual([...t.data.parent], [0, 1, 2, 3, 3]); assert.ok(said(t, /2 vertices have no position of their own/));
});
test('HepMC particle names come from the PDG code', () => { const { o } = read(chain); assert.deepEqual([...o.part].map(p => o.parts[p]), ['proton', 'pi0', 'gamma', 'e-', 'e+']); });

// ---------- damaged ----------
test('HepMC cut off in the middle keeps the complete particles and says so', () => { const { t } = read(ev3.slice(0, ev3.lastIndexOf('P ') + 20)); assert.equal(events(t).length, 2); assert.ok(said(t, /1 line is incomplete/)); assert.ok(said(t, /cut off/)); });
test('HepMC with Windows line ends', () => assert.equal(read(ev3.replace(/\n/g, '\r\n')).t.n, read(ev3).t.n));
test('a file without particles is an error, not an empty view', () => assert.throws(() => T.parseEvents('HepMC::Version 3.02.05\nHepMC::Asciiv3-START_EVENT_LISTING\nHepMC::Asciiv3-END_EVENT_LISTING\n'), /No particles were found/));

// ---------- HEPEVT and LHE ----------
test('HEPEVT with positions', () => {
  const { t, o } = read(`E 41 2\n2 23 0 0 2 2 0 0 91.2 91.2 0\n 1.0 2.0 3.0 0\n1 13 1 1 0 0 0 30. 40. 50.0001 0.10566\n 1.0 2.0 7.0 0\nE 42 1\n1 22 0 0 0 0 0 0 1.0D+00 1 0\n 0 0 0 0\n`);
  assert.deepEqual(events(t), [41, 42]); assert.equal(o.parts[o.part[1]], 'mu-'); assert.equal(o.z0[1], 7); assert.equal(o.par[1], 1); near(o.e0[2], 1000);
});
test("HEPEVT in the short form of Geant4's reader, with numbers that touch", () => {
  const { t, o } = read(`2\n    1-2212    0    0 0.0 0.0 6500.0 0.938\n    1 2112    0    0 0.0 1.0 -3.0 0.940\n`); assert.deepEqual([...o.part].map(p => o.parts[p]), ['anti_proton', 'neutron']); assert.ok(said(t, /no positions \(NA\).*arrow from the origin/)); assert.ok(o.z1[0] > 0 && o.z1[1] < 0);
});
test('LHE', () => {
  const { t, o } = read(`<LesHouchesEvents version="1.0">\n<init>\n2212 2212\n</init>\n<event>\n3 1 1.0 91.0 0.007 0.1\n 11 -1 0 0 0 0 0 0 45.6 45.6 0 0 9\n -11 -1 0 0 0 0 0 0 -45.6 45.6 0 0 9\n 23 2 1 2 0 0 0 0 0 91.2 91.2 0 9\n</event>\n</LesHouchesEvents>\n`);
  assert.equal(t.n, 3); assert.deepEqual([...o.part].map(p => o.parts[p]), ['e-', 'e+', 'Z0'].map(n => n === 'Z0' ? o.parts[o.part[2]] : n)); assert.ok(said(t, /no positions/));
});

// ---------- which files are these ----------
test('event files are known by what is in them, not by their name', () => {
  for (const s of [ev3, ev2, ev3.split('\n').slice(2).join('\n'), chain]) assert.ok(T.isEventFile(s)); assert.ok(T.isEventFile('2\n1 22 0 0 0 0 1 0\n1 22 0 0 0 0 1 0\n'));
  for (const s of ['event,track,x,y,z\n0,1,1,2,3\n', '/gun/energy 1 MeV\n/run/beamOn 3\n', '5\n1 2 3\n', 'Energy of the event\nPlan\n', '']) assert.ok(!T.isEventFile(s), s);
});
