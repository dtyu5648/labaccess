import runtime from './runtime.js?raw';
import type { Pkg } from './types';

type Pending = { ok: (v: any) => void; no: (e: Error) => void; timer: number };
const TICK = 100, FIRST_MS = 8000;

/** 패키지 코드 실행기. 고유 출처가 없는 iframe 안의 Worker에서만 코드를 돌린다. */
export class Sandbox {
  private frame?: HTMLIFrameElement;
  private pending = new Map<number, Pending>();
  private seq = 0;
  private warm = false;
  private ready?: Promise<void>;
  private readyNo?: (e: Error) => void;
  private off?: () => void;
  dead = false;
  constructor(private pkg: Pick<Pkg, 'simulation' | 'recommendation'>, private limitMs = 2500) {}

  private boot() {
    this.ready = new Promise((ok, no) => {
      this.readyNo = no; let isReady = false;
      const f = document.createElement('iframe');
      f.setAttribute('sandbox', 'allow-scripts');
      f.setAttribute('aria-hidden', 'true');
      f.tabIndex = -1; f.title = '격리된 계산 환경';
      f.style.cssText = 'position:absolute;width:0;height:0;border:0;visibility:hidden';
      const on = (e: MessageEvent) => {
        if (e.source !== f.contentWindow || e.origin !== 'null') return;
        const m = e.data;
        if (!m || typeof m !== 'object') return;
        if (m.type === 'ready') {
          f.contentWindow!.postMessage({ type: 'load', scripts: [runtime, '\n;', this.pkg.simulation, '\n;', this.pkg.recommendation ?? ''] }, '*');
          isReady = true; ok();
        } else if (m.type === 'reply') {
          const r = m.payload, p = r && typeof r === 'object' && this.pending.get(r.id);
          if (!p) return;
          this.warm = true; this.pending.delete(r.id); clearInterval(p.timer);
          if (r.ok === true) p.ok(r.value); else p.no(new Error(String(r.error ?? '알 수 없는 오류').slice(0, 400)));
        } else if (m.type === 'crash') this.reset(new Error(`실험 코드 오류: ${String(m.error).slice(0, 400)}`));
      };
      addEventListener('message', on);
      this.off = () => removeEventListener('message', on);
      f.src = new URL('sandbox.html', document.baseURI).href;
      document.body.appendChild(f);
      this.frame = f;
      window.setTimeout(() => { if (this.frame === f && !isReady) this.reset(new Error('격리 실행 환경을 열지 못했습니다. 새로고침해 주세요.')); }, 10000);
    });
  }
  private reset(err: Error) {
    this.off?.(); this.frame?.remove(); this.frame = undefined;
    this.readyNo?.(err); this.ready = undefined; this.warm = false;
    const all = [...this.pending.values()]; this.pending.clear();
    all.forEach(p => { clearInterval(p.timer); p.no(err); });
  }
  async call<T = any>(method: string, args?: unknown, limit = this.limitMs): Promise<T> {
    if (this.dead) throw new Error('종료된 실행기입니다.');
    if (!this.ready) { this.boot(); this.ready!.catch(() => {}); }
    await this.ready;
    const id = ++this.seq;
    return new Promise<T>((ok, no) => {
      // 화면을 그리느라 주 스레드가 막힌 시간은 세지 않는다. 답이 이미 와 있어도 시간 초과로 잘못 보기 때문이다.
      // 첫 호출은 코드를 읽어 들이는 시간까지 포함하므로 더 기다린다.
      const max = this.warm ? limit : Math.max(limit, FIRST_MS); let used = 0, last = performance.now();
      const timer = window.setInterval(() => {
        const now = performance.now(); used += Math.min(now - last, TICK * 2); last = now;
        if (used >= max) this.reset(new Error(`계산이 ${max / 1000}초 안에 끝나지 않아 강제로 멈췄습니다.`));
      }, TICK);
      this.pending.set(id, { ok, no, timer });
      this.frame!.contentWindow!.postMessage({ type: 'call', payload: { id, method, args } }, '*');
    });
  }
  dispose() { this.dead = true; this.reset(new Error('실행기를 닫았습니다.')); }
}
