// ROOT files that are not one plain table: lists in an event, RNTuple, and files that are damaged or hold something else.
// events_lists.root and steps_ntuple.root were written with uproot.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from '../src/tracks.js';

const D = new URL('./data/', import.meta.url).pathname, file = f => new Uint8Array(fs.readFileSync(D + f)), load = t => T.toTracks(t, T.guessMap(t));

test('one entry per event, with a list in every column', async () => {
  const [tree] = await T.readROOT(file('events_lists.root').buffer), o = load(await tree.load());
  assert.deepEqual([o.n, new Set([...o.ev].map((e, i) => e + '/' + o.trk[i])).size], [5, 3]); assert.deepEqual([...o.ev], [7, 7, 7, 9, 9]); assert.deepEqual([...o.trk], [1, 1, 2, 1, 1]); assert.deepEqual([...o.z1], [-10, 5, 5, -10, 20]); assert.deepEqual([...o.part].map(p => o.parts[p]), ['gamma', 'gamma', 'e-', 'gamma', 'gamma']); assert.equal(o.e1[0], 1);
});
test('RNTuple, the new kind of ROOT table', async () => { const [t] = await T.readROOT(file('steps_ntuple.root').buffer), o = load(await t.load()); assert.equal(o.n, 3); assert.deepEqual([...o.ev], [3, 3, 4]); assert.deepEqual([...o.x1], [0, 10, 20]); assert.equal(o.parts[o.part[0]], 'mu-'); });
test('reading only the first rows says so', async () => { const [t] = await T.readROOT(file('tracks.root').buffer), r = await t.load(100); assert.equal(r.n, 100); assert.match(String(r.note), /first 100 of/); });
test('a file that is cut off is an error, never a shorter run', async () => { const b = file('tracks.root'); for (const part of [0.3, 0.7, 0.98]) await assert.rejects((async () => { const [t] = await T.readROOT(b.slice(0, Math.floor(b.length * part)).buffer); await t.load(); })(), /incomplete or damaged/); });
test('a file that is not a ROOT file', () => assert.rejects(T.readROOT(new TextEncoder().encode('event,x,y,z\n0,1,2,3\n').buffer), /not a ROOT file/));
