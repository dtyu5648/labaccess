// 패키지의 조건식을 eval 없이 계산하는 작은 해석기.
type Env = { vars: Record<string, unknown>; fns?: Record<string, (...a: any[]) => unknown> };
type Node = (e: Env) => any;
const FN: Record<string, (...a: number[]) => number> = {
  abs: Math.abs, sqrt: Math.sqrt, log10: Math.log10, ln: Math.log, exp: Math.exp, sin: Math.sin, cos: Math.cos, asin: Math.asin, acos: Math.acos, atan2: Math.atan2,
  tan: Math.tan, min: Math.min, max: Math.max, round: Math.round, pow: Math.pow,
};
const TOKEN = /\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+)|([A-Za-z_가-힣][\w.가-힣]*)|'([^']*)'|(<=|>=|==|!=|&&|\|\||[-+*/^()<>!,]))/y;

function lex(src: string) {
  const out: { t: 'n' | 'i' | 's' | 'o'; v: string }[] = [];
  TOKEN.lastIndex = 0;
  const s = src.trimEnd();
  while (TOKEN.lastIndex < s.length) {
    const at = TOKEN.lastIndex, m = TOKEN.exec(s);
    if (!m) throw new Error(`식을 읽을 수 없음: "${src}" (${at + 1}번째 글자)`);
    if (m[1] !== undefined) out.push({ t: 'n', v: m[1] });
    else if (m[2] !== undefined) out.push({ t: 'i', v: m[2] });
    else if (m[3] !== undefined) out.push({ t: 's', v: m[3] });
    else out.push({ t: 'o', v: m[4] });
  }
  return out;
}
const BIN: [string[], (o: string, a: any, b: any) => any][] = [
  [['==', '!=', '<', '>', '<=', '>='], (o, a, b) =>
    o === '==' ? a === b : o === '!=' ? a !== b : o === '<' ? a < b : o === '>' ? a > b : o === '<=' ? a <= b : a >= b],
  [['+', '-'], (o, a, b) => (o === '+' ? a + b : a - b)],
  [['*', '/'], (o, a, b) => (o === '*' ? a * b : a / b)],
];
const cache = new Map<string, { run: Node; ids: string[]; calls: string[] }>();

export function compile(src: string) {
  const hit = cache.get(src);
  if (hit) return hit;
  const tk = lex(String(src)); let i = 0;
  const ids: string[] = [], calls: string[] = [];
  const op = (v: string) => tk[i]?.t === 'o' && tk[i].v === v;
  const eat = (v: string) => { if (!op(v)) throw new Error(`식 "${src}"에 "${v}"가 필요함`); i++; };
  const or = (): Node => { let a = and(); while (op('||')) { i++; const l = a, r = and(); a = e => l(e) || r(e); } return a; };
  const and = (): Node => { let a = bin(0); while (op('&&')) { i++; const l = a, r = bin(0); a = e => l(e) && r(e); } return a; };
  const bin = (lv: number): Node => {
    if (lv === BIN.length) return unary();
    let a = bin(lv + 1);
    while (tk[i]?.t === 'o' && BIN[lv][0].includes(tk[i].v)) {
      const o = tk[i++].v, l = a, r = bin(lv + 1), f = BIN[lv][1]; a = e => f(o, l(e), r(e));
    }
    return a;
  };
  const unary = (): Node => {
    if (op('-')) { i++; const a = unary(); return e => -a(e); }
    if (op('!')) { i++; const a = unary(); return e => !a(e); }
    const a = atom();
    if (op('^')) { i++; const b = unary(); return e => Math.pow(a(e), b(e)); }
    return a;
  };
  const atom = (): Node => {
    const t = tk[i++];
    if (!t) throw new Error(`식이 끝나지 않음: "${src}"`);
    if (t.t === 'n') { const n = Number(t.v); return () => n; }
    if (t.t === 's') return () => t.v;
    if (t.t === 'o') { if (t.v !== '(') throw new Error(`식 "${src}"의 "${t.v}" 위치가 잘못됨`); const a = or(); eat(')'); return a; }
    if (op('(')) {
      i++; const args: Node[] = [];
      if (!op(')')) { args.push(or()); while (op(',')) { i++; args.push(or()); } }
      eat(')'); calls.push(t.v);
      return e => {
        const f = (e.fns && Object.hasOwn(e.fns, t.v) && e.fns[t.v]) || (Object.hasOwn(FN, t.v) && FN[t.v]);
        if (!f) throw new Error(`모르는 함수: ${t.v}`);
        return (f as any)(...args.map(a => a(e)));
      };
    }
    if (t.v === 'true' || t.v === 'false') return () => t.v === 'true';
    if (t.v === 'pi') return () => Math.PI;
    ids.push(t.v);
    return e => { if (!Object.hasOwn(e.vars, t.v)) throw new Error(`모르는 이름: ${t.v}`); return e.vars[t.v]; };
  };
  const run = or();
  if (i < tk.length) throw new Error(`식 "${src}"에 남는 글자가 있음`);
  const res = { run, ids, calls };
  cache.set(src, res);
  return res;
}
export const BUILTIN_FNS = Object.keys(FN);
export const evaluate = (src: string | number, vars: Record<string, unknown>, fns?: Env['fns']) =>
  typeof src === 'number' ? src : compile(src).run({ vars, fns });
