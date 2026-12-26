import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cleanSim, defaults, sane } from '../core/control';
import { fmt } from '../core/data';
import { evaluate } from '../core/expr';
import { Sandbox } from '../core/sandbox';
import { scoped } from '../core/library';
import type { Session } from '../core/store';
import type { Dataset, Pkg, Scalar, SimResult, Wire } from '../core/types';
import { uid } from '../core/data';
import type { LabScene } from '../three/LabScene';
import { Screen, VariablePanel, WiringPanel } from './Controls';
import { DataStage } from './DataStage';
import { CheckStage, PostStage } from './CheckStage';
import { AboutStage } from './About';

export const STAGES = [['pre', '예습'], ['in', '측정 기록'], ['exit', 'Exit Check'], ['post', '분석'], ['about', '모델과 근거']] as const;
export const MODEL: Record<string, string> = { formula: '수식 기반', data: '데이터 기반', approx: '근사 모델', procedure: '절차 기반' };
export type Update = (f: (s: Session) => Session) => void;

export function Lab({ pkg, session, update, stage }: { pkg: Pkg; session: Session; update: Update; stage: string }) {
  const [box, setBox] = useState<Sandbox | null>(null);
  useEffect(() => { const b = new Sandbox(pkg); setBox(b); return () => b.dispose(); }, [pkg]);
  const runs = pkg.experiment.runs ?? [], run = runs.find(r => r.id === session.run)?.id ?? runs[0]?.id ?? 'main';
  const { x, rules } = useMemo(() => scoped(pkg, run), [pkg, run]);
  const setRun = (id: string) => { const r = runs.find(q => q.id === id)!, p = pkg.interaction.presets.find(q => q.id === r.preset); update(s => ({ ...s, run: id, state: sane(pkg.experiment, { ...(s.state ?? defaults(pkg.experiment)), ...p?.state, ...r.state }), ...(p && { wires: p.wires ?? [], placements: p.placements ?? {} }) })); };
  const st = STAGES.some(s => s[0] === stage) ? stage : 'pre';
  useEffect(() => { update(s => (s.stage === st ? s : { ...s, stage: st })); }, [st, update]);
  const p = { pkg, session, update, box, run, x, rules };
  return (
    <div className="lab">
      <header className="lab-head">
        <div><h1>{pkg.manifest.title}</h1><p>{pkg.manifest.field} · <span className="chip">{MODEL[pkg.manifest.modelType]}</span>{pkg.manifest.devSample && <span className="chip amber">개발용 견본</span>}{pkg.origin === 'imported' && <span className="chip">가져온 실험</span>}</p></div>
        <nav aria-label="실험 단계" className="stages">{STAGES.map(([id, l], i) => <a key={id} href={`#/lab/${pkg.manifest.id}/${id}`} aria-current={id === st ? 'step' : undefined}>{i < 4 && <b>{i + 1}</b>}{l}</a>)}</nav>
      </header>
      {runs.length > 1 && st !== 'about' && <div className="runs" role="group" aria-label="세부 실험">{runs.map(r => <button key={r.id} aria-pressed={r.id === run} onClick={() => setRun(r.id)}>{r.label}</button>)}<span>{runs.find(r => r.id === run)?.note}</span></div>}
      {st === 'pre' && box && <PreStage {...p} box={box} />}
      {st === 'in' && <DataStage {...p} />}
      {st === 'exit' && box && <CheckStage {...p} box={box} />}
      {st === 'post' && box && <PostStage {...p} box={box} />}
      {st === 'about' && box && <AboutStage pkg={pkg} box={box} />}
    </div>
  );
}
export interface StageProps { pkg: Pkg; session: Session; update: Update; box: Sandbox; run: string; x: Pkg['experiment']; rules: Pkg['validation']['rules'] }

const webgl = (() => { let v: boolean | undefined; return () => (v ??= (() => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } })()); })();

