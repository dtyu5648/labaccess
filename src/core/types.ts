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
  runs?: string[]; }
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
  guide: { id: string; text: string; hint?: string; done: string; view?: string }[];
  feedback?: { when: string; level: 'info' | 'warn' | 'error'; text: string }[];
}
export type Severity = 'missing' | 'error' | 'check';
export interface Rule {
  id: string; type: string; label: string; goal: string; severity: Severity; source: string;
  column?: string; columns?: string[]; by?: string[]; min?: number | string; max?: number | string;
  count?: number; threshold?: number; limit?: number; center?: string; minEach?: number; maxRatio?: number; maxGap?: number;
  why?: string; runs?: string[];
}
export interface TestCase { name: string; state: State; wires?: string; t?: number; expect: Record<string, number | null>; tol: number; source: string }
export interface SourceItem { id: string; title: string; kind: string; locator?: string; url?: string; usedFor: string }
export interface Pkg {
  manifest: Manifest; experiment: Experiment; scene: Scene; interaction: Interaction;
  validation: { rules: Rule[] }; tests: { cases: TestCase[] }; sources: { items: SourceItem[] };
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
export interface Row { id: string; values: Record<string, number | null>; raw: string; edited?: boolean }
export interface Dataset { kind: 'measured' | 'virtual' | 'test'; name: string; rows: Row[]; original?: string; log: string[] }
export interface FitResult {
  ok: boolean; reason?: string; params: Record<string, number>; se: Record<string, number>;
  targets: Record<string, { value: number; se: number }>; rmse: number; n: number;
  curve: { x: number; y: number }[]; atBound?: string[];
}
export interface Suggestion { x: number; repeats: number; reason: string }
export interface DesignResult {
  suggestions: Suggestion[]; before: Record<string, number>; after: Record<string, number>; basis: 'fit' | 'nominal'; note?: string;
}
