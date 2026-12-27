import type { Dataset, State, Wire } from './types';
import type { Seen } from './compare';
import type { Trial } from './whatif';

export interface CheckLog { at: number; run: string; kind: string; n: number; targets: Record<string, { value: number; se: number }>; counts: Record<string, number> }
export interface Session {
  id: string; at: number; stage: string; run: string; state?: State; wires?: Wire[]; placements?: Record<string, string>;
  guide: string[]; data: Record<string, Record<string, Dataset>>; checks: CheckLog[]; todo: Record<string, { x: number; times: number }[]>;
  /** What-if Lab에서 한 가상 실험. 실측값과 섞지 않고 따로 둔다. */ trials?: Record<string, Trial[]>;
  /** 마지막으로 본 Exit Check와 그 앞의 결과. 이름은 `세부 실험|데이터 종류`. */ seen?: Record<string, Seen>;
}
const open = () => new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open('labaccess', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('packages'); r.result.createObjectStore('sessions'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
let dbp: Promise<IDBDatabase> | null = null;
async function tx<T>(store: string, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await (dbp ??= open());
  return new Promise((ok, no) => { const t = db.transaction(store, mode), r = f(t.objectStore(store)); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); });
}
export const db = {
  packages: async () => { const [k, v] = await Promise.all([tx('packages', 'readonly', s => s.getAllKeys()), tx('packages', 'readonly', s => s.getAll())]); return k.map((id, i) => ({ id: String(id), zip: v[i] as Uint8Array })); },
  putPackage: (id: string, zip: Uint8Array) => tx('packages', 'readwrite', s => s.put(zip, id)),
  delPackage: (id: string) => tx('packages', 'readwrite', s => s.delete(id)),
  sessions: () => tx('sessions', 'readonly', s => s.getAll()) as Promise<Session[]>,
  putSession: (s: Session) => tx('sessions', 'readwrite', q => q.put(s, s.id)),
  delSession: (id: string) => tx('sessions', 'readwrite', s => s.delete(id)),
};
export const newSession = (id: string, run: string): Session => ({ id, at: 0, stage: 'pre', run, guide: [], data: {}, checks: [], todo: {} });
