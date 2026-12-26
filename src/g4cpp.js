// Reads detector geometry straight from Geant4 C++ source. Nothing is compiled: this is a small interpreter for the
// part of C++ that DetectorConstruction classes use (declarations, arithmetic, if/for/while, classes, placements).
import * as THREE from 'three';
import { UNITS, CONSTS, G_CM3, nistDensity } from './units.js';
import { replicas, divide } from './gdml.js';

// ---------- tokens ----------
function preprocess(src, macros) {
  const lines = src.replace(/\r/g, '').replace(/\\\n/g, ' ').replace(/\/\*[\s\S]*?\*\//g, c => c.replace(/[^\n]/g, ' ')).split('\n'), stack = [];
  return lines.map(l => {
    const m = l.match(/^\s*#\s*(\w+)\s*(.*)$/), on = stack.every(Boolean); if (!m) return on ? l : '';
    const [, d, r] = m, a = r.replace(/\/\/.*/, '').trim();
    if (d === 'ifdef') stack.push(a in macros); else if (d === 'ifndef') stack.push(!(a in macros)); else if (d === 'if') stack.push(a !== '0' && !/^defined/.test(a)); else if (d === 'elif') stack.push(false);
    else if (d === 'else') stack.push(!stack.pop()); else if (d === 'endif') stack.pop();
    else if (d === 'define' && on) { const q = a.match(/^(\w+)(?!\()\s*(.*)$/); if (q) macros[q[1]] = q[2]; }
    return '';
  }).join('\n');
}
const TOK = /\s+|\/\/[^\n]*|(?<num>(?:0[xX][\da-fA-F]+|(?:\d[\d']*\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)[a-zA-Z]*)|(?<id>[A-Za-z_]\w*)|(?<str>"(?:\\.|[^"\\])*")|(?<chr>'(?:\\.|[^'\\])')|(?<op><<=|>>=|->|::|\+\+|--|<<|<=|>=|==|!=|&&|\|\||[-+*\/%&|^]=|\.\.\.|[\s\S])/g;
function tokenize(src, file, macros, depth = 0) {
  const out = []; let line = 1;
  for (const m of src.matchAll(TOK)) { const g = m.groups;
    if (g.num) { const h = /^0[xX]/.test(g.num), s = g.num.replace(/'/g, ''), body = h ? s : s.replace(/[a-zA-Z]+$/, x => /^[eE]/.test(x) ? x : ''); out.push({ t: 'num', v: h || !/[.eE]/.test(body) ? BigInt(h ? body.replace(/[uUlL]+$/, '') : body) : Number(body), line, file }); if (!h && /[fF]$/.test(s)) out[out.length - 1].v = Number(body); }
    else if (g.id) { if (depth < 5 && macros[g.id]) out.push(...tokenize(macros[g.id], file, macros, depth + 1).map(t => ({ ...t, line }))); else out.push({ t: 'id', v: g.id, line, file }); }
    else if (g.str) { const v = g.str.slice(1, -1).replace(/\\n/g, '\n').replace(/\\(.)/g, '$1'), l = out[out.length - 1]; if (l?.t === 'str') l.v += v; else out.push({ t: 'str', v, line, file }); }
    else if (g.chr) out.push({ t: 'str', v: g.chr.slice(1, -1), line, file }); else if (g.op) out.push({ t: 'op', v: g.op, line, file });
    for (const c of m[0]) if (c === '\n') line++; }
  return out;
}

// ---------- parser ----------
const QUAL = new Set(['const', 'static', 'constexpr', 'inline', 'virtual', 'explicit', 'mutable', 'volatile', 'register', 'extern', 'friend', 'typename', 'struct', 'class', 'G4ThreadLocal', 'thread_local', 'unsigned', 'signed', 'long', 'short']);
const TPL = new Set(['vector', 'array', 'map', 'set', 'pair', 'list', 'tuple', 'unique_ptr', 'shared_ptr', 'make_unique', 'make_shared', 'static_cast', 'dynamic_cast', 'const_cast', 'reinterpret_cast', 'unordered_map', 'function', 'numeric_limits', 'initializer_list', 'G4Cache', 'get', 'span', 'optional', 'move', 'max', 'min']);
const PRIM = new Set(['double', 'float', 'int', 'bool', 'size_t', 'G4double', 'G4float', 'G4int', 'G4bool', 'G4long', 'long', 'unsigned', 'auto', 'char', 'void', 'G4String']);
const BIN = { '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10 };
class Parser {
  constructor(toks, prog) { this.k = toks; this.i = 0; this.prog = prog; }
  get p() { return this.k[this.i]; } is(v, d = 0) { const t = this.k[this.i + d]; return !!t && t.v === v && t.t !== 'str'; }
  eat(v) { return this.is(v) && (this.i++, true); }
  need(v) { if (!this.eat(v)) { const t = this.p || this.k[this.k.length - 1]; throw Object.assign(new Error(`${t?.file}, line ${t?.line}: expected "${v}" but found "${this.p?.v}"`), { syntax: true }); } }
  skipTo(open, close) { let d = 0; do { if (this.is(open)) d++; else if (this.is(close)) d--; this.i++; } while (d > 0 && this.i < this.k.length); }
  angle() { let d = 0; const s = this.i; do { if (this.is('<')) d++; else if (this.is('>')) d--; else if (this.is('>>')) d -= 2; else if (this.is(';') || this.is('{') || !this.p) { this.i = s; return null; } else if (this.is('(')) { this.skipTo('(', ')'); continue; } this.i++; } while (d > 0); return this.k.slice(s + 1, this.i - 1).map(t => t.v).join(' '); }
  // type: returns {name, ptr, ref, stat} or null (position restored)
  type() {
    const s = this.i; let q = false, name = [], stat = false, tpl = null;
    for (;;) { if (this.p?.t !== 'id' || !QUAL.has(this.p.v)) break; if (this.p.v === 'static' || this.p.v === 'constexpr') stat = true; if (/^(unsigned|signed|long|short)$/.test(this.p.v)) name = ['int']; q = true; this.i++; }
    if (this.p?.t === 'id' && !(name.length && !PRIM.has(this.p.v))) { name = []; do { if (this.p?.t !== 'id') { this.i = s; return null; } name.push(this.p.v); this.i++; if (this.is('<')) { const a = this.angle(); if (a === null) break; tpl = a; } } while (this.eat('::')); }
    if (!name.length) { this.i = s; return null; }
    let ptr = false, ref = false; for (;;) { if (this.eat('*')) ptr = true; else if (this.eat('&') || this.eat('&&')) ref = true; else if (this.eat('const')); else break; }
    return { name: name[name.length - 1], full: name.join('::'), tpl, ptr, ref, stat, q };
  }
  isDecl() {
    const s = this.i, t = this.type(); let ok = false;
    if (t && this.p?.t === 'id' && !['return', 'delete', 'new', 'throw', 'case', 'goto'].includes(t.name)) { const n = this.k[this.i + 1]; ok = ['=', ';', '(', '{', '[', ',', ':'].includes(n?.v) && n.t === 'op'; }
    else if (t && t.name === 'auto' && this.is('[')) ok = true;
    this.i = s; return ok;
  }
  block() { this.need('{'); const b = []; while (!this.is('}')) { if (!this.p) this.need('}'); b.push(this.stmt()); } this.i++; return { k: 'block', b }; }
  stmt() {
    const t = this.p, line = t.line, file = t.file; if (this.is('{')) return this.block(); if (this.eat(';')) return { k: 'nop' };
    if (t.t === 'id') switch (t.v) {
      case 'if': { this.i++; this.eat('constexpr'); this.need('('); let init; if (this.isDecl()) { init = this.decl(true); if (this.eat(';')); else { this.need(')'); return { k: 'if', init, c: { k: 'id', n: [init.v[0].n], line, file }, a: this.stmt(), b: this.eat('else') ? this.stmt() : null }; } } const c = this.expr(); this.need(')'); return { k: 'if', init, c, a: this.stmt(), b: this.eat('else') ? this.stmt() : null, line, file }; }
      case 'for': { this.i++; this.need('('); if (this.isDecl()) { const s = this.i, ty = this.type(); if (this.p.t === 'id' && this.is(':', 1)) { const n = this.p.v; this.i += 2; const c = this.expr(); this.need(')'); return { k: 'each', n, ty, c, a: this.stmt() }; } this.i = s; }
        let init = { k: 'nop' }; if (!this.is(';')) init = this.isDecl() ? this.decl(true) : { k: 'expr', e: this.comma() }; this.need(';'); const c = this.is(';') ? null : this.expr(); this.need(';'); const st = this.is(')') ? null : this.comma(); this.need(')'); return { k: 'for', init, c, st, a: this.stmt(), line, file }; }
      case 'while': { this.i++; this.need('('); const c = this.expr(); this.need(')'); return { k: 'for', init: { k: 'nop' }, c, st: null, a: this.stmt(), line, file }; }
      case 'do': { this.i++; const a = this.stmt(); this.need('while'); this.need('('); const c = this.expr(); this.need(')'); this.need(';'); return { k: 'do', a, c }; }
      case 'switch': { this.i++; this.need('('); const c = this.expr(); this.need(')'); this.need('{'); const cs = []; while (!this.eat('}')) { if (this.eat('case')) { cs.push({ v: this.tern(), b: [] }); this.need(':'); } else if (this.eat('default')) { cs.push({ v: null, b: [] }); this.need(':'); } else cs[cs.length - 1].b.push(this.stmt()); } return { k: 'switch', c, cs }; }
      case 'return': { this.i++; const e = this.is(';') ? null : this.expr(); this.need(';'); return { k: 'return', e }; }
      case 'break': case 'continue': this.i++; this.need(';'); return { k: t.v };
      case 'delete': case 'throw': case 'using': case 'typedef': case 'goto': while (!this.eat(';')) this.i++; return { k: 'nop' };
      case 'try': { this.i++; const b = this.block(); while (this.eat('catch')) { this.skipTo('(', ')'); this.block(); } return b; }
      case 'enum': this.enum_(); return { k: 'nop' };
    }
    if (this.isDecl()) { const d = this.decl(); return d; }
    const e = this.comma(); this.need(';'); return { k: 'expr', e, line, file };
  }
  enum_() { while (!this.is('{') && !this.is(';')) this.i++; if (this.eat(';')) return; this.i++; let last = null, n = 0n; while (!this.eat('}')) { const id = this.p.v; this.i++; if (this.eat('=')) { last = this.tern(); n = 0n; } this.prog.enums.push({ n: id, e: last, off: n++ }); this.eat(','); } while (!this.eat(';')) this.i++; }
  decl(noSemi) {
    const line = this.p.line, file = this.p.file, ty = this.type(), v = [];
    if (this.is('[')) { this.i++; const ns = []; while (!this.eat(']')) { if (this.p.t === 'id') ns.push(this.p.v); this.i++; } this.need('='); const e = this.expr(); this.need(';'); return { k: 'destr', ns, e }; }
    do {
      const d = { ty: { ...ty }, line, file, dims: [] }; while (this.is('*') || this.is('&') || this.is('const')) { if (this.is('*')) d.ty.ptr = true; if (this.is('&')) d.ty.ref = true; this.i++; }
      d.n = this.p.v; this.i++; while (this.eat('[')) { d.dims.push(this.is(']') ? null : this.expr()); this.need(']'); }
      if (this.eat('=')) d.e = this.tern(); else if (this.is('(')) { this.i++; d.args = this.args(')'); } else if (this.is('{')) d.init = this.brace();
      v.push(d);
    } while (this.eat(',')); if (!noSemi) this.need(';'); return { k: 'decl', v };
  }
  brace() { this.need('{'); return { k: 'list', a: this.args('}') }; }
  args(end) { const a = []; while (!this.eat(end)) { a.push(this.is('{') ? this.brace() : this.tern()); if (!this.is(end)) this.need(','); } return a; }
  comma() { let e = this.expr(); while (this.eat(',')) e = { k: 'comma', a: e, b: this.expr() }; return e; }
  expr() { return this.tern(); }
  tern() {
    const a = this.bin(1), t = this.p;
    if (this.eat('?')) { const b = this.tern(); this.need(':'); return { k: '?', a, b, c: this.tern() }; }
    if (t?.t === 'op' && /^([-+*\/%&|^]|<<|>>)?=$/.test(t.v)) { this.i++; return { k: 'asg', o: t.v.slice(0, -1), a, b: this.is('{') ? this.brace() : this.tern(), line: t.line, file: t.file }; }
    return a;
  }
  bin(min) { let a = this.un(); for (;;) { const t = this.p, r = t?.t === 'op' && BIN[t.v]; if (!r || r < min) return a; this.i++; let o = t.v; a = { k: 'bin', o, a, b: this.bin(r + 1), line: t.line, file: t.file }; } }
  un() {
    const t = this.p; if (!t) this.need('expression');
    if (t.t === 'op') { if (['-', '+', '!', '~', '*', '&', '++', '--'].includes(t.v)) { this.i++; return { k: 'un', o: t.v, a: this.un(), line: t.line, file: t.file }; }
      if (t.v === '(') { const s = this.i; this.i++; const ty = this.type(); if (ty && this.is(')') && (PRIM.has(ty.name) || ty.ptr) && (this.k[this.i + 1]?.t !== 'op' || this.is('(', 1) || this.is('-', 1))) { this.i++; return { k: 'cast', ty, a: this.un() }; } this.i = s; } }
    if (t.t === 'id' && t.v === 'new') { this.i++; if (this.is('(')) this.skipTo('(', ')'); const ty = this.type(); if (this.eat('[')) { const n = this.expr(); this.need(']'); let init = null; if (this.is('{')) init = this.brace(); return { k: 'newarr', ty, n, init }; } const a = this.eat('(') ? this.args(')') : this.is('{') ? this.brace().a : []; return { k: 'new', c: ty.name, a, line: t.line, file: t.file }; }
    if (t.t === 'id' && t.v === 'sizeof') { this.i++; this.skipTo('(', ')'); return { k: 'lit', v: 8n }; }
    return this.post(this.prim());
  }
  prim() {
    const t = this.p; this.i++;
    if (t.t === 'num' || t.t === 'str') return { k: 'lit', v: t.v };
    if (t.v === '(') { const e = this.comma(); this.need(')'); return e; }
    if (t.v === '[') { this.i--; this.skipTo('[', ']'); const ps = this.is('(') ? this.params() : []; while (!this.is('{')) this.i++; return { k: 'lambda', f: { ps, body: this.block() } }; }
    if (t.v === '{') { this.i--; return this.brace(); }
    if (t.v === '::') return this.prim();
    if (t.t === 'id') { if (t.v === 'true' || t.v === 'false') return { k: 'lit', v: t.v === 'true' }; if (t.v === 'nullptr' || t.v === 'NULL') return { k: 'lit', v: null }; if (t.v === 'this') return { k: 'this' };
      const n = [t.v]; let tpl = null; for (;;) { if (this.is('<') && TPL.has(n[n.length - 1])) { const s = this.i, a = this.angle(); if (a === null || !(this.is('(') || this.is('{') || this.is('::'))) { this.i = s; break; } tpl = a; } if (this.is('::') && this.k[this.i + 1]?.t === 'id') { n.push(this.k[this.i + 1].v); this.i += 2; } else break; }
      if (this.is('{') && (/^G4[A-Z]/.test(n[n.length - 1]) || TPL.has(n[n.length - 1]))) return { k: 'call', f: { k: 'id', n, tpl }, a: this.brace().a, brace: true, line: t.line, file: t.file };
      return { k: 'id', n, tpl, line: t.line, file: t.file }; }
    this.i--; this.need('expression');
  }
  post(e) { for (;;) { const t = this.p; if (this.eat('(')) e = { k: 'call', f: e, a: this.args(')'), line: t.line, file: t.file }; else if (this.eat('[')) { const i = this.expr(); this.need(']'); e = { k: 'idx', a: e, i, line: t.line, file: t.file }; } else if (this.eat('.') || this.eat('->')) { this.eat('template'); if (this.eat('~')); const n = this.p.v; this.i++; if (this.is('<') && TPL.has(n)) this.angle(); e = { k: 'mem', a: e, n, line: t.line, file: t.file }; } else if (this.is('++') || this.is('--')) { this.i++; e = { k: 'pf', o: t.v, a: e }; } else return e; } }
  params() { this.need('('); const ps = []; while (!this.eat(')')) { if (this.eat('...')) continue; const ty = this.type(); if (!ty) { this.i++; continue; } const q = { ty, n: null }; if (this.p.t === 'id') { q.n = this.p.v; this.i++; } while (this.eat('[')) { while (!this.eat(']')) this.i++; q.ty.ptr = true; } if (this.eat('=')) q.d = this.is('{') ? this.brace() : this.tern(); if (this.is('(')) this.skipTo('(', ')'); if (this.is('(')) this.skipTo('(', ')'); ps.push(q); this.eat(','); } return ps; }
  func(n, ret, cls) { // at '('
    const f = { n, cls, ps: this.params(), ret, inits: [] };
    while (this.p && !this.is('{') && !this.is(';') && !this.is(':') && !this.is('=')) { if (this.is('(')) this.skipTo('(', ')'); else this.i++; }
    if (this.eat('=')) { while (!this.eat(';')) this.i++; return this.prog.add(f); } if (this.eat(';')) return this.prog.add(f);
    if (this.eat(':')) do { const m = this.type().name, br = this.is('{'); this.i++; f.inits.push({ m, a: this.args(br ? '}' : ')') }); } while (this.eat(','));
    f.body = this.block(); this.prog.add(f);
  }
  top(cls) {
    while (this.p && !this.is('}')) { const s = this.i; try { this.item(cls); } catch (e) { if (!e.syntax && !(e instanceof TypeError)) throw e; this.prog.warn('Skipped a part this reader does not understand: ' + (e.syntax ? e.message : `${this.k[s].file}, line ${this.k[s].line}`)); this.i = s; let d = 0; while (this.p) { if (this.is('{')) d++; if (this.is('}')) { if (!d) break; if (--d === 0) { this.i++; this.eat(';'); break; } } if (!d && this.is(';')) { this.i++; break; } this.i++; } } if (this.i === s) this.i++; }
  }
  item(cls) {
    if (this.eat(';')) return; const t = this.p;
    if (/^(public|private|protected)$/.test(t.v)) { this.i++; this.eat(':'); return; }
    if (t.v === 'inline' && this.is('namespace', 1)) this.i++;
    if (t.v === 'namespace') { this.i++; while (!this.is('{') && !this.is(';') && this.p) this.i++; if (this.eat(';')) return; this.i++; this.top(null); this.need('}'); return; }
    if (t.v === 'extern' && this.k[this.i + 1]?.t === 'str') { this.i += 2; if (this.eat('{')) { this.top(null); this.need('}'); } return; }
    if (t.v === 'using' || t.v === 'typedef' || t.v === 'friend') { while (!this.eat(';')) this.i++; return; }
    if (t.v === 'template') { this.i++; this.angle(); return; }
    if (t.v === 'enum') return this.enum_();
    if ((t.v === 'class' || t.v === 'struct')) { let j = this.i + 1; while (this.k[j] && !['{', ';', '(', '='].includes(this.k[j].v)) j++; if (this.k[j]?.v === ';' ) { const isVar = j - this.i > 2; if (!isVar) { this.i = j + 1; return; } } if (this.k[j]?.v === '{') { const h = this.k.slice(this.i + 1, j).filter(q => q.t === 'id'), c = this.k.slice(this.i + 1, j).findIndex(q => q.v === ':'), nm = (c < 0 ? h.filter(q => q.v !== 'final').pop() : this.k[this.i + c]).v, C = this.prog.cls(nm); if (c >= 0) C.bases = h.slice(1).map(q => q.v).filter(v => !/^(public|private|protected|virtual|final)$/.test(v)); this.i = j + 1; this.top(nm); this.need('}'); while (!this.eat(';')) this.i++; return; } }
    // function or variable: look for what follows the declared name
    let j = this.i, d = 0; for (; this.k[j]; j++) { const v = this.k[j].v, op = this.k[j].t === 'op'; if (!op) continue; if (v === '<' ) d++; else if (v === '>') d--; else if (d <= 0 && (v === '(' || v === '=' || v === ';' || v === '{' || v === '[')) break; }
    const o = this.k[j]?.v;
    if (o === '(' || this.k.slice(this.i, j).some(q => q.v === 'operator')) {
      if (this.k.slice(this.i, j).some(q => q.v === 'operator')) { while (!this.is('(')) this.i++; this.skipTo('(', ')'); while (!this.is('{') && !this.is(';')) this.i++; this.is('{') ? this.skipTo('{', '}') : this.i++; return; }
      let q = j - 1, name = [this.k[q].v]; if (this.k[q - 1]?.v === '~') { this.i = j; this.skipTo('(', ')'); while (!this.is('{') && !this.is(';')) this.i++; this.is('{') ? this.skipTo('{', '}') : this.i++; return; }
      while (this.k[q - 1]?.v === '::') { name.unshift(this.k[q - 2].v); q -= 2; }
      // "G4Box b(1*cm, ...)" at file scope is a variable, not a function
      const c = name.length > 1 ? name[name.length - 2] : cls; this.i = j; return this.func(name[name.length - 1], null, c);
    }
    const dcl = this.fixStatic(cls); if (cls) this.prog.cls(cls).members.push(...dcl.v); else this.prog.globals.push(dcl);
  }
  fixStatic() { // "Type* Class::member = value;" -> drop the qualifier
    let j = this.i; while (this.k[j] && !['=', ';', '{', '['].includes(this.k[j].v)) j++; if (this.k[j - 2]?.v === '::' && this.k[j - 1]?.t === 'id') this.k.splice(j - 3, 2); return this.decl();
  }
}

// ---------- values ----------
class Unk { constructor(why) { this.why = why; } }
class Ref { constructor(v, ty) { this.v = v; this.ty = ty; } }
class Obj { constructor(cls, d) { this.cls = cls; Object.assign(this, d); } }
const isVec = v => v instanceof THREE.Vector3, isMat = v => v instanceof THREE.Matrix4, isNum = v => typeof v === 'number' || typeof v === 'bigint' || typeof v === 'boolean';
const N = v => isNum(v) ? Number(v) : v instanceof Unk ? NaN : NaN;
const BREAK = { b: 1 }, CONT = { c: 1 };
class Return { constructor(v) { this.v = v; } }
const INTS = /^(int|G4int|G4long|size_t|long|unsigned|short|int64_t|uint32_t|int32_t|G4ulong|EAxis)$/, DBL = /^(double|float|G4double|G4float)$/;
const AX = { kXAxis: 'kXAxis', kYAxis: 'kYAxis', kZAxis: 'kZAxis', kRho: 'kRho', kPhi: 'kPhi', kUndefined: 'kUndefined' };
const MF = { sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: Math.atan2, sqrt: Math.sqrt, cbrt: Math.cbrt, exp: Math.exp, log: Math.log, log10: Math.log10, pow: Math.pow, floor: Math.floor, ceil: Math.ceil, round: Math.round, hypot: Math.hypot, fmod: (a, b) => a % b, fabs: Math.abs, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, trunc: Math.trunc, G4Exp: Math.exp, G4Log: Math.log, G4Pow: Math.pow, fmin: Math.min, fmax: Math.max };
const COL = { White: '#ffffff', Gray: '#808080', Grey: '#808080', Black: '#000000', Brown: '#734019', Red: '#ff0000', Green: '#00ff00', Blue: '#0000ff', Cyan: '#00ffff', Magenta: '#ff00ff', Yellow: '#ffff00' };
const S = { // constructor arguments after the name -> solid fields
  G4Box: ['Box', 'dx dy dz'], G4Tubs: ['Tubs', 'rmin rmax dz sphi dphi'], G4Cons: ['Cons', 'rmin1 rmax1 rmin2 rmax2 dz sphi dphi'], G4Orb: ['Orb', 'r'], G4Sphere: ['Sphere', 'rmin rmax sphi dphi stheta dtheta'], G4Torus: ['Torus', 'rmin rmax rtor sphi dphi'],
  G4Trd: ['Trd', 'dx1 dx2 dy1 dy2 dz'], G4Para: ['Para', 'dx dy dz alpha theta phi'], G4EllipticalTube: ['EllipticalTube', 'dx dy dz'], G4Ellipsoid: ['Ellipsoid', 'ax by cz zcut1 zcut2'], G4EllipticalCone: ['EllipticalCone', 'dx dy zmax zcut'], G4Paraboloid: ['Paraboloid', 'dz r1 r2'], G4Hype: ['Hype', 'rmin rmax stin stout dz'],
};
const SETTERS = { XHalfLength: 'dx', YHalfLength: 'dy', ZHalfLength: 'dz', InnerRadius: 'rmin', OuterRadius: 'rmax', StartPhiAngle: 'sphi', DeltaPhiAngle: 'dphi', Radius: 'r', RMin: 'rmin', RMax: 'rmax', Rmin: 'rmin', Rmax: 'rmax', Rtor: 'rtor', SPhi: 'sphi', DPhi: 'dphi', InnerRadiusMinusZ: 'rmin1', OuterRadiusMinusZ: 'rmax1', InnerRadiusPlusZ: 'rmin2', OuterRadiusPlusZ: 'rmax2', XHalfLength1: 'dx1', XHalfLength2: 'dx2', YHalfLength1: 'dy1', YHalfLength2: 'dy2', StartThetaAngle: 'stheta', DeltaThetaAngle: 'dtheta', Dx: 'dx', Dy: 'dy', Dz: 'dz' };

// ---------- program ----------
class Program {
  constructor() { this.funcs = []; this.classes = {}; this.globals = []; this.enums = []; this.warnings = new Set(); this.mats = {}; this.lvs = []; this.pvs = []; this.na = []; this.steps = 0; this.G = new Map(); this.depth = 0; }
  warn(s) { this.warnings.add(s); }
  cls(n) { return this.classes[n] ||= { name: n, members: [], bases: [] }; }
  add(f) { this.funcs.push(f); if (f.cls) this.cls(f.cls); }
  find(cls, n, args) {
    const arity = f => { const pr = this.funcs.find(g => g !== f && g.cls === f.cls && g.n === f.n && g.ps.length === f.ps.length && g.ps.some(p => p.d)); f.ps.forEach((p, i) => { if (!p.d && pr?.ps[i].d) p.d = pr.ps[i].d; }); return args.length <= f.ps.length && args.length >= f.ps.filter(p => !p.d).length; };
    const typed = f => f.ps.every((p, i) => { const a = args[i]; return !(a instanceof Obj && a.solid && /^G4/.test(p.ty.name)) || p.ty.name === a.cls || p.ty.name === 'G4VSolid'; });
    const c = this.funcs.filter(f => f.body && f.n === n && (f.cls || null) === (cls || null) && arity(f)).filter(typed); if (c.length) return c[0];
    if (cls) for (const b of this.classes[cls]?.bases || []) { const r = this.find(b, n, args); if (r) return r; } return null;
  }
  has(cls, n) { return this.funcs.some(f => f.cls === cls && f.n === n && f.body) || (this.classes[cls]?.bases || []).some(b => this.has(b, n)); }

  // --- execution ---
  tick() { if (++this.steps > 2e7) throw new Error('This detector code ran too long, so reading stopped.'); }
  lookup(n, s) { for (let e = s; e; e = e.up) if (e.m.has(n)) return e.m.get(n); const t = s?.self; if (t?.f?.has(n)) return t.f.get(n); return this.G.get(n); }
  scope(up, self = up?.self) { return { m: new Map(), up, self }; }
  copy(v) { return isVec(v) || isMat(v) ? v.clone() : Array.isArray(v) ? v.map(x => this.copy(x)) : v; }
  coerce(v, ty) { if (!ty || ty.ptr) return v; if (INTS.test(ty.name)) return typeof v === 'number' ? (Number.isFinite(v) ? BigInt(Math.trunc(v)) : v) : typeof v === 'boolean' ? BigInt(v) : v; if (DBL.test(ty.name)) return isNum(v) ? Number(v) : v; if (/bool$/.test(ty.name)) return isNum(v) ? !!v : v; return v; }
  store(v, ty) { return ty && (ty.ptr || ty.ref) ? v : this.coerce(ty?.name === 'auto' ? v : this.copy(v), ty); }
  call(f, args, self, refs = []) {
    if (++this.depth > 200) { this.depth--; return new Unk('a recursive call'); }
    const s = this.scope(null, self); f.ps.forEach((p, i) => { let v = i < args.length ? args[i] : p.d ? this.ev(p.d, s) : undefined; if (p.n) s.m.set(p.n, p.ty.ref && refs[i] ? refs[i] : new Ref(this.store(v, p.ty), p.ty)); });
    for (const q of f.inits) { const r = self?.f?.get(q.m); const a = q.a.map(e => this.ev(e, s)); if (r) r.v = a.length ? this.make(r.ty, a, false) : r.v; else if (this.classes[q.m]) this.initClass(self, q.m, a); }
    let r; try { r = this.ex(f.body, s); } finally { this.depth--; } return r instanceof Return ? this.coerce(r.v, f.ret) : undefined;
  }
  make(ty, a, list) { // direct initialisation of a declared type
    if (!ty) return a[0]; if (ty.ptr || ty.ref) return a[0]; if (INTS.test(ty.name) || DBL.test(ty.name) || /bool$/.test(ty.name)) return a.length ? this.coerce(a[0], ty) : this.coerce(0n, ty);
    if (ty.name === 'auto') return a[0]; if (/^(vector|array|list|set|initializer_list)$/.test(ty.name)) return this.vector(ty, a, list); if (/^(unique_ptr|shared_ptr)$/.test(ty.name)) return a[0] ?? null; return this.construct(ty.name, a);
  }
  vector(ty, a, list) { const el = (ty?.tpl || '').split(',')[0].trim(), e = { name: el.replace(/^.*:: ?/, '').split(' ')[0], ptr: /\*/.test(el) }; if (list) return a.map(v => this.coerce(Array.isArray(v) && /^G4(TwoVector|ThreeVector)$/.test(e.name) ? this.construct(e.name, v) : v, e)); if (a.length === 1 && Array.isArray(a[0])) return [...a[0]]; if (a.length && isNum(a[0])) return Array.from({ length: Number(a[0]) }, () => a.length > 1 ? this.copy(this.coerce(a[1], e)) : this.zero(e)); return ty?.name === 'array' ? Array.from({ length: Number((ty.tpl || '').split(',')[1]) || 0 }, () => this.zero(e)) : []; }
  zero(ty) { return ty.ptr ? null : INTS.test(ty.name) ? 0n : DBL.test(ty.name) ? 0 : /bool$/.test(ty.name) ? false : /String$|^string$/.test(ty.name) ? '' : this.make(ty, []); }
  initClass(self, c, args) { const C = this.classes[c]; for (const m of C.members) if (!self.f.has(m.n)) { const r = new Ref(m.ty.ptr ? null : undefined, m.ty); self.f.set(m.n, r); r.v = this.declVal(m, this.scope(null, self), true); if (r.v === undefined) r.v = new Unk(m.n); }
    const k = this.find(c, c, args); if (k) this.call(k, args, self); else for (const b of C.bases) if (this.classes[b]) this.initClass(self, b, []); return self; }
  inst(c, args) { const o = new Obj(c, { f: new Map(), user: true }); const all = b => { for (const q of this.classes[b]?.bases || []) if (this.classes[q]) { all(q); for (const m of this.classes[q].members) if (!o.f.has(m.n)) { const r = new Ref(null, m.ty); o.f.set(m.n, r); r.v = this.declVal(m, this.scope(null, o), true); } } }; all(c); return this.initClass(o, c, args); }
  declVal(d, s, member) {
    if (d.dims.length) { const mk = (i) => { if (i === d.dims.length) return this.zero(d.ty); const n = d.dims[i] ? N(this.ev(d.dims[i], s)) : 0; return Array.from({ length: Math.min(1e6, n || 0) }, () => mk(i + 1)); }; const src = d.e || d.init; if (src) { const l = this.ev(src, s), fix = v => Array.isArray(v) ? v.map(fix) : this.coerce(v, d.ty); const out = mk(0); if (Array.isArray(l)) { fix(l).forEach((v, i) => { out[i] = v; }); } return out; } return mk(0); }
    if (d.e) { const v = this.ev(d.e, s); return Array.isArray(v) && d.e.k === 'list' ? this.make(d.ty, v, true) : /^(string|G4String)$/.test(d.ty.name) || !(this.classes[d.ty.name] && !d.ty.ptr) ? this.store(v, d.ty) : v; }
    if (d.args) return this.make(d.ty, d.args.map(e => this.ev(e, s)), false); if (d.init) { const a = this.ev(d.init, s); return a.length === 0 && d.ty.ptr ? null : this.make(d.ty, a, true); }
    if (d.ty.ptr) return member ? null : new Unk(d.n); return INTS.test(d.ty.name) || DBL.test(d.ty.name) ? new Unk(d.n) : this.zero(d.ty);
  }
  truth(v) { return v instanceof Unk ? false : !!v; }
  ex(n, s) {
    this.tick();
    switch (n.k) {
      case 'block': { const b = this.scope(s); for (const q of n.b) { const r = this.ex(q, b); if (r) return r; } return; }
      case 'nop': return; case 'expr': this.ev(n.e, s); return;
      case 'decl': for (const d of n.v) { if (d.ty.ref && d.e) { const r = this.lv(d.e, s); if (r) { s.m.set(d.n, r); continue; } } const key = d.ty.stat && d; if (key && d.saved) { s.m.set(d.n, d.saved); continue; } const r = new Ref(this.declVal(d, s), d.ty); if (key) d.saved = r; s.m.set(d.n, r); } return;
      case 'destr': { const v = this.ev(n.e, s); n.ns.forEach((k, i) => s.m.set(k, new Ref(Array.isArray(v) ? v[i] : new Unk(k)))); return; }
      case 'if': { const b = this.scope(s); if (n.init) this.ex(n.init, b); const c = this.ev(n.c, b); if (c instanceof Unk && n.line) this.warn(`${n.file}, line ${n.line}: this condition depends on ${c.why}, which is not in the opened files. The code that depends on it is left out.`); if (c instanceof Unk) return; return this.truth(c) ? this.ex(n.a, b) : n.b ? this.ex(n.b, b) : undefined; }
      case 'for': { const b = this.scope(s); this.ex(n.init, b); for (;;) { const c = n.c ? this.ev(n.c, b) : true; if (c instanceof Unk && n.line) this.warn(`${n.file}, line ${n.line}: this loop depends on ${c.why}, which is not in the opened files, so its volumes are missing.`); if (!this.truth(c)) break; const r = this.ex(n.a, b); if (r === BREAK) break; if (r instanceof Return) return r; if (n.st) this.ev(n.st, b); this.tick(); } return; }
      case 'do': do { const r = this.ex(n.a, s); if (r === BREAK) break; if (r instanceof Return) return r; } while (this.truth(this.ev(n.c, s))); return;
      case 'each': { const c = this.ev(n.c, s); if (Array.isArray(c)) for (let i = 0; i < c.length; i++) { const b = this.scope(s); b.m.set(n.n, n.ty.ref ? this.elem(c, i) : new Ref(this.store(c[i], n.ty), n.ty)); const r = this.ex(n.a, b); if (r === BREAK) break; if (r instanceof Return) return r; } return; }
      case 'switch': { const v = this.ev(n.c, s); let i = n.cs.findIndex(c => c.v && this.eq(this.ev(c.v, s), v)); if (i < 0) i = n.cs.findIndex(c => !c.v); const b = this.scope(s); if (i >= 0) for (; i < n.cs.length; i++) for (const q of n.cs[i].b) { const r = this.ex(q, b); if (r === BREAK) return; if (r) return r; } return; }
      case 'return': return new Return(n.e ? this.ev(n.e, s) : undefined); case 'break': return BREAK; case 'continue': return CONT;
    }
  }
  eq(a, b) { return isNum(a) && isNum(b) ? Number(a) === Number(b) : (a ?? null) === (b ?? null); }
  elem(a, i) { return { get v() { return a[i]; }, set v(x) { a[i] = x; }, ty: null }; }
  lv(n, s) {
    if (n.k === 'id') return this.lookup(n.n[n.n.length - 1], s) || null;
    if (n.k === 'idx') { const a = this.ev(n.a, s), i = this.ev(n.i, s); if (Array.isArray(a) && isNum(i)) { const j = Number(i); return this.elem(a, j); } if (isVec(a)) { const k = 'xyz'[Number(i)]; return { get v() { return a[k]; }, set v(x) { a[k] = Number(x); } }; } if (a instanceof Map) return { get v() { return a.has(i) ? a.get(i) : new Unk('a map entry'); }, set v(x) { a.set(i, x); } }; return null; }
    if (n.k === 'mem') { const a = this.ev(n.a, s); if (a instanceof Obj && a.f?.has(n.n)) return a.f.get(n.n); return null; }
    if (n.k === 'un' && n.o === '*') { const r = this.lv(n.a, s), o = this.ev(n.a, s); if (isMat(o) || isVec(o)) return { get v() { return o; }, set v(x) { if (isMat(x) || isVec(x)) o.copy(x); } }; return r; }
    return null;
  }
  ev(n, s) {
    this.tick();
    switch (n.k) {
      case 'lit': return n.v; case 'this': return s.self; case 'list': return n.a.map(e => this.ev(e, s)); case 'comma': this.ev(n.a, s); return this.ev(n.b, s); case 'lambda': return new Obj('lambda', { fn: n.f, sc: s });
      case 'id': return this.name(n, s);
      case '?': { const c = this.ev(n.a, s); if (c instanceof Unk) return c; return this.truth(c) ? this.ev(n.b, s) : this.ev(n.c, s); }
      case 'cast': return this.coerce(this.ev(n.a, s), n.ty);
      case 'un': return this.unary(n, s);
      case 'pf': { const r = this.lv(n.a, s); if (!r || !isNum(r.v)) return new Unk('a counter'); const o = r.v, one = typeof o === 'bigint' ? 1n : 1; r.v = n.o === '++' ? o + one : o - one; return o; }
      case 'bin': { if (n.o === '&&') { const a = this.ev(n.a, s); if (!(a instanceof Unk) && !this.truth(a)) return false; const b = this.ev(n.b, s); return !(b instanceof Unk) && !this.truth(b) ? false : a instanceof Unk ? a : b instanceof Unk ? b : true; } if (n.o === '||') { const a = this.ev(n.a, s); if (this.truth(a)) return true; const b = this.ev(n.b, s); return this.truth(b) || (a instanceof Unk ? a : b instanceof Unk ? b : false); } return this.bin(n.o, this.ev(n.a, s), this.ev(n.b, s)); }
      case 'asg': { let v = this.ev(n.b, s); const r = this.lv(n.a, s); if (n.o) v = this.bin(n.o, r ? r.v : this.ev(n.a, s), v); if (r) { if (n.b.k === 'list' && r.ty) v = this.make(r.ty, v, true); r.v = this.store(v, r.ty || { name: '' }); } return v; }
      case 'idx': { const r = this.lv(n, s); if (r) { const v = r.v; return v === undefined ? new Unk(`an array element outside its size (${n.file}, line ${n.line})`) : v; } const a = this.ev(n.a, s); return a instanceof Unk ? a : new Unk('an array element'); }
      case 'mem': { const a = this.ev(n.a, s); if (a instanceof Obj && a.f?.has(n.n)) return a.f.get(n.n).v; if (Array.isArray(a)) { if (n.n === 'first') return a[0]; if (n.n === 'second') return a[1]; } return a instanceof Unk ? a : new Unk(`"${n.n}"`); }
      case 'new': return this.construct(n.c, n.a.map(e => this.ev(e, s)), n);
      case 'newarr': { const k = N(this.ev(n.n, s)); const l = n.init ? this.ev(n.init, s) : []; return Array.from({ length: Math.min(1e6, k || 0) }, (_, i) => i < l.length ? this.coerce(l[i], n.ty) : this.zero(n.ty)); }
      case 'call': return this.invoke(n, s);
    }
    return new Unk('an expression');
  }
  name(n, s) {
    const l = n.n[n.n.length - 1], q = n.n.length > 1 ? n.n[n.n.length - 2] : null; const r = this.lookup(l, s); if (r) return r.v === undefined ? new Unk(`"${l}"`) : r.v;
    if (l in AX) return AX[l]; if (l === 'G4cout' || l === 'G4cerr' || l === 'cout' || l === 'cerr') return new Unk('printing'); if (l === 'G4endl' || l === 'endl') return '\n';
    if (l in CONSTS && l !== 'e') return CONSTS[l]; if (l in UNITS && (q === null || q === 'CLHEP')) return UNITS[l];
    if (this.funcs.some(f => f.n === l)) return new Obj('fn', { n: l }); if (q && /max/i.test(l)) return Number.MAX_VALUE; return new Unk(`"${n.n.join('::')}"`);
  }
  unary(n, s) {
    if (n.o === '&') return this.ev(n.a, s); if (n.o === '*') { const v = this.ev(n.a, s); return Array.isArray(v) ? v[0] : v; }
    if (n.o === '++' || n.o === '--') { const r = this.lv(n.a, s); if (!r || !isNum(r.v)) return new Unk('a counter'); const one = typeof r.v === 'bigint' ? 1n : 1; return r.v = n.o === '++' ? r.v + one : r.v - one; }
    const v = this.ev(n.a, s); if (v instanceof Unk) return v; if (n.o === '!') return !this.truth(v); if (n.o === '-') return isVec(v) ? v.clone().negate() : isNum(v) ? (typeof v === 'boolean' ? -Number(v) : -v) : new Unk('a value'); return v;
  }
  bin(o, a, b) {
    if (a instanceof Unk && !(o === '==' || o === '!=')) return a; if (b instanceof Unk) return b; if (a instanceof Unk) return a;
    if (typeof a === 'string' || typeof b === 'string') { if (o === '+') return String(a) + String(b); if (o === '<<') return new Unk('printing'); }
    if (o === '==') return this.eq(a, b) || (isVec(a) && isVec(b) && a.equals(b)); if (o === '!=') return !this.bin('==', a, b);
    if (isVec(a) && isVec(b)) return o === '+' ? a.clone().add(b) : o === '-' ? a.clone().sub(b) : o === '*' ? a.dot(b) : new Unk('a vector sum');
    if (isVec(a) && isNum(b)) return o === '*' ? a.clone().multiplyScalar(N(b)) : o === '/' ? a.clone().divideScalar(N(b)) : new Unk('a vector sum'); if (isNum(a) && isVec(b)) return b.clone().multiplyScalar(N(a));
    if (isMat(a) && isMat(b)) return a.clone().multiply(b); if (isMat(a) && isVec(b)) return b.clone().applyMatrix4(a);
    if (!isNum(a) || !isNum(b)) return new Unk('a value this reader cannot combine');
    if (typeof a === 'boolean') a = BigInt(a); if (typeof b === 'boolean') b = BigInt(b); if (typeof a !== typeof b) { a = Number(a); b = Number(b); }
    switch (o) { case '+': return a + b; case '-': return a - b; case '*': return a * b; case '/': return typeof a === 'bigint' && b === 0n ? new Unk('a division by zero') : a / b; case '%': return typeof a === 'bigint' && b === 0n ? new Unk('a division by zero') : a % b; case '<': return a < b; case '>': return a > b; case '<=': return a <= b; case '>=': return a >= b; case '&': return BigInt(a) & BigInt(b); case '|': return BigInt(a) | BigInt(b); case '^': return BigInt(a) ^ BigInt(b); case '<<': return BigInt(a) << BigInt(b); case '>>': return BigInt(a) >> BigInt(b); }
  }
  invoke(n, s) {
    const f = n.f, args = n.a.map(e => this.ev(e, s)), refs = n.a.map(e => ['id', 'idx', 'mem'].includes(e.k) ? this.lv(e, s) : null);
    if (f.k === 'mem') { const o = this.ev(f.a, s); return this.method(o, f.n, args, refs, n, this.lv(f.a, s)); }
    if (f.k !== 'id') { const v = this.ev(f, s); return v instanceof Obj && v.fn ? this.lam(v, args, refs) : new Unk('a call'); }
    const l = f.n[f.n.length - 1], q = f.n.length > 1 ? f.n[f.n.length - 2] : null;
    const loc = this.lookup(l, s); if (loc?.v instanceof Obj && loc.v.fn) return this.lam(loc.v, args, refs);
    if (s.self) { const m = this.find(q && this.classes[q] ? q : s.self.cls, l, args); if (m) return this.call(m, args, s.self, refs); }
    if (q && this.classes[q]) { const m = this.find(q, l, args); if (m) return this.call(m, args, null, refs); }
    const g = this.find(null, l, args); if (g) return this.call(g, args, null, refs);
    if (/_cast$/.test(l)) return this.coerce(args[0], this.tplType(f.tpl)); if (/^make_(unique|shared)$/.test(l)) return this.construct(this.tplType(f.tpl).name, args, n);
    if (/^(vector|array|list|set)$/.test(l)) return this.vector({ name: l, tpl: f.tpl }, args, n.brace); if (l === 'make_pair' || l === 'pair') return args;
    if (l in MF) { const u = args.find(a => a instanceof Unk); return u || MF[l](...args.map(N)); }
    if (/^(abs|G4abs|max|min|G4max|G4min)$/.test(l)) { const u = args.find(a => a instanceof Unk); if (u) return u; if (/abs/.test(l)) return typeof args[0] === 'bigint' ? (args[0] < 0n ? -args[0] : args[0]) : Math.abs(N(args[0])); const v = args.reduce((a, b) => (/max/.test(l) ? N(b) > N(a) : N(b) < N(a)) ? b : a); return v; }
    if (/^(G4lrint|lrint|G4int|int)$/.test(l)) return isNum(args[0]) ? BigInt(/lrint/.test(l) ? Math.round(N(args[0])) : Math.trunc(N(args[0]))) : args[0]; if (PRIM.has(l) && l !== 'G4String') return this.coerce(args[0], { name: l });
    if (l === 'to_string' || l === 'G4String' || l === 'string') return args[0] instanceof Unk ? args[0] : String(args[0] ?? ''); if (l === 'move' || l === 'forward') return args[0]; if (l === 'sqr') return this.bin('*', args[0], args[0]);
    if (q === 'G4Material') { if (l === 'GetMaterial') return this.mats[args[0]] || new Obj('G4Material', { name: String(args[0]), density: nistDensity(args[0]) }); return new Unk('the material table'); }
    if (q === 'G4VisAttributes' && l === 'GetInvisible') return new Obj('G4VisAttributes', { vis: false }); if ((q === 'G4Colour' || q === 'G4Color') && COL[l]) return new Obj('G4Colour', { hex: COL[l], a: 1 });
    if (q === 'G4UnitDefinition' && l === 'GetValueOf') return UNITS[args[0]] ?? new Unk('a unit'); if (q === 'G4UIcommand' && l === 'ConvertToString') return String(args[0]);
    if (/^G4(Exception|Random)/.test(l)) return new Unk('a random or error call'); if (l === 'G4UniformRand') return new Unk('a random number');
    if (/^(Instance|GetInstance|Get\w*Manager|GetSDMpointer|GetUIpointer|GetPointer|GetTheRealWorld)$/i.test(l) && q) return new Obj(q, {});
    if (q === null && (this.classes[l] || /^(G4|Hep|CLHEP)/.test(l))) return this.construct(l, args, n); if (q === 'CLHEP') return this.construct(l, args, n);
    return new Unk(`${f.n.join('::')}()`);
  }
  tplType(t) { const w = (t || '').replace(/\bconst\b/g, '').trim(); return { name: w.replace(/[*&]/g, '').trim().split(' ').pop().split('::').pop(), ptr: /\*/.test(w) }; }
  lam(v, args, refs) { const s = this.scope(v.sc); v.fn.ps.forEach((p, i) => p.n && s.m.set(p.n, p.ty.ref && refs[i] ? refs[i] : new Ref(this.store(args[i], p.ty), p.ty))); const r = this.ex(v.fn.body, s); return r instanceof Return ? r.v : undefined; }

  // --- Geant4 classes ---
  construct(c, a, n) {
    if (this.classes[c] && (this.funcs.some(f => f.cls === c) || this.classes[c].members.length)) return this.inst(c, a);
    const num = i => N(a[i]);
    switch (c) {
      case 'G4ThreeVector': case 'Hep3Vector': case 'G4Point3D': case 'G4Vector3D': case 'G4Normal3D': if (isVec(a[0])) return a[0].clone(); return this.guard(a, () => new THREE.Vector3(a.length > 0 ? num(0) : 0, a.length > 1 ? num(1) : 0, a.length > 2 ? num(2) : 0));
      case 'G4TwoVector': case 'Hep2Vector': return this.guard(a, () => new THREE.Vector3(num(0) || 0, num(1) || 0, 0));
      case 'G4RotationMatrix': case 'HepRotation': if (!a.length) return new THREE.Matrix4(); if (isMat(a[0])) return a[0].clone(); return this.guard(a, () => { if (isVec(a[0]) && a.length === 3) return new THREE.Matrix4().makeBasis(a[0], a[1], a[2]); if (isVec(a[0])) return new THREE.Matrix4().makeRotationAxis(a[0].clone().normalize(), num(1)); // Euler (phi, theta, psi), CLHEP convention
        const Z = t => new THREE.Matrix4().makeRotationZ(-t), X = t => new THREE.Matrix4().makeRotationX(-t); return Z(num(2)).multiply(X(num(1))).multiply(Z(num(0))); });
      case 'G4RotateX3D': case 'G4RotateY3D': case 'G4RotateZ3D': return this.guard(a, () => new THREE.Matrix4()[{ X: 'makeRotationX', Y: 'makeRotationY', Z: 'makeRotationZ' }[c[8]]](num(0))); case 'G4Rotate3D': return isMat(a[0]) ? a[0].clone() : this.guard(a, () => isVec(a[1]) ? new THREE.Matrix4().makeRotationAxis(a[1].clone().normalize(), num(0)) : new THREE.Matrix4());
      case 'G4Translate3D': return this.guard(a, () => { const v = isVec(a[0]) ? a[0] : new THREE.Vector3(num(0), num(1), num(2)); return new THREE.Matrix4().makeTranslation(v); }); case 'G4TranslateX3D': return new THREE.Matrix4().makeTranslation(num(0), 0, 0); case 'G4TranslateY3D': return new THREE.Matrix4().makeTranslation(0, num(0), 0); case 'G4TranslateZ3D': return new THREE.Matrix4().makeTranslation(0, 0, num(0));
      case 'G4Scale3D': return new THREE.Matrix4().makeScale(num(0), a.length > 1 ? num(1) : num(0), a.length > 2 ? num(2) : num(0)); case 'G4ReflectX3D': return new THREE.Matrix4().makeScale(-1, 1, 1); case 'G4ReflectY3D': return new THREE.Matrix4().makeScale(1, -1, 1); case 'G4ReflectZ3D': return new THREE.Matrix4().makeScale(1, 1, -1);
      case 'G4Transform3D': if (!a.length) return new THREE.Matrix4(); return isMat(a[0]) ? (isVec(a[1]) ? a[0].clone().setPosition(a[1]) : a[1] instanceof Unk ? a[1] : a[0].clone()) : a[0];
      case 'G4String': case 'string': return String(a[0] ?? ''); case 'map': case 'unordered_map': return new Map(); case 'pair': return a;
      case 'G4Colour': case 'G4Color': { const h = i => Math.round(255 * Math.min(1, Math.max(0, i < a.length ? num(i) : 1))).toString(16).padStart(2, '0'); return new Obj('G4Colour', { hex: '#' + h(0) + h(1) + h(2), a: a.length > 3 ? num(3) : 1 }); }
      case 'G4VisAttributes': { const o = new Obj(c, { vis: true }); for (const x of a) { if (typeof x === 'boolean') o.vis = x; if (x?.cls === 'G4Colour') { o.hex = x.hex; o.a = x.a; } if (x?.cls === 'G4VisAttributes') Object.assign(o, x); } return o; }
      case 'G4Material': { const d = a.length >= 4 && typeof a[2] !== 'bigint' && isNum(a[3]) ? num(3) : num(1), m = new Obj(c, { name: String(a[0]), density: d / G_CM3 }); this.mats[m.name] = m; return m; }
      case 'G4LogicalVolume': { const l = new Obj(c, { solid0: a[0], mat: a[1], name: String(a[2] ?? 'volume'), kids: [] }); this.lvs.push(l); if (a[0] instanceof Unk) this.warn(`Volume "${l.name}" uses ${a[0].why} as its shape, which is not in the opened files.`); return l; }
      case 'G4AssemblyVolume': return new Obj(c, { parts: [], imprints: 0 });
      case 'G4PVPlacement': return this.place(a, n);
      case 'G4PVReplica': case 'G4PVDivision': { const p = new Obj(c, { name: String(a[0]), lv: a[1], mother: a[2]?.cls === 'G4PVPlacement' ? a[2].lv : a[2], rep: { axis: a[3], n: num(4), w: num(5), off: a.length > 6 ? num(6) : 0 } }); if (c === 'G4PVDivision') p.div = a.length > 6 ? p.rep : typeof a[4] === 'bigint' ? { axis: a[3], n: num(4), w: 0, off: num(5) } : { axis: a[3], n: 0, w: num(4), off: num(5) }; p.mother?.kids?.push(p); return p; }
      case 'G4PVParameterised': { const p = new Obj(c, { name: String(a[0]), lv: a[1], mother: a[2]?.cls === 'G4PVPlacement' ? a[2].lv : a[2], par: { n: num(4), o: a[5] } }); p.mother?.kids?.push(p); return p; }
      case 'G4ExtrudedSection': case 'ZSection': return { z: num(0), x: a[1]?.x || 0, y: a[1]?.y || 0, scale: a.length > 2 ? num(2) : 1 };
      case 'G4TriangularFacet': case 'G4QuadrangularFacet': { const v = a.filter(isVec).map(q => q.toArray()); if (/RELATIVE/.test(String(a[a.length - 1]?.why))) for (let i = 1; i < v.length; i++) v[i] = v[i].map((x, k) => x + v[0][k]); return new Obj(c, { v }); }
    }
    const sp = this.solid(c, a, n); if (sp) return new Obj(c, { solid: sp, name: String(a[0]) });
    if (/^G4.*(Solid|Tubs|Box|Trap)$/.test(c)) this.warn(`${n ? `${n.file}, line ${n.line}: ` : ''}${c} is not supported, so "${a[0]}" is not drawn.`);
    return new Obj(c, { args: a, name: typeof a[0] === 'string' ? a[0] : c });
  }
  guard(a, f) { return a.find(x => x instanceof Unk) || f(); }
  solid(c, a, n) {
    const bad = a.slice(1).find(x => x instanceof Unk && !/ABSOLUTE/.test(x.why)), num = i => N(a[i]), arr = (v, k) => (Array.isArray(v) ? v : []).slice(0, k).map(N);
    const known = S[c] || /^G4(Trap|Polycone|Polyhedra|GenericPolycone|ExtrudedSolid|CutTubs|Tet|GenericTrap|TwistedBox|TwistedTrd|TwistedTubs|TessellatedSolid|UnionSolid|SubtractionSolid|IntersectionSolid|MultiUnion|DisplacedSolid|ScaledSolid|ReflectedSolid)$/.test(c); if (!known) return null;
    const o = { name: String(a[0]) }; if (bad) return Object.assign(o, { type: 'NA', why: `its size depends on ${bad.why}${n ? ` (${n.file}, line ${n.line})` : ''}, which is not in the opened files` });
    if (S[c]) { const [type, f] = S[c]; o.type = type; f.split(' ').forEach((k, i) => { o[k] = i + 1 < a.length ? num(i + 1) : 0; }); if (c === 'G4Tubs' && a.length < 6) o.dphi = 2 * Math.PI; if (o.dphi > 2 * Math.PI) o.dphi = 2 * Math.PI; return o; }
    const boolT = i => { const r = a[i], t = a[i + 1]; if (r === undefined) return new THREE.Matrix4(); if (isMat(r) && t === undefined) return r.clone(); const m = isMat(r) ? r.clone().invert() : new THREE.Matrix4(); return isVec(t) ? m.setPosition(t) : m; };
    switch (c) {
      case 'G4Trap': if (a.length === 12) return Object.assign(o, { type: 'Trap', dz: num(1), theta: num(2), phi: num(3), dy1: num(4), dx1: num(5), dx2: num(6), alp1: num(7), dy2: num(8), dx3: num(9), dx4: num(10), alp2: num(11) });
        if (a.length === 5) { const [z, y, x, l] = [1, 2, 3, 4].map(num), t = Math.atan(0.5 * (l - x) / y); return Object.assign(o, { type: 'Trap', dz: z / 2, theta: 0, phi: 0, dy1: y / 2, dx1: x / 2, dx2: l / 2, alp1: t, dy2: y / 2, dx3: x / 2, dx4: l / 2, alp2: t }); }
        if (a.length === 6) return Object.assign(o, { type: 'Trd', dx1: num(1), dx2: num(2), dy1: num(3), dy2: num(4), dz: num(5) }); if (a.length === 7) return Object.assign(o, { type: 'Para', dx: num(1), dy: num(2), dz: num(3), alpha: num(4), theta: num(5), phi: num(6) }); return Object.assign(o, { type: 'G4Trap (this form)' });
      case 'G4CutTubs': return Object.assign(o, { type: 'CutTubs', rmin: num(1), rmax: num(2), dz: num(3), sphi: num(4), dphi: Math.min(2 * Math.PI, num(5)), low: a[6]?.toArray?.(), high: a[7]?.toArray?.() });
      case 'G4Polycone': case 'G4GenericPolycone': case 'G4Polyhedra': { const ph = c === 'G4Polyhedra', k = ph ? 1 : 0; Object.assign(o, { type: ph ? 'Polyhedra' : 'Polycone', sphi: num(1), dphi: num(2) || 2 * Math.PI }); if (o.dphi > 2 * Math.PI) o.dphi = 2 * Math.PI; if (ph) o.nsides = num(3); const z = num(3 + k); if (a.length === 7 + k) return Object.assign(o, { z: arr(a[4 + k], z), rmin: arr(a[5 + k], z), rmax: arr(a[6 + k], z) }); const r = arr(a[4 + k], z), h = arr(a[5 + k], z); return Object.assign(o, { rz: r.map((v, i) => [v, h[i]]) }); }
      case 'G4ExtrudedSolid': { const v = p => p?.isVector3 ? [p.x, p.y] : [N(p?.[0]), N(p?.[1])], poly = (a[1] || []).map?.(v) || []; let sec; if (Array.isArray(a[2])) sec = a[2]; else sec = [{ z: -num(2), x: a[3]?.x || 0, y: a[3]?.y || 0, scale: a.length > 4 ? num(4) : 1 }, { z: num(2), x: a[5]?.x || 0, y: a[5]?.y || 0, scale: a.length > 6 ? num(6) : 1 }]; return Object.assign(o, { type: 'Xtru', poly, sections: sec.map(q => Array.isArray(q) ? { z: N(q[0]), x: q[1]?.x || 0, y: q[1]?.y || 0, scale: N(q[2]) } : q) }); }
      case 'G4Tet': return Object.assign(o, { type: 'Tet', v: a.slice(1, 5).map(q => q.toArray?.()) }); case 'G4GenericTrap': return Object.assign(o, { type: 'Arb8', dz: num(1), v: (a[2] || []).map?.(q => [q.x, q.y]) });
      case 'G4TwistedBox': return Object.assign(o, { type: 'TwistedTrd', twist: num(1), dx1: num(2), dx2: num(2), dy1: num(3), dy2: num(3), dz: num(4) }); case 'G4TwistedTrd': return Object.assign(o, { type: 'TwistedTrd', dx1: num(1), dx2: num(2), dy1: num(3), dy2: num(4), dz: num(5), twist: num(6) }); case 'G4TwistedTubs': return Object.assign(o, { type: 'TwistedTubs', twist: num(1), rmin: num(2), rmax: num(3), dz: num(4), dphi: num(5) });
      case 'G4TessellatedSolid': return Object.assign(o, { type: 'Tessellated', facets: [] });
      case 'G4UnionSolid': case 'G4SubtractionSolid': case 'G4IntersectionSolid': if (!a[1]?.solid || !a[2]?.solid) return Object.assign(o, { type: 'Boolean with a missing part' }); return Object.assign(o, { type: 'Boolean', op: c.slice(2, -5).toLowerCase(), a: a[1].solid, b: a[2].solid, matrix: boolT(3) });
      case 'G4MultiUnion': return Object.assign(o, { type: 'MultiUnion', nodes: [] }); case 'G4DisplacedSolid': return Object.assign(o, { type: 'Displaced', a: a[1]?.solid, matrix: boolT(2) }); case 'G4ScaledSolid': case 'G4ReflectedSolid': return Object.assign(o, { type: 'Scaled', a: a[1]?.solid, matrix: a[2] });
    }
  }
  place(a, n) { // both rotation+translation and Transform3D forms, with logical or physical mother
    const active = isMat(a[0]) && !(isVec(a[1]) || a[1] instanceof Unk), r = active ? a.slice(1) : a.slice(2), p = new Obj('G4PVPlacement', { rot: active ? null : a[0], pos: active ? null : a[1], tf: active ? a[0] : null });
    if (typeof r[0] === 'string') { p.name = r[0]; p.lv = r[1]; } else { p.lv = r[0]; p.name = String(r[1] ?? r[0]?.name); } p.mother = r[2]?.cls === 'G4PVPlacement' ? r[2].lv : r[2]; p.copyNo = N(r[4]) || 0;
    const u = [a[0], a[1]].find(x => x instanceof Unk), w = [r[0], r[2]].find(x => x instanceof Unk), at = n ? `${n.file}, line ${n.line}` : ''; if (u) p.na = `its position depends on ${u.why} (${at}), which is not in the opened files`; if (w) this.na.push({ name: p.name, why: `it depends on ${w.why} (${at}), which is not in the opened files`, lost: true });
    this.pvs.push(p); p.mother?.kids?.push(p); return p;
  }
  method(o, m, a, refs, n, self) {
    if (o instanceof Unk) return o; if (o === null || o === undefined) return new Unk('an empty pointer');
    if (o instanceof Obj && o.user) { const f = this.find(o.cls, m, a); if (f) return this.call(f, a, o, refs); return new Unk(`${o.cls}::${m}()`); }
    const x = N(a[0]);
    if (isVec(o)) { switch (m) { case 'x': case 'getX': return o.x; case 'y': case 'getY': return o.y; case 'z': case 'getZ': return o.z; case 'setX': o.x = x; return; case 'setY': o.y = x; return; case 'setZ': o.z = x; return; case 'set': o.set(x, N(a[1]), a.length > 2 ? N(a[2]) : 0); return; case 'mag': case 'r': return o.length(); case 'mag2': return o.lengthSq(); case 'perp': case 'rho': return Math.hypot(o.x, o.y); case 'phi': case 'getPhi': return Math.atan2(o.y, o.x); case 'theta': case 'getTheta': return Math.acos(o.z / o.length()); case 'unit': return o.clone().normalize(); case 'cross': return o.clone().cross(a[0]); case 'dot': return o.dot(a[0]);
      case 'rotateX': case 'rotateY': case 'rotateZ': return o.applyMatrix4(new THREE.Matrix4()['makeRotation' + m[6]](x)); case 'rotate': return isVec(a[0]) ? o.applyAxisAngle(a[0].clone().normalize(), N(a[1])) : isVec(a[1]) ? o.applyAxisAngle(a[1].clone().normalize(), x) : o; case 'transform': return o.applyMatrix4(a[0]); case 'setRThetaPhi': { const [r, t, f] = a.map(N); o.set(r * Math.sin(t) * Math.cos(f), r * Math.sin(t) * Math.sin(f), r * Math.cos(t)); return; } case 'setMag': o.setLength(x); return; case 'setRhoPhiZ': { const [r, f, z] = a.map(N); o.set(r * Math.cos(f), r * Math.sin(f), z); return; } } return new Unk(`a vector's ${m}()`); }
    if (isMat(o)) { switch (m) { case 'rotateX': case 'rotateY': case 'rotateZ': if (!Number.isFinite(x)) o.na = `a rotation on ${n.file}, line ${n.line} depends on ${a[0]?.why}`; return o.premultiply(new THREE.Matrix4()['makeRotation' + m[6]](x)); case 'rotate': return o.premultiply(new THREE.Matrix4().makeRotationAxis((isVec(a[1]) ? a[1] : a[0]).clone().normalize(), N(isVec(a[1]) ? a[0] : a[1]))); case 'inverse': return o.clone().invert(); case 'invert': return o.invert(); case 'transform': return o.premultiply(a[0]); case 'getRotation': return new THREE.Matrix4().extractRotation(o); case 'getTranslation': return new THREE.Vector3().setFromMatrixPosition(o); case 'set': o.copy(this.construct('G4RotationMatrix', a)); return o; case 'rotateAxes': return o.premultiply(new THREE.Matrix4().makeBasis(a[0], a[1], a[2])); } return new Unk(`a rotation's ${m}()`); }
    if (Array.isArray(o)) { switch (m) { case 'emplace_back': if (a.length > 1) { o.push(this.construct(this.tplType(self?.ty?.tpl).name, a)); return; } case 'push_back': case 'insert': if (Array.isArray(a[0]) && self?.ty?.tpl && /^G4/.test(this.tplType(self.ty.tpl).name)) { o.push(this.construct(this.tplType(self.ty.tpl).name, a[0])); return; } o.push(this.copy(a[a.length - 1])); return; case 'size': return BigInt(o.length); case 'at': return o[x] ?? new Unk('an array element'); case 'front': return o[0]; case 'back': return o[o.length - 1]; case 'empty': return !o.length; case 'clear': o.length = 0; return; case 'resize': while (o.length < x) o.push(a.length > 1 ? this.copy(a[1]) : this.zero(this.tplType((self?.ty?.tpl || 'double').split(',')[0]))); o.length = x; return; case 'assign': o.length = 0; for (let i = 0; i < x; i++) o.push(this.copy(a[1])); return; case 'data': return o; case 'reserve': return; } return new Unk(`a list's ${m}()`); }
    if (typeof o === 'string') return /^(c_str|data|str)$/.test(m) ? o : /^(size|length)$/.test(m) ? BigInt(o.length) : m === 'empty' ? !o.length : m === 'substr' ? o.substr(x, a.length > 1 ? N(a[1]) : undefined) : new Unk(`a string's ${m}()`);
    if (!(o instanceof Obj)) return m === 'get' ? o : new Unk(`${m}()`); if (m === 'get') return o;
    if (o.solid) { if (o.solid.type === 'Tessellated' && m === 'AddFacet') { if (a[0]?.v) o.solid.facets.push(a[0].v); return true; } if (o.solid.type === 'MultiUnion' && m === 'AddNode') { o.solid.nodes.push({ solid: a[0].solid, matrix: isMat(a[1]) ? a[1].clone() : new THREE.Matrix4() }); return; } if (m === 'GetName') return o.name; const st = m.match(/^([SG]et)(.+)$/), k = st && SETTERS[st[2]]; if (k && k in o.solid) { if (st[1] === 'Set') { o.solid[k] = x; return; } return o.solid[k]; } if (m === 'Voxelize' || m === 'SetSolidClosed') return; return new Unk(`${o.cls}::${m}()`); }
    switch (o.cls) {
      case 'G4NistManager': if (/^(FindOrBuildMaterial|FindMaterial|BuildMaterialWithNewDensity|ConstructNewGasMaterial|ConstructNewMaterial)$/.test(m)) { const nm = String(a[0]), d = m === 'BuildMaterialWithNewDensity' ? N(a[2]) / G_CM3 : m === 'ConstructNewMaterial' ? N(a[3]) / G_CM3 : nistDensity(nm); return this.mats[nm] ||= new Obj('G4Material', { name: nm, density: d }); } return new Obj(m, { args: a });
      case 'G4Material': if (m === 'GetName') return o.name; if (m === 'GetDensity') return o.density === undefined ? new Unk(`the density of ${o.name}`) : o.density * G_CM3; return;
      case 'G4LogicalVolume': if (m === 'SetVisAttributes') { const v = a[0]; if (v?.cls === 'G4VisAttributes') o.va = v; else if (v?.cls === 'G4Colour') o.va = { vis: true, hex: v.hex, a: v.a }; return; } if (m === 'GetSolid') return o.solid0; if (m === 'GetMaterial') return o.mat; if (m === 'GetName') return o.name; if (m === 'SetMaterial') { o.mat = a[0]; return; } if (m === 'SetSolid') { o.solid0 = a[0]; return; } if (m === 'GetNoDaughters') return BigInt(o.kids.length); if (m === 'GetDaughter') return o.kids[x]; return;
      case 'G4VisAttributes': if (/^SetVisibility$/.test(m)) o.vis = !!a[0]; if (/^SetColou?r$/.test(m)) { const c = a[0]?.cls === 'G4Colour' ? a[0] : this.construct('G4Colour', a); o.hex = c.hex; o.a = c.a; } return;
      case 'G4PVPlacement': case 'G4PVParam': case 'G4PVReplica': case 'G4PVParameterised': if (m === 'SetTranslation') { o.pos = this.copy(a[0]); return; } if (m === 'SetRotation') { o.rot = a[0]; return; } if (m === 'GetTranslation' || m === 'GetObjectTranslation') return o.pos || new THREE.Vector3(); if (m === 'GetLogicalVolume') return o.lv; if (m === 'GetName') return o.name; if (m === 'GetRotation') return o.rot; if (m === 'SetCopyNo') { o.copyNo = x; return; } if (m === 'GetCopyNo') return BigInt(o.copyNo || 0); if (m === 'GetMotherLogical') return o.mother; return;
      case 'G4AssemblyVolume': if (m === 'AddPlacedVolume' || m === 'AddPlacedAssembly') { o.parts.push({ v: a[0], m: isMat(a[1]) && !isVec(a[1]) && a.length === 2 ? a[1].clone() : (isMat(a[2]) ? a[2].clone() : new THREE.Matrix4()).setPosition(isVec(a[1]) ? a[1] : new THREE.Vector3()) }); return; } if (m === 'MakeImprint') { const T = isMat(a[1]) && !isVec(a[2]) ? a[1] : (isMat(a[2]) ? a[2].clone() : new THREE.Matrix4()).setPosition(isVec(a[1]) ? a[1] : new THREE.Vector3()); const put = (as, M) => { for (const q of as.parts) { const W = M.clone().multiply(q.m); if (q.v.cls === 'G4AssemblyVolume') put(q.v, W); else { const p = new Obj('G4PVPlacement', { name: q.v.name, lv: q.v, tf: W, mother: a[0], copyNo: o.imprints }); a[0].kids?.push(p); } } }; o.imprints++; put(o, T); return; } return;
      case 'G4GDMLParser': if (m === 'Read') { this.gdml = String(a[0]); return; } if (m === 'GetWorldVolume') return new Obj('gdmlWorld', { file: this.gdml }); return;
    }
    return new Unk(`${o.cls}::${m}()`);
  }

  // --- to the common geometry model ---
  build(pv) {
    const lvs = new Map(), mat = m => m instanceof Obj && m.name ? { name: m.name, density: m.density } : { name: 'NA' };
    const LV = l => { let v = lvs.get(l); if (v) return v; lvs.set(l, v = { name: l.name, solid: l.solid0?.solid, material: mat(l.mat), children: [] }); if (l.va) { if (l.va.vis === false) v.hidden = true; if (l.va.hex) v.color = l.va.hex; if (l.va.a < 1) v.alpha = l.va.a; } for (const k of l.kids) v.children.push(...PV(k)); return v; };
    const mtx = p => p.tf ? p.tf.clone() : (isMat(p.rot) ? p.rot.clone().invert() : new THREE.Matrix4()).setPosition(isVec(p.pos) ? p.pos : new THREE.Vector3());
    const PV = p => {
      if (!(p.lv instanceof Obj) || p.lv.cls !== 'G4LogicalVolume') return [];
      if (p.div) { const d = divide(p.mother?.solid0?.solid, LV(p.lv), p.div.axis, p.div.n, p.div.w, p.div.off); if (!d) this.warn(`The division "${p.name}" splits a shape this reader cannot divide, so it is not drawn.`); return (d || []).map(c => ({ ...c, name: p.name })); }
      if (p.rep) { if (!Number.isFinite(p.rep.n * p.rep.w)) { this.warn(`The copies of "${p.name}" have no known number or width, so they are not drawn.`); return []; } return replicas(LV(p.lv), p.rep.axis, Math.min(p.rep.n, 1e5), p.rep.w, p.rep.off).map(c => ({ ...c, name: p.name })); }
      if (p.par) { const o = p.par.o; if (!(o instanceof Obj && o.user && this.has(o.cls, 'ComputeTransformation'))) { this.warn(`"${p.name}" is placed by the class ${o?.cls || '(unknown)'}. Open that class's .cc file too, and its copies will be drawn.`); return []; }
        if (!Number.isFinite(p.par.n)) this.warn(`The number of copies of "${p.name}" is not known, so they are not drawn.`); const base = LV(p.lv), out = []; for (let i = 0; i < Math.min(p.par.n || 0, 1e5); i++) { const q = new Obj('G4PVParam', { rot: null, pos: new THREE.Vector3(), copyNo: i, lv: p.lv, name: p.name }), k = BigInt(i); let sol = p.lv.solid0; const f = this.find(o.cls, 'ComputeSolid', [k, q]); if (f) sol = this.call(f, [k, q], o) || sol; const c = new Obj(sol.cls, { solid: { ...sol.solid }, name: sol.name }); const T = this.find(o.cls, 'ComputeTransformation', [k, q]); if (T) this.call(T, [k, q], o); let v = base; const D = this.find(o.cls, 'ComputeDimensions', [c, k, q]); if (D) this.call(D, [c, k, q], o); if (D || f) v = { ...base, solid: c.solid }; const M = this.find(o.cls, 'ComputeMaterial', [k, q, null]) || this.find(o.cls, 'ComputeMaterial', [k, q]); if (M) { const mm = this.call(M, [k, q, null].slice(0, M.ps.length), o); if (mm instanceof Obj && mm.name !== base.material.name) v = { ...v, material: mat(mm) }; } out.push({ name: p.name, lv: v, matrix: mtx(q), copyNo: i }); } return out; }
      const M = mtx(p); if (p.mother && (p.na || M.elements.some(x => !Number.isFinite(x)))) { this.na.push({ name: p.name, why: p.na || p.rot?.na || p.tf?.na || 'its position is not a known number', lost: true }); return []; } if (!p.mother && M.elements.some(x => !Number.isFinite(x))) M.identity();
      return [{ name: p.name, lv: LV(p.lv), matrix: M, copyNo: p.copyNo }];
    };
    return PV(pv)[0];
  }
}

export function parseG4Cpp(files, { params = {} } = {}) { // files: {name: text}
  const P = new Program(), macros = {}, names = Object.keys(files).sort((a, b) => /\.h/i.test(b) - /\.h/i.test(a));
  for (const f of names) { const pr = new Parser(tokenize(preprocess(files[f], macros), f, macros), P); while (pr.p) { pr.top(null); if (pr.is('}')) pr.i++; } }
  for (const e of P.enums) P.G.set(e.n, new Ref(e.e ? P.bin('+', P.ev(e.e, P.scope(null, null)), e.off) : e.off, { name: 'int' }));
  const g = P.scope(null, null); g.m = P.G; for (const d of P.globals) try { P.ex(d, g); } catch (e) { if (/too long/.test(e.message)) throw e; }
  const cands = Object.keys(P.classes).filter(c => P.funcs.some(f => f.cls === c && f.n === 'Construct' && f.body)); if (!cands.length) throw new Error('No Construct() function was found in these source files. Open the .cc file of your DetectorConstruction class.');
  let best = null; for (const c of cands) { try { P.pvs = []; const o = P.inst(c, []); for (const k in params) if (o.f.has(k)) o.f.get(k).v = P.coerce(params[k], o.f.get(k).ty); const r = P.call(P.find(c, 'Construct', []), [], o); if (r?.cls === 'gdmlWorld') return { gdml: r.file, warnings: [...P.warnings] }; const w = r?.cls === 'G4PVPlacement' ? r : P.pvs.find(p => !p.mother || p.mother instanceof Unk); if (w) { best = { root: P.build(w), warnings: P.warnings, className: c }; break; } } catch (e) { if (/too long/.test(e.message)) throw e; P.warn(`Reading ${c} stopped early: ${e.message}`); const w = P.pvs.find(p => !p.mother); if (w && !best) best = { root: P.build(w), warnings: P.warnings, className: c }; } }
  if (!best?.root) throw new Error(`No world volume could be built from this source. ${[...P.warnings].slice(0, 2).join(' ')}`);
  // name the project headers that would fill the gaps
  if (P.warnings.size || P.na.length || P.lvs.some(l => l.solid0?.solid?.type === 'NA')) { const have = new Set(names.map(f => f.split('/').pop())), miss = new Set(); for (const f of names) for (const m of files[f].matchAll(/^\s*#\s*include\s*"([^"]+)"/gm)) { const h = m[1].split('/').pop(); if (!/^(G4|CLHEP|globals|Randomize|T[A-Z])/.test(h) && !have.has(h)) miss.add(h); } if (miss.size) return { ...best, na: P.na, missing: [...miss], warnings: [`These project files are included but were not opened: ${[...miss].join(', ')}. Opening them too may fix the points below.`, ...P.warnings] }; }
  return { ...best, na: P.na, warnings: [...P.warnings] };
}
