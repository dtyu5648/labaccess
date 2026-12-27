import { useEffect, useRef, useState } from 'react';

const NO_VOICE = '이 기기에 한국어 음성이 없습니다. 기기 설정에서 한국어 음성을 추가한 뒤 다시 누르세요', SILENT = '소리를 내지 못했습니다. 기기의 음성 설정과 소리 크기를 확인하세요';
/** 누를 때의 단계와 계기 값을 브라우저의 음성으로 읽는다. 한 번 더 누르면 멈춘다. */
export function ReadAloud({ lines, tell }: { lines: () => string[]; tell: (problem: string) => void }) {
  const synth = window.speechSynthesis as SpeechSynthesis | undefined, [on, setOn] = useState(false);
  const turn = useRef(0), keep = useRef<SpeechSynthesisUtterance[]>([]), timer = useRef(0); // 읽는 동안 참조를 놓치면 끝났다는 신호가 오지 않는 브라우저가 있다.
  const stop = () => { turn.current++; clearTimeout(timer.current); keep.current = []; if (synth && (synth.speaking || synth.pending)) synth.cancel(); setOn(false); };
  // 음성 목록은 처음 물은 뒤에야 채워지는 브라우저가 있어 미리 한 번 묻는다.
  useEffect(() => { synth?.getVoices(); return stop; }, []);
  if (!synth) return null;
  const start = () => {
    stop(); tell(''); const voices = synth.getVoices(), ko = voices.filter(v => /^ko\b/i.test(v.lang.replace('_', '-'))), voice = ko.find(v => v.localService) ?? ko[0];
    if (voices.length && !voice) { tell(NO_VOICE); return; }
    const me = turn.current, fail = () => { if (me !== turn.current) return; stop(); tell(SILENT); }, list = lines();
    // 길게 이어 읽으면 중간에 끊기는 브라우저가 있어 문장마다 나눈다.
    keep.current = list.map((text, i) => { const u = new SpeechSynthesisUtterance(text); u.lang = 'ko-KR'; if (voice) u.voice = voice; u.onstart = () => clearTimeout(timer.current); u.onerror = fail; if (i === list.length - 1) u.onend = () => { if (me === turn.current) stop(); }; return u; });
    setOn(true); timer.current = window.setTimeout(fail, 5000); keep.current.forEach(u => synth.speak(u));
  };
  return <button className="btn" onClick={on ? stop : start}>{on ? '그만 듣기' : '소리로 듣기'}</button>;
}
