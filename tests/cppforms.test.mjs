// The many ways people write a detector in C++. A form that is read wrongly gives a picture that looks right and is false.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseG4Cpp } from '../src/g4cpp.js';
import { solidGeometry, meshVolume } from '../src/solids.js';

const HEADER = 'class Det : public G4VUserDetectorConstruction {\n public:\n  G4VPhysicalVolume* Construct() override;\n';
// `code` runs inside Construct(), where `world` is the mother and `m` a material
const source = (code, { fields = '', before = '', ctor = '', cls = 'Det' } = {}) => `${before}\n${HEADER.replace(/Det /, cls + ' ')}${fields}};\n${ctor}\nG4VPhysicalVolume* ${cls}::Construct() {\n  auto m = G4NistManager::Instance()->FindOrBuildMaterial("G4_AIR");\n  auto world = new G4LogicalVolume(new G4Box("W", 1*m_, 1*m_, 1*m_), m, "World");\n  auto wp = new G4PVPlacement(nullptr, {}, world, "World", nullptr, false, 0);\n${code}\n  return wp;\n}\n`.replace(/m_/g, 'CLHEP::m');
const read = (code, more, files = {}) => parseG4Cpp({ 'det.cc': source(code, more), ...files }), kids = r => r.root.lv.children, one = r => { assert.equal(kids(r).length, 1, `${kids(r).length} volumes; ${r.warnings}`); return kids(r)[0]; };
const at = c => { const e = c.matrix?.elements || c.m?.elements; return e ? [e[12], e[13], e[14]].map(v => Math.round(v * 1e6) / 1e6) : c; };
const box = (x = '1*cm') => `new G4LogicalVolume(new G4Box("B", ${x}, 1*cm, 1*cm), m, "B")`, put = (pos, lv = box()) => `new G4PVPlacement(nullptr, ${pos}, ${lv}, "B", world, false, 0);`, half = c => c.lv.solid.dx;

// ---------- values ----------
const value = { 'a C cast': '(G4double)(10*mm)', 'static_cast': 'static_cast<G4double>(10)*mm', 'a division of whole numbers': '(21/2)*mm', 'the ternary operator': '(1 > 2 ? 5*mm : 1*cm)', 'and, or, not': '((1 and not 0) or 0 ? 10*mm : 1*mm)', 'a unit with its namespace': '10*CLHEP::mm', 'digits with separators': "1'0*mm", 'std::max': 'std::max(3*mm, 10*mm)', 'a lambda': '[&](G4double a){ return 2*a; }(5*mm)' };
for (const [name, e] of Object.entries(value)) test(`value: ${name}`, () => assert.equal(half(one(read(put('G4ThreeVector()', box(e))))), 10));
test('value: a constructor with arguments fills the members', () => { const r = read(put('G4ThreeVector()', box('fX')), { fields: '  Det(G4double x);\n  G4double fX;\n', ctor: 'Det::Det(G4double x) : fX(x) {}' }); assert.notEqual(one(r).lv.solid.type, 'Box', 'the value comes from main(), so it is not known'); });
test('value: a constructor that calls functions', () => assert.equal(half(one(read(put('G4ThreeVector()', box('fX')), { fields: '  Det();\n  void Defaults();\n  G4double fX;\n', ctor: 'Det::Det() { Defaults(); }\nvoid Det::Defaults() { fX = 10*mm; }' }))), 10));
test('value: a table in std::map, and iterators', () => { const r = read(`std::map<G4String, G4double> t; t["a"] = 4*mm; t["b"] = 6*mm; G4double sum = 0; for (auto it = t.begin(); it != t.end(); ++it) sum += it->second;\n${put('G4ThreeVector()', box('sum'))}`); assert.equal(half(one(r)), 10); });
test('value: typedef and using', () => assert.equal(half(one(read(`Len a = 10*mm; Real b = a;\n${put('G4ThreeVector()', box('b'))}`, { before: 'typedef G4double Len;\nusing Real = G4double;' }))), 10));

// ---------- positions ----------
test('a position variable that changes after it was used', () => { const r = read(`G4ThreeVector p(0, 0, 0); auto lv = ${box()};\nfor (G4int i = 0; i < 3; i++) { p.setZ(i * 5*cm); ${put('p', 'lv')} }`); assert.deepEqual(kids(r).map(at), [[0, 0, 0], [0, 0, 50], [0, 0, 100]]); });
test('a position in braces', () => assert.deepEqual(at(one(read(put('{0, 0, 7*cm}')))), [0, 0, 70]));
test('a position that cannot be read is NA, never the centre', () => { const r = read(put('ReadFromSomewhere()')); assert.ok(r.na.length || r.warnings.length); assert.ok(!kids(r).some(c => at(c).every(v => v === 0) && !r.na.length)); });
test('a class derived from G4PVPlacement', () => assert.deepEqual(at(one(read('new Plate(world, m, 3*cm);', { before: 'class Plate : public G4PVPlacement {\n public:\n  Plate(G4LogicalVolume* mother, G4Material* m, G4double z)\n   : G4PVPlacement(nullptr, G4ThreeVector(0, 0, z), new G4LogicalVolume(new G4Box("B", 1*cm, 1*cm, 1*cm), m, "B"), "B", mother, false, 0) {}\n};' }))), [0, 0, 30]));

