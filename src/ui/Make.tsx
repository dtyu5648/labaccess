import { useState } from 'react';
import prompt from '../../docs/chatgpt-prompt.md?raw';
import spec from '../../docs/SPEC.md?raw';
import skill from '../../docs/skill/SKILL.md?raw';
import { strToU8 } from 'fflate';
import { builtins } from '../core/library';
import { writeZip } from '../core/pkg';
import { download, josa } from '../core/data';
import { db } from '../core/store';
import type { Pkg } from '../core/types';
import { ImportBox } from './Import';
import { MODEL } from './Lab';

const ask = 'LabAccess 스킬로 이 매뉴얼의 실험 패키지를 ZIP까지 한 번에 만들어 줘. 중간 확인은 필요 없어.';

export function Make({ list, reload }: { list: Pkg[]; reload: () => Promise<void> }) {
  const [ok, setOk] = useState('');
  const copy = (k: string, t: string) => navigator.clipboard.writeText(t).then(() => setOk(k));
  return <div className="page"><h1>매뉴얼로 실험 만들기</h1><p className="lead">목록에 없는 실험을 새로 만들 때만 필요합니다. 조교나 학생 한 명이 한 번 만들어 나눠 주면, 다른 학생은 열어서 바로 씁니다.</p><p>ChatGPT Edu가 매뉴얼을 읽어 실험 패키지를 만들고, 이 사이트는 그 패키지를 실행합니다. 이 사이트에는 AI가 없으며 매뉴얼을 받지도 않습니다.</p>
    <ol className="steps">
      <li><h2>LabAccess 스킬을 한 번만 등록합니다</h2><p>아래 파일을 받아 ChatGPT Edu의 <b>플러그인 → 스킬 → 추가</b>에서 컴퓨터의 파일로 올리세요. 규격 문서와 작동하는 예제가 들어 있어 다음부터는 다시 첨부하지 않아도 됩니다.</p>
        <div className="btns"><button className="btn primary" onClick={() => { const ex = builtins().find(p => p.manifest.id === 'cooling-spec-example')!; download('labaccess-kit.zip', writeZip({ 'SKILL.md': strToU8(skill), 'references/SPEC.md': strToU8(spec), ...Object.fromEntries(Object.entries(ex.files).map(([k, v]) => [`references/example/${k}`, v])) }) as BlobPart, 'application/zip'); }}>LabAccess 스킬 내려받기</button><button className="btn" onClick={() => download('SPEC.md', spec, 'text/markdown')}>규격 문서만</button></div></li>
      <li><h2>새 대화에 매뉴얼만 올립니다</h2><p>실험 매뉴얼 파일을 첨부하고 그대로 보내세요. 글은 쓰지 않아도 됩니다. 다 만들면 ZIP 파일을 내려받습니다.</p>
        <details><summary>매뉴얼만 보냈는데 만들기 시작하지 않을 때</summary><p>아래 한 줄을 보내세요.</p><p><code>{ask}</code></p><button className="btn" onClick={() => copy('a', ask)}>{ok === 'a' ? '복사했습니다' : '한 줄 복사'}</button></details>
        <details><summary>스킬 추가 단추가 없을 때</summary><p>학교 설정에 따라 스킬을 올리지 못할 수 있습니다. 그때는 매뉴얼과 위 파일을 함께 첨부하고 아래 지시문을 붙여 넣으세요.</p><button className="btn" onClick={() => copy('p', prompt)}>{ok === 'p' ? '복사했습니다' : '생성 지시문 복사'}</button><pre className="code">{prompt}</pre></details></li>
      <li><h2>ZIP을 아래에 놓습니다</h2><p>구조를 먼저 검사합니다. 문제가 나오면 복사해서 ChatGPT에 다시 보내세요.</p>
        <ImportBox list={list} done={async id => { await reload(); location.hash = `#/lab/${id}/pre`; }} /></li>
      <li><h2>계산을 확인합니다</h2><p>수업에서 나눠 주기 전에는 ChatGPT가 마지막에 적은 ‘매뉴얼과 대조할 곳’을 한 번 확인하세요. 실험의 ‘모델과 근거’에서 시험을 실행하고, 매뉴얼의 예제나 손계산과 한 번 더 비교하세요.</p></li>
    </ol>
    <h2>나눠 주기와 관리</h2><p>가져온 실험은 이 브라우저에서만 보입니다. 다른 사람에게는 ‘ZIP 내보내기’로 파일을 보내세요. 매뉴얼의 그림이나 문장을 그대로 넣은 패키지는 저작권을 확인한 뒤 공유하세요.</p>
    <ul className="lib">{list.map(p => { const id = p.manifest.id; return <li key={id}><div className="lib-main"><h3><a href={`#/lab/${id}/pre`}>{p.manifest.title}</a></h3><p className="meta"><span className="chip">{MODEL[p.manifest.modelType]}</span>{p.manifest.devSample && <span className="chip amber">개발용 견본</span>}{p.origin === 'imported' && <span className="chip">가져온 실험</span>}<small>만든 도구: {p.manifest.generator}</small></p></div>
      <div className="lib-act"><button className="link" aria-label={`${p.manifest.title} ZIP 내보내기`} onClick={() => download(`${id}.zip`, writeZip(p.files) as BlobPart, 'application/zip')}>ZIP 내보내기</button>{p.origin === 'imported' && <button className="link danger" onClick={async () => { if (confirm(`${josa(p.manifest.title, '을', '를')} 이 브라우저에서 지울까요? 측정 기록도 함께 지워지며 되돌릴 수 없습니다.`)) { await db.delPackage(id); await db.delSession(id); await reload(); } }}>지우기</button>}</div></li>; })}</ul></div>;
}
