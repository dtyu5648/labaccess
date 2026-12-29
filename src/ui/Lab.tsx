import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cleanSim, defaults, sane } from '../core/control';
import { fmt, toNumber } from '../core/data';
import { filmable, FPS, MAX_SECONDS, type Clip, type Work } from '../core/film';
import { evaluate } from '../core/expr';
import { Sandbox } from '../core/sandbox';
import { scoped } from '../core/library';
import type { Session } from '../core/store';
import type { Dataset, Pkg, Scalar, SimResult, Wire } from '../core/types';
import { uid } from '../core/data';
import type { LabScene } from '../three/LabScene';
import { Readings, Screen, VariablePanel, WiringPanel } from './Controls';
import { FilmPanel, newWork, KeyPoint, Overlay, RowForm, Saved, Scrubber, type Tool } from './Film';
import { ReadAloud } from './ReadAloud';
import { hasCurrent, script } from './speech';
import { DataStage } from './DataStage';
import { CheckStage, PostStage } from './CheckStage';
import { AboutStage } from './About';
import { WhatIfStage } from './WhatIf';

export const STAGES = [['pre', '예습'], ['in', '측정 기록'], ['exit', 'Exit Check'], ['post', '분석과 What-if'], ['about', '모델과 근거']] as const;
export const MODEL: Record<string, string> = { formula: '수식 기반', data: '데이터 기반', approx: '근사 모델', procedure: '절차 기반' };
/** 패키지의 digits는 유효숫자다. 소수 자릿수로 잘못 적은 패키지에서도 값이 뭉개지지 않게 4자리 아래로는 줄이지 않는다. */
const digitsOf = (n?: number) => Math.max(4, n ?? 4);
export type Update = (f: (s: Session) => Session) => void;

export function Lab({ pkg, session, update, stage }: { pkg: Pkg; session: Session; update: Update; stage: string }) {
  const [box, setBox] = useState<Sandbox | null>(null);
  useEffect(() => { const b = new Sandbox(pkg); setBox(b); return () => b.dispose(); }, [pkg]);
  const runs = pkg.experiment.runs ?? [], run = runs.find(r => r.id === session.run)?.id ?? runs[0]?.id ?? 'main';
  const { x, rules } = useMemo(() => scoped(pkg, run), [pkg, run]);
  const setRun = (id: string) => { const r = runs.find(q => q.id === id)!, p = pkg.interaction.presets.find(q => q.id === r.preset); update(s => ({ ...s, run: id, state: sane(pkg.experiment, { ...(s.state ?? defaults(pkg.experiment)), ...p?.state, ...r.state }), ...(p && { wires: p.wires ?? [], placements: p.placements ?? {} }) })); };
  const st = stage === 'whatif' || STAGES.some(s => s[0] === stage) ? stage : 'pre', top = st === 'whatif' ? 'post' : st;
  useEffect(() => { update(s => (s.stage === st ? s : { ...s, stage: st })); }, [st, update]);
  const p = { pkg, session, update, box, run, x, rules };
  return (
    <div className={`lab${st === 'pre' ? ' fill' : ''}`}>
      <header className="lab-head">
        <div><h1>{pkg.manifest.title}</h1><p>{pkg.manifest.field} · <span className="chip">{MODEL[pkg.manifest.modelType]}</span>{pkg.manifest.devSample && <span className="chip amber">개발용 견본</span>}{pkg.origin === 'imported' && <span className="chip">가져온 실험</span>}</p></div>
        <nav aria-label="실험 단계" className="stages">{STAGES.map(([id, l], i) => <a key={id} href={`#/lab/${pkg.manifest.id}/${id}`} aria-current={id === top ? 'step' : undefined}>{i < 4 && <b>{i + 1}</b>}{l}</a>)}</nav>
      </header>
      {runs.length > 1 && st !== 'about' && <div className="runs" role="group" aria-label="세부 실험">{runs.map(r => <button key={r.id} aria-pressed={r.id === run} onClick={() => setRun(r.id)}>{r.label}</button>)}<span>{runs.find(r => r.id === run)?.note}</span></div>}
      {st === 'pre' && box && <PreStage {...p} box={box} />}
      {st === 'in' && <DataStage {...p} />}
      {st === 'exit' && box && <CheckStage {...p} box={box} />}
      {top === 'post' && <nav className="seg light sub-tabs" aria-label="실험을 마친 뒤"><a href={`#/lab/${pkg.manifest.id}/post`} aria-current={st === 'post' ? 'page' : undefined}>실측값 분석</a><a href={`#/lab/${pkg.manifest.id}/whatif`} aria-current={st === 'whatif' ? 'page' : undefined}>What-if Lab</a></nav>}
      {st === 'whatif' && box && <WhatIfStage {...p} box={box} />}
      {st === 'post' && box && <PostStage {...p} box={box} />}
      {st === 'about' && box && <AboutStage pkg={pkg} box={box} />}
    </div>
  );
}
export interface StageProps { pkg: Pkg; session: Session; update: Update; box: Sandbox; run: string; x: Pkg['experiment']; rules: Pkg['validation']['rules'] }

