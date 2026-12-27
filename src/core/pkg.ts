import { unzip, zipSync, strToU8, strFromU8 } from 'fflate';
import { BUILTIN_FNS, compile } from './expr';
import type { Part, Pkg } from './types';

export const SPEC = 'labaccess/1';
export const LIMITS = { zip: 20 * 1024 * 1024, total: 60 * 1024 * 1024, files: 200, text: 1024 * 1024 };
const EXT = /\.(json|js|md|txt|csv|png|jpe?g|webp|glb|gltf|bin)$/i;
const JSONS = ['manifest', 'experiment', 'scene', 'interaction', 'validation', 'test_cases', 'sources'] as const;
export const PART_TYPES = ['group', 'box', 'cylinder', 'sphere', 'torus', 'tube', 'text', 'knob', 'button', 'toggle', 'display', 'terminal', 'slot', 'model', 'pipe', 'coil'];
export const MATERIALS = ['plastic', 'metal', 'rubber', 'glass', 'wood', 'paint', 'copper', 'ceramic'];
export const RULE_TYPES = ['required', 'repeats', 'range', 'outlier', 'saturation', 'coverage', 'both_sides', 'spacing', 'estimable'];
export const MOTIONS = ['rotX', 'rotY', 'rotZ', 'posX', 'posY', 'posZ'];

export interface Issue { level: 'error' | 'warn'; file: string; path: string; message: string }
export class PkgError extends Error {
  issues: Issue[];
  constructor(issues: Issue[]) { super(issues[0]?.message ?? '패키지 오류'); this.issues = issues; }
}
const fail = (message: string, file = 'ZIP', path = '') => new PkgError([{ level: 'error', file, path, message }]);

export function safePath(raw: string): string {
  const p = raw.replace(/\\/g, '/');
  if (/^\/|^[A-Za-z]:|\0/.test(p) || p.split('/').some(s => s === '..' || s === '.')) throw fail(`허용되지 않는 경로입니다: ${raw}`);
  return p;
}
export async function readZip(buf: Uint8Array): Promise<Record<string, Uint8Array>> {
  if (buf.length > LIMITS.zip) throw fail(`ZIP이 ${LIMITS.zip / 1048576}MB를 넘습니다.`);
  let total = 0, count = 0; let stop: PkgError | null = null;
  const files = await new Promise<Record<string, Uint8Array>>((ok, no) =>
    unzip(buf, {
      filter: f => {
        if (stop || f.name.endsWith('/') || /(^|\/)(__MACOSX|\.DS_Store)/.test(f.name)) return false;
        try {
          safePath(f.name);
          total += f.originalSize; count++;
          if (count > LIMITS.files) throw fail(`파일이 ${LIMITS.files}개를 넘습니다.`);
          if (total > LIMITS.total) throw fail(`압축을 푼 크기가 ${LIMITS.total / 1048576}MB를 넘습니다.`);
          if (!EXT.test(f.name)) throw fail(`허용되지 않는 파일 형식입니다: ${f.name}`);
          return true;
        } catch (e) { stop = e as PkgError; return false; }
      },
    }, (e, d) => (e ? no(fail('ZIP을 읽을 수 없습니다. 파일이 손상됐거나 ZIP 형식이 아닙니다.')) : ok(d))));
  if (stop) throw stop;
  // 최상위 폴더 하나로 감싼 ZIP도 받아들인다.
  const man = Object.keys(files).filter(k => /(^|\/)manifest\.json$/.test(k)).sort((a, b) => a.length - b.length)[0];
  if (!man) throw fail('manifest.json이 없습니다.');
  const root = man.slice(0, -'manifest.json'.length);
  return Object.fromEntries(Object.entries(files).filter(([k]) => k.startsWith(root)).map(([k, v]) => [k.slice(root.length), v]));
}
export const writeZip = (files: Record<string, Uint8Array>) => zipSync(files, { level: 6 });

