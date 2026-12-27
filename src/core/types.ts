export type Scalar = number | string | boolean;
export type State = Record<string, Scalar>;
export type Wire = [string, string];

export interface Manifest {
  spec: string; id: string; version: string; title: string; field: string;
  modelType: 'formula' | 'data' | 'approx' | 'procedure';
  summary: string; generator: string; notice?: string; devSample?: boolean;
}
export interface Variable {
  id: string; label: string; unit?: string; type: 'number' | 'choice' | 'toggle';
  min?: number; max?: number; step?: number; scale?: 'linear' | 'log';
  values?: { value: Scalar; label: string }[];
  default: Scalar; group?: string; validRange?: [number, number];
}
export interface Output { id: string; label: string; unit?: string; digits?: number }
export interface Column {
  id: string; label: string; unit?: string; role: 'condition' | 'trial' | 'measured';
  altUnits?: Record<string, number>; range?: [number, number]; required?: boolean; record?: string;
  runs?: string[];
  /** 어떤 조건에서도 벗어날 수 없는 범위. 질량이 음수일 수 없는 것처럼 물리로 정해지는 값만 적는다. */
  physical?: [number | null, number | null];
  /** 이 칸이 비었을 때 다시 재지 않고 되살리는 방법. expr이 있으면 같은 줄의 다른 값으로 계산해 보여 준다. */
  /** 실험실에서 재지 않고 다른 회차를 분석해 나중에 넣는 값. 어떻게 구하는지 적는다. */
  computed?: string;
  recover?: { from: 'video' | 'record' | 'data'; text: string; expr?: string };
}
/** 데이터로 하려는 분석과 거기에 꼭 필요한 값. 없으면 derived와 analysis에서 사이트가 만든다. */
export interface Need { id: string; label: string; goal?: string; needs: string[]; rows?: number; conditions?: { column: string; count: number }; runs?: string[] }
/** What-if Lab의 한 가지 탐구. 계산은 simulation.js의 explore가 한다. */
export interface WhatIfInput { id: string; label: string; unit?: string; min: number; max: number; step: number; manual: number; valid?: [number, number]; scale?: 'linear' | 'log'; note?: string }
export interface WhatIf {
  id: string; label: string; question: string; runs?: string[]; inputs: WhatIfInput[]; results: Output[];
  curve?: { x: string; y: string; xUnit?: string; yUnit?: string };
  assumptions: string[]; limits: string[];
  match?: { inputs: Record<string, string>; results: Record<string, string>; tol?: number };
}
/** 매뉴얼을 바꾸기 전에 따져 본 결과. 원문은 고치지 않는다. */
export interface ManualItem { where: string; problem: string; level: 'error' | 'candidate'; grounds: string; suggest: string; used?: string }
export interface Param { id: string; label: string; unit?: string; init: number; min: number; max: number; priorRel?: number }
export interface Target { id: string; label: string; unit?: string; relSE: number; goal?: string }
export interface Analysis {
  x: string; y: string; parameters: Param[]; targets: Target[];
  relNoise?: number; absNoise?: number;
  candidates: { min: number; max: number; count: number; scale?: 'linear' | 'log'; round?: number };
}
/** 한 매뉴얼 안의 세부 실험. 데이터와 점검을 따로 관리한다. */
export interface Run { id: string; label: string; state?: State; preset?: string; analysis?: Analysis; plot?: Experiment['plot']; note?: string }
export interface Experiment {
  objectives: { id: string; text: string; source: string }[];
  background?: string;
  variables: Variable[]; outputs: Output[];
  clock?: { runWhen: string; resetOn?: string[] };
  procedure: { id: string; text: string; source: string }[];
  columns: Column[];
  derived?: { id: string; label: string; unit?: string; expr: string; runs?: string[] }[];
  plot: { x: string; y: string; xScale?: 'linear' | 'log' };
  analysis?: Analysis;
  analyses?: Need[];
  whatIf?: WhatIf[];
  runs?: Run[];
  model: { formulas: { text: string; note?: string }[]; assumptions: string[]; limits: string[]; unverified: string[] };
}
export type Vec3 = [number, number, number];
export interface Part {
  id?: string; type: string; pos?: Vec3; rot?: Vec3; label?: string;
  size?: number[]; radius?: number; radiusTop?: number; height?: number; tube?: number; inner?: number; turns?: number; path?: Vec3[];
  color?: string; material?: string; text?: string; textSize?: number; source?: string; kind?: string;
  accepts?: string[]; file?: string; scale?: number; pointer?: string; shape?: string;
  parts?: Part[]; motion?: { target: string; value: string }[];
}
export interface Scene {
  background?: string;
  bench?: { size: [number, number]; color?: string };
  views: { id: string; label: string; position: Vec3; target: Vec3 }[];
  parts: Part[];
  components?: { id: string; label: string; home: Vec3; parts: Part[] }[];
}
export interface Control { part: string; variable: string; gesture: 'knob' | 'press' | 'set' | 'slide' | 'launch'; value?: Scalar; step?: number; axis?: 'x' | 'y' | 'z'; perCm?: number; angle?: string; start?: string; arm?: boolean; when?: string }
export interface Preset { id: string; label: string; state?: State; wires?: Wire[]; placements?: Record<string, string> }
export interface Interaction {
  controls: Control[];
  terminals?: { id: string; label: string }[];
  presets: Preset[];
  start?: string;
  guide: { id: string; text: string; hint?: string; /** 없으면 학생이 직접 마쳤다고 누른다 */ done?: string; view?: string }[];
  feedback?: { when: string; level: 'info' | 'warn' | 'error'; text: string }[];
}
export type Severity = 'missing' | 'error' | 'check';
export interface Rule {
  id: string; type: string; label: string; goal: string; severity: Severity; source: string;
  column?: string; columns?: string[]; by?: string[]; min?: number | string; max?: number | string;
  count?: number; threshold?: number; limit?: number; center?: string; minEach?: number; maxRatio?: number; maxGap?: number;
  why?: string; runs?: string[]; affects?: string[];
  /** 매뉴얼에 없지만 해 보면 좋은 측정. 하지 않아도 문제로 세지 않는다. */
  optional?: boolean;
}
export interface TestCase { name: string; state: State; explore?: { id: string; values: Record<string, number> }; wires?: string; t?: number; expect: Record<string, number | null>; tol: number; source: string }
export interface SourceItem { id: string; title: string; kind: string; locator?: string; url?: string; usedFor: string }
export interface Pkg {
  manifest: Manifest; experiment: Experiment; scene: Scene; interaction: Interaction;
  validation: { rules: Rule[] }; tests: { cases: TestCase[] }; sources: { items: SourceItem[] };
  manual?: { checked: string[]; items: ManualItem[] };
  simulation: string; recommendation?: string;
  files: Record<string, Uint8Array>;
  origin: 'builtin' | 'imported';
}
export interface Display {
  kind: 'wave' | 'text' | 'digits' | 'plot'; on?: boolean;
  divX?: number; divY?: number;
  traces?: { color: string; y: (number | null)[]; label?: string }[];
  lines?: string[]; value?: string; unit?: string; footer?: string[]; badge?: string;
}
export interface SimResult {
  outputs: Record<string, number | string | boolean | null>;
  displays?: Record<string, Display>; motion?: Record<string, number>;
  messages?: { level: 'info' | 'warn' | 'error'; text: string }[];
}
export interface Row { id: string; values: Record<string, number | null>; raw: string; edited?: boolean; /** 숫자로 읽지 못한 칸의 원래 글자 */ bad?: Record<string, string> }
export interface Dataset { kind: 'measured' | 'virtual' | 'test'; name: string; rows: Row[]; original?: string; log: string[] }
export interface FitResult {
  ok: boolean; reason?: string; params: Record<string, number>; se: Record<string, number>;
  targets: Record<string, { value: number; se: number }>; rmse: number; n: number;
  curve: { x: number; y: number }[]; atBound?: string[];
  /** 크게 벗어난 점의 무게를 줄여 맞춘 값. 벗어난 점을 찾을 때만 쓴다. */ trend?: { x: number; y: number }[];
}
export interface Suggestion { x: number; repeats: number; reason: string; must?: boolean; target?: string; gain?: number }
export interface DesignResult {
  suggestions: Suggestion[]; before: Record<string, number>; after: Record<string, number>; basis: 'fit' | 'nominal'; note?: string;
  /** 같은 횟수를 고른 간격으로 쟀을 때의 예상 불확도 */ even?: Record<string, number>;
  /** 모든 목표에 닿는 데 필요한 추가 횟수. 60회 안에 못 닿으면 null */ needed?: number | null; own?: boolean;
}