const webgl = (() => { let v: boolean | undefined; return () => (v ??= (() => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } })()); })();

// 다른 단계에 다녀와도 찍어 둔 영상과 분석이 남는다. 새로고침하면 사라진다.
const films = new Map<string, { clip: Clip; work: Work }>();

function PreStage({ pkg, session, update, box, run, x, rules }: StageProps) {
  const X = pkg.experiment, I = pkg.interaction, start = I.presets.find(p => p.id === I.start) ?? I.presets[0];
  const state = useMemo(() => session.state ?? sane(X, { ...defaults(X), ...X.runs?.find(r => r.id === run)?.state, ...start.state }), [session.state, X, run, start]);
  const wires = session.wires ?? start.wires ?? [], placements = session.placements ?? start.placements ?? {};
  const [sim, setSim] = useState<SimResult | null>(null), [err, setErr] = useState(''), [hint, setHint] = useState('');
  const [mode, setMode] = useState<'3d' | '2d'>(() => (webgl() && localStorage.getItem('la-mode') !== '2d' ? '3d' : '2d')), [glErr, setGlErr] = useState(webgl() ? '' : '이 브라우저에서 3D를 쓸 수 없어 경량 화면을 보여 줍니다.');
  const [tab, setTab] = useState<'guide' | 'control' | 'wire'>('guide'), [say, setSay] = useState(''), [tries, setTries] = useState(0);
  const input = useRef({ state, wires, placements }); input.current = { state, wires, placements };
  const time = useRef(0), busy = useRef(false), again = useRef(false), simRef = useRef(sim); simRef.current = sim;
  const filmKey = `${pkg.manifest.id}/${run}`, canFilm = useMemo(() => filmable(pkg), [pkg]);
  const [exact, setExact] = useState(() => localStorage.getItem('la-exact') === '1'), [read, setRead] = useState<Record<string, string> | null>(null);
  const [film, setFilm] = useState<{ clip: Clip; work: Work } | null>(null), [frame, setFrame] = useState(0), [tool, setTool] = useState<Tool>(null), [track, setTrack] = useState(0), [saved, setSaved] = useState(false);
  const [rec, setRec] = useState<'off' | 'on' | 'busy'>('off'), roll = useRef<{ from: number; ran: boolean; idle: number } | null>(null), stop = useRef<() => void>(() => {});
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
  useEffect(() => { time.current = 0; if (roll.current) { roll.current.from = 0; roll.current.ran = false; } }, [resetKey]);
  useEffect(() => {
    if (!X.clock) return; let raf = 0, last = performance.now(), paint = 0;
    const loop = (n: number) => {
      raf = requestAnimationFrame(loop); const dt = Math.min(0.1, (n - last) / 1000); last = n; let on = false;
      try { on = !!evaluate(X.clock!.runWhen, { ...simRef.current?.outputs, ...input.current.state }); } catch { /* 아직 계산 전 */ }
      const q = roll.current; if (q) { if (on) { q.ran = true; q.idle = 0; } else if (q.ran && (q.idle += dt) > 0.3) stop.current(); if (time.current - q.from >= MAX_SECONDS) stop.current(); }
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
        scene.current.update(input.current.state, simRef.current, input.current.wires, input.current.placements); scene.current.setView(pkg.scene.views[0].id, true);
        (window as any).__lab = scene.current;
      } catch (e) { setGlErr(`3D 화면을 열지 못했습니다: ${(e as Error).message}`); setMode('2d'); }
    }).catch(() => { setGlErr('3D 화면을 불러오지 못했습니다.'); setMode('2d'); });
    return () => { gone = true; scene.current?.dispose(); scene.current = null; };
  }, [mode, pkg, set, setWires, setPlace]);
  useEffect(() => { if (film) scene.current?.update(film.clip.state as typeof state, film.clip.frames[frame], wires, placements); else scene.current?.update(state, sim, wires, placements); }, [state, sim, wires, placements, film, frame]);

  // 촬영: 켜 둔 동안의 움직임을 60 fps로 남긴다. 늦게 켜면 앞부분이 없다.
  const start_ = () => { if (!scene.current) return; setSaved(false); scene.current.hold(true); let on = false; try { on = !!evaluate(X.clock!.runWhen, { ...simRef.current?.outputs, ...input.current.state }); } catch { /* 계산 전 */ } roll.current = { from: on ? time.current : 0, ran: on, idle: 0 }; setRec('on'); setSay('촬영을 시작했습니다'); };
  stop.current = async () => {
    const q = roll.current, sc = scene.current; if (!q || !sc) return; roll.current = null; setRec('busy');
    const shot = { ...input.current }, end = Math.min(time.current, q.from + MAX_SECONDS), frames: SimResult[] = [], still = q.from === 0 ? 6 : 0;
    try {
      if (!q.ran || end - q.from < 3 / FPS) { setHint('움직이는 장면이 찍히지 않았습니다. 촬영을 켠 채로 물체를 움직이세요'); return; }
      for (let i = 0; i < still; i++) frames.push(cleanSim(pkg, await box.call('compute', { ...shot, t: 0 })));
      for (let i = still ? 1 : 0; q.from + i / FPS <= end; i++) frames.push(cleanSim(pkg, await box.call('compute', { ...shot, t: q.from + i / FPS })));
      const next = { clip: { id: uid(), fps: FPS, frames, pose: sc.pose(), state: shot.state, tilt: sc.depthTilt(frames) }, work: { ...newWork(), ...(films.has(filmKey) && { len: films.get(filmKey)!.work.len, unit: films.get(filmKey)!.work.unit }) } };
      films.set(filmKey, next); setSay(`영상을 저장했습니다. ${frames.length}프레임`); openFilm(next);
    } catch (e) { if (!box.dead) setErr((e as Error).message); } finally { sc.hold(false); setRec('off'); }
  };
  const openFilm = (f: { clip: Clip; work: Work }) => { setFrame(0); setTrack(0); setTool('ruler'); setFilm(f); };
  const setWork = useCallback((work: Work) => setFilm(f => { if (!f) return f; const n = { ...f, work }; films.set(filmKey, n); return n; }), [filmKey]);
  useEffect(() => { setFilm(null); setRead(null); setSaved(false); if (roll.current) { roll.current = null; scene.current?.hold(false); setRec('off'); } }, [filmKey, mode]);
  const go = useCallback((n: number) => setFrame(Math.max(0, Math.min((film?.clip.frames.length ?? 1) - 1, n))), [film?.clip]);
  useEffect(() => {
    const sc = scene.current; if (!sc) return; if (!film) { sc.film(null); return; }
    sc.film(film.clip.pose, (p, e) => {
      const w = film.work, put = (pts: Work['tracks'][0]['pts']) => setWork({ ...w, tracks: w.tracks.map((t, i) => (i === track ? { ...t, pts } : t)) });
      if (tool === 'ruler') { const r = w.ruler.length === 1 ? [w.ruler[0], p] : [p]; setWork({ ...w, ruler: r }); if (r.length === 2) setTool('auto'); }
      else if (tool === 'origin') { setWork({ ...w, origin: p }); setTool(null); }
      else if (tool === 'mark') { const pts = Array.from({ length: film.clip.frames.length }, (_, i) => w.tracks[track].pts[i] ?? null); pts[frame] = p; put(pts); go(frame + 1); }
      else if (tool === 'auto') {
        const { frames, state: st } = film.clip, hit = sc.follow(e, frame, frames, i => sc.update(st as typeof state, frames[i], input.current.wires, input.current.placements));
        if (!hit) { setHint('움직이는 물체를 누르세요'); return; } // 화소를 읽는 오차를 흉내 낸다. 화면 높이의 0.06%(높이 700픽셀에서 약 0.4픽셀)는 가정한 값이다.
        const g = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random()) * 0.0006; put(hit.map(q => q && [q[0] + g(), q[1] + g()])); setTool(null); setHint('');
      }
    });
  }, [film, tool, track, frame, go, setWork]);

  const virt = session.data[run]?.virtual?.rows ?? [];
  const fns = useMemo(() => ({
    wired: (a: string, b: string) => { const g: Record<string, string> = {}, f = (k: string): string => (g[k] === undefined || g[k] === k ? (g[k] = k) : (g[k] = f(g[k]))); wires.forEach(([p, q]) => { g[f(p)] = f(q); }); return f(a) === f(b); },
    placed: (s: string) => placements[s] ?? '', recorded: () => virt.length,
  }), [wires, placements, virt.length]);
  const ask = (src?: string) => { if (src === undefined) return false; try { return !!evaluate(src, { ...sim?.outputs, ...state }, fns); } catch { return false; } };
  const steps = I.guide.map(g => ({ g, done: session.guide.includes(g.id) })), cur = steps.find(s => !s.done), ready = !!sim && !!cur && ask(cur.g.done);
  useEffect(() => { if (!ready || !cur) return; const t = setTimeout(() => { const next: typeof steps = []; for (const q of steps.slice(steps.indexOf(cur))) { if (q.done || !ask(q.g.done)) break; next.push(q); } if (!next.length) return; update(s => ({ ...s, guide: [...new Set([...s.guide, ...next.map(q => q.g.id)])] })); setSay(`완료: ${next.map(q => q.g.text).join(' ')}`); }, 500); return () => clearTimeout(t); }, [ready, cur?.g.id, update]);
  useEffect(() => { if (cur?.g.view && tab === 'guide' && session.guide.length && session.state) scene.current?.setView(cur.g.view, true); }, [cur?.g.id]);
  const notes = [...(I.feedback ?? []).filter(f => sim && ask(f.when)), ...(sim?.messages ?? [])];
  const noteKey = notes.map(n => n.text).join(' ');
  useEffect(() => { if (noteKey) setSay(noteKey); }, [noteKey]);

  // 열이 모두 record 없이 적힌 실험은 정확한 값을 보는 중에도 학생이 읽어 적는다.
  const byDevice = exact && x.columns.some(c => c.record);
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
  // 손으로 출발시키는 세기처럼 학생이 알 수 없는 설정값은 장치가 대신 적는다.
  const launched = useMemo(() => pkg.interaction.controls.filter(c => c.gesture === 'launch').flatMap(c => [c.variable, c.angle!]), [pkg]), auto = useMemo(() => x.columns.filter(c => c.record && launched.includes(c.record)).map(c => c.id), [x, launched]);
  const write = (row: Record<string, string>, st: Record<string, unknown>, raw: string) => {
    const values: Record<string, number | null> = Object.fromEntries(x.columns.map(c => [c.id, auto.includes(c.id) ? (st[c.record!] as number) : toNumber(row[c.id] ?? '')])), t = x.columns.find(c => c.role === 'trial'), cond = x.columns.filter(c => c.role === 'condition').map(c => c.id);
    if (t) values[t.id] = virt.filter(r => cond.every(c => r.values[c] === values[c])).length + 1;
    update(s => { const old: Dataset = s.data[run]?.virtual ?? { kind: 'virtual', name: '가상 측정', rows: [], log: [] }; return { ...s, data: { ...s.data, [run]: { ...s.data[run], virtual: { ...old, rows: [...old.rows, { id: uid(), values, raw }] } } } }; });
    setSay(`표에 저장했습니다. 모두 ${virt.length + 1}줄`);
  };
  const displays: { source: string; label: string }[] = []; const walk = (l: Pkg['scene']['parts']) => l.forEach(p => { if (p.type === 'display') displays.push({ source: p.source!, label: p.label ?? p.source! }); if (p.parts) walk(p.parts); }); walk(pkg.scene.parts);

  return (
    <div className="pre">
      <section className="viewer" aria-label="가상 실험 장비">
        {mode === '3d' ? <div className="canvas"><div ref={viewer} className="fill" data-testid="viewer" />{film ? <><Overlay w={film.work} frame={frame} track={track} /><KeyPoint tool={tool} tap={(a, b) => scene.current?.tapAt(a, b)} /></> : <p className="sr">3D 장비 화면입니다. 같은 조작을 오른쪽 ‘조작’과 ‘연결’ 탭에서 키보드로 할 수 있습니다.</p>}</div> : <div className="flat">{displays.map(d => <Screen key={d.source} d={sim?.displays?.[d.source]} label={d.label} />)}</div>}
        <div className="v-top">
          {mode === '3d' && !film && <div className="seg" role="group" aria-label="시점">{pkg.scene.views.map(v => <button key={v.id} onClick={() => scene.current?.setView(v.id)}>{v.label}</button>)}</div>}
          <div className="seg" role="group" aria-label="화면 방식" hidden={!!film}>{(['3d', '2d'] as const).map(m => <button key={m} aria-pressed={mode === m} disabled={m === '3d' && !webgl()} onClick={() => { setMode(m); localStorage.setItem('la-mode', m); if (m === '2d') setTab('control'); }}>{m === '3d' ? '3D' : '경량'}</button>)}</div>
        </div>
        {rec !== 'off' && <div className="v-rec" role="status">{rec === 'on' ? '● 촬영 중' : '영상을 저장하는 중'}</div>}
        {hint && <div className="v-hint">{hint}</div>}
        {err && <div className="v-err" role="alert"><p>{err}</p><button className="btn small" onClick={() => setTries(n => n + 1)}>다시 실행</button></div>}
        {film ? <Scrubber clip={film.clip} frame={frame} go={go} /> : <div className="readout" aria-label="현재 측정값">{exact && X.outputs.filter(o => typeof sim?.outputs[o.id] !== 'boolean').map(o => <div key={o.id}><span>{o.label}</span><strong data-out={o.id}>{fmt(sim?.outputs[o.id], o.unit ?? '', digitsOf(o.digits) ?? 4)}</strong></div>)}
          <label className="exact"><input type="checkbox" checked={exact} onChange={e => { setExact(e.target.checked); localStorage.setItem('la-exact', e.target.checked ? '1' : '0'); }} />정확한 계산값 보기</label>
          <span className="acts"><ReadAloud tell={m => { setHint(m); if (m) setSay(m); }} lines={() => script({ step: cur && { text: cur.g.text, at: steps.indexOf(cur) + 1, of: steps.length }, notes, displays: displays.map(d => ({ label: d.label, d: sim?.displays?.[d.source] })), ampere: hasCurrent(pkg), values: exact ? X.outputs.filter(o => typeof sim?.outputs[o.id] !== 'boolean').map(o => ({ label: o.label, value: sim?.outputs[o.id], unit: o.unit, digits: digitsOf(o.digits) })) : [] })} />{canFilm && mode === '3d' && <button className={`btn${rec === 'on' ? ' rec' : ''}`} disabled={rec === 'busy' || !sim} onClick={() => (rec === 'on' ? stop.current() : start_())}>{rec === 'on' ? '촬영 끝내기' : '촬영 시작'}</button>}{films.has(filmKey) && mode === '3d' && rec === 'off' && <button className="btn" onClick={() => openFilm(films.get(filmKey)!)}>영상 분석</button>}
            <button className="btn primary" onClick={() => (byDevice ? record() : (setSaved(false), setRead(read ?? {})))}>{byDevice ? '가상 측정값 기록' : '읽은 값 적기'}{virt.length > 0 && ` (${virt.length})`}</button></span></div>}
      </section>
      <aside className="panel">
        {film ? <div className="panel-body"><FilmPanel key={film.clip.id} clip={film.clip} w={film.work} set={setWork} frame={frame} go={go} tool={tool} setTool={setTool} track={track} setTrack={setTrack} x={x} auto={auto} msg={saved && <Saved x={x} rules={rules} rows={virt} id={pkg.manifest.id} />} close={() => { setFilm(null); setTool(null); }}
          save={() => { write(film.work.row, film.clip.state, '가상 영상을 분석해 적음'); setWork({ ...film.work, row: {} }); setSaved(true); }} /></div> : read ? <div className="panel-body"><div className="film-head"><h2>읽은 값 적기</h2><button className="btn small" onClick={() => setRead(null)}>닫기</button></div><RowForm x={x} row={read} set={setRead} auto={auto} hint="3D 장비의 화면과 눈금을 직접 읽어 단위에 맞게 적으세요. 모르는 칸은 비워 두고 나중에 측정 기록에서 채울 수 있습니다." save={() => { write(read, input.current.state, '가상 장비를 읽어 적음'); setRead(null); setSaved(true); }} /></div> : <>
        {saved && <Saved x={x} rules={rules} rows={virt} id={pkg.manifest.id} />}
        {glErr && <p className="note warn">{glErr}</p>}
        <div className="tabs" role="tablist" aria-label="조작 패널">{([['guide', '안내'], ['control', '조작'], ['wire', '연결']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
        <div className="panel-body" role="tabpanel">
          {notes.length > 0 && <ul className="feedback">{notes.map((n, i) => <li key={i} className={n.level}><b>{n.level === 'error' ? '위험' : n.level === 'warn' ? '확인' : '도움말'}</b>{n.text}</li>)}</ul>}
          {tab === 'guide' && <>
            <ol className="guide">{steps.map(({ g, done }, i) => <li key={g.id} className={done ? 'done' : g.id === cur?.g.id ? 'now' : ''}><span aria-hidden="true">{done ? '✓' : i + 1}</span><div><p>{g.text}{done && <span className="sr"> 완료</span>}</p>{g.id === cur?.g.id && g.hint && <details><summary>힌트</summary>{g.hint}</details>}{g.id === cur?.g.id && g.done === undefined && <button className="btn small" onClick={() => { update(s => ({ ...s, guide: [...new Set([...s.guide, g.id])] })); setSay(`완료: ${g.text}`); }}>이 단계를 마쳤습니다</button>}</div></li>)}</ol>
            {!cur && <p className="note ok">안내를 모두 마쳤습니다. 조건을 자유롭게 바꿔 보거나 측정 기록으로 넘어가세요.</p>}
            <div className="btns"><button className="btn small" onClick={() => { update(s => ({ ...s, guide: [] })); preset((I.presets.find(p => p.id === 'empty') ?? start).id); scene.current?.setView(I.guide[0].view ?? pkg.scene.views[0].id); }}>안내 처음부터</button>
              {I.presets.map(p => <button key={p.id} className="btn small" onClick={() => preset(p.id)}>{p.label}</button>)}</div>
            <p className="note">장비의 다이얼은 끌거나 휠로, 버튼은 눌러서 조작합니다. 부품은 자리로 끌어다 놓고, 단자 두 개를 차례로 누르면 전선이 이어집니다. 같은 조작을 ‘조작’과 ‘연결’ 탭에서 키보드로도 할 수 있습니다.</p>
          </>}
          {tab === 'control' && <><VariablePanel pkg={pkg} state={state} set={set} /><Readings list={displays.map(d => ({ label: d.label, d: sim?.displays?.[d.source] }))} /></>}
          {tab === 'wire' && <WiringPanel pkg={pkg} wires={wires} placements={placements} setWires={setWires} setPlacements={setPlace} />}
        </div>
        </>}
      </aside>
      <div className="sr" role="status" aria-live="polite">{say}</div>
    </div>
  );
}
