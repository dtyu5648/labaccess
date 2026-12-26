// 전류가 만드는 자기장. 길이는 cm, 자기장은 mT, 전류는 A.
const K = 4 * Math.PI * 1e-2; // μ0 = 4πe-7 T·m/A = 4πe-2 mT·cm/A
const SOL = { N: 630, L: 11.4, R: 1.6 }, COIL = { N: 210, R: 5.7 }, D = 5.7, EARTH = 0.03, LIMIT = 5;
const solenoid = (u, q = SOL) => { const h = q.L / 2, c = v => v / Math.hypot(q.R, v); return (K * q.N / q.L / 2) * (c(u + h) - c(u - h)); }; // 1 A당 mT
const coil = (u, R = COIL.R, N = COIL.N) => (K * N / (2 * R)) * (1 + (u / R) ** 2) ** -1.5;
// 가운데에서 양쪽으로 자기장이 1% 안에서 같은 길이.
const flat = (B, max) => { const B0 = B(0); let a = 0; while (a < max && Math.abs(B(a) / B0 - 1) <= 0.01) a += 0.01; let b = 0; while (b < max && Math.abs(B(-b) / B0 - 1) <= 0.01) b += 0.01; return a + b; };
const PARTS = { SOL: ['sol.a', 'sol.b', 3.2], COIL1: ['coil1.a', 'coil1.b', 5.5], COIL2: ['coil2.a', 'coil2.b', 5.5] };

// 정전류원 + 저항 회로. 전압 한계(18 V)를 넘으면 전류를 비율대로 줄인다. 돌려주는 전류는 a→b가 양수다.
function circuit(amps, wires, placements) {
  const up = {}, find = k => (up[k] === undefined || up[k] === k ? (up[k] = k) : (up[k] = find(up[k])));
  wires.forEach(([a, b]) => { up[find(a)] = find(b); });
  const on = new Set(Object.values(placements)), list = [['DMM', 'dmm.a', 'dmm.com', 0.1], ...Object.entries(PARTS).filter(([k]) => on.has(k)).map(([k, v]) => [k, ...v])];
  const src = find('ps.pos'), gnd = find('ps.neg'), zero = Object.fromEntries(list.map(q => [q[0], 0]));
  if (src === gnd || !amps) return { I: zero, V: 0, closed: false };
  const nodes = [...new Set([src, ...list.flatMap(q => [find(q[1]), find(q[2])])])].filter(n => n !== gnd), ix = Object.fromEntries(nodes.map((n, i) => [n, i])), N = nodes.length;
  const A = nodes.map((_, i) => { const r = Array(N + 1).fill(0); r[i] = 1e-9; return r; });
  for (const [, a, b, R] of list) { const p = ix[find(a)], q = ix[find(b)], g = 1 / R; if (find(a) === find(b)) continue; if (p !== undefined) A[p][p] += g; if (q !== undefined) A[q][q] += g; if (p !== undefined && q !== undefined) { A[p][q] -= g; A[q][p] -= g; } }
  A[ix[src]][N] = amps;
  for (let i = 0; i < N; i++) {
    let p = i; for (let r = i + 1; r < N; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r; [A[i], A[p]] = [A[p], A[i]];
    for (let r = 0; r < N; r++) if (r !== i && A[r][i]) { const k = A[r][i] / A[i][i]; for (let c = i; c <= N; c++) A[r][c] -= k * A[i][c]; }
  }
  const V = n => (n === gnd ? 0 : A[ix[n]][N] / A[ix[n]][ix[n]]), v = V(src), k = Math.min(1, 18 / v);
  const I = Object.fromEntries(list.map(([id, a, b, R]) => [id, find(a) === find(b) ? 0 : ((V(find(a)) - V(find(b))) / R) * k]));
  return { I, V: v * k, closed: k > 0.001 };
}
const digits = (v, n) => { const s = v.toFixed(n); return Number(s) === 0 ? (0).toFixed(n) : s; };

LabAccess.define({
  compute({ state: s, wires, placements }) {
    const q = circuit(s.psOn ? s.iset * (1 + s.panel / 100) : 0, wires, placements), I = q.I;
    // 축 위 한 점의 자기장. at은 트랙 30 cm를 0으로 둔 위치다.
    const field = at => { let b = 0; for (const [slot, x] of [['p30', 0], ['p35', D]]) { const k = placements[slot]; if (k) b += I[k] * (k === 'SOL' ? solenoid(at - x) : coil(at - x)); } return b; };
    const at = s.pos + s.offset - 30, ideal = field(at), raw = ideal + (s.zeroed ? 0 : s.bias), sat = Math.abs(raw) >= LIMIT, bx = Math.max(-LIMIT, Math.min(LIMIT, raw));

    const amp = s.dmmOn ? I.DMM : null;
    return {
      outputs: { bx, amp, bfield: ideal, saturated: sat, closed: q.closed && Math.abs(I.DMM) > 1e-4 },
      displays: {
        ps: { kind: 'digits', on: true, value: s.psOn ? digits(q.closed ? s.iset : 0, 2) : 'OFF', unit: s.psOn ? 'A' : '', footer: [`설정 ${s.iset.toFixed(2)} A`, `${digits(q.V, 1)} V`] },
        dmm: { kind: 'digits', on: s.dmmOn, value: digits(I.DMM, 3), unit: 'A', footer: ['DC'] },
        sensor: { kind: 'digits', on: true, value: sat ? (raw > 0 ? '+OL' : '-OL') : digits(bx, 3), unit: 'mT', footer: [`홀더 ${s.pos.toFixed(1)} cm`, 'x채널 ±5 mT', s.zeroed ? '영점 맞춤' : '영점 필요'] },
      },
      motion: { holder: s.pos - 30, needle: (-Math.atan2(field(12.5), EARTH) * 180) / Math.PI },
    };
  },
  // What-if Lab. 장비 화면과 같은 식에 다른 조건을 넣는다.
  explore({ id, values: v }) {
    const two = id === 'pair', B = id === 'solenoid' ? u => v.I * solenoid(u, v) : id === 'coil' ? u => v.I * coil(u, v.R, v.N) : u => v.I * (coil(u + v.d / 2, v.R, v.N) + coil(u - v.d / 2, v.R, v.N)), far = id === 'solenoid' ? v.L : 2 * v.R + (two ? v.d : 0);
    return { results: { center: B(0), at: B(v.u), flat: flat(B, far) }, curve: Array.from({ length: 161 }, (_, i) => { const x = -far + (2 * far * i) / 160; return { x, y: B(x) }; }) };
  },
  // 1 A당 자기장. x0은 센서가 30 cm 자리에 올 때의 홀더 위치, S는 이론값에 대한 비.
  predict(x, p, run) {
    const u = x - p.x0; if (run === 'solenoid') return p.S * solenoid(u); if (run === 'coil') return p.S * coil(u, p.R);
    return p.S * (coil(u) + (run === 'opposed' ? -1 : 1) * coil(u - D));
  },
});
