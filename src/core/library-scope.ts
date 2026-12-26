import type { Experiment, Pkg, Rule } from './types';
/** 세부 실험을 고르면 그 실험의 분석 설정과 규칙만 남긴다. */
export function scoped(p: Pkg, run: string): { x: Experiment; rules: Rule[] } {
  const r = p.experiment.runs?.find(q => q.id === run);
  const here = <T extends { runs?: string[] }>(l: T[]) => l.filter(q => !q.runs?.length || q.runs.includes(run)), X = p.experiment;
  return { x: { ...X, analysis: r?.analysis ?? X.analysis, plot: r?.plot ?? X.plot, columns: here(X.columns), derived: X.derived && here(X.derived), analyses: X.analyses && here(X.analyses) }, rules: p.validation.rules.filter(q => !q.runs?.length || q.runs.includes(run)) };
}
