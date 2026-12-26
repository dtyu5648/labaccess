// 격리된 Worker 안에서 패키지의 계산 코드를 실행한다. 이 파일은 플랫폼 공통 코드다.
(() => {
  const pkg = {};
  self.LabAccess = {
    define(o) { Object.assign(pkg, o); },
    recommend(f) { pkg.recommend = f; },
  };
  const solve = (A, b) => {
    const n = b.length, M = A.map((r, i) => [...r, b[i]]);
    for (let i = 0; i < n; i++) {
      let p = i;
      for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
      if (!(Math.abs(M[p][i]) > 1e-14)) return null;
      [M[i], M[p]] = [M[p], M[i]];
      for (let r = 0; r < n; r++) if (r !== i) {
        const k = M[r][i] / M[i][i];
        for (let c = i; c <= n; c++) M[r][c] -= k * M[i][c];
      }
    }
    return M.map((r, i) => r[n] / r[i]);
  };
  const inverse = A => {
    const cols = A.map((_, j) => solve(A, A.map((__, i) => (i === j ? 1 : 0))));
    return cols.some(c => !c) ? null : A.map((_, i) => cols.map(c => c[i]));
  };
  // 매개변수는 u = p / 기준크기 로 바꿔 계산한다.
  const scaleOf = q => Math.abs(q.init) || (q.max - q.min) / 2 || 1;
  let RUN = '';
  const make = a => {
    const P = a.parameters, S = P.map(scaleOf);
    const obj = u => Object.fromEntries(P.map((q, i) => [q.id, u[i] * S[i]]));
    const f = (x, u) => {
      const y = pkg.predict(x, obj(u), RUN);
      if (typeof y !== 'number') throw new Error('predict는 숫자를 돌려줘야 함');
      return y;
    };
    const step = (u, i) => 1e-5 * Math.max(Math.abs(u[i]), 1e-3);
    const grad = (x, u) => u.map((_, i) => {
      const h = step(u, i), a1 = u.slice(), a2 = u.slice(); a1[i] += h; a2[i] -= h;
      return (f(x, a1) - f(x, a2)) / (2 * h);
    });
    const targets = u => { const o = obj(u), d = { ...o, ...(pkg.derive ? pkg.derive(o, RUN) : {}) }; return a.targets.map(t => d[t.id]); };
    const tgrad = u => {
      const cols = u.map((_, i) => {
        const h = step(u, i), a1 = u.slice(), a2 = u.slice(); a1[i] += h; a2[i] -= h;
        const t1 = targets(a1), t2 = targets(a2); return t1.map((v, k) => (v - t2[k]) / (2 * h));
      });
      return a.targets.map((_, k) => cols.map(c => c[k]));
    };
    const sigma = y => Math.max(Math.hypot((a.relNoise || 0) * Math.abs(y), a.absNoise || 0), 1e-9);
    const lo = P.map((q, i) => q.min / S[i]), hi = P.map((q, i) => q.max / S[i]), u0 = P.map((q, i) => q.init / S[i]);
    return { P, S, obj, f, grad, targets, tgrad, sigma, lo, hi, u0 };
  };
  const info = (m, u, xs, s2 = 1) => {
    const n = u.length, F = Array.from({ length: n }, () => Array(n).fill(0));
    for (const x of xs) {
      const g = m.grad(x, u), w = 1 / (s2 * m.sigma(m.f(x, u)) ** 2);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) F[i][j] += g[i] * g[j] * w;
    }
    return F;
  };
  const quad = (C, g) => { let v = 0; for (let i = 0; i < g.length; i++) for (let j = 0; j < g.length; j++) v += g[i] * C[i][j] * g[j]; return v; };

  const lm = (m, pts, start, w) => {
    const n = start.length;
    const cost = u => { let s = 0; for (let i = 0; i < pts.length; i++) s += ((pts[i].y - m.f(pts[i].x, u)) * w[i]) ** 2; return Number.isFinite(s) ? s : Infinity; };
    let u = start.slice(), c = cost(u), lam = 1e-3;
    for (let it = 0; it < 120; it++) {
      const A = Array.from({ length: n }, () => Array(n).fill(0)), b = Array(n).fill(0);
      pts.forEach((p, k) => {
        const g = m.grad(p.x, u), r = (p.y - m.f(p.x, u)) * w[k] * w[k];
        for (let i = 0; i < n; i++) { b[i] += g[i] * r; for (let j = 0; j < n; j++) A[i][j] += g[i] * g[j] * w[k] * w[k]; }
      });
      let moved = false;
      for (let tr = 0; tr < 12; tr++) {
        const d = solve(A.map((r, i) => r.map((v, j) => (i === j ? v * (1 + lam) + 1e-12 : v))), b);
        if (d) {
          const v = u.map((q, i) => Math.min(m.hi[i], Math.max(m.lo[i], q + d[i]))), cv = cost(v);
          if (cv < c) { const gain = (c - cv) / (c || 1); u = v; c = cv; lam = Math.max(lam / 5, 1e-9); moved = gain > 1e-10; break; }
        }
        lam *= 4;
      }
      if (!moved) break;
    }
    return { u, c };
  };
  const median = l => { const s = [...l].sort((p, q) => p - q), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
  // 잡음의 크기는 잰 값이 아니라 모델 값에서 정한다. 잰 값으로 정하면 잘못 작게 적은 값이 큰 무게를 얻어 곡선을 끌어당긴다.
  const refit = (m, points, start, weight = () => 1, n = 12) => {
    let r = { u: start, c: 0 };
    for (let i = 0; i < n; i++) {
      const before = r.u, y = points.map(p => m.f(p.x, before)), s = y.map(m.sigma), z = points.map((p, k) => (p.y - y[k]) / s[k]), g = weight(z);
      r = lm(m, points, before, s.map((q, k) => (typeof g === 'number' ? g : g[k]) / q)); if (r.u.every((q, k) => Math.abs(q - before[k]) <= 1e-7 * Math.max(1e-3, Math.abs(q)))) break;
    }
    return r;
  };
  // 크게 벗어난 점의 무게를 줄인 곡선. 추정값에는 쓰지 않고, 어느 점이 벗어났는지 찾을 때만 쓴다.
  const huber = z => { const s = Math.max(1, 1.4826 * median(z.map(Math.abs))); return z.map(q => Math.sqrt(Math.min(1, (1.5 * s) / Math.max(Math.abs(q), 1e-12)))); };
  const bisquare = z => { const s = Math.max(1, 1.4826 * median(z.map(Math.abs))); return z.map(q => Math.max(1e-3, 1 - (q / (4.7 * s)) ** 2)); };
  const fit = ({ analysis: a, points }) => {
    const bad = reason => ({ ok: false, reason, params: {}, se: {}, targets: {}, rmse: NaN, n: points.length, curve: [] });
    if (!pkg.predict) return bad('이 패키지에는 추정용 모델이 없습니다.');
    const m = make(a), k = a.parameters.length, distinct = new Set(points.map(p => p.x)).size;
    if (distinct < k) return bad(`값을 추정하려면 서로 다른 조건이 최소 ${k}개 필요한데 ${distinct}개뿐입니다.`);
    // 여러 시작점에서 맞춰 지역 최솟값을 피한다.
    const starts = [m.u0];
    a.parameters.forEach((_, i) => [0.15, 0.35, 0.65, 0.85].forEach(q => { const s = m.u0.slice(); s[i] = m.lo[i] + (m.hi[i] - m.lo[i]) * q; starts.push(s); }));
    // 시작할 때는 모델 값을 모르므로 잡음을 중앙값보다 작게 보지 않는다.
    const mid = m.sigma(median(points.map(p => Math.abs(p.y)))), w0 = points.map(p => 1 / Math.max(m.sigma(p.y), mid)), all = starts.map(s => lm(m, points, s, w0)).sort((p, q) => p.c - q.c);
    const { u } = refit(m, points, all[0].u), c = points.reduce((s, p) => { const y = m.f(p.x, u); return s + ((p.y - y) / m.sigma(y)) ** 2; }, 0),
      l1 = points.length >= k + 3 ? refit(m, points, refit(m, points, all[0].u, huber, 40).u, bisquare, 40).u : u, dof = points.length - k;
    const s2 = dof > 0 ? Math.max(1, c / dof) : 1, C = inverse(info(m, u, points.map(p => p.x), s2));
    const atBound = a.parameters.filter((_, i) => u[i] - m.lo[i] < 1e-6 || m.hi[i] - u[i] < 1e-6).map(q => q.id);
    if (!C || C.some((r, i) => !(r[i] >= 0))) return bad('현재 측정점으로는 매개변수를 서로 구별할 수 없습니다.');
    const tv = m.targets(u), tg = m.tgrad(u), xs = points.map(p => p.x);
    const lo = Math.min(a.candidates.min, ...xs), hi = Math.max(a.candidates.max, ...xs), log = a.candidates.scale === 'log';
    return {
      ok: true, params: m.obj(u), n: points.length, atBound,
      se: Object.fromEntries(m.P.map((q, i) => [q.id, Math.sqrt(C[i][i]) * m.S[i]])),
      targets: Object.fromEntries(a.targets.map((t, i) => [t.id, { value: tv[i], se: Math.sqrt(quad(C, tg[i])) }])),
      rmse: Math.sqrt(points.reduce((s, p) => s + (p.y - m.f(p.x, u)) ** 2, 0) / points.length),
      curve: Array.from({ length: 240 }, (_, i) => { const q = i / 239, x = log ? lo * (hi / lo) ** q : lo + (hi - lo) * q; return { x, y: m.f(x, u) }; }),
      trend: points.map(p => ({ x: p.x, y: m.f(p.x, l1) })),
    };
  };
  const candidates = c => {
    const s = new Set();
    for (let i = 0; i < c.count; i++) {
      const q = i / Math.max(1, c.count - 1); let x = c.scale === 'log' ? c.min * (c.max / c.min) ** q : c.min + (c.max - c.min) * q;
      if (c.round) x = Math.round(x / c.round) * c.round;
      if (x >= c.min - 1e-9 && x <= c.max + 1e-9) s.add(Number(x.toPrecision(10)));
    }
    return [...s];
  };
  // 목표값의 상대 표준오차가 가장 많이 줄어드는 조건을 한 번에 하나씩 고른다.
  const design = ({ analysis: a, points, budget, fitted, run: RUN, must = [], next = [] }) => {
    const m = make(a), ok = fitted && fitted.ok && !(fitted.atBound || []).length;
    const u = ok ? m.P.map((q, i) => fitted.params[q.id] / m.S[i]) : m.u0;
    const prior = m.P.map((q, i) => 1 / ((q.priorRel ?? 0.3) * Math.abs(m.u0[i]) || 1) ** 2);
    const base = info(m, u, points.map(p => p.x)).map((r, i) => r.map((v, j) => v + (i === j ? prior[i] : 0)));
    const tv = m.targets(u), tg = m.tgrad(u);
    const rel = F => { const C = inverse(F); return a.targets.map((_, i) => (C ? Math.sqrt(Math.max(0, quad(C, tg[i]))) / Math.abs(tv[i]) : Infinity)); };
    const loss = F => rel(F).reduce((s, v, i) => s + (v / a.targets[i].relSE) ** 2, 0);
    const cands = candidates(a.candidates).map(x => ({ x, I: info(m, u, [x]) }));
    const add = (F, I) => F.map((r, i) => r.map((v, j) => v + I[i][j]));
    // 규칙이 요구하는 조건이 남아 있으면 그중에서 먼저 고른다. 없으면 후보 전체에서 고른다.
    const tier = l => l.filter(Number.isFinite).map(x => ({ x, I: info(m, u, [x]), must: true })), tiers = [tier(must), tier(next)], need = new Set(tiers.flat().map(c => c.x));
    let F = base; const picks = [];
    for (let b = 0; b < budget; b++) {
      let best = null; const left = tiers.find(l => l.length) || [];
      for (const c of left.length ? left : cands) { const l = loss(add(F, c.I)); if (!best || l < best.l) best = { l, c }; }
      if (!best) break;
      F = add(F, best.c.I); picks.push(best.c.x); if (best.c.must) left.splice(left.indexOf(best.c), 1);
    }
    // 목표에 닿으려면 몇 번이 더 필요한지 같은 방법으로 이어서 센다.
    const met = G => rel(G).every((v, i) => v <= a.targets[i].relSE);
    let needed = null, G = base; const order = picks.slice();
    for (let n = 0; n <= 60; n++) {
      if (met(G)) { needed = n; break; }
      let x = order[n];
      if (x === undefined) { let best = null; for (const c of cands) { const l = loss(add(G, c.I)); if (!best || l < best.l) best = { l, c }; } if (!best) break; x = best.c.x; }
      G = add(G, info(m, u, [x]));
    }
    // 견줄 기준: 같은 횟수를 후보 구간에 고르게 나눠 쟀을 때.
    let E = base; for (let i = 0; i < budget && cands.length; i++) E = add(E, cands[Math.min(cands.length - 1, Math.floor(((i + 0.5) / budget) * cands.length))].I);
    const count = new Map(); picks.forEach(x => count.set(x, (count.get(x) || 0) + 1));
    const named = v => Object.fromEntries(a.targets.map((t, i) => [t.id, v[i]]));
    const out = {
      basis: ok ? 'fit' : 'nominal', before: named(rel(base)), after: named(rel(F)), even: named(rel(E)), needed,
      suggestions: [...count].map(([x, repeats]) => ({ x, repeats, reason: '' })),
    };
    for (const s of out.suggestions) {
      const l0 = rel(base), l1 = rel(add(base, info(m, u, [s.x])));
      const gain = a.targets.map((t, i) => ({ t, g: 1 - l1[i] / l0[i] })).sort((p, q) => q.g - p.g)[0];
      s.must = need.has(s.x); s.target = gain.t.id; s.gain = Math.max(0, gain.g);
      s.reason = `${must.includes(s.x) ? '빠진 필수 측정입니다. ' : need.has(s.x) ? '점검에서 확인이 필요하다고 나온 조건입니다. ' : ''}이 조건에서 한 번 더 재면 ${gain.t.label}의 예상 불확도가 약 ${Math.max(0, gain.g * 100).toFixed(0)}% 줄어듭니다.`;
    }
    if (pkg.recommend) {
      const r = pkg.recommend({ defaults: out, points, budget, fitted, run: RUN });
      if (r && Array.isArray(r.suggestions)) return { ...out, own: true, needed: null, after: {}, note: String(r.note || ''), suggestions: r.suggestions.filter(s => Number.isFinite(s.x)).slice(0, 20).map(s => ({ x: s.x, repeats: Math.max(1, s.repeats | 0), reason: String(s.reason || '') })) };
    }
    return out;
  };
  const curve = ({ analysis: a, params }) => {
    const c = a.candidates;
    return Array.from({ length: 240 }, (_, i) => { const q = i / 239, x = c.scale === 'log' ? c.min * (c.max / c.min) ** q : c.min + (c.max - c.min) * q; return { x, y: pkg.predict(x, params, RUN) }; });
  };
  const nominal = ({ analysis: a }) => { const p = Object.fromEntries(a.parameters.map(q => [q.id, q.init])); return { ...p, ...(pkg.derive ? pkg.derive(p, RUN) : {}) }; };
  const predictAt = ({ xs, params }) => xs.map(x => pkg.predict(x, params, RUN));
  // What-if Lab: 여러 조건을 한 번에 계산한다. 한 조건이 실패해도 나머지는 돌려준다.
  const explore = ({ id, list, analysis: a }) => list.map(values => {
    try {
      // 따로 정한 탐구가 없으면 추정용 모델의 매개변수를 바꾼 곡선을 돌려준다.
      if (id === '@model') { const params = { ...nominal({ analysis: a }), ...values }; const c = a.candidates, r = Number((c.scale === 'log' ? Math.sqrt(c.min * c.max) : (c.min + c.max) / 2).toPrecision(3)); return { ok: true, results: { ...(pkg.derive ? pkg.derive(params, RUN) : {}), '@y': pkg.predict(r, params, RUN) }, curve: curve({ analysis: a, params }) }; }
      return { ok: true, ...pkg.explore({ id, values, run: RUN }) }; } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 200) }; }
  });
  const methods = {
    ping: () => ({ compute: !!pkg.compute, predict: !!pkg.predict, recommend: !!pkg.recommend, explore: !!pkg.explore }),
    compute: a => pkg.compute(a), fit, design, curve, nominal, predictAt, explore,
  };
  self.__methods = methods;
  self.onmessage = e => {
    const { id, method, args } = e.data;
    RUN = (args && args.run) || '';
    try { self.postMessage({ id, ok: true, value: methods[method](args) }); }
    catch (err) { self.postMessage({ id, ok: false, error: String((err && err.message) || err).slice(0, 400) }); }
  };
})();
