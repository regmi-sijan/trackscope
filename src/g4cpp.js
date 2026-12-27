// Reads detector geometry straight from Geant4 C++ source. Nothing is compiled: this is a small interpreter for the
// part of C++ that DetectorConstruction classes use (declarations, arithmetic, if/for/while, classes, placements).
import * as THREE from 'three';
import { UNITS, CPP_UNITS, CONSTS, G_CM3, nistDensity } from './units.js';
import { replicas, divide } from './gdml.js';

const own = (o, k) => Object.hasOwn(o, k), dict = () => Object.create(null); // names from the source, such as toString, must never hit JavaScript's own

// ---------- tokens ----------
// Macros that a Geant4 installation or a compiler defines, not the project
const G4_VERSION = 1150, BUILT_IN = { G4VERSION_NUMBER: String(G4_VERSION), __cplusplus: '201703' }, QUIET = /^(G4MULTITHREADED|G4VERBOSE|G4VIS_USE\w*|G4UI_USE\w*|G4ANALYSIS_USE\w*|WIN32|_WIN32|_MSC_VER|__\w+)$/;
// Works out the condition of #if. As in C++, a macro that is not defined counts as 0. `why` names one that the opened files do not define.
function condition(src, macros) {
  const t = src.match(/\d[\w']*|[A-Za-z_]\w*|&&|\|\||[<>=!]=|<<|>>|\S/g) || []; let i = 0, why = null;
  const eat = x => t[i] === x && (i++, true), known = k => { const y = k in macros || own(BUILT_IN, k); if (!y && !QUIET.test(k)) why ||= k; if (k === 'G4VERSION_NUMBER') why = k; return y; };
  const value = (k, depth = 0) => { const m = macros[k], body = m ? m.body : own(BUILT_IN, k) ? BUILT_IN[k] : '0'; if (m?.params || depth > 20) return 0; if (/^\(?\s*-?\d[\w']*\s*\)?$/.test(body)) return parseInt(body.replace(/[()\s']/g, ''), /0x/i.test(body) ? 16 : 10); const r = condition(body, macros); why ||= r.why; return r.v; };
  const prim = () => {
    if (eat('(')) { const v = or(); eat(')'); return v; } if (eat('!')) return +!prim(); if (eat('-')) return -prim(); if (eat('+')) return prim();
    const k = t[i++]; if (k === undefined) return 0; if (/^\d/.test(k)) return Number(k.replace(/'/g, '').replace(/[uUlL]+$/, '')) || 0;
    if (k === 'defined') { const p = eat('('), n = t[i++] || ''; if (p) eat(')'); return +known(n); }
    if (k === 'true') return 1; if (eat('(')) { let d = 1; while (d && i < t.length) { if (t[i] === '(') d++; if (t[i] === ')') d--; i++; } why ||= k; return 0; }
    known(k); return value(k);
  };
  const level = (next, ops) => () => { let a = next(); for (;;) { const o = t[i]; if (!own(ops, o)) return a; i++; a = Number(ops[o](a, next())); } };
  const mul = level(prim, { '*': (a, b) => a * b, '/': (a, b) => Math.trunc(a / b), '%': (a, b) => a % b }), sum = level(mul, { '+': (a, b) => a + b, '-': (a, b) => a - b }), cmp = level(sum, { '<': (a, b) => a < b, '>': (a, b) => a > b, '<=': (a, b) => a <= b, '>=': (a, b) => a >= b }), eq = level(cmp, { '==': (a, b) => a === b, '!=': (a, b) => a !== b }), and = level(eq, { '&&': (a, b) => a && b }), or = level(and, { '||': (a, b) => a || b });
  return { v: or(), why };
}
// Comments become blanks. Quoted text is stepped over first, so a "//" in a path is kept, and so is the code after a row of stars such as //*****
const stripComments = src => src.replace(/R"([^\s()\\]*)\([\s\S]*?\)\1"|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g, c => c[0] === '/' ? c.replace(/[^\n]/g, ' ') : c);
// Lines that end in a backslash are joined; the line numbers after them stay right
const joinLines = src => src.replace(/(?:[^\n]*\\[ \t]*\n)+[^\n]*/g, m => { let n = 0; return m.replace(/\\[ \t]*\n/g, () => (n++, ' ')) + '\n'.repeat(n); });
const base = f => f.split('/').pop(), INCLUDE = /^\s*#\s*include\s*"([^"]+)"/, braces = l => { const q = l.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, ''); return (q.match(/\{/g) || []).length - (q.match(/\}/g) || []).length; };
class Source {
  constructor(files, warn) {
    this.warn = warn; this.macros = dict(); this.lines = dict(); this.byName = dict(); this.fragments = new Set();
    for (const f in files) { this.lines[f] = joinLines(stripComments(files[f].replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'))).split('\n'); this.byName[base(f)] = f; }
    // files that are included in the middle of a function or class hold a piece of it, not whole declarations
    for (const f in this.lines) { let d = 0; for (const l of this.lines[f]) { const m = l.match(INCLUDE), q = m && this.byName[base(m[1])]; if (q && d > 0 && q !== f) this.fragments.add(q); else if (!/^\s*#/.test(l)) d += braces(l); } }
  }
  tokens(f, depth = 0) {
    const out = [], stack = [], macros = this.macros, builds = this.lines[f].some(l => /G4LogicalVolume|G4PVPlacement|G4VSolid|G4PVReplica|G4PVParameterised/.test(l)); let text = [], from = 1, d = 0;
    const flush = next => { out.push(...expand(tokenize(text.join('\n'), f, from), macros)); text = []; from = next; }, live = () => !stack.length || stack[stack.length - 1].on;
    this.lines[f].forEach((l, i) => {
      const m = l.match(/^\s*#\s*(\w+)\s*(.*)$/), top = stack[stack.length - 1]; let keep = '';
      if (!m) {
        // say so only if the choice matters: something is built or given a value in one of the branches
        if (builds && /\bnew\s+G4|[^=!<>]=[^=]/.test(l)) for (const q of stack) if (q.why && q.parent) { this.warn(q.why === 'G4VERSION_NUMBER' ? `${f}, line ${q.line}: this part depends on the Geant4 version. It is read as for Geant4 ${G4_VERSION / 100 | 0}.${G4_VERSION / 10 % 10}.` : `${f}, line ${q.line}: this part depends on ${q.why}, which the opened files do not define. It is read as not defined.`); q.why = null; }
        if (live()) { keep = l; d += braces(l); }
      } else {
        const c = m[1], a = m[2].trim(), test = () => { if (c === 'if' || c === 'elif') return condition(a, macros); const k = a.match(/^\w+/)?.[0] || '', r = condition(`defined(${k})`, macros); return /ndef$/.test(c) ? { v: +!r.v, why: r.why } : r; };
        if (c === 'if' || c === 'ifdef' || c === 'ifndef') { const parent = live(), r = parent ? test() : { v: 0, why: null }; stack.push({ parent, on: parent && !!r.v, done: !!r.v, why: r.why, line: i + 1, guard: c === 'ifndef' ? a : null }); }
        else if (/^elif/.test(c) && top) { const r = top.parent && !top.done ? test() : { v: 0, why: null }; top.on = !!r.v; top.done ||= top.on; top.why ||= r.why; }
        else if (c === 'else' && top) { top.on = top.parent && !top.done; top.done = true; }
        else if (c === 'endif') stack.pop();
        else if (c === 'define' && live()) {
          const q = a.match(/^(\w+)(\(([^)]*)\))?\s*(.*)$/); if (q) { if (top?.guard === q[1]) top.why = null; const now = { params: q[2] ? q[3].split(',').map(x => x.trim()).filter(Boolean) : null, body: q[4].trim() }, old = macros[q[1]]; if (old && old.body !== now.body) { flush(i + 1); text.push(''); } macros[q[1]] = now; }
        } else if (c === 'undef' && live() && macros[a]) { flush(i + 1); delete macros[a]; }
        else if (c === 'include' && live() && d > 0 && depth < 10) { const q = this.byName[base(l.match(INCLUDE)?.[1] || '')]; if (q && q !== f) { flush(i + 2); for (const t of this.tokens(q, depth + 1)) out.push(t); return; } }
      }
      text.push(keep);
    });
    flush(0); return out;
  }
}
const TOK = /\s+|\/\/[^\n]*|(?<num>(?:0[xX][\da-fA-F]+|(?:\d[\d']*\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)[a-zA-Z]*)|(?<id>[A-Za-z_]\w*)|(?<str>"(?:\\.|[^"\\])*")|(?<chr>'(?:\\.|[^'\\])')|(?<op><<=|>>=|->|::|\+\+|--|<<|<=|>=|==|!=|&&|\|\||[-+*\/%&|^]=|\.\.\.|[\s\S])/g;
const WORDS = { and: '&&', or: '||', not: '!', xor: '^', bitand: '&', bitor: '|', not_eq: '!=' };
function tokenize(src, file, line = 1) {
  const out = [];
  for (const m of src.matchAll(TOK)) { const g = m.groups;
    if (g.num) { const h = /^0[xX]/.test(g.num), s = g.num.replace(/'/g, ''), body = h ? s : s.replace(/[a-zA-Z]+$/, x => /^[eE]/.test(x) ? x : ''); out.push({ t: 'num', v: h || !/[.eE]/.test(body) ? BigInt(h ? body.replace(/[uUlL]+$/, '') : body) : Number(body), line, file }); if (!h && /[fF]$/.test(s)) out[out.length - 1].v = Number(body); }
    else if (g.id) out.push(own(WORDS, g.id) ? { t: 'op', v: WORDS[g.id], line, file } : { t: 'id', v: g.id, line, file });
    else if (g.str) out.push({ t: 'str', v: g.str.slice(1, -1).replace(/\\n/g, '\n').replace(/\\(.)/g, '$1'), dq: true, line, file });
    else if (g.chr) out.push({ t: 'str', v: g.chr.slice(1, -1), line, file }); else if (g.op) out.push({ t: 'op', v: g.op, line, file });
    for (const c of m[0]) if (c === '\n') line++; }
  return withoutAttributes(out);
}
// [[nodiscard]] and the like mean nothing here
function withoutAttributes(t) {
  const out = []; for (let i = 0; i < t.length; i++) { const p = out[out.length - 1]; if (t[i].v === '[' && t[i].t === 'op' && t[i + 1]?.v === '[' && t[i + 2]?.t === 'id' && !(p && (p.t === 'id' && !/^(return|const|static|inline|virtual)$/.test(p.v) || p.v === ')' || p.v === ']'))) { let j = i + 2; while (t[j] && !(t[j].v === ']' && t[j + 1]?.v === ']')) j++; i = j + 1; } else out.push(t[i]); }
  return out;
}
// Replaces macros by their text. `busy` holds the macros being replaced, so one that names itself does not run forever.
function expand(toks, macros, busy = []) {
  const out = [], put = t => { const l = out[out.length - 1]; if (t.t === 'str' && t.dq && l?.t === 'str' && l.dq) out[out.length - 1] = { ...l, v: l.v + t.v }; else out.push(t); }; // "a" "b" is one string
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i], m = t.t === 'id' && !busy.includes(t.v) ? macros[t.v] : undefined; if (!m || (m.params && toks[i + 1]?.v !== '(') || /#/.test(m.body)) { put(t); continue; }
    let body = tokenize(m.body, t.file);
    if (m.params) { // collect the arguments up to the closing bracket
      const args = [[]]; let d = 0, j = i + 1; for (; j < toks.length; j++) { const q = toks[j], op = q.t === 'op'; if (op && q.v === '(' && d++ === 0) continue; if (op && q.v === ')' && --d === 0) break; if (op && q.v === ',' && d === 1) args.push([]); else args[args.length - 1].push(q); }
      i = j; body = body.flatMap(q => q.t === 'id' && m.params.includes(q.v) ? expand(args[m.params.indexOf(q.v)] || [], macros, busy) : [q]);
    }
    for (const q of expand(body, macros, [...busy, t.v])) put({ ...q, line: t.line, file: t.file });
  }
  return out;
}

// ---------- parser ----------
const QUAL = new Set(['const', 'static', 'constexpr', 'inline', 'virtual', 'explicit', 'mutable', 'volatile', 'register', 'extern', 'friend', 'typename', 'struct', 'class', 'G4ThreadLocal', 'thread_local', 'unsigned', 'signed', 'long', 'short']);
const TPL = new Set(['vector', 'array', 'map', 'set', 'pair', 'list', 'tuple', 'unique_ptr', 'shared_ptr', 'make_unique', 'make_shared', 'static_cast', 'dynamic_cast', 'const_cast', 'reinterpret_cast', 'unordered_map', 'function', 'numeric_limits', 'initializer_list', 'G4Cache', 'get', 'span', 'optional', 'move', 'max', 'min']);
const PRIM = new Set(['double', 'float', 'int', 'bool', 'size_t', 'G4double', 'G4float', 'G4int', 'G4bool', 'G4long', 'long', 'unsigned', 'auto', 'char', 'void', 'G4String']);
const BIN = { '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10 };
class Parser {
  constructor(toks, prog) { this.k = toks; this.i = 0; this.prog = prog; }
  get p() { return this.k[this.i]; } is(v, d = 0) { if (this.i > this.k.length + 9) throw Object.assign(new Error('the file ends too early'), { syntax: true }); /* no loop may run on past the end */ const t = this.k[this.i + d]; return !!t && t.v === v && t.t !== 'str'; }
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
    const al = this.prog.alias[name[name.length - 1]]; if (al) return { ...al, ptr: ptr || al.ptr, ref: ref || al.ref, stat, q };
    return { name: name[name.length - 1], full: name.join('::'), tpl, ptr, ref, stat, q };
  }
  isDecl() {
    const s = this.i, t = this.type(); let ok = false;
    if (t && this.p?.t === 'id' && !['return', 'delete', 'new', 'throw', 'case', 'goto'].includes(t.name)) { const n = this.k[this.i + 1]; ok = ['=', ';', '(', '{', '[', ',', ':'].includes(n?.v) && n.t === 'op'; }
    else if (t && t.name === 'auto' && this.is('[')) ok = true;
    this.i = s; return ok;
  }
  block() { this.need('{'); const b = []; while (!this.is('}')) { if (!this.p) this.need('}'); const from = this.i, sites = this.prog.sites.length; try { b.push(this.stmt()); } catch (e) { if (!e.syntax && !(e instanceof TypeError)) throw e; this.prog.sites.length = sites; b.push(this.skipped(from, e)); } } this.i++; return { k: 'block', b }; }
  // One statement that this reader does not understand. Only that statement is left out, and what it may have changed is not known from there on.
  skipped(from, e) {
    const end = strict => { let d = 0, q = 0; for (let j = from; j < this.k.length; j++) { const t = this.k[j]; if (t.t === 'str') continue; if (t.v === '{') d++; else if (t.v === '}') { if (!d) return strict && q > 0 ? -1 : j; if (--d === 0 && !q && !['else', 'while', 'catch', ';', ',', ')', '(', '.'].includes(this.k[j + 1]?.v)) return j + 1; } else if (t.v === '(' || t.v === '[') q++; else if (t.v === ')' || t.v === ']') q--; else if (t.v === ';' && !d && (q <= 0 || !strict)) return j + 1; } return -1; };
    let to = end(true); if (to < 0) to = end(false); if (to <= from) throw e; this.i = to; const k = this.k.slice(from, to), lost = new Set();
    k.forEach((t, j) => { if (t.t !== 'id') return; const a = k[j + 1]?.v, b = k[j - 1]?.v, call = /^(\.|->)$/.test(a) && k[j + 3]?.v === '(' ? k[j + 2].v : ''; if (/^([-+*\/%&|^]|<<|>>)?=$/.test(a) || a === '++' || a === '--' || a === '[' || ['++', '--', '>>', '&'].includes(b) || /^(set|push|emplace|insert|clear|resize|rotate|transform|assign|fill|erase)/i.test(call)) lost.add(t.v); });
    return { k: 'skipped', lost: [...lost], ret: k[0].v === 'return', matters: k.some(t => t.v === 'new' || t.v === '=' || t.v === 'return'), line: k[0].line, file: k[0].file };
  }
  stmt() {
    const t = this.p, line = t.line, file = t.file; if (this.is('{')) return this.block(); if (this.eat(';')) return { k: 'nop' };
    if (t.t === 'id') switch (t.v) {
      case 'if': { this.i++; this.eat('constexpr'); this.need('('); let init; if (this.isDecl()) { init = this.decl(true); if (this.eat(';')); else { this.need(')'); return { k: 'if', init, c: { k: 'id', n: [init.v[0].n], line, file }, a: this.stmt(), b: this.eat('else') ? this.stmt() : null }; } } const c = this.expr(); this.need(')'); return { k: 'if', init, c, a: this.stmt(), b: this.eat('else') ? this.stmt() : null, line, file }; }
      case 'for': { this.i++; this.need('('); if (this.isDecl()) { const s = this.i, ty = this.type(); if (this.is('[')) { const ns = this.names(); if (this.eat(':')) { const c = this.expr(); this.need(')'); return { k: 'each', ns, ty, c, a: this.stmt() }; } this.i = s; } else if (this.p.t === 'id' && this.is(':', 1)) { const n = this.p.v; this.i += 2; const c = this.expr(); this.need(')'); return { k: 'each', n, ty, c, a: this.stmt() }; } this.i = s; }
        let init = { k: 'nop' }; if (!this.is(';')) init = this.isDecl() ? this.decl(true) : { k: 'expr', e: this.comma() }; this.need(';'); const c = this.is(';') ? null : this.expr(); this.need(';'); const st = this.is(')') ? null : this.comma(); this.need(')'); return { k: 'for', init, c, st, a: this.stmt(), line, file }; }
      case 'while': { this.i++; this.need('('); const c = this.expr(); this.need(')'); return { k: 'for', init: { k: 'nop' }, c, st: null, a: this.stmt(), line, file }; }
      case 'do': { this.i++; const a = this.stmt(); this.need('while'); this.need('('); const c = this.expr(); this.need(')'); this.need(';'); return { k: 'do', a, c }; }
      case 'switch': { this.i++; this.need('('); const c = this.expr(); this.need(')'); this.need('{'); const cs = []; while (!this.eat('}')) { if (this.eat('case')) { cs.push({ v: this.tern(), b: [] }); this.need(':'); } else if (this.eat('default')) { cs.push({ v: null, b: [] }); this.need(':'); } else cs[cs.length - 1].b.push(this.stmt()); } return { k: 'switch', c, cs }; }
      case 'return': { this.i++; const e = this.is(';') ? null : this.expr(); this.need(';'); return { k: 'return', e }; }
      case 'break': case 'continue': this.i++; this.need(';'); return { k: t.v };
      case 'using': case 'typedef': this.alias(); return { k: 'nop' };
      case 'delete': case 'throw': case 'goto': while (this.p && !this.eat(';')) this.i++; return { k: 'nop' };
      case 'try': { this.i++; const b = this.block(); while (this.eat('catch')) { this.skipTo('(', ')'); this.block(); } return b; }
      case 'enum': this.enum_(); return { k: 'nop' };
    }
    if (this.isDecl()) { const d = this.decl(); return d; }
    const e = this.comma(); this.need(';'); return { k: 'expr', e, line, file };
  }
  // using Vec = G4ThreeVector;   typedef G4LogicalVolume G4LV;
  alias() {
    const using = this.eat('using'); if (!using) this.i++;
    if (using && this.is('=', 1)) { const n = this.p.v; this.i += 2; const ty = this.type(); if (ty) this.prog.alias[n] = ty; }
    else if (!using) { const ty = this.type(); if (ty && this.p?.t === 'id' && this.is(';', 1)) this.prog.alias[this.p.v] = ty; }
    while (this.p && !this.eat(';')) if (this.is('{')) this.skipTo('{', '}'); else this.i++;
  }
  enum_() { while (this.p && !this.is('{') && !this.is(';')) this.i++; if (this.eat(';')) return; this.i++; let last = null, n = 0n; while (!this.eat('}')) { const id = this.p.v; this.i++; if (this.eat('=')) { last = this.tern(); n = 0n; } this.prog.enums.push({ n: id, e: last, off: n++ }); this.eat(','); } while (this.p && !this.eat(';')) this.i++; }
  decl(noSemi) {
    const line = this.p.line, file = this.p.file, ty = this.type(), v = [];
    if (this.is('[')) { const ns = this.names(); this.need('='); const e = this.expr(); if (!noSemi) this.need(';'); return { k: 'destr', ns, e, v: [{ n: ns[0] }] }; }
    do {
      const d = { ty: { ...ty }, line, file, dims: [] }; while (this.is('*') || this.is('&') || this.is('const')) { if (this.is('*')) d.ty.ptr = true; if (this.is('&')) d.ty.ref = true; this.i++; }
      d.n = this.p.v; this.i++; while (this.eat('[')) { d.dims.push(this.is(']') ? null : this.expr()); this.need(']'); }
      if (this.eat('=')) d.e = this.tern(); else if (this.is('(')) { this.i++; d.args = this.args(')'); } else if (this.is('{')) d.init = this.brace();
      v.push(d);
    } while (this.eat(',')); if (!noSemi) this.need(';'); return { k: 'decl', v };
  }
  names() { const ns = []; this.need('['); while (!this.eat(']')) { if (!this.p) this.need(']'); if (this.p.t === 'id') ns.push(this.p.v); this.i++; } return ns; }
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
  bin(min) { let a = this.un(); for (;;) { const t = this.p, shift = this.is('>') && this.is('>', 1), o = shift ? '>>' : t?.v, r = t?.t === 'op' && own(BIN, o) && BIN[o]; if (!r || r < min) return a; this.i += shift ? 2 : 1; a = { k: 'bin', o, a, b: this.bin(r + 1), line: t.line, file: t.file }; } }
  un() {
    const t = this.p; if (!t) this.need('expression');
    if (t.t === 'op') { if (['-', '+', '!', '~', '*', '&', '++', '--'].includes(t.v)) { this.i++; return { k: 'un', o: t.v, a: this.un(), line: t.line, file: t.file }; }
      if (t.v === '(') { const s = this.i; this.i++; const ty = this.type(); const nx = this.k[this.i + 1]; if (ty && this.is(')') && nx && (nx.t !== 'op' || nx.v === '::' || (PRIM.has(ty.name) && /^[-(]$/.test(nx.v)) || (ty.ptr && /^[-(&*!~]$/.test(nx.v)))) { /* two values in a row can only be a cast */ this.i++; return { k: 'cast', ty, a: this.un() }; } this.i = s; } }
    if (t.t === 'id' && t.v === 'new') { this.i++; if (this.is('(')) this.skipTo('(', ')'); const ty = this.type(); if (this.eat('[')) { const n = this.expr(); this.need(']'); let init = null; if (this.is('{')) init = this.brace(); else if (this.eat('(')) this.args(')'); return { k: 'newarr', ty, n, init }; } const a = this.eat('(') ? this.args(')') : this.is('{') ? this.brace().a : []; const made = { k: 'new', c: ty.name, a, line: t.line, file: t.file }; if (/^G4PV(Placement|Replica|Parameterised|Division)$/.test(ty.name)) this.prog.sites.push(made); return made; }
    if (t.t === 'id' && t.v === 'sizeof') { this.i++; this.skipTo('(', ')'); return { k: 'lit', v: 8n }; }
    return this.post(this.prim());
  }
  prim() {
    const t = this.p; this.i++;
    if (t.t === 'num' || t.t === 'str') return { k: 'lit', v: t.v };
    if (t.v === '(') { const e = this.comma(); this.need(')'); return e; }
    if (t.v === '[') { this.i--; this.skipTo('[', ']'); const ps = this.is('(') ? this.params() : []; while (this.p && !this.is('{')) this.i++; return { k: 'lambda', f: { ps, body: this.block() } }; }
    if (t.v === '{') { this.i--; return this.brace(); }
    if (t.v === '::') return this.prim();
    if (t.t === 'id') { if (t.v === 'true' || t.v === 'false') return { k: 'lit', v: t.v === 'true' }; if (t.v === 'nullptr' || t.v === 'NULL') return { k: 'lit', v: null }; if (t.v === 'this') return { k: 'this' };
      const n = [t.v]; let tpl = null; for (;;) { if (this.is('<') && TPL.has(n[n.length - 1])) { const s = this.i, a = this.angle(); if (a === null || !(this.is('(') || this.is('{') || this.is('::'))) { this.i = s; break; } tpl = a; } if (this.is('::') && this.k[this.i + 1]?.t === 'id') { n.push(this.k[this.i + 1].v); this.i += 2; } else break; }
      if (this.is('{') && (/^G4[A-Z]/.test(n[n.length - 1]) || TPL.has(n[n.length - 1]))) return { k: 'call', f: { k: 'id', n, tpl }, a: this.brace().a, brace: true, line: t.line, file: t.file };
      return { k: 'id', n, tpl, line: t.line, file: t.file }; }
    this.i--; this.need('expression');
  }
  post(e) { for (;;) { const t = this.p; if (this.eat('(')) e = { k: 'call', f: e, a: this.args(')'), line: t.line, file: t.file }; else if (this.eat('[')) { const i = this.expr(); this.need(']'); e = { k: 'idx', a: e, i, line: t.line, file: t.file }; } else if (this.eat('.') || this.eat('->')) { this.eat('template'); if (this.eat('~')); const n = this.p.v; this.i++; if (this.is('<') && TPL.has(n)) this.angle(); e = { k: 'mem', a: e, n, line: t.line, file: t.file }; } else if (this.is('++') || this.is('--')) { this.i++; e = { k: 'pf', o: t.v, a: e }; } else return e; } }
  params() { this.need('('); const ps = []; while (!this.eat(')')) { if (this.eat('...')) continue; const ty = this.type(); if (!ty) { this.i++; continue; } const q = { ty, n: null }; if (this.p.t === 'id') { q.n = this.p.v; this.i++; } while (this.eat('[')) { while (this.p && !this.eat(']')) this.i++; q.ty.ptr = true; } if (this.eat('=')) q.d = this.is('{') ? this.brace() : this.tern(); if (this.is('(')) this.skipTo('(', ')'); if (this.is('(')) this.skipTo('(', ')'); ps.push(q); this.eat(','); } return ps; }
  func(n, ret, cls) { // at '('
    const f = { n, cls, ps: this.params(), ret, inits: [] };
    while (this.p && !this.is('{') && !this.is(';') && !this.is(':') && !this.is('=')) { if (this.is('(')) this.skipTo('(', ')'); else this.i++; }
    if (this.eat('=')) { while (this.p && !this.eat(';')) this.i++; return this.prog.add(f); } if (this.eat(';')) return this.prog.add(f);
    if (this.eat(':')) do { const m = this.type().name, br = this.is('{'); this.i++; f.inits.push({ m, a: this.args(br ? '}' : ')') }); } while (this.eat(','));
    f.body = this.block(); this.prog.add(f);
  }
  top(cls) {
    while (this.p && !this.is('}')) { const s = this.i; try { this.item(cls); } catch (e) { if (!e.syntax && !(e instanceof TypeError)) throw e; const what = 'Skipped a part this reader does not understand: ' + (e.syntax ? e.message : `${this.k[s].file}, line ${this.k[s].line}`) + '.'; this.i = s; let d = 0; while (this.p) { if (this.is('{')) d++; if (this.is('}')) { if (!d) break; if (--d === 0) { this.i++; this.eat(';'); break; } } if (!d && this.is(';')) { this.i++; break; } this.i++; } if (this.k.slice(s, this.i).some(q => /^(G4LogicalVolume|G4PV\w+|G4VSolid|G4VPhysicalVolume|G4AssemblyVolume|G4(Box|Tubs|Cons|Sphere|Orb|Trd|Trap|Polycone|Polyhedra))$/.test(q.v) || q.v === 'Construct')) this.prog.warn(what); } if (this.i === s) this.i++; }
  }
  item(cls) {
    if (this.eat(';')) return; const t = this.p;
    if (/^(public|private|protected)$/.test(t.v)) { this.i++; this.eat(':'); return; }
    if (t.v === 'inline' && this.is('namespace', 1)) this.i++;
    if (t.v === 'namespace') { this.i++; while (!this.is('{') && !this.is(';') && this.p) this.i++; if (this.eat(';')) return; this.i++; this.top(null); this.need('}'); return; }
    if (t.v === 'extern' && this.k[this.i + 1]?.t === 'str') { this.i += 2; if (this.eat('{')) { this.top(null); this.need('}'); } return; }
    if (t.v === 'using' || t.v === 'typedef') return this.alias(); if (t.v === 'friend') { while (this.p && !this.eat(';')) this.i++; return; }
    if (t.v === 'template') { this.i++; this.angle(); return; }
    if (t.v === 'enum') return this.enum_();
    if ((t.v === 'class' || t.v === 'struct')) { let j = this.i + 1; while (this.k[j] && !['{', ';', '(', '='].includes(this.k[j].v)) j++; if (this.k[j]?.v === ';' ) { const isVar = j - this.i > 2; if (!isVar) { this.i = j + 1; return; } } if (this.k[j]?.v === '{') { const h = this.k.slice(this.i + 1, j).filter(q => q.t === 'id'), c = this.k.slice(this.i + 1, j).findIndex(q => q.v === ':'), before = this.k.slice(this.i + 1, c < 0 ? j : this.i + 1 + c).filter(q => q.t === 'id' && q.v !== 'final'), nm = (before.pop() || { v: '(no name)' }).v, C = this.prog.cls(nm); if (c >= 0) C.bases = this.k.slice(this.i + 1 + c, j).filter(q => q.t === 'id').map(q => q.v).filter(v => !/^(public|private|protected|virtual|final)$/.test(v)); this.i = j + 1; this.top(nm); this.need('}'); while (this.p && !this.eat(';')) this.i++; return; } }
    // function or variable: look for what follows the declared name
    let j = this.i, d = 0; for (; this.k[j]; j++) { const v = this.k[j].v, op = this.k[j].t === 'op'; if (!op) continue; if (v === '<' ) d++; else if (v === '>') d--; else if (d <= 0 && (v === '(' || v === '=' || v === ';' || v === '{' || v === '[')) break; }
    const o = this.k[j]?.v;
    if (o === '(' || this.k.slice(this.i, j).some(q => q.v === 'operator')) {
      if (this.k.slice(this.i, j).some(q => q.v === 'operator')) { while (this.p && !this.is('(')) this.i++; this.skipTo('(', ')'); while (this.p && !this.is('{') && !this.is(';')) this.i++; this.is('{') ? this.skipTo('{', '}') : this.i++; return; }
      let q = j - 1, name = [this.k[q].v]; if (this.k[q - 1]?.v === '~') { this.i = j; this.skipTo('(', ')'); while (this.p && !this.is('{') && !this.is(';')) this.i++; this.is('{') ? this.skipTo('{', '}') : this.i++; return; }
      while (this.k[q - 1]?.v === '::') { name.unshift(this.k[q - 2].v); q -= 2; }
      // "G4Box b(1*cm, ...)" at file scope is a variable, not a function
      const c = name.length > 1 ? name[name.length - 2] : cls, ret = name[name.length - 1] === c ? null : this.type(); this.i = j; return this.func(name[name.length - 1], ret, c);
    }
    const dcl = this.fixStatic(cls); if (cls) this.prog.cls(cls).members.push(...dcl.v); else this.prog.globals.push(dcl);
  }
  fixStatic() { // "Type* Class::member = value;" -> drop the qualifier
    let j = this.i; while (this.k[j] && !['=', ';', '{', '['].includes(this.k[j].v)) j++; if (this.k[j - 2]?.v === '::' && this.k[j - 1]?.t === 'id') this.k.splice(j - 3, 2); return this.decl();
  }
}

// ---------- values ----------
class Unk { constructor(why) { this.why = why; } }
class Iter { constructor(a, i) { this.a = a; this.i = i; } get v() { return this.a[this.i] ?? new Unk('an element past the end of a list'); } } // an iterator over a list, or over the pairs of a map
class Ref { constructor(v, ty) { this.v = v; this.ty = ty; } }
class Obj { constructor(cls, d) { this.cls = cls; Object.assign(this, d); } }
const motherOf = v => { const q = v?.base || v; return /^G4PV/.test(q?.cls) ? q.lv : q; };
const textOf = v => v instanceof Unk || v instanceof Obj ? 'NA' : String(v); // a name that is not known
const isVec = v => v instanceof THREE.Vector3, isMat = v => v instanceof THREE.Matrix4, isNum = v => typeof v === 'number' || typeof v === 'bigint' || typeof v === 'boolean';
const N = v => isNum(v) ? Number(v) : v instanceof Unk ? NaN : NaN;
const BREAK = { b: 1 }, CONT = { c: 1 };
class Return { constructor(v) { this.v = v; } }
const INTS = /^(int|G4int|G4long|size_t|long|unsigned|short|int64_t|uint32_t|int32_t|G4ulong|EAxis)$/, DBL = /^(double|float|G4double|G4float)$/;
const VECTOR = /^(G4|Hep)?(ThreeVector|3Vector|TwoVector|2Vector|Point3D|Vector3D|Normal3D|ParticleMomentum)$/;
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
  constructor() { this.funcs = []; this.classes = dict(); this.globals = []; this.enums = []; this.warnings = new Set(); this.mats = dict(); this.missing = []; this.alias = dict(); this.sites = []; this.lvs = []; this.pvs = []; this.na = []; this.steps = 0; this.G = new Map(); this.depth = 0; }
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
  coerce(v, ty) { if (!ty || ty.ptr) return v; if (Array.isArray(v) && VECTOR.test(ty.name)) return this.construct(ty.name, v); if (INTS.test(ty.name)) return typeof v === 'number' ? (Number.isFinite(v) ? BigInt(Math.trunc(v)) : v) : typeof v === 'boolean' ? BigInt(v) : v; if (DBL.test(ty.name)) return isNum(v) ? Number(v) : v; if (/bool$/.test(ty.name)) return isNum(v) ? !!v : v; return v; }
  store(v, ty) { return ty && (ty.ptr || ty.ref) ? v : this.coerce(ty?.name === 'auto' ? v : this.copy(v), ty); }
  call(f, args, self, refs = []) {
    if (++this.depth > 200) { this.depth--; return new Unk('a recursive call'); }
    const s = this.scope(null, self); f.ps.forEach((p, i) => { let v = i < args.length ? args[i] : p.d ? this.ev(p.d, s) : undefined; if (p.n) s.m.set(p.n, p.ty.ref && refs[i] ? refs[i] : new Ref(this.store(v, p.ty), p.ty)); });
    for (const q of f.inits) { const r = self?.f?.get(q.m); const a = q.a.map(e => this.ev(e, s)); if (r) r.v = a.length ? this.make(r.ty, a, false) : r.v; else if (this.classes[q.m]) this.initClass(self, q.m, a); else if (self && /^G4PV(Placement|Replica|Parameterised)$/.test(q.m)) self.base = this.construct(q.m, a); }
    let r; try { r = this.ex(f.body, s); } finally { this.depth--; } return r instanceof Return ? this.coerce(r.v, f.ret) : undefined;
  }
  make(ty, a, list) { // direct initialisation of a declared type
    if (!ty) return a[0]; if (ty.ptr || ty.ref) return a[0]; if (INTS.test(ty.name) || DBL.test(ty.name) || /bool$/.test(ty.name)) return a.length ? this.coerce(a[0], ty) : this.coerce(0n, ty);
    if (ty.name === 'auto') return a[0]; if (/^(vector|array|list|set|initializer_list)$/.test(ty.name)) return this.vector(ty, a, list); if (/^(unique_ptr|shared_ptr)$/.test(ty.name)) return a[0] ?? null; return this.construct(ty.name, a);
  }
  vector(ty, a, list) { const el = (ty?.tpl || '').split(',')[0].trim(), e = { name: el.replace(/^.*:: ?/, '').split(' ')[0], ptr: /\*/.test(el) }; if (list) return a.map(v => this.coerce(Array.isArray(v) && /^G4(TwoVector|ThreeVector)$/.test(e.name) ? this.construct(e.name, v) : v, e)); if (a.length === 1 && Array.isArray(a[0])) return [...a[0]]; if (a.length && isNum(a[0])) return Array.from({ length: Number(a[0]) }, () => a.length > 1 ? this.copy(this.coerce(a[1], e)) : this.zero(e)); return ty?.name === 'array' ? Array.from({ length: Number((ty.tpl || '').split(',')[1]) || 0 }, () => this.zero(e)) : []; }
  zero(ty) { return ty.ptr ? null : INTS.test(ty.name) ? 0n : DBL.test(ty.name) ? 0 : /bool$/.test(ty.name) ? false : /String$|^string$/.test(ty.name) ? '' : this.make(ty, []); }
  initClass(self, c, args) { const C = this.classes[c]; for (const m of C.members) if (!self.f.has(m.n)) { const r = new Ref(m.ty.ptr ? null : undefined, m.ty); self.f.set(m.n, r); r.v = this.declVal(m, this.scope(null, self), true); if (r.v === undefined) r.v = new Unk(m.n); }
    const k = this.find(c, c, args); if (k) { for (const b of C.bases) if (this.classes[b] && b !== c && !k.inits.some(q => q.m === b)) this.initClass(self, b, []); this.call(k, args, self); } else for (const b of C.bases) if (this.classes[b]) this.initClass(self, b, []); return self; }
  // The program that makes the detector may hand it something. What that is cannot be known, but the constructor still has to run: it sets the sizes.
  start(c) { const need = f => f.ps.filter(p => !p.d).length, k = this.funcs.filter(f => f.cls === c && f.n === c && f.body).sort((a, b) => need(a) - need(b))[0]; return this.inst(c, k ? k.ps.slice(0, need(k)).map(p => new Unk(`"${p.n || 'an argument'}", which is given to ${c} by the program`)) : []); }
  derives(c, from) { return (this.classes[c]?.bases || []).some(b => b === from || (b !== c && this.derives(b, from))); }
  // Does a skipped piece of code matter for the picture? Printing and cleaning up do not.
  matters(n) {
    if (!n || typeof n !== 'object') return false; if (n.matters !== undefined) return n.matters; n.matters = false; if (Array.isArray(n)) return n.some(q => this.matters(q));
    const name = n.k === 'call' ? n.f.k === 'mem' ? n.f.n : n.f.k === 'id' ? n.f.n[n.f.n.length - 1] : '' : ''; if (/^G4(cout|cerr)$/.test(name)) return false;
    const r = ['new', 'newarr', 'asg', 'return', 'pf'].includes(n.k) && !(n.k === 'new' && /Messenger|Manager|Surface|Region|UserLimits|Exception/.test(n.c)) || (n.k === 'call' && (/^(Set|Add|Place|push_back|emplace_back|insert|MakeImprint)/.test(name) && !/^(SetVis|SetSensitive|SetUserLimits|SetVerbose|SetProperty|AddProperty|AddConst|AddElement|AddMaterial|AddNewDetector|SetMaterialProperties|SetForce|SetColou?r)/.test(name) || this.funcs.some(f => f.n === name && f.body))) || Object.entries(n).some(([k, v]) => k !== 'matters' && typeof v === 'object' && this.matters(v));
    return n.matters = r;
  }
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
      case 'nop': return;
      case 'skipped': { this.warn(`${n.file}, line ${n.line}: this reader does not understand this line, so it is left out.`); const why = () => new Unk(`a line that this reader does not understand (${n.file}, line ${n.line})`); for (const k of n.lost) { const r = this.lookup(k, s); if (r) r.v = why(); else s.m.set(k, new Ref(why(), { name: '' })); } return n.ret ? new Return(why()) : undefined; }
      case 'expr': this.safely(n, () => this.ev(n.e, s)); return;
      case 'decl': for (const d of n.v) { if (d.ty.ref && d.e) { const r = this.lv(d.e, s); if (r) { s.m.set(d.n, r); continue; } } const key = d.ty.stat && d; if (key && d.saved) { s.m.set(d.n, d.saved); continue; } const r = new Ref(this.safely(d, () => this.declVal(d, s), d.n), d.ty); if (key) d.saved = r; s.m.set(d.n, r); } return;
      case 'destr': { const v = this.ev(n.e, s); n.ns.forEach((k, i) => s.m.set(k, new Ref(Array.isArray(v) ? v[i] : new Unk(k)))); return; }
      case 'if': { const b = this.scope(s); if (n.init) this.ex(n.init, b); const c = this.ev(n.c, b); if (c instanceof Unk && n.line && (this.matters(n.a) || this.matters(n.b))) this.warn(`${n.file}, line ${n.line}: this condition depends on ${c.why}, which is not in the opened files. The code that depends on it is left out.`); if (c instanceof Unk) return; return this.truth(c) ? this.ex(n.a, b) : n.b ? this.ex(n.b, b) : undefined; }
      case 'for': { const b = this.scope(s); this.ex(n.init, b); for (;;) { const c = n.c ? this.ev(n.c, b) : true; if (c instanceof Unk && n.line && this.matters(n.a)) this.warn(`${n.file}, line ${n.line}: this loop depends on ${c.why}, which is not in the opened files, so its volumes are missing.`); if (!this.truth(c)) break; const r = this.ex(n.a, b); if (r === BREAK) break; if (r instanceof Return) return r; if (n.st) this.ev(n.st, b); this.tick(); } return; }
      case 'do': do { const r = this.ex(n.a, s); if (r === BREAK) break; if (r instanceof Return) return r; } while (this.truth(this.ev(n.c, s))); return;
      case 'each': { let c = this.ev(n.c, s); if (c instanceof Map) c = [...c]; if (c instanceof Unk && this.matters(n.a)) this.warn(`${n.a.file || n.c.file || ''}${n.c.line ? `, line ${n.c.line}: ` : ''}this loop depends on ${c.why}, which is not in the opened files, so its volumes are missing.`); if (Array.isArray(c)) for (let i = 0; i < c.length; i++) { const b = this.scope(s); if (n.ns) n.ns.forEach((k, q) => b.m.set(k, new Ref(Array.isArray(c[i]) ? c[i][q] : new Unk(k)))); else b.m.set(n.n, n.ty.ref ? this.elem(c, i) : new Ref(this.store(c[i], n.ty), n.ty)); const r = this.ex(n.a, b); if (r === BREAK) break; if (r instanceof Return) return r; } return; }
      case 'switch': { const v = this.ev(n.c, s); let i = n.cs.findIndex(c => c.v && this.eq(this.ev(c.v, s), v)); if (i < 0) i = n.cs.findIndex(c => !c.v); const b = this.scope(s); if (i >= 0) for (; i < n.cs.length; i++) for (const q of n.cs[i].b) { const r = this.ex(q, b); if (r === BREAK) return; if (r) return r; } return; }
      case 'return': return new Return(n.e ? this.ev(n.e, s) : undefined); case 'break': return BREAK; case 'continue': return CONT;
    }
  }
  // A line that trips this reader is left out and named. The rest of the detector is still read.
  safely(n, f, name = 'this line') { try { return f(); } catch (e) { if (!(e instanceof TypeError || e instanceof RangeError || e instanceof SyntaxError)) throw e; this.warn(`${n.file}, line ${n.line}: this line could not be read and is left out.`); return new Unk(name); } }
  eq(a, b) { if (a instanceof Iter && b instanceof Iter) return a.i === b.i; return isNum(a) && isNum(b) ? Number(a) === Number(b) : (a ?? null) === (b ?? null); }
  elem(a, i) { return { get v() { return a[i]; }, set v(x) { a[i] = x; }, ty: null }; }
  lv(n, s) {
    if (n.k === 'id') return this.lookup(n.n[n.n.length - 1], s) || null;
    if (n.k === 'idx') { const a = this.ev(n.a, s), i = this.ev(n.i, s); if (Array.isArray(a) && isNum(i)) { const j = Number(i); return this.elem(a, j); } if (isVec(a)) { const k = 'xyz'[Number(i)]; return { get v() { return a[k]; }, set v(x) { a[k] = Number(x); } }; } if (a instanceof Iter) return this.elem(a.a, a.i + Number(i)); if (a instanceof Map) return { get v() { return a.has(i) ? a.get(i) : new Unk('a map entry'); }, set v(x) { a.set(i, x); } }; return null; }
    if (n.k === 'mem') { let a = this.ev(n.a, s); if (a instanceof Iter) a = a.v; if (a instanceof Obj && a.f?.has(n.n)) return a.f.get(n.n); if (Array.isArray(a) && /^(first|second)$/.test(n.n)) return this.elem(a, n.n === 'first' ? 0 : 1); return null; }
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
      case 'pf': { const r = this.lv(n.a, s); if (r?.v instanceof Iter) { const o = r.v; r.v = new Iter(o.a, o.i + (n.o === '++' ? 1 : -1)); return o; } if (!r || !isNum(r.v)) return new Unk('a counter'); const o = r.v, one = typeof o === 'bigint' ? 1n : 1; r.v = n.o === '++' ? o + one : o - one; return o; }
      case 'bin': { if (n.o === '&&') { const a = this.ev(n.a, s); if (!(a instanceof Unk) && !this.truth(a)) return false; const b = this.ev(n.b, s); return !(b instanceof Unk) && !this.truth(b) ? false : a instanceof Unk ? a : b instanceof Unk ? b : true; } if (n.o === '||') { const a = this.ev(n.a, s); if (this.truth(a)) return true; const b = this.ev(n.b, s); return this.truth(b) || (a instanceof Unk ? a : b instanceof Unk ? b : false); } const a = this.ev(n.a, s); if (n.o === '>>' && !isNum(a)) { const r = this.lv(n.b, s); if (r) r.v = new Unk('a value that is read from a file'); return a; } return this.bin(n.o, a, this.ev(n.b, s)); }
      case 'asg': { let v = this.ev(n.b, s); const r = this.lv(n.a, s); if (n.o) v = this.bin(n.o, r ? r.v : this.ev(n.a, s), v); if (r) { if (n.b.k === 'list' && r.ty) v = this.make(r.ty, v, true); r.v = this.store(v, r.ty || { name: '' }); } return v; }
      case 'idx': { const r = this.lv(n, s); if (r) { const v = r.v; return v === undefined ? new Unk(`an array element outside its size (${n.file}, line ${n.line})`) : v; } const a = this.ev(n.a, s); return a instanceof Unk ? a : new Unk('an array element'); }
      case 'mem': { let a = this.ev(n.a, s); if (a instanceof Iter) a = a.v; if (a instanceof Obj && a.f?.has(n.n)) return a.f.get(n.n).v; if (Array.isArray(a)) { if (n.n === 'first') return a[0]; if (n.n === 'second') return a[1]; } return a instanceof Unk ? a : new Unk(`"${n.n}"`); }
      case 'new': n.used = true; return this.construct(n.c, n.a.map(e => this.ev(e, s)), n);
      case 'newarr': { const k = N(this.ev(n.n, s)); const l = n.init ? this.ev(n.init, s) : []; return Array.from({ length: Math.min(1e6, k || 0) }, (_, i) => i < l.length ? this.coerce(l[i], n.ty) : this.zero(n.ty)); }
      case 'call': return this.invoke(n, s);
    }
    return new Unk('an expression');
  }
  name(n, s) {
    const l = n.n[n.n.length - 1], q = n.n.length > 1 ? n.n[n.n.length - 2] : null; if (q === 'CLHEP' && CPP_UNITS.has(l)) return UNITS[l]; /* the unit, even where a variable has the same name */ const r = this.lookup(l, s); if (r) return r.v === undefined ? new Unk(`"${l}"`) : r.v;
    if (own(AX, l)) return AX[l]; if (l === 'G4cout' || l === 'G4cerr' || l === 'cout' || l === 'cerr') return new Unk('printing'); if (l === 'G4endl' || l === 'endl') return '\n';
    if (own(CONSTS, l) && l !== 'e') return CONSTS[l];
    // L is Geant4's name for a litre, but in detector code it is far more often a length from a header, so it is NA while a header is missing
    if (q === null && this.missing.length && /^([dcm]?L|pc|bar|minute|hour|day|year)$/.test(l)) return new Unk(`"${l}"`); if (CPP_UNITS.has(l) && (q === null || q === 'CLHEP')) return UNITS[l];
    if (this.funcs.some(f => f.n === l)) return new Obj('fn', { n: l }); if (q && /max/i.test(l)) return Number.MAX_VALUE; return new Unk(`"${n.n.join('::')}"`);
  }
  unary(n, s) {
    if (n.o === '&') return this.ev(n.a, s); if (n.o === '*') { const v = this.ev(n.a, s); return v instanceof Iter ? v.v : Array.isArray(v) ? v[0] : v; }
    if (n.o === '++' || n.o === '--') { const r = this.lv(n.a, s); if (r?.v instanceof Iter) return r.v = new Iter(r.v.a, r.v.i + (n.o === '++' ? 1 : -1)); if (!r || !isNum(r.v)) return new Unk('a counter'); const one = typeof r.v === 'bigint' ? 1n : 1; return r.v = n.o === '++' ? r.v + one : r.v - one; }
    const v = this.ev(n.a, s); if (v instanceof Unk) return v; if (n.o === '!') return !this.truth(v); if (n.o === '-') return isVec(v) ? v.clone().negate() : isNum(v) ? (typeof v === 'boolean' ? -Number(v) : -v) : new Unk('a value'); return v;
  }
  // text built with a string stream, for example the name of a layer
  write(o, b) { if (b instanceof Obj && b.cls === 'manip') { if ('w' in b) o.w = b.w; if ('fill' in b) o.fill = b.fill; if ('p' in b) o.p = b.p; return o; } if (b instanceof Unk || b instanceof Obj) { o.bad ||= b.why || 'a value'; return o; } let t = typeof b === 'number' ? String(+b.toPrecision(o.p || 6)) : typeof b === 'boolean' ? String(+b) : String(b); if (o.w) t = t.padStart(o.w, o.fill || ' '); o.w = 0; o.s += t; return o; }
  bin(o, a, b) {
    if (o === '<<' && a instanceof Obj && a.cls === 'stream') return this.write(a, b);
    if (a instanceof Iter && isNum(b) && /^[-+]$/.test(o)) return new Iter(a.a, a.i + (o === '+' ? 1 : -1) * Number(b)); if (a instanceof Iter && b instanceof Iter) { if (o === '-') return BigInt(a.i - b.i); if (o === '<') return a.i < b.i; }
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
    if (s.self?.base && /^(Set|Get)(LogicalVolume|Translation|Rotation|CopyNo|Name|MotherLogical)$/.test(l)) return this.method(s.self.base, l, args, refs, n);
    if (this.alias[l] && !this.classes[l]) return this.make({ ...this.alias[l], ptr: false, ref: false }, args, n.brace);
    if (/_cast$/.test(l)) return this.coerce(args[0], this.tplType(f.tpl)); if (/^make_(unique|shared)$/.test(l)) return this.construct(this.tplType(f.tpl).name, args, n);
    if (/^(vector|array|list|set)$/.test(l)) return this.vector({ name: l, tpl: f.tpl }, args, n.brace); if (l === 'make_pair' || l === 'pair') return args;
    if (own(MF, l)) { const u = args.find(a => a instanceof Unk); return u || MF[l](...args.map(N)); }
    if (/^(abs|G4abs|max|min|G4max|G4min)$/.test(l)) { const u = args.find(a => a instanceof Unk); if (u) return u; if (/abs/.test(l)) return typeof args[0] === 'bigint' ? (args[0] < 0n ? -args[0] : args[0]) : Math.abs(N(args[0])); const v = args.reduce((a, b) => (/max/.test(l) ? N(b) > N(a) : N(b) < N(a)) ? b : a); return v; }
    if (/^(G4lrint|lrint|G4int|int)$/.test(l)) return isNum(args[0]) ? BigInt(/lrint/.test(l) ? Math.round(N(args[0])) : Math.trunc(N(args[0]))) : args[0]; if (PRIM.has(l) && l !== 'G4String') return this.coerce(args[0], { name: l });
    if (l === 'to_string' || l === 'G4String' || l === 'string') return args[0] instanceof Unk ? args[0] : String(args[0] ?? ''); if (l === 'move' || l === 'forward') return args[0]; if (l === 'sqr') return this.bin('*', args[0], args[0]);
    if (q === 'G4Material') { if (l === 'GetMaterial') return this.mats[args[0]] || new Obj('G4Material', { name: String(args[0]), density: nistDensity(args[0]) }); return l === 'GetMaterialTable' ? Object.values(this.mats) : new Unk('the material table'); }
    if (q === 'G4VisAttributes' && l === 'GetInvisible') return new Obj('G4VisAttributes', { vis: false }); if ((q === 'G4Colour' || q === 'G4Color') && own(COL, l)) return new Obj('G4Colour', { hex: COL[l], a: 1 });
    if (q === 'G4UnitDefinition' && l === 'GetValueOf') return own(UNITS, args[0]) ? UNITS[args[0]] : new Unk('a unit'); if (q === 'G4UIcommand' && l === 'ConvertToString') return String(args[0]);
    if (/^G4(Exception|Random)/.test(l)) return new Unk('a random or error call'); if (/^(G4UniformRand|rand|random|drand48)$/.test(l) || (q === 'G4RandGauss' || q === 'RandFlat' || q === 'RandGauss') && l === 'shoot') return new Unk('a random number'); if (l === 'getenv') return new Unk(`the environment variable ${textOf(args[0])}`);
    if (l === 'setw') return new Obj('manip', { w: N(args[0]) }); if (l === 'setfill') return new Obj('manip', { fill: textOf(args[0]) }); if (l === 'setprecision') return new Obj('manip', { p: N(args[0]) }); if (/^(stoi|stol|atoi|atol)$/.test(l) && typeof args[0] === 'string') return BigInt(parseInt(args[0], 10) || 0); if (/^(stod|stof|atof|strtod)$/.test(l) && typeof args[0] === 'string') return parseFloat(args[0]) || 0;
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
      case 'HepRotationX': case 'HepRotationY': case 'HepRotationZ': return this.guard(a, () => new THREE.Matrix4()['makeRotation' + c[11]](num(0)));
      case 'G4RotateX3D': case 'G4RotateY3D': case 'G4RotateZ3D': return this.guard(a, () => new THREE.Matrix4()[{ X: 'makeRotationX', Y: 'makeRotationY', Z: 'makeRotationZ' }[c[8]]](num(0))); case 'G4Rotate3D': return isMat(a[0]) ? a[0].clone() : this.guard(a, () => isVec(a[1]) ? new THREE.Matrix4().makeRotationAxis(a[1].clone().normalize(), num(0)) : new THREE.Matrix4());
      case 'G4Translate3D': return this.guard(a, () => { const v = isVec(a[0]) ? a[0] : new THREE.Vector3(num(0), num(1), num(2)); return new THREE.Matrix4().makeTranslation(v); }); case 'G4TranslateX3D': return new THREE.Matrix4().makeTranslation(num(0), 0, 0); case 'G4TranslateY3D': return new THREE.Matrix4().makeTranslation(0, num(0), 0); case 'G4TranslateZ3D': return new THREE.Matrix4().makeTranslation(0, 0, num(0));
      case 'G4Scale3D': return new THREE.Matrix4().makeScale(num(0), a.length > 1 ? num(1) : num(0), a.length > 2 ? num(2) : num(0)); case 'G4ReflectX3D': return new THREE.Matrix4().makeScale(-1, 1, 1); case 'G4ReflectY3D': return new THREE.Matrix4().makeScale(1, -1, 1); case 'G4ReflectZ3D': return new THREE.Matrix4().makeScale(1, 1, -1);
      case 'G4Transform3D': if (!a.length) return new THREE.Matrix4(); return isMat(a[0]) ? (isVec(a[1]) ? a[0].clone().setPosition(a[1]) : a[1] instanceof Unk ? a[1] : a[0].clone()) : a[0];
      case 'stringstream': case 'ostringstream': return new Obj('stream', { s: typeof a[0] === 'string' ? a[0] : '' }); case 'ifstream': case 'fstream': case 'istringstream': return new Unk('a file that is read');
      case 'G4String': case 'string': return a[0] instanceof Unk ? a[0] : String(a[0] ?? ''); case 'map': case 'unordered_map': return new Map(a[0] instanceof Map ? a[0] : a.filter(q => Array.isArray(q) && q.length === 2)); case 'pair': return a;
      case 'G4Colour': case 'G4Color': { const h = i => Math.round(255 * Math.min(1, Math.max(0, i < a.length ? num(i) : 1))).toString(16).padStart(2, '0'); return new Obj('G4Colour', { hex: '#' + h(0) + h(1) + h(2), a: a.length > 3 ? num(3) : 1 }); }
      case 'G4VisAttributes': { const o = new Obj(c, { vis: true }); for (const x of a) { if (typeof x === 'boolean') o.vis = x; if (x?.cls === 'G4Colour') { o.hex = x.hex; o.a = x.a; } if (x?.cls === 'G4VisAttributes') Object.assign(o, x); } return o; }
      case 'G4Material': { // (name, Z, A, density ...), (name, density, number of components ...) or (name, density, base material ...)
        const long = a.length >= 4 && (a[2] instanceof Unk ? null : isNum(a[2]) && (typeof a[2] !== 'bigint' || num(3) > 3)), d = long === null ? NaN : (long ? num(3) : num(1)) / G_CM3, m = new Obj(c, { name: textOf(a[0]), density: Number.isFinite(d) ? d : undefined }); this.mats[m.name] = m; return m; }
      case 'G4LogicalVolume': { const l = new Obj(c, { solid0: a[0], mat: a[1], name: textOf(a[2] ?? 'volume'), kids: [] }); this.lvs.push(l); if (a[0] instanceof Unk) this.warn(`Volume "${l.name}" uses ${a[0].why} as its shape, which is not in the opened files.`); return l; }
      case 'G4AssemblyVolume': return new Obj(c, { parts: [], imprints: 0 });
      case 'G4PVPlacement': return this.place(a, n);
      case 'G4PVReplica': case 'G4PVDivision': { const p = new Obj(c, { name: textOf(a[0]), lv: a[1], mother: motherOf(a[2]), rep: { axis: a[3], n: num(4), w: num(5), off: a.length > 6 ? num(6) : 0 } }); if (c === 'G4PVDivision') p.div = a.length > 6 ? p.rep : typeof a[4] === 'bigint' ? { axis: a[3], n: num(4), w: 0, off: num(5) } : { axis: a[3], n: 0, w: num(4), off: num(5) }; p.mother?.kids?.push(p); return p; }
      case 'G4PVParameterised': { const p = new Obj(c, { name: textOf(a[0]), lv: a[1], mother: motherOf(a[2]), par: { n: num(4), o: a[5] } }); p.mother?.kids?.push(p); return p; }
      case 'G4ExtrudedSection': case 'ZSection': return { z: num(0), x: a[1]?.x || 0, y: a[1]?.y || 0, scale: a.length > 2 ? num(2) : 1 };
      case 'G4TriangularFacet': case 'G4QuadrangularFacet': { const v = a.filter(isVec).map(q => q.toArray()); if (/RELATIVE/.test(String(a[a.length - 1]?.why))) for (let i = 1; i < v.length; i++) v[i] = v[i].map((x, k) => x + v[0][k]); return new Obj(c, { v }); }
    }
    const sp = this.solid(c, a, n); if (sp) return new Obj(c, { solid: sp, name: textOf(a[0]) });
    if (/^G4.*(Solid|Tubs|Box|Trap)$/.test(c) && !/BoundingBox$/.test(c)) this.warn(`${n ? `${n.file}, line ${n.line}: ` : ''}${c} is not supported, so "${a[0]}" is not drawn.`);
    return new Obj(c, { args: a, name: typeof a[0] === 'string' ? a[0] : c });
  }
  // {x, y, z} where Geant4 expects a vector
  vec(v) { return Array.isArray(v) && v.length <= 3 && v.every(q => isNum(q) || q instanceof Unk) ? this.construct('G4ThreeVector', v) : v; }
  guard(a, f) { return a.find(x => x instanceof Unk) || f(); }
  solid(c, a, n) {
    const bad = a.slice(1).find(x => x instanceof Unk && !/ABSOLUTE/.test(x.why)), num = i => N(a[i]), arr = (v, k) => (Array.isArray(v) ? v : []).slice(0, k).map(N);
    const known = own(S, c) || /^G4(Trap|Polycone|Polyhedra|GenericPolycone|ExtrudedSolid|CutTubs|Tet|GenericTrap|TwistedBox|TwistedTrd|TwistedTubs|TessellatedSolid|UnionSolid|SubtractionSolid|IntersectionSolid|MultiUnion|DisplacedSolid|ScaledSolid|ReflectedSolid)$/.test(c); if (!known) return null;
    const odd = /^G4(Union|Subtraction|Intersection|Displaced)Solid$/.test(c) && a.slice(c === 'G4DisplacedSolid' ? 2 : 3).find(x => x !== null && x !== undefined && !isMat(x) && !isVec(this.vec(x)) && !(isNum(x) && !Number(x)) && !(x instanceof Unk)); // a rotation or shift that is neither
    const o = { name: textOf(a[0]) }; if (odd) return Object.assign(o, { type: 'NA', why: `its size depends on a shift or rotation that could not be read${n ? ` (${n.file}, line ${n.line})` : ''}` }); if (bad) return Object.assign(o, { type: 'NA', why: `its size depends on ${bad.why}${n ? ` (${n.file}, line ${n.line})` : ''}, which is not in the opened files` });
    if (own(S, c)) { const [type, f] = S[c]; o.type = type; f.split(' ').forEach((k, i) => { o[k] = i + 1 < a.length ? num(i + 1) : 0; }); if (c === 'G4Tubs' && a.length < 6) o.dphi = 2 * Math.PI; if (o.dphi > 2 * Math.PI) o.dphi = 2 * Math.PI; return o; }
    const boolT = i => { const r = this.vec(a[i]), t = this.vec(a[i + 1]); if (r === undefined) return new THREE.Matrix4(); if (isMat(r) && t === undefined) return r.clone(); const m = isMat(r) ? r.clone().invert() : new THREE.Matrix4(); return isVec(t) ? m.setPosition(t) : m; };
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
    a = [a[0], this.vec(a[1]), ...a.slice(2)]; const active = isMat(a[0]) && !(isVec(a[1]) || a[1] instanceof Unk), r = active ? a.slice(1) : a.slice(2), p = new Obj('G4PVPlacement', { rot: active ? null : a[0], pos: active ? null : this.copy(a[1]), tf: active ? this.copy(a[0]) : null }); // Geant4 copies the position now, but only remembers where the rotation is
    if (typeof r[0] === 'string') { p.name = r[0]; p.lv = r[1]; } else { p.lv = r[0]; p.name = textOf(r[1] ?? r[0]?.name); } p.mother = motherOf(r[2]); p.copyNo = N(r[4]) || 0;
    const u = [a[0], a[1]].find(x => x instanceof Unk), w = [r[0], r[2]].find(x => x instanceof Unk), at = n?.file ? ` (${n.file}, line ${n.line})` : ''; if (u) p.na = `its position depends on ${u.why}${at}, which is not in the opened files`; else if (!active && !(isVec(p.pos) || p.pos === null || (isNum(p.pos) && !Number(p.pos)))) p.na = `its position could not be read${at}`; else if (!active && !(isMat(p.rot) || p.rot === null || p.rot === undefined || (isNum(p.rot) && !Number(p.rot)))) p.na = `its rotation could not be read${at}`; if (w) this.na.push({ name: p.name, why: `it depends on ${w.why}${at}, which is not in the opened files`, lost: true });
    this.pvs.push(p); p.mother?.kids?.push(p); return p;
  }
  method(o, m, a, refs, n, self) {
    if (o instanceof Iter) o = o.v; if (o instanceof Unk) return o; if (o === null || o === undefined) return new Unk('an empty pointer');
    if (Array.isArray(o) || o instanceof Map) { if (/^c?begin$/.test(m)) return new Iter(o instanceof Map ? [...o] : o, 0); if (/^c?end$/.test(m)) return new Iter(o instanceof Map ? [...o] : o, o.size ?? o.length); }
    if (o instanceof Map) { switch (m) { case 'size': return BigInt(o.size); case 'empty': return !o.size; case 'clear': o.clear(); return; case 'count': return o.has(a[0]) ? 1n : 0n; case 'contains': return o.has(a[0]); case 'at': return o.has(a[0]) ? o.get(a[0]) : new Unk('a map entry'); case 'erase': o.delete(a[0]); return; case 'find': { const l = [...o], i = l.findIndex(q => this.eq(q[0], a[0])); return new Iter(l, i < 0 ? l.length : i); } case 'insert': case 'emplace': case 'try_emplace': { const [k, v] = a.length > 1 ? a : Array.isArray(a[0]) ? a[0] : []; if (k !== undefined && !o.has(k)) o.set(k, v); return; } case 'insert_or_assign': o.set(a[0], a[1]); return; } return new Unk(`a map's ${m}()`); }
    if (o instanceof Obj && o.user) { const f = this.find(o.cls, m, a); if (f) return this.call(f, a, o, refs); return o.base ? this.method(o.base, m, a, refs, n, self) : new Unk(`${o.cls}::${m}()`); }
    const x = N(a[0]);
    if (isVec(o)) { switch (m) { case 'x': case 'getX': return o.x; case 'y': case 'getY': return o.y; case 'z': case 'getZ': return o.z; case 'setX': o.x = x; return; case 'setY': o.y = x; return; case 'setZ': o.z = x; return; case 'set': o.set(x, N(a[1]), a.length > 2 ? N(a[2]) : 0); return; case 'mag': case 'r': return o.length(); case 'mag2': return o.lengthSq(); case 'perp': case 'rho': return Math.hypot(o.x, o.y); case 'phi': case 'getPhi': return Math.atan2(o.y, o.x); case 'theta': case 'getTheta': return Math.acos(o.z / o.length()); case 'unit': return o.clone().normalize(); case 'cross': return o.clone().cross(a[0]); case 'dot': return o.dot(a[0]);
      case 'rotateX': case 'rotateY': case 'rotateZ': return o.applyMatrix4(new THREE.Matrix4()['makeRotation' + m[6]](x)); case 'rotate': return isVec(a[0]) ? o.applyAxisAngle(a[0].clone().normalize(), N(a[1])) : isVec(a[1]) ? o.applyAxisAngle(a[1].clone().normalize(), x) : o; case 'transform': return o.applyMatrix4(a[0]); case 'setRThetaPhi': { const [r, t, f] = a.map(N); o.set(r * Math.sin(t) * Math.cos(f), r * Math.sin(t) * Math.sin(f), r * Math.cos(t)); return; } case 'setMag': o.setLength(x); return; case 'setRhoPhiZ': { const [r, f, z] = a.map(N); o.set(r * Math.cos(f), r * Math.sin(f), z); return; } } return new Unk(`a vector's ${m}()`); }
    if (isMat(o)) { switch (m) { case 'rotateX': case 'rotateY': case 'rotateZ': if (!Number.isFinite(x)) o.na = `a rotation on ${n.file}, line ${n.line} depends on ${a[0]?.why}`; return o.premultiply(new THREE.Matrix4()['makeRotation' + m[6]](x)); case 'rotate': return o.premultiply(new THREE.Matrix4().makeRotationAxis((isVec(a[1]) ? a[1] : a[0]).clone().normalize(), N(isVec(a[1]) ? a[0] : a[1]))); case 'inverse': return o.clone().invert(); case 'invert': return o.invert(); case 'transform': return o.premultiply(a[0]); case 'getRotation': return new THREE.Matrix4().extractRotation(o); case 'getTranslation': return new THREE.Vector3().setFromMatrixPosition(o); case 'set': o.copy(this.construct('G4RotationMatrix', a)); return o; case 'rotateAxes': return o.premultiply(new THREE.Matrix4().makeBasis(a[0], a[1], a[2])); } return new Unk(`a rotation's ${m}()`); }
    if (Array.isArray(o)) { switch (m) { case 'emplace_back': if (a.length > 1) { o.push(this.construct(this.tplType(self?.ty?.tpl).name, a)); return; } case 'push_back': case 'insert': if (Array.isArray(a[0]) && self?.ty?.tpl && /^G4/.test(this.tplType(self.ty.tpl).name)) { o.push(this.construct(this.tplType(self.ty.tpl).name, a[0])); return; } o.push(this.copy(a[a.length - 1])); return; case 'size': return BigInt(o.length); case 'at': return o[x] ?? new Unk('an array element'); case 'front': return o[0]; case 'back': return o[o.length - 1]; case 'empty': return !o.length; case 'clear': o.length = 0; return; case 'resize': while (o.length < x) o.push(a.length > 1 ? this.copy(a[1]) : this.zero(this.tplType((self?.ty?.tpl || 'double').split(',')[0]))); o.length = x; return; case 'assign': o.length = 0; for (let i = 0; i < x; i++) o.push(this.copy(a[1])); return; case 'data': return o; case 'reserve': return; } return new Unk(`a list's ${m}()`); }
    if (typeof o === 'string') return /^(c_str|data|str)$/.test(m) ? o : /^(size|length)$/.test(m) ? BigInt(o.length) : m === 'empty' ? !o.length : m === 'substr' ? o.substr(x, a.length > 1 ? N(a[1]) : undefined) : new Unk(`a string's ${m}()`);
    if (!(o instanceof Obj)) return m === 'get' ? o : new Unk(`${m}()`); if (m === 'get') return o;
    if (o.solid) { if (o.solid.type === 'Tessellated' && m === 'AddFacet') { if (a[0]?.v) o.solid.facets.push(a[0].v); return true; } if (o.solid.type === 'MultiUnion' && m === 'AddNode') { o.solid.nodes.push({ solid: a[0].solid, matrix: isMat(a[1]) ? a[1].clone() : new THREE.Matrix4() }); return; } if (m === 'GetName') return o.name; const st = m.match(/^([SG]et)(.+)$/), k = st && own(SETTERS, st[2]) && SETTERS[st[2]]; if (k && k in o.solid) { if (st[1] === 'Set') { o.solid[k] = x; return; } return o.solid[k]; } if (m === 'Voxelize' || m === 'SetSolidClosed') return; return new Unk(`${o.cls}::${m}()`); }
    switch (o.cls) {
      case 'stream': if (m === 'str') { if (a.length) { o.s = textOf(a[0]); o.bad = null; return; } return o.bad ? new Unk(o.bad) : o.s; } if (m === 'precision') o.p = x; return;
      case 'G4NistManager': if (/^(FindOrBuildMaterial|FindMaterial|BuildMaterialWithNewDensity|ConstructNewGasMaterial|ConstructNewMaterial)$/.test(m)) { const nm = String(a[0]), d = m === 'BuildMaterialWithNewDensity' ? N(a[2]) / G_CM3 : m === 'ConstructNewMaterial' ? N(a[3]) / G_CM3 : nistDensity(nm); return this.mats[nm] ||= new Obj('G4Material', { name: nm, density: d }); } return new Obj(m, { args: a });
      case 'G4Material': if (m === 'GetName') return o.name; if (m === 'GetDensity') return o.density === undefined ? new Unk(`the density of ${o.name}`) : o.density * G_CM3; return;
      case 'G4LogicalVolume': if (m === 'SetVisAttributes') { const v = a[0]; if (v?.cls === 'G4VisAttributes') o.va = v; else if (v?.cls === 'G4Colour') o.va = { vis: true, hex: v.hex, a: v.a }; return; } if (m === 'GetSolid') return o.solid0; if (m === 'GetMaterial') return o.mat; if (m === 'GetName') return o.name; if (m === 'SetMaterial') { o.mat = a[0]; return; } if (m === 'SetSolid') { o.solid0 = a[0]; return; } if (m === 'GetNoDaughters') return BigInt(o.kids.length); if (m === 'GetDaughter') return o.kids[x]; return;
      case 'G4VisAttributes': if (/^SetVisibility$/.test(m)) o.vis = !!a[0]; if (/^SetColou?r$/.test(m)) { const c = a[0]?.cls === 'G4Colour' ? a[0] : this.construct('G4Colour', a); o.hex = c.hex; o.a = c.a; } return;
      case 'G4PVPlacement': case 'G4PVParam': case 'G4PVReplica': case 'G4PVParameterised': if (m === 'SetTranslation') { o.pos = this.copy(this.vec(a[0])); if (!isVec(o.pos)) o.na = o.pos?.why || 'a value'; return; } if (m === 'SetRotation') { o.rot = a[0]; if (a[0] instanceof Unk) o.na = a[0].why; return; } if (m === 'GetTranslation' || m === 'GetObjectTranslation') return o.tf ? new THREE.Vector3().setFromMatrixPosition(o.tf) : this.copy(o.pos) || new THREE.Vector3(); if (m === 'GetLogicalVolume') return o.lv; if (m === 'SetLogicalVolume') { o.lv = a[0]; return; } if (m === 'GetName') return o.name; if (m === 'GetRotation') return o.rot; if (m === 'SetCopyNo') { o.copyNo = x; return; } if (m === 'GetCopyNo') return BigInt(o.copyNo || 0); if (m === 'GetMotherLogical') return o.mother; return;
      case 'G4AssemblyVolume': if (m === 'AddPlacedVolume' || m === 'AddPlacedAssembly') { o.parts.push({ v: a[0], m: isMat(a[1]) && !isVec(a[1]) && a.length === 2 ? a[1].clone() : (isMat(a[2]) ? a[2].clone() : new THREE.Matrix4()).setPosition(isVec(a[1]) ? a[1] : new THREE.Vector3()) }); return; } if (m === 'MakeImprint') { const T = isMat(a[1]) && !isVec(a[2]) ? a[1] : (isMat(a[2]) ? a[2].clone() : new THREE.Matrix4()).setPosition(isVec(a[1]) ? a[1] : new THREE.Vector3()); const put = (as, M) => { for (const q of as.parts) { const W = M.clone().multiply(q.m); if (q.v.cls === 'G4AssemblyVolume') put(q.v, W); else { const p = new Obj('G4PVPlacement', { name: q.v.name, lv: q.v, tf: W, mother: a[0], copyNo: o.imprints }); a[0].kids?.push(p); } } }; o.imprints++; put(o, T); return; } return;
      case 'G4GDMLParser': if (m === 'Read') { this.gdml = a[0] instanceof Unk ? '' : String(a[0]); return; } if (m === 'GetWorldVolume') return new Obj('gdmlWorld', { file: this.gdml }); return;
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
        if (!Number.isFinite(p.par.n)) this.warn(`The number of copies of "${p.name}" is not known, so they are not drawn.`); const base = LV(p.lv), out = []; let lost = 0, why = ''; for (let i = 0; i < Math.min(p.par.n || 0, 1e5); i++) { const q = new Obj('G4PVParam', { rot: null, pos: new THREE.Vector3(), copyNo: i, lv: p.lv, name: p.name }), k = BigInt(i); let sol = p.lv.solid0; const f = this.find(o.cls, 'ComputeSolid', [k, q]); if (f) sol = this.call(f, [k, q], o) || sol; const c = new Obj(sol.cls, { solid: { ...sol.solid }, name: sol.name }); const T = this.find(o.cls, 'ComputeTransformation', [k, q]); if (T) this.call(T, [k, q], o); let v = base; const D = this.find(o.cls, 'ComputeDimensions', [c, k, q]); if (D) this.call(D, [c, k, q], o); if (D || f) v = { ...base, solid: c.solid }; const M = this.find(o.cls, 'ComputeMaterial', [k, q, null]) || this.find(o.cls, 'ComputeMaterial', [k, q]); if (M) { const mm = this.call(M, [k, q, null].slice(0, M.ps.length), o); if (mm instanceof Obj && mm.name !== base.material.name) v = { ...v, material: mat(mm) }; } const at = mtx(q); if (q.na || at.elements.some(x => !Number.isFinite(x))) { lost++; why ||= q.na; continue; } out.push({ name: p.name, lv: v, matrix: at, copyNo: i }); } if (lost) this.na.push({ name: p.name, n: lost, why: why ? `its position depends on ${why}, which is not in the opened files` : 'its position is not a known number', lost: true }); return out; }
      const M = mtx(p); if (p.mother && (p.na || M.elements.some(x => !Number.isFinite(x)))) { this.na.push({ name: p.name, why: p.na || p.rot?.na || p.tf?.na || 'its position is not a known number', lost: true }); return []; } if (!p.mother && M.elements.some(x => !Number.isFinite(x))) M.identity();
      return [{ name: p.name, lv: LV(p.lv), matrix: M, copyNo: p.copyNo }];
    };
    return PV(pv)[0];
  }
}

// Project headers that the opened files include but that were not opened. Geant4's own have a G4 or physics list name.
const OWN = /^(G4|CLHEP|globals|Randomize|Rand[A-Z]|SystemOfUnits|PhysicalConstants|T[A-Z]|tls\.hh|templates\.hh|g4\w+_defs|(FTF|QGS|QBBC|LBE|NuBeam|Shielding|FTFQGSP|INCLXX|HepMC)\w*\.h)/;
function missingHeaders(files) {
  const have = new Set(Object.keys(files).map(base)), miss = new Set();
  for (const f in files) for (const m of files[f].matchAll(/^\s*#\s*include\s*"([^"]+)"/gm)) { const h = base(m[1]); if (/\./.test(h) && !OWN.test(h) && !have.has(h)) miss.add(h); } return [...miss];
}
export function parseG4Cpp(files, { params = {} } = {}) { // files: {name: text}
  const P = new Program(), src = new Source(files, w => P.warn(w)), names = Object.keys(files).filter(f => !src.fragments.has(f)).sort((a, b) => /\.h/i.test(b) - /\.h/i.test(a)); P.missing = missingHeaders(files);
  for (const f of names) { const pr = new Parser(src.tokens(f), P); while (pr.p) { pr.top(null); if (pr.is('}')) pr.i++; } }
  for (const e of P.enums) P.G.set(e.n, new Ref(e.e ? P.bin('+', P.ev(e.e, P.scope(null, null)), e.off) : e.off, { name: 'int' }));
  const g = P.scope(null, null); g.m = P.G; for (const d of P.globals) try { P.ex(d, g); } catch (e) { if (/too long/.test(e.message)) throw e; }
  const cands = Object.keys(P.classes).filter(c => P.funcs.some(f => f.cls === c && f.n === 'Construct' && f.body)); if (!cands.length) throw new Error(`No Construct() function was found in these source files. ${[...P.warnings].find(w => /^Skipped a part/.test(w)) || 'Open the .cc file of your DetectorConstruction class.'}`);
  // Several classes can have a Construct(): parallel worlds, or a choice of detectors. Detectors come first, and of those the one with the most in it.
  const rank = c => P.derives(c, 'G4VUserDetectorConstruction') ? 0 : P.derives(c, 'G4VUserParallelWorld') || P.derives(c, 'G4VReadOutGeometry') ? 2 : 1; cands.sort((a, b) => rank(a) - rank(b)); const size = r => { let n = 0; const seen = new Set(), go = v => { if (seen.has(v)) return; seen.add(v); n += v.children.length; v.children.forEach(k => go(k.lv)); }; if (r) go(r.lv); return n; }, others = [];
  let best = null; for (const c of cands) { if (best?.root && rank(c) > rank(best.className)) break; const na = P.na, w0 = P.warnings; P.na = []; P.warnings = new Set(w0); const lost = () => { P.na = na; P.warnings = w0; }; try { P.pvs = []; const o = P.start(c); for (const k in params) if (o.f.has(k)) o.f.get(k).v = P.coerce(params[k], o.f.get(k).ty); const r = P.call(P.find(c, 'Construct', []), [], o); if (r?.cls === 'gdmlWorld' && r.file) return { gdml: r.file, warnings: [...P.warnings] }; const made = r?.base || r, w = made?.cls === 'G4PVPlacement' ? made : P.pvs.find(p => !p.mother || p.mother instanceof Unk); if (w) { const root = P.build(w), n = size(root); if (root && (!best?.root || n > best.n)) { if (best?.root) others.push(best.className); best = { root, warnings: P.warnings, className: c, n }; } else { if (root) others.push(c); lost(); } } else if (best?.root) lost(); } catch (e) { P.warn(/too long/.test(e.message) ? 'This detector code runs very long, so reading stopped part of the way. Volumes after that point are missing.' : `Reading ${c} stopped early: ${e.message}`); P.steps = 0; const w = P.pvs.find(p => !p.mother); if (w && !best?.root) { const root = P.build(w); best = { root, warnings: P.warnings, className: c, n: size(root) }; } else if (best?.root) lost(); } }
  if (others.length) P.warn(`These files describe more than one detector. ${best.className} is shown. Not shown: ${others.join(', ')}. Open only the files of one detector to see it.`);
  if (!best?.root) {
    const all = Object.values(files).join('\n'), other = /G4GDMLParser/.test(all) ? 'It reads its geometry from a GDML file. Open that .gdml file instead.' : /G4tgb\w+/.test(all) ? "It reads its geometry from a Geant4 text geometry file (.tg), which TrackScope does not read. Export GDML from your program instead." : /G3toG4|G3G4|G4BuildGeom/.test(all) ? 'It reads its geometry from a Geant3 call list, which TrackScope does not read. Export GDML from your program instead.' : '';
    throw new Error(`No world volume could be built from this source. ${other || [...P.warnings].slice(0, 2).join(' ')}`.trim());
  }
  // Code that places volumes but never ran: another option, or something that a command switches on. Left unsaid, the picture would look complete.
  const idle = P.sites.filter(n => !n.used); if (idle.length) { const by = new Map(); for (const n of idle) (by.get(n.file) || by.set(n.file, []).get(n.file)).push(n.line); P.warn(`${idle.length} of ${P.sites.length} places in this source that put a volume into the detector were not used: ${[...by].slice(0, 4).map(([f, l]) => `${f} line ${l.slice(0, 5).join(', ')}${l.length > 5 ? ' ...' : ''}`).join('; ')}${by.size > 4 ? ` and ${by.size - 4} more files` : ''}. They may belong to another option, or need a command from a macro.`); }
  // name the project headers that would fill the gaps
  if (P.missing.length && (P.warnings.size || P.na.length || P.lvs.some(l => l.solid0?.solid?.type === 'NA'))) return { ...best, na: P.na, missing: P.missing, warnings: [`These project files are included but were not opened: ${P.missing.join(', ')}. Opening them too may fix the points below.`, ...P.warnings] };
  return { ...best, na: P.na, warnings: [...P.warnings] };
}
