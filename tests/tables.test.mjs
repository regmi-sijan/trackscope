// Tables as they really come: from Excel, numpy, pandas, GATE, hand-written code, with units in odd places and lines missing.
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import * as T from '../src/tracks.js';
import { unpack, toText, detectorsIn } from '../src/files.js';

const table = text => T.parseCSV(text, 'run.csv'), load = text => { const t = table(text); return T.toTracks(t, T.guessMap(t)); };
const near = (a, b) => assert.ok(Math.abs(a - b) <= 1e-5 * (1 + Math.abs(b)), `${a} should be ${b}`), at = (o, k = 0) => [o.x1[k], o.y1[k], o.z1[k]];
const said = (o, re) => assert.ok(o.check.some(c => re.test(c.text)), `no message like ${re}; got ${JSON.stringify(o.check.map(c => c.text))}`);

// ---------- layouts ----------
const same = { // each of these is the same table: event 0, track 1, at (1, 2, 3) and then (2, 2, 3)
  comma: 'event,track,x,y,z\n0,1,1,2,3\n0,1,2,2,3\n', tab: 'event\ttrack\tx\ty\tz\n0\t1\t1\t2\t3\n0\t1\t2\t2\t3\n', semicolon: 'event;track;x;y;z\n0;1;1;2;3\n0;1;2;2;3\n', bar: 'event|track|x|y|z\n0|1|1|2|3\n0|1|2|2|3\n',
  'aligned with spaces': '  event track   x    y  z\n    0     1    1    2   3\n    0     1    2    2   3\n', 'made by Excel': 'sep=;\nevent;track;x;y;z\n0;1;1;2;3\n0;1;2;2;3\n', 'made by numpy.savetxt': '# event track x y z\n0 1 1.0e+00 2 3\n0 1 2.0e+00 2 3\n',
  'made by pandas': ',event,track,x,y,z\n0,0,1,1,2,3\n1,0,1,2,2,3\n', 'all in quotes': '"event","track","x","y","z"\n"0","1","1","2","3"\n"0","1","2","2","3"\n', 'a separator at the end of each line': 'event,track,x,y,z,\n0,1,1,2,3,\n0,1,2,2,3,\n',
  'old Mac line ends': 'event,track,x,y,z\r0,1,1,2,3\r0,1,2,2,3\r', 'text above it': 'My run of May\nBeam: 662 keV, lead plate\n\nevent,track,x,y,z\n0,1,1,2,3\n0,1,2,2,3\n', 'a comment inside': 'event,track,x,y,z\n0,1,1,2,3\n# half way\n0,1,2,2,3\n',
  'Fortran numbers': 'event track x y z\n0 1 1.0D+00 2.0d0 3.0D0\n0 1 0.2D+01 2.0d0 3.0D0\n', 'positions in one cell': 'event,track,pos\n0,1,1;2;3\n0,1,2;2;3\n',
};
for (const [name, text] of Object.entries(same)) test(`table: ${name}`, () => { const o = load(text); assert.equal(o.n, 2); assert.deepEqual([at(o), at(o, 1)], [[1, 2, 3], [2, 2, 3]]); assert.deepEqual([o.trk[0], o.tracks], [1, 1]); });

test('decimal comma', () => { const o = load('event;track;x;y;z;edep\n0;1;1,5;2,5;3;0,25\n0;1;2,5;2,5;3;0,5\n'); assert.deepEqual(at(o), [1.5, 2.5, 3]); near(o.dep[0], 0.25); assert.match(String(o.notes), /decimal comma/); });
test('two columns with the same name: the first counts and the second is still there', () => { const t = table('event,track,x,y,z,x\n0,1,1,2,3,9\n'); assert.deepEqual(t.columns, ['event', 'track', 'x', 'y', 'z', 'x (2)']); assert.equal(load('event,track,x,y,z,x\n0,1,1,2,3,9\n').x1[0], 1); });
test('words for "no value" from other programs are NA, never 0', () => { const o = load('event,track,x,y,z,edep\n0,1,1,2,3,None\n0,1,2,2,3,-nan\n0,1,3,2,3,inf\n0,1,4,2,3,***\n0,1,5,2,3,0.5\n'); assert.deepEqual([...o.dep].map(v => Number.isNaN(v)), [true, true, true, true, false]); });

