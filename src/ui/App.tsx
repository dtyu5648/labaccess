import { Component, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { library } from '../core/library';
import { db, newSession, type Session } from '../core/store';
import type { Pkg } from '../core/types';
import { Lab, STAGES, type Update } from './Lab';
import { recordOf } from '../records';
import { Make } from './Make';
import { Verify } from './Verify';

const useHash = () => { const [h, set] = useState(location.hash); useEffect(() => { const f = () => { set(location.hash); scrollTo(0, 0); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []); return h.replace(/^#\/?/, '').split('/'); };
const VALUES = [
  ['Access More', '언제 어디서나 장비를 조작하고 실험을 연습한다.', '실험 전', '3D 장비를 직접 켜고, 잇고, 읽어 봅니다. 잘못 조작하면 바로 알려 줍니다.'],
  ['Measure Better', '필요한 데이터를 놓치지 않고 효과적으로 측정한다.', '실험 중, 나가기 전', '잰 값을 넣으면 못 하게 되는 분석과 해결 방법, 더 잴 조건을 알려 줍니다.'],
  ['Explore Beyond', '실제 실험실의 제약을 넘어 새로운 조건을 탐구한다.', '실험 후', '가설을 세우고 조건을 바꿔, 매뉴얼 조건이나 실측값과 견줍니다.'],
];
/** 실험 하나에서 오류가 나도 사이트 전체가 비지 않게 한다. */
class Guard extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() { return this.state.error ? <div className="page"><h1>이 화면을 열지 못했습니다</h1><p className="note warn" role="alert">{this.state.error.message}</p><p>적어 둔 측정값은 지워지지 않았습니다. 다른 단계나 <a href="#/">실험 목록</a>으로 가 보세요. 계속 열리지 않으면 이 글을 실험을 만든 사람에게 보내 주세요.</p><div className="btns"><button className="btn primary" onClick={() => this.setState({ error: undefined })}>다시 열기</button></div></div> : this.props.children; }
}
const hasLab = (p: Pkg) => !!p.experiment.whatIf?.length || !!p.experiment.analysis || !!p.experiment.runs?.some(r => r.analysis);
function Home({ list, broken, sessions }: { list: Pkg[]; broken: string[]; sessions: Record<string, Session> }) {
  const [q, setQ] = useState(''), labs = list.filter(p => !p.manifest.devSample);
  const show = labs.filter(p => `${p.manifest.title} ${p.manifest.summary} ${p.manifest.field}`.toLowerCase().includes(q.trim().toLowerCase()));
  const recent = Object.values(sessions).filter(s => s.at && labs.some(p => p.manifest.id === s.id)).sort((a, b) => b.at - a.at)[0], rp = recent && labs.find(p => p.manifest.id === recent.id);
  const count = (s?: Session) => Object.values(s?.data ?? {}).reduce((n, r) => n + (r.measured?.rows.length ?? 0), 0);
  return <div className="home">
    <header className="hero"><h1>실험실의 제약을 넘어,<br />매뉴얼에서 시작하는 탐구.</h1>
      <p>ChatGPT Edu를 활용해 대학 실험 매뉴얼을 인터랙티브 3D 실험실로 전환하고, 실험 전의 반복 실습부터 실험 중의 데이터 검증, 실험 후의 확장 탐구까지 지원하는 학습 플랫폼.</p>
      <ul className="values">{VALUES.map(([t, d, w, f]) => <li key={t}><small>{w}</small><b lang="en">{t}</b><strong>{d}</strong><span>{f}</span></li>)}</ul>
      {rp && <div className="btns"><a className="btn primary" href={`#/lab/${rp.manifest.id}/${recent.stage}`}>{rp.manifest.title} 이어서 하기</a></div>}</header>
    <section aria-labelledby="lib-h"><div className="bar"><h2 id="lib-h">이번 주 실험을 고르세요</h2>{labs.length > 1 && <input type="search" placeholder="실험 이름으로 찾기" aria-label="실험 찾기" value={q} onChange={e => setQ(e.target.value)} />}</div>
      <ul className="lib labs">{show.map(p => { const id = p.manifest.id, s = sessions[id], n = count(s), k = s?.checks.length ?? 0, g = s?.guide.length ?? 0; return <li key={id}><div className="lib-main"><h3><a href={`#/lab/${id}/pre`}>{p.manifest.title}</a></h3><p>{p.manifest.summary}</p>
        <p className="meta"><small>{[p.origin === 'imported' && '내가 가져온 실험', g > 0 && `예습 ${g}/${p.interaction.guide.length}단계`, n > 0 && `실측값 ${n}줄`, k > 0 && `점검 ${k}회`, `만든 도구: ${recordOf(id)?.tool ?? p.manifest.generator}`].filter(Boolean).join(' · ')}</small></p></div>
        <div className="go"><a className="btn primary" href={`#/lab/${id}/pre`} aria-label={`${p.manifest.title} 예습하기`}>예습하기</a><a className="btn" href={`#/lab/${id}/in`} aria-label={`${p.manifest.title} 잰 값 적기`}>잰 값 적기</a><a className="btn" href={`#/lab/${id}/exit`} aria-label={`${p.manifest.title} Exit Check`}>Exit Check</a>{hasLab(p) && <a className="btn" href={`#/lab/${id}/whatif`} aria-label={`${p.manifest.title} What-if Lab`}>What-if Lab</a>}</div></li>; })}</ul>
      {!show.length && <p className="empty">찾는 실험이 아직 없습니다.</p>}{broken.length > 0 && <p className="note warn">읽지 못한 실험: {broken.join(', ')}</p>}</section>
    <section className="missing" aria-labelledby="mk-h"><div><h2 id="mk-h">우리 실험이 목록에 없나요?</h2><p>한 사람이 매뉴얼로 한 번 만들면 같은 수업의 학생들이 함께 쓸 수 있습니다. 매뉴얼은 ChatGPT Edu가 읽습니다.</p></div><a className="btn" href="#/make">매뉴얼로 실험 만들기</a></section>
    <p className="note foot">LabAccess는 실제 실험을 대신하지 않습니다. 실험을 준비하고, 빠진 측정을 찾고, 더 탐구하도록 돕습니다. <a href="#/verify">실험마다 무엇을 확인했는지 보기</a></p>
  </div>;
}
export function App() {
  const [page, id, stage] = useHash(), [lib, setLib] = useState<{ list: Pkg[]; broken: string[] } | null>(null), [ses, setSes] = useState<Record<string, Session>>({}), [zoom, setZoom] = useState(() => Number(localStorage.getItem('la-zoom')) || 100), [calm, setCalm] = useState(() => localStorage.getItem('la-calm') === '1'), [saveErr, setSaveErr] = useState(''), [sharp, setSharp] = useState(() => { const s = localStorage.getItem('la-contrast'); return s === null ? matchMedia('(prefers-contrast: more)').matches : s === '1'; });
  const reload = useCallback(async () => { const [l, s] = await Promise.all([library(), db.sessions().catch(() => [])]); setSes(Object.fromEntries(s.map(q => [q.id, q]))); setLib(l); }, []);
  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => { document.documentElement.style.fontSize = `${zoom}%`; localStorage.setItem('la-zoom', String(zoom)); }, [zoom]);
  useEffect(() => { document.documentElement.dataset.motion = calm ? 'off' : ''; localStorage.setItem('la-calm', calm ? '1' : ''); }, [calm]);
  // 고른 적이 없으면 기기의 고대비 설정을 따른다.
  useLayoutEffect(() => { document.documentElement.dataset.contrast = sharp ? 'on' : ''; }, [sharp]);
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
      {pkg && <nav aria-label="지금 실험" className="sub"><p>{pkg.manifest.title}</p>{STAGES.map(([k, l]) => <a key={k} href={`#/lab/${pid}/${k}`} aria-current={((stage === 'whatif' ? 'post' : stage) || 'pre') === k ? 'page' : undefined}>{l}</a>)}</nav>}
      <div className="prefs"><div className="row"><span>글자 크기</span><span className="seg dark" role="group" aria-label="글자 크기"><button aria-label="작게" disabled={zoom <= 90} onClick={() => setZoom(z => z - 10)}>−</button><output>{zoom}%</output><button aria-label="크게" disabled={zoom >= 150} onClick={() => setZoom(z => z + 10)}>+</button></span></div><label className="switch"><input type="checkbox" role="switch" checked={sharp} onChange={e => { setSharp(e.target.checked); localStorage.setItem('la-contrast', e.target.checked ? '1' : '0'); }} /><span>고대비 화면</span></label><label className="switch"><input type="checkbox" role="switch" checked={calm} onChange={e => setCalm(e.target.checked)} /><span>움직임 줄이기</span></label></div></aside>
    <main id="main" tabIndex={-1}>{saveErr && <p className="note warn" role="alert">{saveErr}</p>}
      {!lib ? <p className="empty">불러오는 중입니다.</p> : page === 'make' ? <Make list={lib.list} reload={reload} /> : page === 'verify' ? <Verify list={lib.list} /> : page === 'lab' ? (pkg ? <Guard key={`${pid}/${stage}`}><Lab key={pid} pkg={pkg} session={ses[pid!] ?? newSession(pid!, '')} update={update} stage={stage ?? 'pre'} /></Guard> : <p className="empty">실험을 찾을 수 없습니다. <a href="#/">실험 목록으로</a></p>) : <Home {...lib} sessions={ses} />}</main>
  </div>;
}
