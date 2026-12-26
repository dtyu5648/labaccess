import { strToU8 } from 'fflate';
import { db } from './store';
import { parsePkg, readZip } from './pkg';
import type { Pkg } from './types';

const raw = import.meta.glob('../../packages/*/**/*.{json,js,md,csv}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
export function builtins(): Pkg[] {
  const by: Record<string, Record<string, Uint8Array>> = {};
  for (const [k, v] of Object.entries(raw)) { const m = k.match(/packages\/([^/]+)\/(.+)$/)!; (by[m[1]] ??= {})[m[2]] = strToU8(v); }
  const list = Object.entries(by).flatMap(([id, files]) => {
    const { pkg, issues } = parsePkg(files, 'builtin');
    if (!pkg) console.error(`기본 패키지 오류: ${id}`, issues);
    return pkg ? [pkg] : [];
  });
  return list.sort((a, b) => Number(!!a.manifest.devSample) - Number(!!b.manifest.devSample));
}
export async function library(): Promise<{ list: Pkg[]; broken: string[] }> {
  const list = builtins(), broken: string[] = [];
  for (const q of await db.packages().catch(() => [])) {
    try { const { pkg } = parsePkg(await readZip(q.zip), 'imported'); if (pkg) list.push(pkg); else broken.push(q.id); } catch { broken.push(q.id); }
  }
  return { list, broken };
}
export { scoped } from './library-scope';
