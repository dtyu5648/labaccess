import type { Pkg, Part, SimResult } from './types';

export type P2 = [number, number];
/** 촬영한 영상. 그림 대신 프레임마다의 계산 결과와 카메라 자리를 남긴다. */
export interface Clip { id: string; fps: number; frames: SimResult[]; pose: Pose; state: Record<string, unknown>; tilt: number }
export interface Pose { p: [number, number, number]; q: [number, number, number] }
export interface Track { name: string; pts: (P2 | null)[] }
export interface Work { ruler: P2[]; len: number; unit: string; origin: P2; angle: number; tracks: Track[]; row: Record<string, string> }
export interface Fit { deg: 1 | 2; n: number; c: number[]; se: number[]; rms: number; t0: number }

export const FPS = 60, MAX_SECONDS = 10;
/** 1 m가 화면에서 어디로 가는지는 학생이 정한 기준 길이, 원점, 축 방향으로만 안다. 화면 좌표는 화면 높이를 1로 본다. */
export function toMeters(w: Work, p: P2): P2 | null {
  if (w.ruler.length < 2) return null; const px = Math.hypot(w.ruler[1][0] - w.ruler[0][0], w.ruler[1][1] - w.ruler[0][1]), L = w.len * (LENGTH[w.unit] ?? 1); if (!(px > 1e-4) || !(L > 0)) return null;
  const k = L / px, a = (w.angle * Math.PI) / 180, x = p[0] - w.origin[0], y = p[1] - w.origin[1]; return [(x * Math.cos(a) + y * Math.sin(a)) * k, (-x * Math.sin(a) + y * Math.cos(a)) * k];
}
export const LENGTH: Record<string, number> = { m: 1, cm: 0.01, mm: 0.001 };
const SCALE: Record<string, Record<string, number>> = {
  v: { 'm/s': 1, 'cm/s': 0.01, 'mm/s': 0.001 }, a: { 'm/s²': 1, 'm/s^2': 1, 'cm/s²': 0.01, 'cm/s^2': 0.01 },
};
/** SI 값을 표의 단위로 바꾼다. 물리량이 다른 칸이면 null. */
export const intoUnit = (kind: 'v' | 'a', si: number, unit?: string) => { const k = SCALE[kind][unit ?? '']; return k ? si / k : null; };

/** 최소제곱 다항식 맞춤. t는 구간의 가운데를 기준으로 계산해 자리 잃음을 줄인다. */
export function polyfit(pts: { x: number; y: number }[], deg: 1 | 2): Fit | null {
  const m = deg + 1, n = pts.length; if (n < m) return null;
  const t0 = pts.reduce((s, p) => s + p.x, 0) / n, A = Array.from({ length: m }, () => Array(2 * m).fill(0)), b = Array(m).fill(0);
  for (const p of pts) { const q = [1, p.x - t0, (p.x - t0) ** 2]; for (let i = 0; i < m; i++) { b[i] += q[i] * p.y; for (let j = 0; j < m; j++) A[i][j] += q[i] * q[j]; } }
  for (let i = 0; i < m; i++) A[i][m + i] = 1;
  for (let i = 0; i < m; i++) {
    let r = i; for (let k = i + 1; k < m; k++) if (Math.abs(A[k][i]) > Math.abs(A[r][i])) r = k; if (Math.abs(A[r][i]) < 1e-14) return null; [A[i], A[r]] = [A[r], A[i]];
    const d = A[i][i]; for (let j = 0; j < 2 * m; j++) A[i][j] /= d; for (let k = 0; k < m; k++) if (k !== i) { const f = A[k][i]; for (let j = 0; j < 2 * m; j++) A[k][j] -= f * A[i][j]; }
  }
  const inv = A.map(r => r.slice(m)), c = inv.map(r => r.reduce((s, v, j) => s + v * b[j], 0)), sse = pts.reduce((s, p) => s + (p.y - c.reduce((q, v, j) => q + v * (p.x - t0) ** j, 0)) ** 2, 0), v = n > m ? sse / (n - m) : 0;
  return { deg, n, c, se: inv.map((r, i) => Math.sqrt(Math.max(0, r[i] * v))), rms: Math.sqrt(sse / n), t0 };
}
export const at = (f: Fit, t: number) => f.c.reduce((s, v, j) => s + v * (t - f.t0) ** j, 0);

/** 시계가 있고 3D에서 움직이는 부품이 있으면 어떤 실험이든 촬영할 수 있다. */
export function filmable(p: Pkg) {
  const walk = (l: Part[]): boolean => l.some(q => !!q.motion?.length || (!!q.parts && walk(q.parts))); return !!p.experiment.clock && walk(p.scene.parts);
}
