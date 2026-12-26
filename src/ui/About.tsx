import { useState } from 'react';
import { runCases, type CaseResult } from '../core/bench';
import type { Sandbox } from '../core/sandbox';
import { fmt } from '../core/data';
import type { Pkg } from '../core/types';
import { MODEL } from './Lab';

export function ManualCheck({ m }: { m: NonNullable<Pkg['manual']> }) {
  return <><h2>매뉴얼에서 찾은 문제 {m.items.length}건</h2><p className="note">ChatGPT가 패키지를 만들기 전에 매뉴얼을 따져 본 결과입니다. 원문은 고치지 않았습니다. 맞는지는 매뉴얼을 직접 보고 판단하세요.</p>
    {m.items.length > 0 ? <div className="findings">{m.items.map((q, i) => <article key={i}><header><span className={`badge ${q.level === 'error' ? 'error' : 'check'}`}>{q.level === 'error' ? '명백한 오류' : '오류 후보'}</span><h3>{q.where}</h3></header><dl className="chain"><dt>문제</dt><dd>{q.problem}</dd><dt>근거</dt><dd>{q.grounds}</dd><dt>수정안</dt><dd>{q.suggest}</dd>{q.used && <><dt>이 실험에서는</dt><dd>{q.used}</dd></>}</dl></article>)}</div> : <p>찾은 문제가 없습니다. 문제가 없다는 보장은 아닙니다.</p>}
    {m.checked.length > 0 && <details><summary>확인한 항목 {m.checked.length}가지</summary><ul>{m.checked.map(c => <li key={c}>{c}</li>)}</ul></details>}</>;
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
    {pkg.manual && <ManualCheck m={pkg.manual} />}
    <h2>참고자료</h2><ul>{pkg.sources.items.map(s => <li key={s.id}><b>{s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> : s.title}</b>{s.locator && ` ${s.locator}`} <small>{s.kind} · {s.usedFor}</small></li>)}</ul>
    <h2>계산 시험</h2><button className="btn" onClick={() => runCases(pkg, box.call.bind(box)).then(setR)}>패키지에 든 시험 실행</button>
    {r && <table className="ba"><thead><tr><th>시험</th><th>기대값</th><th>계산값</th><th>결과</th></tr></thead><tbody>{r.map((c, i) => <tr key={i}><th>{c.name} · {c.output}</th><td>{fmt(c.expected, '', 6)}</td><td>{fmt(c.got, '', 6)}</td><td>{c.ok ? '통과' : '실패'}</td></tr>)}</tbody></table>}
    <p className="note">패키지를 만든 AI가 시험도 함께 만들었다면 통과해도 정확성이 보장되지 않습니다.</p>
  </section></div>;
}
