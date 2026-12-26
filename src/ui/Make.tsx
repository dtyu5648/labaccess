import { useState } from 'react';
import prompt from '../../docs/chatgpt-prompt.md?raw';
import spec from '../../docs/SPEC.md?raw';
import skill from '../../docs/skill/SKILL.md?raw';
import { strToU8 } from 'fflate';
import { builtins } from '../core/library';
import { writeZip } from '../core/pkg';
import { download } from '../core/data';

export function Make() {
  const [ok, setOk] = useState('');
  const copy = (k: string, t: string) => navigator.clipboard.writeText(t).then(() => setOk(k));
  return <div className="page"><h1>내 매뉴얼로 실험 만들기</h1><p className="lead">ChatGPT Edu가 매뉴얼을 읽어 실험 패키지를 만들고, 이 사이트는 그 패키지를 실행합니다. 이 사이트에는 AI가 없으며 매뉴얼을 받지도 않습니다.</p>
    <ol className="steps">
      <li><h2>ChatGPT Edu에 매뉴얼과 규격을 넣습니다</h2><p>새 대화에 실험 매뉴얼과 아래 규격 묶음을 함께 첨부하세요. 규격 묶음에는 규격 문서와 작동하는 예제가 들어 있습니다.</p>
        <div className="btns"><button className="btn primary" onClick={() => { const ex = builtins().find(p => p.manifest.id === 'cooling-spec-example')!; download('labaccess-kit.zip', writeZip({ 'SKILL.md': strToU8(skill), 'references/SPEC.md': strToU8(spec), ...Object.fromEntries(Object.entries(ex.files).map(([k, v]) => [`references/example/${k}`, v])) }) as BlobPart, 'application/zip'); }}>규격 묶음 내려받기</button><button className="btn" onClick={() => download('SPEC.md', spec, 'text/markdown')}>규격 문서만</button></div></li>
      <li><h2>생성 지시문을 붙여 넣습니다</h2><p>스킬을 쓸 수 있다면 규격 묶음을 스킬로 등록하고 “이 매뉴얼로 LabAccess 실험을 만들어 줘”라고만 하면 됩니다.</p><button className="btn primary" onClick={() => copy('p', prompt)}>{ok === 'p' ? '복사했습니다' : '생성 지시문 복사'}</button><details><summary>지시문 읽기</summary><pre className="code">{prompt}</pre></details></li>
      <li><h2>ChatGPT의 분석표를 매뉴얼과 대조합니다</h2><p>ChatGPT는 코드를 쓰기 전에 실험 목적, 변수, 장비, 점검 규칙을 근거 위치와 함께 보여 줍니다. 틀린 곳이 있으면 이때 고치세요.</p></li>
      <li><h2>ZIP을 가져옵니다</h2><p><a href="#/">실험 목록</a>에서 ZIP을 고르면 구조를 먼저 검사합니다. 문제가 나오면 복사해서 ChatGPT에 다시 보내세요.</p></li>
      <li><h2>계산을 확인합니다</h2><p>실험의 ‘모델과 근거’에서 시험을 실행하고, 매뉴얼의 예제나 손계산과 한 번 더 비교하세요.</p></li>
    </ol>
    <h2>공유하는 방법</h2><p>가져온 실험은 이 브라우저에서만 보입니다. 다른 사람에게는 실험 목록의 ‘ZIP 내보내기’로 파일을 보내세요. 매뉴얼의 그림이나 문장을 그대로 넣은 패키지는 저작권을 확인한 뒤 공유하세요.</p></div>;
}
