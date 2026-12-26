import { useState } from 'react';
import { cleanSim, defaults } from '../core/control';
import type { Sandbox } from '../core/sandbox';
import { fmt } from '../core/data';
import type { Pkg } from '../core/types';
import { MODEL } from './Lab';

export interface CaseResult { name: string; output: string; expected: number | null; got: number | null; diff: number; ok: boolean; source: string }
/** 패키지에 든 시험을 실제 계산 코드로 돌린다. */
export async function runCases(pkg: Pkg, box: Sandbox): Promise<CaseResult[]> {
  const out: CaseResult[] = [];
  for (const c of pkg.tests.cases) {
    const pr = pkg.interaction.presets.find(p => p.id === (c.wires ?? pkg.interaction.start)) ?? pkg.interaction.presets[0];
    let sim: ReturnType<typeof cleanSim> | null = null;
    try { sim = cleanSim(pkg, await box.call('compute', { state: { ...defaults(pkg.experiment), ...pr.state, ...c.state }, t: c.t ?? 0, wires: pr.wires ?? [], placements: pr.placements ?? {} })); } catch { /* 실패로 기록 */ }
    for (const [k, v] of Object.entries(c.expect)) { const g = sim?.outputs[k], n = typeof g === 'number' ? g : null; if (v === null) { out.push({ name: c.name, output: k, expected: null, got: n, diff: g === null ? 0 : Infinity, ok: g === null, source: c.source }); continue; } const diff = n === null ? Infinity : Math.abs(n - v) / Math.max(Math.abs(v), 1e-12); out.push({ name: c.name, output: k, expected: v, got: n, diff, ok: n !== null && (diff <= c.tol || Math.abs(n - v) <= c.tol * 1e-3), source: c.source }); }
  }
  return out;
}
export function AboutStage({ pkg, box }: { pkg: Pkg; box: Sandbox }) {
  const m = pkg.experiment.model, [r, setR] = useState<CaseResult[] | null>(null);
  return <div className="stage two"><section>
    <h2>{MODEL[pkg.manifest.modelType]} 실험</h2><p>{pkg.manifest.summary}</p>{pkg.manifest.notice && <p className="note warn">{pkg.manifest.notice}</p>}<p className="note">만든 도구: {pkg.manifest.generator} · 버전 {pkg.manifest.version}</p>
    <h2>학습 목표</h2><ul>{pkg.experiment.objectives.map(o => <li key={o.id}>{o.text} <small>({o.source})</small></li>)}</ul>
    <h2>사용한 식</h2>{m.formulas.length ? <ul className="formulas">{m.formulas.map(f => <li key={f.text}><code>{f.text}</code>{f.note && <small>{f.note}</small>}</li>)}</ul> : <p>계산식을 쓰지 않는 절차 연습입니다.</p>}
    <h2>가정</h2><ul>{m.assumptions.map(s => <li key={s}>{s}</li>)}</ul>
  </section><section>
    <h2>한계</h2><ul>{m.limits.map(s => <li key={s}>{s}</li>)}</ul><h2>확인하지 못한 것</h2>{m.unverified.length ? <ul>{m.unverified.map(s => <li key={s}>{s}</li>)}</ul> : <p>적힌 항목이 없습니다.</p>}
    <h2>참고자료</h2><ul>{pkg.sources.items.map(s => <li key={s.id}><b>{s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> : s.title}</b>{s.locator && ` ${s.locator}`} <small>{s.kind} · {s.usedFor}</small></li>)}</ul>
    <h2>계산 시험</h2><button className="btn" onClick={() => runCases(pkg, box).then(setR)}>패키지에 든 시험 실행</button>
    {r && <table className="ba"><thead><tr><th>시험</th><th>기대값</th><th>계산값</th><th>결과</th></tr></thead><tbody>{r.map((c, i) => <tr key={i}><th>{c.name} · {c.output}</th><td>{fmt(c.expected, '', 6)}</td><td>{fmt(c.got, '', 6)}</td><td>{c.ok ? '통과' : '실패'}</td></tr>)}</tbody></table>}
    <p className="note">패키지를 만든 AI가 시험도 함께 만들었다면 통과해도 정확성이 보장되지 않습니다.</p>
  </section></div>;
}