/** 파일 묶음을 검사해 패키지로 만든다. 코드는 실행하지 않는다. */
export function parsePkg(files: Record<string, Uint8Array>, origin: Pkg['origin']): { pkg?: Pkg; issues: Issue[] } {
  const issues: Issue[] = [];
  const add = (level: Issue['level'], file: string, path: string, message: string) => { if (issues.length < 80) issues.push({ level, file, path, message }); };
  const J: Record<string, any> = {};
  for (const n of JSONS) {
    const f = `${n}.json`, b = files[f];
    if (!b) { add('error', f, '', '필수 파일이 없습니다.'); continue; }
    if (b.length > LIMITS.text) { add('error', f, '', '파일이 1MB를 넘습니다.'); continue; }
    try {
      J[n] = JSON.parse(strFromU8(b).replace(/^\uFEFF/, ''));
      if (!J[n] || typeof J[n] !== 'object' || Array.isArray(J[n])) { add('error', f, '', '최상위 값은 객체여야 합니다.'); delete J[n]; }
    } catch (e) { add('error', f, '', `JSON 문법 오류: ${(e as Error).message}`); }
  }
  if (!files['simulation.js']) add('error', 'simulation.js', '', '필수 파일이 없습니다.');
  for (const n of ['simulation.js', 'recommendation.js']) if (files[n]?.length > LIMITS.text) add('error', n, '', '파일이 1MB를 넘습니다.');
  if (issues.some(i => i.level === 'error')) return { issues };

  const at = (file: string) => {
    const E = (path: string, m: string) => add('error', file, path, m);
    return {
      E, W: (path: string, m: string) => add('warn', file, path, m),
      str: (o: any, k: string, p = '') => { if (typeof o?.[k] !== 'string' || !o[k].trim()) { E(`${p}${k}`, '비어 있지 않은 문자열이어야 합니다.'); return false; } return true; },
      num: (o: any, k: string, p = '') => { if (typeof o?.[k] !== 'number' || !Number.isFinite(o[k])) { E(`${p}${k}`, '숫자여야 합니다.'); return false; } return true; },
      arr: (o: any, k: string, min = 0, p = ''): any[] => {
        const a = o?.[k];
        if (!Array.isArray(a)) { E(`${p}${k}`, '배열이어야 합니다.'); return []; }
        if (a.length < min) E(`${p}${k}`, `최소 ${min}개가 필요합니다.`);
        const good = a.filter(x => x && typeof x === 'object');
        if (good.length !== a.length) E(`${p}${k}`, '항목은 모두 객체여야 합니다.');
        return good;
      },
      one: (o: any, k: string, list: readonly string[], p = '') => { if (!list.includes(o?.[k])) E(`${p}${k}`, `다음 중 하나여야 합니다: ${list.join(', ')}`); },
      vec: (o: any, k: string, n: number, p = '') => { const v = o?.[k]; if (!Array.isArray(v) || v.length !== n || v.some((x: any) => typeof x !== 'number' || !Number.isFinite(x))) E(`${p}${k}`, `숫자 ${n}개짜리 배열이어야 합니다.`); },
      uniq: (a: any[], p: string) => { const s = new Set(); a.forEach((x, i) => { if (typeof x.id !== 'string' || !/^[A-Za-z][\w.]*$/.test(x.id)) E(`${p}[${i}].id`, '영문자로 시작하는 영문·숫자·밑줄·점 이름이어야 합니다.'); else if (s.has(x.id)) E(`${p}[${i}].id`, `이름이 겹칩니다: ${x.id}`); s.add(x.id); }); return s as Set<string>; },
      expr: (src: any, path: string, ids: Set<string>, fns: string[] = []) => {
        if (typeof src === 'number') return;
        if (typeof src !== 'string') { E(path, '식(문자열)이어야 합니다.'); return; }
        try {
          const c = compile(src);
          c.ids.forEach(i => { if (!ids.has(i)) E(path, `식 "${src}"의 "${i}"를 찾을 수 없습니다.`); });
          c.calls.forEach(f => { if (![...BUILTIN_FNS, ...fns].includes(f)) E(path, `모르는 함수입니다: ${f}`); });
        } catch (e) { E(path, (e as Error).message); }
      },
    };
  };

  const m = at('manifest.json'), M = J.manifest;
  if (M.spec !== SPEC) m.E('spec', `"${SPEC}"이어야 합니다.`);
  if (typeof M.id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,60}$/.test(M.id)) m.E('id', '영문 소문자, 숫자, 하이픈으로 된 2~61자여야 합니다.');
  ['version', 'title', 'field', 'summary', 'generator'].forEach(k => m.str(M, k));
  m.one(M, 'modelType', ['formula', 'data', 'approx', 'procedure']);

  const x = at('experiment.json'), X = J.experiment;
  const goals = x.uniq(x.arr(X, 'objectives', 1), 'objectives');
  (X.objectives ?? []).forEach?.((o: any, i: number) => { x.str(o, 'text', `objectives[${i}].`); x.str(o, 'source', `objectives[${i}].`); });
  const vars = x.arr(X, 'variables', 1), varIds = x.uniq(vars, 'variables');
  vars.forEach((v, i) => {
    const p = `variables[${i}].`; x.str(v, 'label', p); x.one(v, 'type', ['number', 'choice', 'toggle'], p);
    if (v.type === 'number') {
      const good = [x.num(v, 'min', p), x.num(v, 'max', p), x.num(v, 'step', p), x.num(v, 'default', p)].every(Boolean);
      if (good && !(v.min < v.max)) x.E(`${p}max`, 'min보다 커야 합니다.');
      if (good && !(v.step > 0)) x.E(`${p}step`, '0보다 커야 합니다.');
      if (good && (v.default < v.min || v.default > v.max)) x.E(`${p}default`, 'min과 max 사이여야 합니다.');
      if (v.scale === 'log' && !(v.min > 0)) x.E(`${p}min`, '로그 눈금에서는 0보다 커야 합니다.');
    } else if (v.type === 'choice') {
      const vals = x.arr(v, 'values', 2, p); vals.forEach((q, k) => x.str(q, 'label', `${p}values[${k}].`));
      if (!vals.some(q => q.value === v.default)) x.E(`${p}default`, 'values의 value 중 하나여야 합니다.');
    } else if (v.type === 'toggle' && typeof v.default !== 'boolean') x.E(`${p}default`, 'true 또는 false여야 합니다.');
  });
  const outs = x.arr(X, 'outputs', 1), outIds = x.uniq(outs, 'outputs');
  outs.forEach((o, i) => { x.str(o, 'label', `outputs[${i}].`); if (varIds.has(o.id)) x.E(`outputs[${i}].id`, `변수와 이름이 겹칩니다: ${o.id}`); });
  if (X.clock) { x.expr(X.clock.runWhen, 'clock.runWhen', new Set([...varIds, ...outIds])); (X.clock.resetOn ?? []).forEach((r: string) => { if (!varIds.has(r)) x.E('clock.resetOn', `모르는 변수입니다: ${r}`); }); }
  x.arr(X, 'procedure', 1).forEach((o, i) => { x.str(o, 'text', `procedure[${i}].`); x.str(o, 'source', `procedure[${i}].`); });
  const cols = x.arr(X, 'columns', 2), colIds = x.uniq(cols, 'columns');
  if (cols.length && !cols.some(c => c.role === 'condition')) x.E('columns', 'role이 condition인 열이 하나 이상 필요합니다.');
  cols.forEach((c, i) => {
    const p = `columns[${i}].`; x.str(c, 'label', p); x.one(c, 'role', ['condition', 'trial', 'measured'], p);
    if (c.range !== undefined) x.vec(c, 'range', 2, p);
    if (c.record !== undefined && !varIds.has(c.record) && !outIds.has(c.record)) x.E(`${p}record`, `변수나 출력 이름이어야 합니다: ${c.record}`);
    if (c.altUnits !== undefined && (typeof c.altUnits !== 'object' || Object.values(c.altUnits).some(v => typeof v !== 'number' || !(v > 0)))) x.E(`${p}altUnits`, '{"단위": 기준단위로 바꾸는 양수 배율} 형식이어야 합니다.');
  });
  const physicalOf = (c: any, p: string) => {
    if (c.physical !== undefined && (!Array.isArray(c.physical) || c.physical.length !== 2 || c.physical.some((v: any) => v !== null && typeof v !== 'number') || c.physical.every((v: any) => v === null))) x.E(`${p}physical`, '[최소, 최대] 형식이고 한쪽은 null이어도 됩니다. 물리로 정해지는 한계만 적으세요.');
    if (c.computed !== undefined) { x.str(c, 'computed', p); if (c.required) x.E(`${p}computed`, '나중에 계산해 넣는 값은 required일 수 없습니다. required를 빼세요.'); if (c.record !== undefined) x.E(`${p}computed`, '계기에서 읽는 값(record)에는 쓸 수 없습니다.'); }
    if (c.recover !== undefined) { x.one(c.recover, 'from', ['video', 'record', 'data'], `${p}recover.`); x.str(c.recover, 'text', `${p}recover.`); if (c.recover?.expr !== undefined) x.expr(c.recover.expr, `${p}recover.expr`, colIds); }
  };
  cols.forEach((c, i) => physicalOf(c, `columns[${i}].`));
  const derivedIds = new Set(colIds);
  (X.derived === undefined ? [] : x.arr(X, 'derived')).forEach((d, i) => { x.str(d, 'label', `derived[${i}].`); x.expr(d.expr, `derived[${i}].expr`, derivedIds); derivedIds.add(d.id); });
  if (!X.plot || !derivedIds.has(X.plot.x) || !derivedIds.has(X.plot.y)) x.E('plot', 'x와 y는 columns 또는 derived의 이름이어야 합니다.');
  const targetIds = new Set<string>(), paramIds = new Set<string>();
  const checkAnalysis = (a: any, p: string) => {
    if (!derivedIds.has(a.x)) x.E(`${p}x`, 'columns 또는 derived의 이름이어야 합니다.');
    if (!derivedIds.has(a.y)) x.E(`${p}y`, 'columns 또는 derived의 이름이어야 합니다.');
    x.arr(a, 'parameters', 1, p).forEach((q, i) => {
      const k = `${p}parameters[${i}].`; x.str(q, 'label', k); paramIds.add(q.id);
      if (['init', 'min', 'max'].map(n => x.num(q, n, k)).every(Boolean) && !(q.min < q.init && q.init < q.max)) x.E(`${k}init`, 'min < init < max여야 합니다.');
    });
    x.arr(a, 'targets', 1, p).forEach((t, i) => { const k = `${p}targets[${i}].`; x.str(t, 'id', k); x.str(t, 'label', k); if (x.num(t, 'relSE', k) && !(t.relSE > 0)) x.E(`${k}relSE`, '0보다 커야 합니다.'); targetIds.add(t.id); });
    if (!(a.relNoise > 0) && !(a.absNoise > 0)) x.E(`${p}relNoise`, 'relNoise나 absNoise 중 하나는 0보다 커야 합니다.');
    const c = a.candidates;
    if (!c || !(c.min < c.max) || !(c.count >= 2 && c.count <= 400) || (c.scale === 'log' && !(c.min > 0))) x.E(`${p}candidates`, 'min < max, count 2~400이 필요하고 로그 눈금이면 min > 0이어야 합니다.');
  };
  if (X.analysis) checkAnalysis(X.analysis, 'analysis.');
  const runIds = X.runs === undefined ? new Set<string>() : x.uniq(x.arr(X, 'runs', 1), 'runs');
  (Array.isArray(X.runs) ? X.runs : []).forEach((r: any, i: number) => { x.str(r, 'label', `runs[${i}].`); Object.keys(r?.state ?? {}).forEach(k => { if (!varIds.has(k)) x.E(`runs[${i}].state`, `모르는 변수입니다: ${k}`); }); if (r?.analysis) checkAnalysis(r.analysis, `runs[${i}].analysis.`); });
  // 세부 실험마다 보이는 열이 다를 수 있으므로, 각 세부 실험에서 쓰는 열이 실제로 그 안에 있는지 본다.
  const scopedCols = [...cols, ...(Array.isArray(X.derived) ? X.derived : [])], inRun = (id: string, run: string) => { const c = scopedCols.find(q => q.id === id); return !c?.runs?.length || c.runs.includes(run); };
  scopedCols.forEach(c => { if (c.runs !== undefined && (!Array.isArray(c.runs) || c.runs.some((k: string) => !runIds.has(k)))) x.E(`${c.id}.runs`, 'runs의 이름 배열이어야 합니다.'); });
  for (const r of runIds.size ? (X.runs as any[]) : []) {
    const pl = r.plot ?? X.plot, a = r.analysis ?? X.analysis;
    if (r.plot && (!derivedIds.has(r.plot.x) || !derivedIds.has(r.plot.y))) x.E(`runs.${r.id}.plot`, 'x와 y는 columns 또는 derived의 이름이어야 합니다.');
    for (const id of [pl?.x, pl?.y, a?.x, a?.y]) if (id && !inRun(id, r.id)) x.E(`runs.${r.id}`, `그래프나 분석에 쓰는 ${id}가 이 세부 실험의 열이 아닙니다.`);
    if (!cols.some(c => c.role === 'condition' && inRun(c.id, r.id))) x.E(`runs.${r.id}`, 'role이 condition인 열이 하나 이상 필요합니다.');
  }
  const anaIds = new Set(['estimate']);
  if (X.analyses !== undefined) { const l = x.arr(X, 'analyses'); x.uniq(l, 'analyses').forEach(k => anaIds.add(k)); l.forEach((a, i) => {
    const p = `analyses[${i}].`; x.str(a, 'label', p); if (a.goal !== undefined && !goals.has(a.goal)) x.E(`${p}goal`, `objectives에 없는 목표입니다: ${a.goal}`);
    if (a.id === 'estimate') x.E(`${p}id`, 'estimate는 사이트가 쓰는 이름입니다. 매개변수 추정은 analysis에서 자동으로 만듭니다.');
    if (!Array.isArray(a.needs) || !a.needs.length || a.needs.some((c: any) => !derivedIds.has(c))) x.E(`${p}needs`, 'columns 또는 derived의 이름 배열이어야 합니다.');
    if (a.conditions !== undefined && (!derivedIds.has(a.conditions?.column) || !(a.conditions?.count >= 1))) x.E(`${p}conditions`, '{ "column": 이름, "count": 서로 다른 조건 수 } 형식이어야 합니다.');
    (a.runs ?? []).forEach?.((k: string) => { if (!runIds.has(k)) x.E(`${p}runs`, `runs에 없는 이름입니다: ${k}`); });
    for (const k of Array.isArray(a.runs) && a.runs.length ? a.runs : [...runIds]) for (const c of Array.isArray(a.needs) ? a.needs : []) if (!inRun(c, k)) x.E(`${p}needs`, `${c}는 세부 실험 ${k}의 열이 아닙니다.`);
  }); }
  const labs = X.whatIf === undefined ? [] : x.arr(X, 'whatIf'), labIds = x.uniq(labs, 'whatIf');
  labs.forEach((w, i) => {
    const p = `whatIf[${i}].`; x.str(w, 'label', p); x.str(w, 'question', p); const ins = x.arr(w, 'inputs', 1, p), inIds = x.uniq(ins, `${p}inputs`), outs = x.arr(w, 'results', 1, p), resIds = x.uniq(outs, `${p}results`);
    ins.forEach((q, k) => { const g = `${p}inputs[${k}].`; x.str(q, 'label', g); if (['min', 'max', 'step', 'manual'].map(n => x.num(q, n, g)).every(Boolean)) { if (!(q.min < q.max)) x.E(`${g}max`, 'min보다 커야 합니다.'); if (!(q.step > 0)) x.E(`${g}step`, '0보다 커야 합니다.'); if (!(q.manual >= q.min && q.manual <= q.max)) x.E(`${g}manual`, 'min과 max 사이여야 합니다.'); if (q.scale === 'log' && !(q.min > 0)) x.E(`${g}min`, '로그 눈금에서는 0보다 커야 합니다.'); }
      if (q.valid !== undefined) { x.vec(q, 'valid', 2, g); if (Array.isArray(q.valid) && !(q.valid[0] >= q.min && q.valid[0] < q.valid[1] && q.valid[1] <= q.max)) x.E(`${g}valid`, 'min과 max 안의 [최소, 최대]여야 합니다.'); if (Array.isArray(q.valid) && (q.manual < q.valid[0] || q.manual > q.valid[1])) x.E(`${g}manual`, '매뉴얼 조건은 valid 안에 있어야 합니다.'); } });
    outs.forEach((q, k) => x.str(q, 'label', `${p}results[${k}].`));
    if (w.curve !== undefined) { x.str(w.curve, 'x', `${p}curve.`); x.str(w.curve, 'y', `${p}curve.`); }
    for (const k of ['assumptions', 'limits']) if (!Array.isArray(w[k]) || !w[k].length || w[k].some((q: any) => typeof q !== 'string')) x.E(`${p}${k}`, '한 가지 이상 적은 문자열 배열이어야 합니다.');
    (w.runs ?? []).forEach?.((k: string) => { if (!runIds.has(k)) x.E(`${p}runs`, `runs에 없는 이름입니다: ${k}`); });
    if (w.match !== undefined) for (const [k, ids] of [['inputs', inIds], ['results', resIds]] as const) { const o = w.match?.[k]; if (!o || typeof o !== 'object' || !Object.keys(o).length) x.E(`${p}match.${k}`, '하나 이상 필요합니다.'); else Object.entries(o).forEach(([n, e]) => { if (!ids.has(n)) x.E(`${p}match.${k}`, `모르는 이름입니다: ${n}`); x.expr(e, `${p}match.${k}.${n}`, derivedIds); }); }
  });
  if (labs.length && !/\bexplore\b/.test(strFromU8(files['simulation.js']))) add('error', 'simulation.js', '', 'experiment.json에 whatIf가 있으면 LabAccess.define에 explore 함수가 필요합니다.');
  if (!X.model) x.E('model', '필수입니다.');
  else {
    x.arr(X.model, 'formulas', 0, 'model.').forEach((f, i) => x.str(f, 'text', `model.formulas[${i}].`));
    for (const k of ['assumptions', 'limits', 'unverified']) if (!Array.isArray(X.model[k]) || X.model[k].some((s: any) => typeof s !== 'string')) x.E(`model.${k}`, '문자열 배열이어야 합니다.');
    if (Array.isArray(X.model.limits) && !X.model.limits.length) x.W('model.limits', '한계가 하나도 적혀 있지 않습니다.');
  }

  const s = at('scene.json'), S = J.scene;
  const views = s.arr(S, 'views', 1), viewIds = s.uniq(views, 'views');
  views.forEach((v, i) => { s.vec(v, 'position', 3, `views[${i}].`); s.vec(v, 'target', 3, `views[${i}].`); s.str(v, 'label', `views[${i}].`); });
  const parts = new Map<string, Part>(); let nParts = 0;
  const walk = (list: any, path: string, depth: number) => {
    if (!Array.isArray(list)) { s.E(path, '배열이어야 합니다.'); return; }
    if (depth > 8) { s.E(path, '묶음은 8단계까지만 겹칠 수 있습니다.'); return; }
    list.forEach((q, i) => {
      const p = `${path}[${i}].`; nParts++;
      if (!q || typeof q !== 'object') { s.E(`${path}[${i}]`, '객체여야 합니다.'); return; }
      s.one(q, 'type', PART_TYPES, p);
      if (q.pos !== undefined) s.vec(q, 'pos', 3, p);
      if (q.rot !== undefined) s.vec(q, 'rot', 3, p);
      if (q.material !== undefined) s.one(q, 'material', MATERIALS, p);
      if (q.color !== undefined && !/^#[0-9a-f]{6}$/i.test(q.color)) s.E(`${p}color`, '#rrggbb 형식이어야 합니다.');
      if (q.type === 'box') s.vec(q, 'size', 3, p);
      if (q.type === 'display') { s.vec(q, 'size', 2, p); s.str(q, 'source', p); }
      if (q.type === 'text') s.str(q, 'text', p);
      if (['cylinder', 'knob', 'pipe', 'coil'].includes(q.type)) { s.num(q, 'radius', p); s.num(q, 'height', p); }
      if (['sphere', 'torus', 'tube'].includes(q.type)) s.num(q, 'radius', p);
      if (['torus', 'coil'].includes(q.type)) s.num(q, 'tube', p);
      if (q.type === 'pipe' && s.num(q, 'inner', p) && !(q.inner < q.radius)) s.E(`${p}inner`, 'radius보다 작아야 합니다.');
      if (q.type === 'coil' && s.num(q, 'turns', p) && !(q.turns > 0 && q.turns <= 120)) s.E(`${p}turns`, '그림에 그릴 감은 수로 1~120이어야 합니다.');
      if (q.type === 'tube' && (!Array.isArray(q.path) || q.path.length < 2 || q.path.some((v: any) => !Array.isArray(v) || v.length !== 3 || v.some((n: any) => typeof n !== 'number')))) s.E(`${p}path`, '[x,y,z]가 2개 이상 필요합니다.');
      if (['knob', 'button', 'toggle', 'terminal', 'slot'].includes(q.type)) s.str(q, 'id', p);
      if (q.type === 'model') { if (s.str(q, 'file', p) && (!/^assets\/.+\.(glb|gltf)$/i.test(q.file) || !files[q.file])) s.E(`${p}file`, `ZIP 안의 assets/ 아래 GLB·glTF 파일이어야 합니다: ${q.file}`); }
      if (q.id !== undefined) { if (typeof q.id !== 'string') s.E(`${p}id`, '문자열이어야 합니다.'); else if (parts.has(q.id)) s.E(`${p}id`, `이름이 겹칩니다: ${q.id}`); else parts.set(q.id, q); }
      if (q.motion !== undefined) s.arr(q, 'motion', 1, p).forEach((o, k) => { s.one(o, 'target', MOTIONS, `${p}motion[${k}].`); s.str(o, 'value', `${p}motion[${k}].`); });
      if (q.parts !== undefined) walk(q.parts, `${p}parts`, depth + 1);
    });
  };
  walk(S.parts, 'parts', 0);
  const comps = S.components === undefined ? [] : s.arr(S, 'components'), compIds = s.uniq(comps, 'components');
  comps.forEach((c, i) => { s.str(c, 'label', `components[${i}].`); s.vec(c, 'home', 3, `components[${i}].`); walk(c.parts, `components[${i}].parts`, 1); });
  if (nParts > 1500) s.E('parts', '부품이 1500개를 넘습니다.');
  const slots = new Set([...parts].filter(([, q]) => q.type === 'slot').map(([k]) => k));
  slots.forEach(id => (parts.get(id)!.accepts ?? []).forEach(a => { if (!compIds.has(a)) s.E(`slot ${id}.accepts`, `모르는 부품입니다: ${a}`); }));

  const n = at('interaction.json'), I = J.interaction;
  n.arr(I, 'controls', 1).forEach((c, i) => {
    const p = `controls[${i}].`; n.one(c, 'gesture', ['knob', 'press', 'set', 'slide', 'launch'], p);
    const q = parts.get(c.part), v = vars.find(w => w.id === c.variable);
    if (!q) n.E(`${p}part`, `scene.json에 없는 부품입니다: ${c.part}`);
    else if (c.gesture !== 'slide' && c.gesture !== 'launch' && !['knob', 'button', 'toggle'].includes(q.type)) n.E(`${p}part`, `조작부는 knob, button, toggle이어야 합니다: ${c.part}`);
    if (!v) n.E(`${p}variable`, `experiment.json에 없는 변수입니다: ${c.variable}`);
    if (c.gesture === 'slide' && v?.type !== 'number') n.E(`${p}variable`, 'slide는 number 변수에만 쓸 수 있습니다.');
    if (c.gesture === 'launch') {
      const a = X.variables?.find?.((q: any) => q.id === c.angle), st = X.variables?.find?.((q: any) => q.id === c.start);
      if (v?.type !== 'number' || a?.type !== 'number') n.E(`${p}angle`, 'launch의 variable(속력)과 angle(방향)은 number 변수여야 합니다.');
      if (st?.type !== 'toggle') n.E(`${p}start`, 'launch의 start는 toggle 변수여야 합니다.');
      if (!(c.perCm > 0)) n.E(`${p}perCm`, '1 cm 당길 때 늘어나는 속력을 0보다 크게 적어야 합니다.');
      if (c.when !== undefined) n.expr(c.when, `${p}when`, new Set([...varIds, ...outIds]));
    }
    if (c.gesture === 'set' && c.value === undefined) n.E(`${p}value`, 'set에는 value가 필요합니다.');
  });
  parts.forEach((q, id) => { if (['knob', 'button', 'toggle'].includes(q.type) && !(I.controls ?? []).some?.((c: any) => c?.part === id)) n.W('controls', `작동하지 않는 조작부입니다: ${id}`); });
  const terms = I.terminals === undefined ? [] : n.arr(I, 'terminals'), termIds = new Set(terms.map(t => t.id));
  terms.forEach((t, i) => { n.str(t, 'label', `terminals[${i}].`); if (parts.get(t.id)?.type !== 'terminal') n.E(`terminals[${i}].id`, `scene.json에 같은 이름의 terminal이 없습니다: ${t.id}`); });
  parts.forEach((q, id) => { if (q.type === 'terminal' && !termIds.has(id)) n.E('terminals', `scene.json의 단자가 등록되지 않았습니다: ${id}`); });
  const presets = n.arr(I, 'presets', 1), presetIds = n.uniq(presets, 'presets');
  (Array.isArray(X.runs) ? X.runs : []).forEach((q: any, i: number) => { if (q?.preset !== undefined && !presetIds.has(q.preset)) x.E(`runs[${i}].preset`, `interaction.json에 없는 preset입니다: ${q.preset}`); });
  presets.forEach((r, i) => {
    const p = `presets[${i}].`; n.str(r, 'label', p);
    Object.keys(r.state ?? {}).forEach(k => { if (!varIds.has(k)) n.E(`${p}state`, `모르는 변수입니다: ${k}`); });
    (Array.isArray(r.wires) ? r.wires : []).forEach((w: any) => { if (!Array.isArray(w) || w.length !== 2 || w.some(t => !termIds.has(t))) n.E(`${p}wires`, `단자 이름 2개가 필요합니다: ${JSON.stringify(w)}`); });
    Object.entries(r.placements ?? {}).forEach(([a, b]) => { if (!slots.has(a) || !compIds.has(b as string)) n.E(`${p}placements`, `없는 자리나 부품입니다: ${a} → ${b}`); });
  });
  if (I.start !== undefined && !presetIds.has(I.start)) n.E('start', 'presets의 id여야 합니다.');
  const live = new Set([...varIds, ...outIds]), fns = ['wired', 'placed', 'recorded'];
  n.arr(I, 'guide', 1).forEach((g, i) => { n.str(g, 'text', `guide[${i}].`); if (g.done !== undefined) n.expr(g.done, `guide[${i}].done`, live, fns); if (g.view !== undefined && !viewIds.has(g.view)) n.E(`guide[${i}].view`, `모르는 시점입니다: ${g.view}`); });
  (I.feedback === undefined ? [] : n.arr(I, 'feedback')).forEach((f, i) => { n.str(f, 'text', `feedback[${i}].`); n.one(f, 'level', ['info', 'warn', 'error'], `feedback[${i}].`); n.expr(f.when, `feedback[${i}].when`, live, fns); });

  const r = at('validation.json'), rules = r.arr(J.validation, 'rules', 1); r.uniq(rules, 'rules');
  const known = new Set([...paramIds, ...targetIds]);
  rules.forEach((q, i) => {
    const p = `rules[${i}].`; r.str(q, 'label', p); r.str(q, 'source', p);
    r.one(q, 'type', RULE_TYPES, p); r.one(q, 'severity', ['missing', 'error', 'check'], p);
    if (!goals.has(q.goal)) r.E(`${p}goal`, `objectives에 없는 목표입니다: ${q.goal}`);
    const col = (k: string) => { if (!derivedIds.has(q[k])) r.E(`${p}${k}`, 'columns 또는 derived의 이름이어야 합니다.'); };
    if (q.type === 'required') { if (!Array.isArray(q.columns) || q.columns.some((c: any) => !colIds.has(c))) r.E(`${p}columns`, 'columns의 이름 배열이어야 합니다.'); }
    else if (q.type !== 'estimable' && q.type !== 'repeats') col('column');
    if (['repeats', 'outlier'].includes(q.type) && (!Array.isArray(q.by) || !q.by.length || q.by.some((c: any) => !colIds.has(c)))) r.E(`${p}by`, 'columns의 이름 배열이어야 합니다.');
    if (['repeats', 'coverage'].includes(q.type)) r.num(q, 'count', p);
    if (q.type === 'range') { r.num(q, 'min', p); r.num(q, 'max', p); }
    if (q.type === 'outlier') r.num(q, 'threshold', p);
    if (q.type === 'saturation') r.num(q, 'limit', p);
    if (q.type === 'spacing') { if (!(q.maxRatio > 1) && !(q.maxGap > 0)) r.E(`${p}maxGap`, 'maxGap(등간격)이나 maxRatio(비율, 1보다 큼) 중 하나가 필요합니다.'); if (q.maxGap > 0 && Number(q.max) - Number(q.min) > q.maxGap * 1000) r.E(`${p}maxGap`, '계획한 점이 1000개를 넘습니다.'); }
    if (['coverage', 'spacing'].includes(q.type)) { r.expr(q.min, `${p}min`, known); r.expr(q.max, `${p}max`, known); }
    if (q.type === 'both_sides') { r.expr(q.center, `${p}center`, known); r.num(q, 'minEach', p); }
    (q.runs ?? []).forEach?.((k: string) => { if (!runIds.has(k)) r.E(`${p}runs`, `experiment.json의 runs에 없는 이름입니다: ${k}`); });
    for (const k of Array.isArray(q.runs) && q.runs.length ? q.runs : [...runIds]) for (const c of [q.column, ...(Array.isArray(q.columns) ? q.columns : []), ...(Array.isArray(q.by) ? q.by : [])]) if (c && !inRun(c, k)) r.E(`${p}runs`, `${c}는 세부 실험 ${k}의 열이 아닙니다.`);
    if (q.optional !== undefined && (typeof q.optional !== 'boolean' || (q.optional && (!['coverage', 'both_sides', 'spacing', 'repeats'].includes(q.type) || q.severity === 'missing')))) r.E(`${p}optional`, 'coverage, both_sides, spacing, repeats 규칙에 true로 적고, severity는 "check"로 둡니다.');
    if (q.affects !== undefined && (!Array.isArray(q.affects) || q.affects.some((k: any) => !anaIds.has(k)))) r.E(`${p}affects`, 'analyses의 이름 배열이어야 합니다. 매개변수 추정은 "estimate"입니다.');
    if (q.type === 'estimable' && !X.analysis && !X.runs?.some((k: any) => k.analysis)) r.E(`${p}type`, 'experiment.json에 analysis가 있어야 합니다.');
  });
  const t = at('test_cases.json');
  t.arr(J.test_cases, 'cases', 1).forEach((c, i) => {
    const p = `cases[${i}].`; t.str(c, 'name', p); t.num(c, 'tol', p); t.str(c, 'source', p);
    if (c.wires !== undefined && !presetIds.has(c.wires)) t.E(`${p}wires`, 'interaction.json의 preset id여야 합니다.');
    Object.keys(c.state ?? {}).forEach(k => { if (!varIds.has(k)) t.E(`${p}state`, `모르는 변수입니다: ${k}`); });
    const lab = c.explore && labs.find(w => w.id === c.explore.id);
    if (c.explore !== undefined) { if (!labIds.has(c.explore?.id)) t.E(`${p}explore.id`, 'whatIf에 있는 이름이어야 합니다.'); else Object.keys(c.explore.values ?? {}).forEach(k => { if (!lab.inputs.some((q: any) => q.id === k)) t.E(`${p}explore.values`, `모르는 조건입니다: ${k}`); }); }
    if (!c.expect || !Object.keys(c.expect).length) t.E(`${p}expect`, '기대값이 필요합니다.');
    else if (lab) Object.entries(c.expect).forEach(([k, v]) => { if (!lab.results.some((q: any) => q.id === k) || (v !== null && typeof v !== 'number')) t.E(`${p}expect`, `탐구 결과의 이름과 숫자여야 합니다: ${k}`); });
    else Object.entries(c.expect).forEach(([k, v]) => { if (!outIds.has(k) || (v !== null && typeof v !== 'number')) t.E(`${p}expect`, `출력 이름과 숫자(값이 없어야 하면 null)여야 합니다: ${k}`); });
  });
  const o = at('sources.json');
  o.arr(J.sources, 'items', 1).forEach((q, i) => { o.str(q, 'title', `items[${i}].`); o.str(q, 'usedFor', `items[${i}].`); if (q.url !== undefined && !/^https?:\/\//.test(q.url)) o.E(`items[${i}].url`, 'http(s) 주소여야 합니다.'); });

  let manual: Pkg['manual'];
  if (files['manual_check.json']) {
    const q = at('manual_check.json');
    try {
      const d = JSON.parse(strFromU8(files['manual_check.json']).replace(/^\uFEFF/, ''));
      if (!Array.isArray(d.checked) || d.checked.some((s: any) => typeof s !== 'string')) q.E('checked', '무엇을 확인했는지 적은 문자열 배열이어야 합니다.');
      q.arr(d, 'items').forEach((k, i) => { const p = `items[${i}].`; ['where', 'problem', 'grounds', 'suggest'].forEach(n => q.str(k, n, p)); q.one(k, 'level', ['error', 'candidate'], p); });
      manual = { checked: d.checked, items: d.items };
    } catch (e) { q.E('', `JSON 문법 오류: ${(e as Error).message}`); }
  }
  if (!files['README.md']) add('warn', 'README.md', '', '설명 파일이 없습니다.');
  if (issues.some(i => i.level === 'error')) return { issues };
  return {
    issues,
    pkg: {
      manifest: M, experiment: X, scene: S, interaction: I, validation: J.validation, tests: J.test_cases, sources: J.sources, manual,
      simulation: strFromU8(files['simulation.js']), recommendation: files['recommendation.js'] && strFromU8(files['recommendation.js']),
      files, origin,
    },
  };
}
export const textFiles = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, strToU8(v)]));
export const issuesText = (l: Issue[]) => l.map(i => `[${i.level === 'error' ? '오류' : '주의'}] ${i.file}${i.path ? ` › ${i.path}` : ''}: ${i.message}`).join('\n');
