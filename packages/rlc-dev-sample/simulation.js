// 직렬 RLC 공명 실험. 배선과 부품 배치를 회로망으로 바꿔 복소 마디 해석으로 푼다.
// 전압은 모두 피크값(진폭)이며, 위상은 CH2에서 CH1을 뺀 값이다.
const C0 = { add: (a, b) => [a[0] + b[0], a[1] + b[1]], sub: (a, b) => [a[0] - b[0], a[1] - b[1]], mul: (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]], div: (a, b) => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; }, abs: a => Math.hypot(a[0], a[1]) };
const SLOTS = ['s1', 's2', 's3'];

function solveCircuit(state, wires, placements) {
  const parent = {}, find = x => (parent[x] === undefined || parent[x] === x ? (parent[x] = x) : (parent[x] = find(parent[x])));
  wires.forEach(([a, b]) => { parent[find(a)] = find(b); });
  const gnd = find('fg.gnd'), w = 2 * Math.PI * state.freq, edges = [];
  const src = find('fg.out');
  for (const s of SLOTS) {
    const kind = placements[s]; if (!kind) continue;
    const y = kind === 'R' ? [1 / state.R, 0] : kind === 'L' ? C0.div([1, 0], [state.rL, w * state.L]) : [0, w * state.C];
    edges.push([find(`${s}.a`), find(`${s}.b`), y]);
  }
  // 오실로스코프 입력 임피던스 1 MΩ. 두 채널의 접지는 장비 안에서 하나로 이어져 있다.
  const sg = find('scope.gnd');
  edges.push([find('ch1.in'), sg, [1e-6, 0]], [find('ch2.in'), sg, [1e-6, 0]]);
  // 떠 있는 마디가 있어도 풀리도록 아주 작은 누설을 둔다.
  const nodes = [...new Set([src, sg, ...edges.flatMap(e => [e[0], e[1]])])].filter(n => n !== gnd);
  const ix = Object.fromEntries(nodes.map((n, i) => [n, i])), N = nodes.length;
  const A = Array.from({ length: N }, () => Array.from({ length: N + 1 }, () => [0, 0]));
  const stamp = (a, b, y) => {
    if (a === b) return;
    if (a !== gnd) A[ix[a]][ix[a]] = C0.add(A[ix[a]][ix[a]], y);
    if (b !== gnd) A[ix[b]][ix[b]] = C0.add(A[ix[b]][ix[b]], y);
    if (a !== gnd && b !== gnd) { A[ix[a]][ix[b]] = C0.sub(A[ix[a]][ix[b]], y); A[ix[b]][ix[a]] = C0.sub(A[ix[b]][ix[a]], y); }
  };
  edges.forEach(e => stamp(...e));
  nodes.forEach(n => stamp(n, gnd, [1e-12, 0]));
  const short = src === gnd;
  if (!short) { // 출력 저항을 가진 전압원을 노튼 등가로 넣는다.
    stamp(src, gnd, [1 / state.Rs, 0]);
    A[ix[src]][N] = C0.add(A[ix[src]][N], [state.fgOn ? state.amp / state.Rs : 0, 0]);
  }
  for (let i = 0; i < N; i++) {
    let p = i; for (let r = i + 1; r < N; r++) if (C0.abs(A[r][i]) > C0.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]];
    for (let r = 0; r < N; r++) if (r !== i && C0.abs(A[r][i]) > 0) { const k = C0.div(A[r][i], A[i][i]); for (let c = i; c <= N; c++) A[r][c] = C0.sub(A[r][c], C0.mul(k, A[i][c])); }
  }
  const V = n => { const m = find(n); return m === gnd ? [0, 0] : C0.div(A[ix[m]][N], A[ix[m]][ix[m]]); };
  const g = V('scope.gnd'), has = t => wires.some(q => q.includes(t));
  return { ch1: has('ch1.in') ? C0.sub(V('ch1.in'), g) : [0, 0], ch2: has('ch2.in') ? C0.sub(V('ch2.in'), g) : [0, 0], grounded: find('scope.gnd') === gnd, short, find };
}
const si = (v, u) => { const t = [[1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n']]; const [k, p] = t.find(([q]) => Math.abs(v) >= q * 0.9999) || t[5]; return `${+(v / k).toPrecision(4)} ${p}${u}`; };

LabAccess.define({
  compute({ state, t, wires, placements }) {
    const q = solveCircuit(state, wires, placements), a1 = C0.abs(q.ch1), a2 = C0.abs(q.ch2);
    const live = a1 > 1e-6, g = live ? a2 / a1 : null;
    let ph = live && a2 > 1e-6 ? (Math.atan2(q.ch2[1], q.ch2[0]) - Math.atan2(q.ch1[1], q.ch1[0])) * 180 / Math.PI : null;
    if (ph !== null) { while (ph > 180) ph -= 360; while (ph <= -180) ph += 360; }
    const N = 400, span = 10 * state.tdiv, w = 2 * Math.PI * state.freq, triggered = live && Math.abs(state.trig) < a1;
    // CH1이 트리거 레벨을 위로 지나는 순간을 화면 가운데에 둔다. 트리거가 안 되면 파형이 흐른다.
    const th = triggered ? Math.asin(state.trig / a1) : (t * 2.3) % (2 * Math.PI), p1 = Math.atan2(q.ch1[1], q.ch1[0]);
    const wave = z => { const m = C0.abs(z), p = Math.atan2(z[1], z[0]) - p1; return Array.from({ length: N + 1 }, (_, i) => m * Math.sin(w * (i / N - 0.5) * span + th + p)); };
    const clip = (ys, d, off) => ys.map(v => { const y = v / d + off; return Math.abs(y) > 4 ? null : y; });
    const traces = [];
    if (state.scopeOn) {
      if (state.ch1On) traces.push({ color: '#ffd23f', label: 'CH1', y: clip(wave(q.ch1), state.vdiv1, 0) });
      if (state.ch2On) traces.push({ color: '#38d9ff', label: 'CH2', y: clip(wave(q.ch2), state.vdiv2, 0) });
    }
    const over = (state.ch1On && a1 / state.vdiv1 > 4) || (state.ch2On && a2 / state.vdiv2 > 4);
    return {
      outputs: { vin: a1, vr: a2, gain: g, phase: ph, triggered: state.scopeOn && triggered, clipped: state.scopeOn && over, grounded: q.grounded },
      displays: {
        scope: { kind: 'wave', on: state.scopeOn, divX: 10, divY: 8, traces, badge: triggered ? "Trig'd" : 'Auto',
          footer: [`CH1 ${si(state.vdiv1, 'V')}/div`, `CH2 ${si(state.vdiv2, 'V')}/div`, `${si(state.tdiv, 's')}/div`, state.ch1On ? `Vp1 ${over && a1 / state.vdiv1 > 4 ? '---' : si(a1, 'V')}` : '', state.ch2On ? `Vp2 ${over && a2 / state.vdiv2 > 4 ? '---' : si(a2, 'V')}` : ''] },
        fg: { kind: 'digits', on: state.fgOn, value: (state.freq / 1000).toFixed(3), unit: 'kHz', footer: [`${state.amp.toFixed(2)} Vp`, 'SINE'] },
      },
    };
  },
  // 이득 모형. A는 인덕터 저항 등 손실을 뭉뚱그린 최대 이득이다.
  predict: (f, p) => p.A / Math.sqrt(1 + (p.Q * (f / p.f0 - p.f0 / f)) ** 2),
  derive: p => ({ bw: p.f0 / p.Q }),
});