// ---------- units ----------
for (const [name, text] of Object.entries({ 'a line of units under the names': 'event,track,x,y,z,ekin\n,,cm,cm,cm,keV\n0,1,1,2,3,500\n', 'in brackets': 'event track x y z ekin\n[] [] [cm] [cm] [cm] [keV]\n0 1 1 2 3 500\n', 'behind every number': 'event,track,x,y,z,ekin\n0,1,1 cm,20 mm,0.03 m,500 keV\n', 'in the names': 'event,track,x (cm),y (cm),z (cm),ekin [keV]\n0,1,1,2,3,500\n' }))
  test(`units ${name}`, () => { const o = load(text); at(o).forEach((v, k) => near(v, 10 * (k + 1))); near(o.e1[0], 0.5); });
test('the letter µ', () => { for (const u of ['\u00b5m', '\u03bcm', 'um']) near(load(`event,track,x (${u}),y (${u}),z (${u})\n0,1,1000,2000,3000\n`).x1[0], 1); });

// ---------- names ----------
test('names used by other programs', () => {
  const role = n => T.guess(n).role;
  for (const [n, r] of [['posX', 'x1'], ['PostStepPosZ', 'z1'], ['preStep.x', 'x0'], ['hit.pos.y', 'y1'], ['fEdep', 'edep'], ['eventID', 'event'], ['runID', 'run'], ['TrackID', 'track'], ['parentID', 'parent'], ['PDGEncoding', 'particle']]) assert.equal(role(n), r, n);
  for (const n of ['momentum.x', 'px', 'dirX', 'localPosX', 'sourcePosX', 'sizeX', 'creatorProcess']) assert.equal(role(n), null, n);
});
test('a velocity is not a position', () => { const o = load('event,track,step,x,y,z,vx,vy,vz\n0,1,1,0,0,0,299.79,0,0\n0,1,2,5,0,0,299.79,0,0\n0,1,3,9,0,0,250.1,0,0\n'); assert.deepEqual([o.x1[1], o.x1[2]], [5, 9]); assert.notEqual(o.x0[1], Math.fround(299.79)); });
test('a start position that is where the track was born is used for its first step only', () => { const o = load('event,track,vx,vy,vz,x,y,z\n0,1,0,0,-10,0,0,0\n0,1,0,0,-10,0,0,5\n0,1,0,0,-10,0,0,9\n'); assert.deepEqual([...o.z0], [-10, 0, 5]); said(o, /first step only/); });

// ---------- runs ----------
test('the same event number in two runs is two events', () => { const o = load('run,event,track,step,x,y,z\n0,0,1,1,0,0,0\n0,0,1,2,0,0,1\n1,0,1,1,5,0,0\n1,0,1,2,5,0,1\n'); assert.equal(o.events.length, 2); assert.equal(o.tracks, 2); assert.deepEqual(o.events.map(o.evLabel), ['0 in run 0', '0 in run 1']); });

// ---------- files with nothing to show ----------
for (const [name, text, re] of [['empty', '', /no rows/], ['only names', 'event,x,y,z\n', /no rows/], ['a histogram', '#class tools::histo::h1d\n#title a\n1,2\n', /histogram/]]) test(`${name}: a clear message`, () => assert.throws(() => table(text), re));