function PreStage({ pkg, session, update, box, run, x }: StageProps) {
  const X = pkg.experiment, I = pkg.interaction, start = I.presets.find(p => p.id === I.start) ?? I.presets[0];
  const state = useMemo(() => session.state ?? sane(X, { ...defaults(X), ...X.runs?.find(r => r.id === run)?.state, ...start.state }), [session.state, X, run, start]);
  const wires = session.wires ?? start.wires ?? [], placements = session.placements ?? start.placements ?? {};
  const [sim, setSim] = useState<SimResult | null>(null), [err, setErr] = useState(''), [hint, setHint] = useState('');
  const [mode, setMode] = useState<'3d' | '2d'>(() => (webgl() && localStorage.getItem('la-mode') !== '2d' ? '3d' : '2d')), [glErr, setGlErr] = useState(webgl() ? '' : '이 브라우저에서 3D를 쓸 수 없어 경량 화면을 보여 줍니다.');
  const [tab, setTab] = useState<'guide' | 'control' | 'wire'>('guide'), [say, setSay] = useState(''), [tries, setTries] = useState(0);
  const input = useRef({ state, wires, placements }); input.current = { state, wires, placements };
  const time = useRef(0), busy = useRef(false), again = useRef(false), simRef = useRef(sim); simRef.current = sim;
  const viewer = useRef<HTMLDivElement>(null), scene = useRef<LabScene | null>(null);

  const set = useCallback((id: string, v: Scalar) => update(s => ({ ...s, state: { ...(s.state ?? input.current.state), [id]: v }, wires: s.wires ?? input.current.wires, placements: s.placements ?? input.current.placements })), [update]);
  const setWires = useCallback((w: Wire[]) => update(s => ({ ...s, wires: w, placements: s.placements ?? input.current.placements, state: s.state ?? input.current.state })), [update]);
  const setPlace = useCallback((p: Record<string, string>) => update(s => ({ ...s, placements: p, wires: s.wires ?? input.current.wires, state: s.state ?? input.current.state })), [update]);
  const preset = (id: string) => { const p = I.presets.find(q => q.id === id)!; time.current = 0; update(s => ({ ...s, state: sane(X, { ...defaults(X), ...X.runs?.find(r => r.id === run)?.state, ...p.state }), wires: p.wires ?? [], placements: p.placements ?? {} })); };

  const compute = useCallback(async () => {
    if (busy.current) { again.current = true; return; }
    busy.current = true;
    try { do { again.current = false; const r = cleanSim(pkg, await box.call('compute', { ...input.current, t: time.current })); setSim(r); setErr(''); } while (again.current); }
    catch (e) { if (!box.dead) setErr((e as Error).message); }
    finally { busy.current = false; if (again.current && !box.dead) { again.current = false; void compute(); } }
  }, [pkg, box]);
  useEffect(() => { void compute(); }, [state, wires, placements, compute, tries]);
  const resetKey = (X.clock?.resetOn ?? []).map(k => state[k]).join('|');
  useEffect(() => { time.current = 0; }, [resetKey]);
  useEffect(() => {
    if (!X.clock) return; let raf = 0, last = performance.now(), paint = 0;
    const loop = (n: number) => {
      raf = requestAnimationFrame(loop); const dt = Math.min(0.1, (n - last) / 1000); last = n; let on = false;
      try { on = !!evaluate(X.clock!.runWhen, { ...simRef.current?.outputs, ...input.current.state }); } catch { /* 아직 계산 전 */ }
      if (on) { time.current += dt; if (n - paint > 30) { paint = n; void compute(); } }
    };
    raf = requestAnimationFrame(loop); return () => cancelAnimationFrame(raf);
  }, [X, compute]);

  useEffect(() => {
    if (mode !== '3d' || !viewer.current) return; let gone = false;
    import('../three/LabScene').then(({ LabScene }) => {
      if (gone || !viewer.current) return;
      try {
        scene.current = new LabScene(viewer.current, pkg, { control: set, wires: setWires, place: setPlace, hint: setHint, fail: e => { setGlErr(`${e.message} 경량 화면으로 바꿨습니다.`); setMode('2d'); } });
        scene.current.update(input.current.state, simRef.current, input.current.wires, input.current.placements); scene.current.setView(pkg.scene.views[0].id);
        (window as any).__lab = scene.current;
      } catch (e) { setGlErr(`3D 화면을 열지 못했습니다: ${(e as Error).message}`); setMode('2d'); }
    }).catch(() => { setGlErr('3D 화면을 불러오지 못했습니다.'); setMode('2d'); });
    return () => { gone = true; scene.current?.dispose(); scene.current = null; };
  }, [mode, pkg, set, setWires, setPlace]);
  useEffect(() => { scene.current?.update(state, sim, wires, placements); }, [state, sim, wires, placements]);

  const virt = session.data[run]?.virtual?.rows ?? [];
  const fns = useMemo(() => ({
    wired: (a: string, b: string) => { const g: Record<string, string> = {}, f = (k: string): string => (g[k] === undefined || g[k] === k ? (g[k] = k) : (g[k] = f(g[k]))); wires.forEach(([p, q]) => { g[f(p)] = f(q); }); return f(a) === f(b); },
    placed: (s: string) => placements[s] ?? '', recorded: () => virt.length,
  }), [wires, placements, virt.length]);
  const ask = (src: string) => { try { return !!evaluate(src, { ...sim?.outputs, ...state }, fns); } catch { return false; } };
  const steps = I.guide.map(g => ({ g, done: session.guide.includes(g.id) })), cur = steps.find(s => !s.done), ready = !!sim && !!cur && ask(cur.g.done);
  useEffect(() => { if (!ready || !cur) return; const t = setTimeout(() => { const next: typeof steps = []; for (const q of steps.slice(steps.indexOf(cur))) { if (q.done || !ask(q.g.done)) break; next.push(q); } if (!next.length) return; update(s => ({ ...s, guide: [...new Set([...s.guide, ...next.map(q => q.g.id)])] })); setSay(`완료: ${next.map(q => q.g.text).join(' ')}`); }, 500); return () => clearTimeout(t); }, [ready, cur?.g.id, update]);
  useEffect(() => { if (cur?.g.view && tab === 'guide' && session.guide.length && session.state) scene.current?.setView(cur.g.view); }, [cur?.g.id]);
  const notes = [...(I.feedback ?? []).filter(f => sim && ask(f.when)), ...(sim?.messages ?? [])];
  const noteKey = notes.map(n => n.text).join(' ');
  useEffect(() => { if (noteKey) setSay(noteKey); }, [noteKey]);

  const record = () => {
    const values: Record<string, number | null> = {};
    for (const c of x.columns) { const v = c.record ? (state[c.record] ?? sim?.outputs[c.record]) : null; values[c.id] = typeof v === 'number' ? Number(v.toPrecision(6)) : null; }
    const t = x.columns.find(c => c.role === 'trial'), cond = x.columns.filter(c => c.role === 'condition').map(c => c.id);
    if (t) values[t.id] = virt.filter(r => cond.every(c => r.values[c] === values[c])).length + 1;
    // 학생이 직접 재서 적는 열(record 없음)은 빈칸으로 두고, 장치가 채워야 할 열만 본다.
    const auto = x.columns.filter(c => c.record); if (!auto.length || auto.some(c => c.required && values[c.id] === null) || auto.every(c => values[c.id] === null)) { setSay('지금은 기록할 측정값이 없습니다. 전원과 연결을 확인하세요.'); setHint('지금은 기록할 측정값이 없습니다'); return; }
    update(s => { const old: Dataset = s.data[run]?.virtual ?? { kind: 'virtual', name: '가상 측정', rows: [], log: [] }; return { ...s, data: { ...s.data, [run]: { ...s.data[run], virtual: { ...old, rows: [...old.rows, { id: uid(), values, raw: '가상 실험에서 기록' }] } } } }; });
    setSay(`가상 측정값을 기록했습니다. 모두 ${virt.length + 1}개`);
  };
  const displays: { source: string; label: string }[] = []; const walk = (l: Pkg['scene']['parts']) => l.forEach(p => { if (p.type === 'display') displays.push({ source: p.source!, label: p.label ?? p.source! }); if (p.parts) walk(p.parts); }); walk(pkg.scene.parts);

  return (
    <div className="pre">
      <section className="viewer" aria-label="가상 실험 장비">
        {mode === '3d' ? <div ref={viewer} className="canvas" data-testid="viewer" /> : <div className="flat">{displays.map(d => <Screen key={d.source} d={sim?.displays?.[d.source]} label={d.label} />)}</div>}
        <div className="v-top">
          {mode === '3d' && <div className="seg" role="group" aria-label="시점">{pkg.scene.views.map(v => <button key={v.id} onClick={() => scene.current?.setView(v.id)}>{v.label}</button>)}</div>}
          <div className="seg" role="group" aria-label="화면 방식">{(['3d', '2d'] as const).map(m => <button key={m} aria-pressed={mode === m} disabled={m === '3d' && !webgl()} onClick={() => { setMode(m); localStorage.setItem('la-mode', m); if (m === '2d') setTab('control'); }}>{m === '3d' ? '3D' : '경량'}</button>)}</div>
        </div>
        {hint && <div className="v-hint">{hint}</div>}
        {err && <div className="v-err" role="alert"><p>{err}</p><button className="btn small" onClick={() => setTries(n => n + 1)}>다시 실행</button></div>}
        <div className="readout" aria-label="현재 측정값">{X.outputs.filter(o => typeof sim?.outputs[o.id] !== 'boolean').map(o => <div key={o.id}><span>{o.label}</span><strong data-out={o.id}>{fmt(sim?.outputs[o.id], o.unit ?? '', o.digits ?? 4)}</strong></div>)}
          <button className="btn primary" onClick={record}>가상 측정값 기록{virt.length > 0 && ` (${virt.length})`}</button></div>
      </section>
      <aside className="panel">
        {glErr && <p className="note warn">{glErr}</p>}
        <div className="tabs" role="tablist" aria-label="조작 패널">{([['guide', '안내'], ['control', '조작'], ['wire', '연결']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
        <div className="panel-body" role="tabpanel">
          {notes.length > 0 && <ul className="feedback">{notes.map((n, i) => <li key={i} className={n.level}><b>{n.level === 'error' ? '위험' : n.level === 'warn' ? '확인' : '도움말'}</b>{n.text}</li>)}</ul>}
          {tab === 'guide' && <>
            <ol className="guide">{steps.map(({ g, done }, i) => <li key={g.id} className={done ? 'done' : g.id === cur?.g.id ? 'now' : ''}><span aria-hidden="true">{done ? '✓' : i + 1}</span><div><p>{g.text}{done && <span className="sr"> 완료</span>}</p>{g.id === cur?.g.id && g.hint && <details><summary>힌트</summary>{g.hint}</details>}</div></li>)}</ol>
            {!cur && <p className="note ok">안내를 모두 마쳤습니다. 조건을 자유롭게 바꿔 보거나 측정 기록으로 넘어가세요.</p>}
            <div className="btns"><button className="btn small" onClick={() => { update(s => ({ ...s, guide: [] })); preset((I.presets.find(p => p.id === 'empty') ?? start).id); scene.current?.setView(I.guide[0].view ?? pkg.scene.views[0].id); }}>안내 처음부터</button>
              {I.presets.map(p => <button key={p.id} className="btn small" onClick={() => preset(p.id)}>{p.label}</button>)}</div>
            <p className="note">장비의 다이얼은 끌거나 휠로, 버튼은 눌러서 조작합니다. 단자 두 개를 차례로 누르면 전선이 이어집니다. 같은 조작을 ‘조작’과 ‘연결’ 탭에서 키보드로도 할 수 있습니다.</p>
          </>}
          {tab === 'control' && <VariablePanel pkg={pkg} state={state} set={set} />}
          {tab === 'wire' && <WiringPanel pkg={pkg} wires={wires} placements={placements} setWires={setWires} setPlacements={setPlace} />}
        </div>
      </aside>
      <div className="sr" role="status" aria-live="polite">{say}</div>
    </div>
  );
}
