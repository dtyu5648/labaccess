import runtime from './runtime.js?raw';
import type { Pkg } from './types';

type Pending = { ok: (v: any) => void; no: (e: Error) => void; timer: number };

/** 패키지 코드 실행기. 고유 출처가 없는 iframe 안의 Worker에서만 코드를 돌린다. */
export class Sandbox {
  private frame?: HTMLIFrameElement;
  private pending = new Map<number, Pending>();
  private seq = 0;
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
          this.pending.delete(r.id); clearTimeout(p.timer);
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
    this.readyNo?.(err); this.ready = undefined;
    const all = [...this.pending.values()]; this.pending.clear();
    all.forEach(p => { clearTimeout(p.timer); p.no(err); });
  }
  async call<T = any>(method: string, args?: unknown, limit = this.limitMs): Promise<T> {
    if (this.dead) throw new Error('종료된 실행기입니다.');
    if (!this.ready) { this.boot(); this.ready!.catch(() => {}); }
    await this.ready;
    const id = ++this.seq;
    return new Promise<T>((ok, no) => {
      const timer = window.setTimeout(() => this.reset(new Error(`계산이 ${limit / 1000}초 안에 끝나지 않아 강제로 멈췄습니다.`)), limit);
      this.pending.set(id, { ok, no, timer });
      this.frame!.contentWindow!.postMessage({ type: 'call', payload: { id, method, args } }, '*');
    });
  }
  dispose() { this.dead = true; this.reset(new Error('실행기를 닫았습니다.')); }
}
