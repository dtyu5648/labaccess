import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { parsePkg } from '../src/core/pkg';
import type { Pkg } from '../src/core/types';

export function load(id: string): Pkg {
  const root = join(__dirname, '../packages', id), files: Record<string, Uint8Array> = {};
  const walk = (d: string, p = '') => readdirSync(d).forEach(f => (statSync(join(d, f)).isDirectory() ? walk(join(d, f), `${p}${f}/`) : (files[p + f] = new Uint8Array(readFileSync(join(d, f))))));
  walk(root); const r = parsePkg(files, 'builtin'); if (!r.pkg) throw new Error(JSON.stringify(r.issues, null, 1)); return r.pkg;
}
export function runner(p: Pkg) {
  const box: any = { console, Math, Map, Set, Object, Array, Number, String, JSON, Error, Infinity, NaN }; box.self = box; box.postMessage = () => {}; vm.createContext(box);
  vm.runInContext(readFileSync(join(__dirname, '../src/core/runtime.js'), 'utf8'), box);
  vm.runInContext(`${p.simulation}\n;${p.recommendation ?? ''}`, box);
  let last: any; box.postMessage = (m: any) => { last = m; };
  return async <T = any>(method: string, args?: unknown): Promise<T> => { box.onmessage({ data: { id: 1, method, args: JSON.parse(JSON.stringify(args ?? null)) } }); if (!last.ok) throw new Error(last.error); return JSON.parse(JSON.stringify(last.value)); };
}
