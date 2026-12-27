// Files that are cut off, or changed in random places. A reader may refuse such a file with a clear message, but it must never
// crash, run forever, or give a position that is not a number it read. The changes are the same in every run.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DOMParser } from '@xmldom/xmldom';
import * as T from '../src/tracks.js';
import { parseGDML } from '../src/gdml.js';
import { parseG4Cpp } from '../src/g4cpp.js';

const at = f => new URL('../' + f, import.meta.url).pathname, rd = f => fs.readFileSync(at(f), 'utf8');
const quiet = { parseFromString: (s, k) => new DOMParser({ onError: () => {} }).parseFromString(s, k) };
const tracks = t => { const o = T.toTracks(t, T.guessMap(t)); for (const k of ['x0', 'y0', 'z0', 'x1', 'y1', 'z1', 'e0', 'e1', 'dep', 't']) for (const v of o[k]) if (Math.abs(v) === Infinity) throw new TypeError(`infinite ${k}`); };
const readers = {
  table: [['samples/plates_steps.csv'], s => tracks(T.parseCSV(s, 'a.csv')), 150], 'step log': [['samples/plates_verbose.log'], s => tracks(T.parseVerbose(s)), 150],
  HepMC: [['samples/pair_production.hepmc', 'tests/data/ev3.hepmc', 'tests/data/ev2.hepmc'], s => tracks(T.parseEvents(s)), 300], macro: [['samples/beam.mac'], s => T.parseMacro(s), 200],
  GDML: [['samples/plates.gdml'], s => parseGDML(s, { parser: quiet }), 150], 'C++': [['samples/PlatesDetector.cc'], s => parseG4Cpp({ 'a.cc': s, 'PlatesDetector.hh': rd('samples/PlatesDetector.hh') }), 200],
};
let seed = 20260101; const rnd = n => (seed = seed * 48271 % 2147483647) % n;
function damage(s) {
  const p = rnd(s.length), n = 1 + rnd(60); switch (rnd(6)) { case 0: return s.slice(0, p); case 1: return s.slice(0, p) + s.slice(p + n); case 2: return s.slice(0, p) + String.fromCharCode(32 + rnd(95)) + s.slice(p + 1); case 3: return s.slice(0, p) + s.slice(p, p + n) + s.slice(p); case 4: return s.slice(0, p) + ['-1', '1e999', 'nan', '\0', '}', '{', '(', '"', '\n\n', '/*'][rnd(10)] + s.slice(p); default: { const l = s.split('\n'), a = rnd(l.length), b = rnd(l.length); [l[a], l[b]] = [l[b], l[a]]; return l.join('\n'); } }
}
for (const [name, [files, read, times]] of Object.entries(readers)) test(`${times} damaged files: ${name}`, () => {
  const texts = files.map(rd), limit = 4000; let slowest = 0;
  for (let i = 0; i < times; i++) {
    let s = texts[i % texts.length]; if (s.length > 40000) s = s.slice(0, 40000); for (let k = rnd(3); k >= 0; k--) s = damage(s) || ' '; const t0 = Date.now();
    try { read(s); } catch (e) { assert.ok(e.constructor === Error || e.name === 'ParseError', `${e.stack}\nfile ${i}:\n${s.slice(0, 300)}`); assert.match(e.message, /\S/); } slowest = Math.max(slowest, Date.now() - t0);
  }
  assert.ok(slowest < limit, `one file took ${slowest} ms`);
});
test('damaged ROOT files end with a message', async () => {
  const whole = fs.readFileSync(at('tests/data/events_lists.root')); const { log, warn, error } = console; console.log = console.warn = console.error = () => {}; // JSROOT prints a lot about damaged files
  try { for (let i = 0; i < 60; i++) { const b = Buffer.from(whole); for (let k = 0; k < 4; k++) b[rnd(b.length)] = rnd(256); let timer; const late = new Promise((_, no) => { timer = setTimeout(() => no(new TypeError(`file ${i} never ends`)), 8000); }); await Promise.race([(async () => { const [t] = await T.readROOT(new Uint8Array(b).buffer); tracks(await t.load()); })().catch(e => { if (e.constructor !== Error) throw e; }), late]).finally(() => clearTimeout(timer)); } } finally { Object.assign(console, { log, warn, error }); }
});
