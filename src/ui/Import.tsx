import { useRef, useState } from 'react';
import { issuesText, LIMITS, parsePkg, PkgError, readZip, type Issue } from '../core/pkg';
import { db } from '../core/store';
import type { Pkg } from '../core/types';
import { MODEL } from './Lab';

const size = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);

export function ImportBox({ list, done }: { list: Pkg[]; done: (id: string) => void }) {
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
      <div><h2 id="imp-h">만든 실험 가져오기</h2><p>ChatGPT Edu가 만든 ZIP을 여기에 놓으세요. 파일은 이 브라우저에만 저장됩니다.</p></div>
      <button className="btn primary" disabled={busy} onClick={() => ref.current!.click()}>{busy ? '검사하는 중' : 'ZIP 고르기'}</button><input ref={ref} type="file" accept=".zip" hidden data-testid="zip" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void read(f); }} /></div>
    {st && <div className="import-result" role="status">
      {errs.length > 0 ? <><h3>{st.name}: 고칠 곳이 {errs.length}개 있습니다</h3><p>아래 내용을 ChatGPT에 그대로 붙여 넣으면 고쳐 달라고 할 수 있습니다. 코드는 실행하지 않았습니다.</p></> : <><h3>{p!.manifest.title}</h3><p>{p!.manifest.summary}</p></>}
      {st.issues.length > 0 && <><pre className="issues">{issuesText(st.issues)}</pre><button className="btn small" onClick={() => navigator.clipboard.writeText(`LabAccess 패키지 검사에서 아래 문제가 나왔습니다. 규격에 맞게 고쳐서 전체 ZIP을 다시 만들어 주세요.\n\n${issuesText(st.issues)}`).then(() => setCopied(true))}>{copied ? '복사했습니다' : 'ChatGPT에 보낼 내용 복사'}</button></>}
      {p && <><dl className="facts"><div><dt>만든 도구</dt><dd>{p.manifest.generator}</dd></div><div><dt>모델</dt><dd>{MODEL[p.manifest.modelType]}</dd></div><div><dt>매뉴얼 검산</dt><dd>{p.manual ? (p.manual.items.length ? `찾은 문제 ${p.manual.items.length}개 (오류 ${p.manual.items.filter(q => q.level === 'error').length}, 확인 필요 ${p.manual.items.filter(q => q.level === 'candidate').length})` : '찾은 문제 없음') : '기록 없음'}</dd></div><div><dt>What-if Lab</dt><dd>{p.experiment.whatIf?.length ? `${p.experiment.whatIf.length}가지` : '패키지에 없음'}</dd></div><div><dt>파일</dt><dd>{st.files.length}개, {size(st.files.reduce((s, f) => s + f[1], 0))}</dd></div><div><dt>실행 코드</dt><dd>simulation.js {size(p.simulation.length)}{p.recommendation && `, recommendation.js ${size(p.recommendation.length)}`}</dd></div></dl>
        <details><summary>실행될 코드 보기</summary><pre className="code">{p.simulation}{p.recommendation && `\n\n// recommendation.js\n${p.recommendation}`}</pre></details>
        <label className="agree"><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} /><span>이 파일을 만든 사람을 알고 있으며, 코드를 격리된 환경에서 실행하는 데 동의합니다.</span></label>
        {dup && <p className="note warn">{dup.origin === 'builtin' ? '기본 실험과 id가 같아 등록할 수 없습니다. manifest.json의 id를 바꿔 주세요.' : `같은 id의 실험이 있어 바꿉니다 (${dup.manifest.version} → ${p.manifest.version}). 측정 기록은 그대로 둡니다.`}</p>}
        <div className="btns"><button className="btn primary" disabled={!agree || dup?.origin === 'builtin'} onClick={async () => { await db.putPackage(p.manifest.id, st.zip); setSt(null); done(p.manifest.id); }}>등록하고 열기</button><button className="btn" onClick={() => setSt(null)}>취소</button></div></>}
      {!p && <button className="btn small" onClick={() => setSt(null)}>닫기</button>}
    </div>}
  </section>;
}
