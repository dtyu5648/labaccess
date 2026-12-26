import { useCallback, useEffect, useRef, useState } from 'react';
import { library } from '../core/library';
import { issuesText, LIMITS, parsePkg, PkgError, readZip, writeZip, type Issue } from '../core/pkg';
import { download } from '../core/data';
import { db, newSession, type Session } from '../core/store';
import type { Pkg } from '../core/types';
import { Lab, MODEL, STAGES, type Update } from './Lab';
import { Make } from './Make';
import { Verify } from './Verify';

const useHash = () => { const [h, set] = useState(location.hash); useEffect(() => { const f = () => { set(location.hash); scrollTo(0, 0); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []); return h.replace(/^#\/?/, '').split('/'); };
const size = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);

function ImportBox({ list, done }: { list: Pkg[]; done: (id: string) => void }) {
  const [st, setSt] = useState<{ name: string; zip: Uint8Array; pkg?: Pkg; issues: Issue[]; files: [string, number][] } | null>(null), [busy, setBusy] = useState(false), [agree, setAgree] = useState(false), [over, setOver] = useState(false), [copied, setCopied] = useState(false), ref = useRef<HTMLInputElement>(null);
  const read = async (f: File) => {
    setBusy(true); setAgree(false); setCopied(false);
    try { if (f.size > LIMITS.zip) throw new PkgError([{ level: 'error', file: 'ZIP', path: '', message: `ZIP이 ${LIMITS.zip / 1048576}MB를 넘습니다.` }]); const zip = new Uint8Array(await f.arrayBuffer()), files = await readZip(zip); setSt({ name: f.name, zip, files: Object.entries(files).map(([k, v]) => [k, v.length]), ...parsePkg(files, 'imported') }); }
    catch (e) { setSt({ name: f.name, zip: new Uint8Array(), files: [], issues: e instanceof PkgError ? e.issues : [{ level: 'error', file: 'ZIP', path: '', message: (e as Error).message }] }); }
    setBusy(false);
  };
  const p = st?.pkg, dup = p && list.find(q => q.manifest.id === p.manifest.id), errs = st?.issues.filter(i => i.level === 'error') ?? [];
  return <section className="import" aria-labelledby="imp-h">
    <div className={`drop${over ? ' over' : ''}`} onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) void read(f); }}>
      <div><h2 id="imp-h">실험 패키지 가져오기</h2><p>ChatGPT Edu가 만든 ZIP을 여기에 놓으세요. 파일은 이 브라우저에만 저장됩니다.</p></div>
      <button className="btn primary" disabled={busy} onClick={() => ref.current!.click()}>{busy ? '검사하는 중' : 'ZIP 고르기'}</button><input ref={ref} type="file" accept=".zip" hidden data-testid="zip" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void read(f); }} /></div>
    {st && <div className="import-result" role="status">
      {errs.length > 0 ? <><h3>{st.name}: 고칠 곳이 {errs.length}개 있습니다</h3><p>아래 내용을 ChatGPT에 그대로 붙여 넣으면 고쳐 달라고 할 수 있습니다. 코드는 실행하지 않았습니다.</p></> : <><h3>{p!.manifest.title}</h3><p>{p!.manifest.summary}</p></>}
      {st.issues.length > 0 && <><pre className="issues">{issuesText(st.issues)}</pre><button className="btn small" onClick={() => navigator.clipboard.writeText(`LabAccess 패키지 검사에서 아래 문제가 나왔습니다. 규격에 맞게 고쳐서 전체 ZIP을 다시 만들어 주세요.\n\n${issuesText(st.issues)}`).then(() => setCopied(true))}>{copied ? '복사했습니다' : 'ChatGPT에 보낼 내용 복사'}</button></>}
      {p && <><dl className="facts"><div><dt>만든 도구</dt><dd>{p.manifest.generator}</dd></div><div><dt>모델</dt><dd>{MODEL[p.manifest.modelType]}</dd></div><div><dt>파일</dt><dd>{st.files.length}개, {size(st.files.reduce((s, f) => s + f[1], 0))}</dd></div><div><dt>실행 코드</dt><dd>simulation.js {size(p.simulation.length)}{p.recommendation && `, recommendation.js ${size(p.recommendation.length)}`}</dd></div></dl>
        <details><summary>실행될 코드 보기</summary><pre className="code">{p.simulation}{p.recommendation && `\n\n// recommendation.js\n${p.recommendation}`}</pre></details>
        <label className="agree"><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} /><span>이 파일을 만든 사람을 알고 있으며, 코드를 격리된 환경에서 실행하는 데 동의합니다.</span></label>
        {dup && <p className="note warn">{dup.origin === 'builtin' ? '기본 실험과 id가 같아 등록할 수 없습니다. manifest.json의 id를 바꿔 주세요.' : `같은 id의 실험이 있어 바꿉니다 (${dup.manifest.version} → ${p.manifest.version}). 측정 기록은 그대로 둡니다.`}</p>}
        <div className="btns"><button className="btn primary" disabled={!agree || dup?.origin === 'builtin'} onClick={async () => { await db.putPackage(p.manifest.id, st.zip); setSt(null); done(p.manifest.id); }}>등록하고 열기</button><button className="btn" onClick={() => setSt(null)}>취소</button></div></>}
      {!p && <button className="btn small" onClick={() => setSt(null)}>닫기</button>}
    </div>}
  </section>;
}
function Home({ list, broken, sessions, reload }: { list: Pkg[]; broken: string[]; sessions: Record<string, Session>; reload: () => Promise<void> }) {
  const [q, setQ] = useState(''), [field, setField] = useState(''), fields = [...new Set(list.map(p => p.manifest.field))];
  const show = list.filter(p => (!field || p.manifest.field === field) && `${p.manifest.title} ${p.manifest.summary} ${p.manifest.field}`.toLowerCase().includes(q.toLowerCase()));
  const recent = Object.values(sessions).filter(s => s.at && list.some(p => p.manifest.id === s.id)).sort((a, b) => b.at - a.at)[0], rp = recent && list.find(p => p.manifest.id === recent.id);
  const count = (s?: Session) => Object.values(s?.data ?? {}).reduce((n, r) => n + (r.measured?.rows.length ?? 0), 0);
  return <div className="home">
    <header className="hero"><p className="tag">From Manual to Experiment.</p><h1>실험실을 나가기 전에,<br />데이터가 충분한지 확인하세요.</h1>
      <p>매뉴얼로 만든 3D 실험에서 먼저 연습하고, 실제로 잰 값을 넣어 부족한 측정을 바로 찾습니다.</p>
      <div className="btns">{rp ? <a className="btn primary" href={`#/lab/${rp.manifest.id}/${recent.stage}`}>{rp.manifest.title} 이어서 하기</a> : list[0] && <a className="btn primary" href={`#/lab/${list[0].manifest.id}/pre`}>{list[0].manifest.title} 시작</a>}<a className="btn ghost" href="#/make">내 매뉴얼로 실험 만들기</a></div></header>
    <section aria-labelledby="lib-h"><div className="bar"><h2 id="lib-h">실험 목록</h2><div className="filters"><input type="search" placeholder="실험 찾기" aria-label="실험 찾기" value={q} onChange={e => setQ(e.target.value)} />{fields.length > 1 && <select aria-label="분야" value={field} onChange={e => setField(e.target.value)}><option value="">모든 분야</option>{fields.map(f => <option key={f}>{f}</option>)}</select>}</div></div>
      <ul className="lib">{show.map(p => { const s = sessions[p.manifest.id], id = p.manifest.id; return <li key={id}><div className="lib-main"><h3><a href={`#/lab/${id}/${s?.stage ?? 'pre'}`}>{p.manifest.title}</a></h3><p>{p.manifest.summary}</p><p className="meta"><span className="chip">{p.manifest.field}</span><span className="chip">{MODEL[p.manifest.modelType]}</span>{p.manifest.devSample && <span className="chip amber">개발용 견본</span>}{p.origin === 'imported' && <span className="chip">가져온 실험</span>}<small>만든 도구: {p.manifest.generator}</small></p></div>
        <dl><div><dt>예습</dt><dd>{s?.guide.length ?? 0}/{p.interaction.guide.length}</dd></div><div><dt>실측값</dt><dd>{count(s)}줄</dd></div><div><dt>점검</dt><dd>{s?.checks.length ?? 0}회</dd></div></dl>
        <div className="lib-act"><button className="link" onClick={() => download(`${id}.zip`, writeZip(p.files) as BlobPart, 'application/zip')}>ZIP 내보내기</button>{p.origin === 'imported' && <button className="link danger" onClick={async () => { if (confirm(`"${p.manifest.title}"을 이 브라우저에서 지울까요? 측정 기록도 함께 지워지며 되돌릴 수 없습니다.`)) { await db.delPackage(id); await db.delSession(id); await reload(); } }}>지우기</button>}</div></li>; })}</ul>
      {!show.length && <p className="empty">조건에 맞는 실험이 없습니다.</p>}{broken.length > 0 && <p className="note warn">읽지 못한 패키지: {broken.join(', ')}</p>}</section>
    <ImportBox list={list} done={async id => { await reload(); location.hash = `#/lab/${id}/pre`; }} />
  </div>;
}
export function App() {
  const [page, id, stage] = useHash(), [lib, setLib] = useState<{ list: Pkg[]; broken: string[] } | null>(null), [ses, setSes] = useState<Record<string, Session>>({}), [zoom, setZoom] = useState(() => Number(localStorage.getItem('la-zoom')) || 100), [calm, setCalm] = useState(() => localStorage.getItem('la-calm') === '1'), [saveErr, setSaveErr] = useState('');
  const reload = useCallback(async () => { const [l, s] = await Promise.all([library(), db.sessions().catch(() => [])]); setSes(Object.fromEntries(s.map(q => [q.id, q]))); setLib(l); }, []);
  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => { document.documentElement.style.fontSize = `${zoom}%`; localStorage.setItem('la-zoom', String(zoom)); }, [zoom]);
  useEffect(() => { document.documentElement.dataset.motion = calm ? 'off' : ''; localStorage.setItem('la-calm', calm ? '1' : ''); }, [calm]);
  const pkg = page === 'lab' ? lib?.list.find(p => p.manifest.id === id) : undefined, pid = pkg?.manifest.id;
  const timer = useRef<Record<string, number>>({});
  const update: Update = useCallback(f => { if (!pid) return; setSes(all => { const old = all[pid] ?? newSession(pid, ''), n = f(old); if (n === old) return all; const s = { ...n, at: Date.now() }; clearTimeout(timer.current[pid]); timer.current[pid] = window.setTimeout(() => db.putSession(s).then(() => setSaveErr(''), () => setSaveErr('브라우저에 저장하지 못했습니다. 데이터를 CSV로 내려받아 두세요.')), 250); return { ...all, [pid]: s }; }); }, [pid]);
  const title = pkg ? pkg.manifest.title : page === 'make' ? '실험 만들기' : page === 'verify' ? '검증' : '실험 목록';
  useEffect(() => { document.title = `${title} · LabAccess`; }, [title]);
  const nav = [['', '실험 목록'], ['make', '실험 만들기'], ['verify', '검증']];
  return <div className="app">
    <a className="skip" href="#main" onClick={e => { e.preventDefault(); document.getElementById('main')!.focus(); }}>본문으로 건너뛰기</a>
    <aside className="side"><a className="logo" href="#/"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 16h5l3-9 6 18 4-13 2 4h4" /></svg>LabAccess</a>
      <nav aria-label="주 메뉴">{nav.map(([k, l]) => <a key={k} href={`#/${k}`} aria-current={(page ?? '') === k ? 'page' : undefined}>{l}</a>)}</nav>
      {pkg && <nav aria-label="지금 실험" className="sub"><p>{pkg.manifest.title}</p>{STAGES.map(([k, l]) => <a key={k} href={`#/lab/${pid}/${k}`} aria-current={(stage || 'pre') === k ? 'page' : undefined}>{l}</a>)}</nav>}
      <div className="prefs"><div className="row"><span>글자 크기</span><span className="seg dark" role="group" aria-label="글자 크기"><button aria-label="작게" disabled={zoom <= 90} onClick={() => setZoom(z => z - 10)}>−</button><output>{zoom}%</output><button aria-label="크게" disabled={zoom >= 150} onClick={() => setZoom(z => z + 10)}>+</button></span></div><label className="switch"><input type="checkbox" role="switch" checked={calm} onChange={e => setCalm(e.target.checked)} /><span>움직임 줄이기</span></label></div></aside>
    <main id="main" tabIndex={-1}>{saveErr && <p className="note warn" role="alert">{saveErr}</p>}
      {!lib ? <p className="empty">불러오는 중입니다.</p> : page === 'make' ? <Make /> : page === 'verify' ? <Verify list={lib.list} /> : page === 'lab' ? (pkg ? <Lab key={pid} pkg={pkg} session={ses[pid!] ?? newSession(pid!, '')} update={update} stage={stage ?? 'pre'} /> : <p className="empty">실험을 찾을 수 없습니다. <a href="#/">실험 목록으로</a></p>) : <Home {...lib} sessions={ses} reload={reload} />}</main>
  </div>;
}