// ---------- packed files and text encodings ----------
const bytes = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.length), S = same.comma;
function zip(files) { // a .zip file as the usual programs write it
  const out = [], list = []; let at = 0; for (const [name, text, method] of files) { const raw = Buffer.from(text), data = method ? zlib.deflateRawSync(raw) : raw, n = Buffer.from(name), h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(method, 8); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26); const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(method, 10); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42); list.push(c, n); out.push(h, n, data); at += 30 + n.length + data.length; }
  const dir = Buffer.concat(list), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(dir.length, 12); e.writeUInt32LE(at, 16); return Buffer.concat([...out, dir, e]);
}
test('.gz', async () => { const [f] = await unpack('run.csv.gz', bytes(zlib.gzipSync(S))); assert.deepEqual([f.name, f.cut, toText(f.bytes)], ['run.csv', false, S]); });
test('.gz that is cut off keeps what is there and says so', async () => { const [f] = await unpack('run.csv.gz', bytes(zlib.gzipSync(Array.from({ length: 5000 }, (_, i) => `0,1,${i},${i * 7 % 13},3\n`).join('')).subarray(0, 8000))); assert.equal(f.cut, true); assert.ok(f.bytes.length > 1000); });
test('.zip with several files', async () => { const r = await unpack('run.zip', bytes(zip([['a/run.csv', S, 8], ['b.mac', '/run/beamOn 1\n', 0], ['__MACOSX/._run.csv', 'x', 0]]))); assert.deepEqual(r.map(f => [f.name, toText(f.bytes)]), [['run.csv', S], ['b.mac', '/run/beamOn 1\n']]); });
test('other kinds of compression are named', async () => { await assert.rejects(unpack('a.csv.xz', new Uint8Array([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0]).buffer), /Unpack the file first/); await assert.rejects(unpack('a.tar.gz', bytes(zlib.gzipSync('x'))), /packed folder/); });
test('text encodings', () => { const w = 'x (\u00b5m)\r\nä'; for (const b of [Buffer.from(w), Buffer.from('\ufeff' + w), Buffer.from('\ufeff' + w, 'utf16le'), Buffer.from('\ufeff' + w, 'utf16le').swap16(), Buffer.from(w, 'latin1')]) assert.equal(toText(new Uint8Array(b)).replace('\ufeff', ''), 'x (\u00b5m)\nä'); assert.throws(() => toText(new Uint8Array([1, 0, 2, 3, 4, 5, 6, 7, 8, 9, 10])), /binary/); });

// ---------- a repository with several detectors ----------
const det = (n, cls = 'DetectorConstruction') => `#include "${cls}.hh"\nG4VPhysicalVolume* ${cls}::Construct() { return ${n}; }\n`, code = o => Object.entries(o).map(([path, text]) => ({ path, text }));
test('programs that share file names are kept apart, and common files go to both', () => {
  const o = { 'B1/src/DetectorConstruction.cc': det(1), 'B1/include/DetectorConstruction.hh': 'one', 'B2/src/DetectorConstruction.cc': det(2), 'B2/include/DetectorConstruction.hh': 'two', 'common/include/Size.hh': 'x', 'B2/run.mac': '' }, d = detectorsIn(code(o));
  assert.deepEqual(d.dirs, ['B1', 'B2']); assert.deepEqual([...d.filesOf('B1', Object.keys(o))].sort(), ['B1/include/DetectorConstruction.hh', 'B1/src/DetectorConstruction.cc', 'common/include/Size.hh']); assert.ok(d.filesOf('B2', Object.keys(o)).has('B2/run.mac'));
});
test('a program inside the folder of another one', () => { const o = { 'src/Det.cc': det(1, 'Det'), 'src/Hit.cc': 'a', 'include/Det.hh': 'a', 'old/src/Det.cc': det(2, 'Det'), 'old/include/Det.hh': 'b' }, d = detectorsIn(code(o)); assert.deepEqual(d.dirs, ['', 'old']); assert.deepEqual([...d.filesOf('', Object.keys(o))].sort(), ['include/Det.hh', 'src/Det.cc', 'src/Hit.cc']); assert.deepEqual([...d.filesOf('old', Object.keys(o))].sort(), ['old/include/Det.hh', 'old/src/Det.cc', 'src/Hit.cc']); });
test('one program in many folders stays whole', () => { assert.equal(detectorsIn(code({ 'geom/src/Det.cc': det(1), 'geom/include/Det.hh': '', 'physics/src/List.cc': 'a', 'actions/src/Run.cc': 'b' })), null); assert.equal(detectorsIn(code({ 'src/Det.cc': det(1), 'a/config.h': '1', 'b/config.h': '2' })), null); assert.equal(detectorsIn([]), null); });
