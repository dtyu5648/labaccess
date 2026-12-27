import { useState } from 'react';
import refs from '../verify/reference.json';
import cases from '../verify/check_cases.json';
import { runCases, type CaseResult, checks, designTest, reference, type CheckCase, type CheckOut, type DesignOut, type RefCase } from '../core/bench';
import { csv, download, fmt } from '../core/data';
import { Sandbox } from '../core/sandbox';
import type { Pkg } from '../core/types';
import { RECORDS } from '../records';

interface Result { at: string; browser: string; own: (CaseResult & { pkg: string })[]; ref: { pkg: string; name: string; output: string; expected: number; got: number; diff: number }[]; check: CheckOut[]; design: DesignOut[]; errors: string[] }
const pct = (n: number, d = 2) => (Number.isFinite(n) ? `${(n * 100).toFixed(d)}%` : '추정 실패');
export function Verify({ list }: { list: Pkg[] }) {
  const [r, setR] = useState<Result | null>(null), [now, setNow] = useState('');
  const run = async () => {
    const out: Result = { at: new Date().toISOString(), browser: navigator.userAgent, own: [], ref: [], check: [], design: [], errors: [] };
    for (const p of list) {
      const box = new Sandbox(p, 8000), call = box.call.bind(box), id = p.manifest.id;
      try {
        setNow(`${p.manifest.title}: 계산 시험`); out.own.push(...(await runCases(p, call)).map(c => ({ ...c, pkg: id })));
        const k = (refs.cases as unknown as RefCase[]).filter(c => c.pkg === id); if (k.length) out.ref.push(...(await reference(p, k, call)).map(c => ({ ...c, pkg: id })));
        const c = (cases as unknown as CheckCase[]).filter(q => q.pkg === id); if (c.length) { setNow(`${p.manifest.title}: 오류 탐지`); out.check.push(...(await checks(p, c, call))); }
        for (const q of p.experiment.runs?.filter(q => q.analysis).map(q => q.id) ?? (p.experiment.analysis ? ['main'] : [])) out.design.push(...(await designTest(p, q, call, { trials: 100, start: 5, budget: 6, vary: 0.15, seed: 20261226 }, n => n % 5 === 0 && setNow(`${p.manifest.title}: 추가 측정 비교 ${n}/100`))));
      } catch (e) { out.errors.push(`${p.manifest.title}: ${(e as Error).message}`); }
      box.dispose(); setR({ ...out });
    }
    setNow('');
  };
  const fault = r?.check.filter(c => c.expected !== 'normal') ?? [], norm = r?.check.filter(c => c.expected === 'normal') ?? [];
  return <div className="page wide"><h1>검증</h1><p className="lead">각 실험을 누가 만들었고 무엇을 확인했는지 적었습니다. 아래 시험은 저장된 결과가 아니라 이 브라우저에서 직접 실행합니다.</p>
    <section><h2>실험마다 만든 방법과 확인한 것</h2><div className="table-wrap" tabIndex={0} role="region" aria-label="실험마다 만든 방법과 확인한 것"><table className="ba rec"><thead><tr><th>실험</th><th>만든 도구</th><th>고친 횟수</th><th>첫 ZIP까지</th><th>확인한 것</th><th>한계</th></tr></thead><tbody>{RECORDS.map(q => <tr key={q.id}><th>{q.title}{!q.onSite && <small> (목록에 없음)</small>}</th><td>{q.tool}<small> {q.model}</small></td><td>{q.revisions === null ? '세지 않음' : `${q.revisions}회`}</td><td>{q.firstZip ?? '재지 않음'}</td><td>{q.status}</td><td>{q.limits}</td></tr>)}</tbody></table></div><p className="note">첫 ZIP까지 걸린 시간은 쓸 수 있는 실험이 완성된 시간이 아닙니다. 완성까지 걸린 시간은 아직 잰 것이 없습니다.</p></section>
    <h2>자동 시험</h2>
    <div className="btns"><button className="btn primary" disabled={!!now} onClick={run}>{now ? '실행하는 중' : '모든 시험 실행'}</button>{r && !now && <><button className="btn" onClick={() => download('labaccess-verify.json', JSON.stringify(r, null, 1), 'application/json')}>JSON 내려받기</button><button className="btn" onClick={() => download('labaccess-verify.csv', csv([['test', 'package', 'item', 'expected', 'result', 'pass_or_error'], ...r.own.map(c => ['package_test', c.pkg, `${c.name}/${c.output}`, c.expected, c.got, c.ok ? 'pass' : 'fail']), ...r.ref.map(c => ['independent_reference', c.pkg, `${c.name}/${c.output}`, c.expected, c.got, c.diff]), ...r.check.map(c => ['exit_check_synthetic', c.pkg, `${c.id}: ${c.detail}`, c.expected, c.found.join(' '), c.ok ? 'pass' : 'fail']), ...r.design.map(c => ['next_measurement_synthetic', c.pkg, `${c.run}/${c.target}`, `uniform error ${c.uniform}, SE ${c.seUniform}, goal reached ${c.goalUniform}`, `advised error ${c.advised}, SE ${c.seAdvised}, goal reached ${c.goalAdvised}`, `trials ${c.trials}, goal relSE ${c.goal}`])]))}>CSV 내려받기</button></>}<span role="status">{now}</span></div>
    {r?.errors.map(e => <p key={e} className="note warn" role="alert">{e}</p>)}
    {r && <>
      <section><h2>별도 코드로 계산한 기준값과 비교</h2><p>{refs.note}</p>{r.ref.length > 0 && <table className="ba"><thead><tr><th>실험</th><th>비교한 값</th><th>가장 큰 상대오차</th></tr></thead><tbody>{[...new Set(r.ref.map(c => c.pkg))].map(p => { const l = r.ref.filter(c => c.pkg === p); return <tr key={p}><th>{list.find(q => q.manifest.id === p)?.manifest.title}</th><td>{l.length}개</td><td>{pct(Math.max(...l.map(c => c.diff)), 4)}</td></tr>; })}</tbody></table>}</section>
      <section><h2>패키지에 든 계산 시험</h2><table className="ba"><tbody>{list.map(p => { const l = r.own.filter(c => c.pkg === p.manifest.id); return l.length ? <tr key={p.manifest.id}><th>{p.manifest.title}</th><td>{l.filter(c => c.ok).length}/{l.length} 통과</td></tr> : null; })}</tbody></table>
        {r.own.some(c => !c.ok) && <><h3>실패한 시험</h3><ul>{r.own.filter(c => !c.ok).map((c, i) => <li key={i}>{c.pkg} · {c.name} · {c.output}: 기대 {fmt(c.expected, '', 6)}, 계산 {fmt(c.got, '', 6)}</li>)}</ul></>}</section>
      <section><h2>Exit Check 오류 탐지 <span className="chip amber">합성 데이터</span></h2><p>플랫폼을 만든 쪽이 일부러 오류를 넣은 데이터입니다. 정해 둔 규칙이 작동하는지 볼 뿐, 실제 수업에서의 탐지율을 뜻하지 않습니다. 원형 코일의 정밀도 기준은 이 데이터에서 잘못된 경고가 나온 뒤 느슨하게 고쳤으므로 독립된 평가도 아닙니다.</p>
        {r.check.length > 0 && <table className="ba"><tbody><tr><th>넣은 오류를 찾음</th><td>{fault.filter(c => c.ok).length}/{fault.length}</td></tr><tr><th>정상 데이터를 잘못 경고</th><td>{norm.filter(c => !c.ok).length}/{norm.length}</td></tr></tbody></table>}
        {r.check.some(c => !c.ok) && <ul>{r.check.filter(c => !c.ok).map(c => <li key={c.pkg + c.id}>{c.pkg} {c.id}: {c.detail || '정상 데이터'} → {c.found.join(', ') || '표시 없음'}</li>)}</ul>}</section>
      <section><h2>같은 횟수를 더 잴 때의 정확도 <span className="chip amber">합성 데이터</span></h2><p>5점을 잰 뒤 6점을 더할 때, 고른 간격과 추천 조건의 추정 오차를 비교합니다. 참값을 매번 바꿔 100번 반복한 중앙값이며, 모델과 잡음 가정이 맞다고 놓은 결과입니다.</p>
        {r.design.length > 0 && <table className="ba"><thead><tr><th>실험 · 구하려는 값</th><th>처음 5점</th><th>고른 간격 +6</th><th>추천 +6</th><th>목표 정밀도에 닿은 비율 (고른 간격 → 추천)</th></tr></thead><tbody>{r.design.map(d => <tr key={d.pkg + d.run + d.target}><th>{list.find(q => q.manifest.id === d.pkg)?.experiment.runs?.find(q => q.id === d.run)?.label ?? list.find(q => q.manifest.id === d.pkg)?.manifest.title} · {d.label}</th><td>{pct(d.start)}</td><td>{pct(d.uniform)}</td><td>{pct(d.advised)}</td><td>{pct(d.goalUniform, 0)} → {pct(d.goalAdvised, 0)}</td></tr>)}</tbody></table>}</section>
      <p className="note">실행 시각 {r.at}. 학생이 써 본 결과와 학습 효과는 이 시험으로 알 수 없습니다.</p></>}
  </div>;
}
