// Detector source that needs more care than the sample: conditional code, macros and names that mean something else.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseG4Cpp } from '../src/g4cpp.js';

const S = new URL('../samples/', import.meta.url).pathname, cc = fs.readFileSync(S + 'PlatesDetector.cc', 'utf8'), hh = fs.readFileSync(S + 'PlatesDetector.hh', 'utf8');
const read = (source, header = hh) => parseG4Cpp({ 'a.cc': source, 'PlatesDetector.hh': header });
const add = code => cc.replace('worldLV->SetVis', `${code}\n  worldLV->SetVis`), put = name => `new G4PVPlacement(nullptr, G4ThreeVector(), canLV, "${name}", worldLV, false, 0);`;
const placed = r => r.root.lv.children.map(c => c.name).filter(n => /^[A-D]$/.test(n)).join(''), find = (r, n) => r.root.lv.children.find(c => c.lv.name === n), plate = r => find(r, 'Plate_Pb').lv.solid;
const when = (cond, macro = '') => placed(read(macro + '\n' + add(`\n#if ${cond}\n${put('A')}\n#else\n${put('B')}\n#endif`)));

const chain = (a, b) => placed(read(add(`\n#if ${a}\n${put('A')}\n#elif ${b}\n${put('B')}\n#else\n${put('C')}\n#endif\n${put('D')}`)));
test('only one branch of #if, #elif, #else is read', () => { assert.equal(chain(1, 1), 'AD'); assert.equal(chain(0, 1), 'BD'); assert.equal(chain(0, 0), 'CD'); });
test('code after a skipped #elif is not lost', () => assert.ok(find(read('#if 0\n#elif 0\n#endif\n' + cc), 'Plate_Pb')));
test('nested conditions', () => assert.equal(placed(read(add(`\n#if 0\n#if 1\n${put('A')}\n#else\n${put('B')}\n#endif\n#else\n#ifdef NOPE\n${put('C')}\n#endif\n${put('D')}\n#endif`))), 'D'));
for (const [cond, macro, want] of [['defined(FOO)', '#define FOO 1', 'A'], ['defined(FOO)', '', 'B'], ['!defined FOO', '', 'A'], ['USE', '#define USE 0', 'B'], ['USE', '#define USE 1', 'A'], ['N > 2 && N <= 5', '#define N 5', 'A'], ['N > 2 && N <= 5', '#define N (6)', 'B'], ['defined(FOO)', '#define FOO\n#undef FOO', 'B'], ['G4VERSION_NUMBER >= 1100', '', 'A'], ['G4VERSION_NUMBER < 1030 || 2 + 2 == 5', '', 'B']])
  test(`#if ${cond} with "${macro.replace('\n', ' ')}"`, () => assert.equal(when(cond, macro), want));
test('a condition on something the files do not define is mentioned', () => {
  const r = read(add(`\n#ifdef WITH_SHIELD\n${put('A')}\n#endif`)); assert.equal(placed(r), ''); assert.ok(r.warnings.some(w => /depends on WITH_SHIELD.*read as not defined/.test(w)));
  assert.ok(read(add(`\n#if G4VERSION_NUMBER > 1100\n${put('A')}\n#endif`)).warnings.some(w => /Geant4 11\.5/.test(w))); assert.equal(read(cc).warnings.length, 0, 'include guards are not mentioned');
});
test('macros with and without arguments', () => {
  const at = (def, use) => plate(read(def + '\n' + cc.replace('fPlateThickness * mm;', use + ';'))).dz * 2;
  assert.equal(at('#define THICK 12*mm', 'THICK'), 12); assert.equal(at('#define TWICE(x) (2*(x))', 'TWICE(3*mm + 1*mm)'), 8); assert.equal(at('#define ADD(a, b) ((a) + (b))', 'ADD(ADD(1, 2), 4) * mm'), 7); assert.equal(at('#define SQR(x) ((x)*(x))\n', '3 * mm'), 3);
});
for (const n of ['toString', 'constructor', 'valueOf', 'hasOwnProperty']) test(`a C++ name that JavaScript also knows: ${n}`, () => { assert.ok(find(read(add(`G4double ${n} = 3.;`)), 'Plate_Pb')); assert.ok(find(read(add(`auto q = ${n}(3);`)), 'Plate_Pb')); });
test('a constant from a header that was not opened is NA, even if a unit has the same name', () => {
  const src = '#include "Sizes.hh"\n' + cc.replace('fPlateThickness * mm;', 'L;'); let r = read(src); assert.equal(plate(r).type, 'NA'); assert.match(plate(r).why, /"L"/); assert.deepEqual(r.missing, ['Sizes.hh']);
  r = parseG4Cpp({ 'a.cc': src, 'PlatesDetector.hh': hh, 'Sizes.hh': 'const G4double L = 4*cm;' }); assert.equal(plate(r).dz, 20);
});
test('names that Geant4 does not define as units are NA', () => { for (const u of ['inch', 'mol', 'Ang']) assert.equal(plate(read(cc.replace('fPlateThickness * mm;', `3 * ${u};`))).type, 'NA'); });
test('density of every form of G4Material', () => {
  const rho = (make, pre = '') => find(read(cc.replace('auto lead = nist->FindOrBuildMaterial("G4_Pb");', `auto base = nist->FindOrBuildMaterial("G4_Pb"); ${pre} auto lead = new G4Material(${make});`)), 'Collimator').lv.material.density, near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9 * b, `${a} should be ${b}`);
  near(rho('"M", 9.5*g/cm3, base'), 9.5); near(rho('"M", 9.5*g/cm3, base, kStateSolid'), 9.5); near(rho('"M", 82., 207.19*g/mole, 11.35*g/cm3'), 11.35); near(rho('"M", 9.5*g/cm3, 2'), 9.5); near(rho('"M", 9.5*g/cm3, 2, kStateGas, 300*kelvin, 2*bar'), 9.5); near(rho('"M", 1.e-25*g/cm3, 1, kStateGas'), 1e-25);
  assert.equal(rho('"M", 9.5*g/cm3, FromElsewhere(), 3.'), undefined); assert.equal(rho('"M", ReadDensity(), 2'), undefined);
});