// ---------- comments and files ----------
test('a line of stars after // does not start a comment', () => assert.equal(kids(read(`//*********************\n${put('G4ThreeVector()')}\n//*********************/\n${put('G4ThreeVector(0, 0, 5*cm)')}`)).length, 2));
test('text that looks like a comment', () => assert.equal(kids(read(`G4cout << "see http://x.org/*.html" << G4endl;\n${put('G4ThreeVector()')} /* ${put('G4ThreeVector()')} */`)).length, 1));
test('>> reads a value from a file, so it is not known', () => { const r = read(`std::ifstream in("size.txt"); G4double x = 10*mm; in >> x;\n${put('G4ThreeVector()', box('x'))}`); assert.notEqual(kids(r)[0]?.lv.solid.type, 'Box'); });
test('a piece of code in a file of its own, included inside the function', () => assert.equal(half(one(read('#include "plate.icc"\n', {}, { 'plate.icc': `G4double w = 10*mm;\n${put('G4ThreeVector()', box('w'))}` }))), 10));
test('Windows line ends', () => assert.equal(kids(parseG4Cpp({ 'det.cc': source(put('G4ThreeVector()')).replace(/\n/g, '\r\n') })).length, 1));

// ---------- more than one detector, code that is not used ----------
test('two detector classes: the fuller one is shown and the other is named', () => { const a = source(put('G4ThreeVector()'), { cls: 'Small' }), b = source(put('G4ThreeVector()') + put('G4ThreeVector(0, 0, 9*cm)'), { cls: 'Big' }), r = parseG4Cpp({ 'a.cc': a, 'b.cc': b }); assert.equal(r.className, 'Big'); assert.ok(r.warnings.some(w => /Not shown: Small/.test(w))); });
test('placements that were not used are mentioned', () => { const r = read(`if (fOption == 2) { ${put('G4ThreeVector()')} }`, { fields: '  G4int fOption = 1;\n' }); assert.equal(kids(r).length, 0); assert.ok(r.warnings.some(w => /1 of \d places .* not used/.test(w)), String(r.warnings)); });
test('a detector that comes from GDML says which file to open', () => assert.throws(() => parseG4Cpp({ 'det.cc': `${HEADER}};\nG4VPhysicalVolume* Det::Construct() { G4GDMLParser p; p.Read(fName); return Other(); }` }), /GDML/));
for (const line of ['foo @ broken;', 'for (;', 'int 3x = 4;', 'foo(; bar);', 'if (a @ b) { c = 1; } else { c = 2; }']) test(`one line that cannot be read does not take the rest with it: ${line}`, () => { const r = read(`${line}\n${put('G4ThreeVector()')}`); assert.equal(kids(r).length, 1); assert.deepEqual(r.warnings, ['det.cc, line 11: this reader does not understand this line, so it is left out.']); });
test('a value that such a line may have changed is NA from there on', () => { const r = read(`G4double x = 10*mm, y = 10*mm;\nx = 5 @ 3;\n${put('G4ThreeVector()', box('x'))}\n${put('G4ThreeVector()', box('y'))}`); assert.deepEqual(kids(r).map(c => c.lv.solid.type), ['NA', 'Box']); });
test('a unit keeps its meaning where a variable has the same name', () => assert.equal(half(one(read(put('G4ThreeVector()', box('0.01*CLHEP::m'))))), 10));

// ---------- very small and very large ----------
for (const [name, s] of [['nm', 1e-6], ['um', 1e-3], ['km', 1e6]]) test(`shapes with sizes in ${name} are cut correctly`, () => {
  const r = read(`auto a = new G4Box("a", 1*${name}, 1*${name}, 1*${name}); auto h = new G4Box("h", 0.5*${name}, 0.5*${name}, 2*${name}); auto c = new G4SubtractionSolid("c", a, h);\n${put('G4ThreeVector()', 'new G4LogicalVolume(c, m, "B")')}`), v = meshVolume(solidGeometry(one(r).lv.solid)) / s ** 3;
  assert.ok(Math.abs(v - 6) < 1e-3, `volume ${v}, should be 6`);
});
