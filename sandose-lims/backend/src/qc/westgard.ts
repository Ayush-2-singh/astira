/**
 * Westgard multi-rule QC evaluation (the standard for NABL / ISO 15189 internal QC).
 *
 * Rules implemented:
 *   1-2s  warning  — one control point beyond ±2SD (warning only, not rejection)
 *   1-3s  reject   — one control point beyond ±3SD
 *   2-2s  reject   — two consecutive points beyond the same ±2SD limit
 *   R-4s  reject   — one point > +2SD and another > -2SD in the same run (range > 4SD)
 *   4-1s  reject   — four consecutive points beyond the same ±1SD limit
 *   10x   reject   — ten consecutive points on the same side of the mean
 *
 * Pure function: takes a series of (value, mean, sd) and returns violations.
 * Keeping it side-effect free makes it unit-testable without a DB.
 */

export type QcPoint = { value: number; measuredAt?: string | Date };

export type QcViolation = {
  rule: '' | '1-2s' | '1-3s' | '2-2s' | 'R-4s' | '4-1s' | '10x';
  severity: 'none' | 'warning' | 'reject';
  message: string;
  index: number;
};

export type QcEvaluation = {
  points: Array<{ value: number; z: number; side: -1 | 0 | 1 }>;
  /** Every violation in the window — for the chart and the audit view. */
  violations: QcViolation[];
  /** Violations attributable to the CURRENT (latest) run only. */
  currentRunViolations: QcViolation[];
  /**
   * Verdict for the run being released. Only rules that fire on the latest point
   * can reject it — a violation from three runs ago that has already been
   * corrected must not block today's results.
   */
  verdict: 'accept' | 'warning' | 'reject';
  mean: number;
  sd: number;
  cv: number;
};

const sgn = (n: number): -1 | 0 | 1 => (n > 0 ? 1 : n < 0 ? -1 : 0);

export function evaluateSeries(series: QcPoint[], mean: number, sd: number): QcEvaluation {
  if (!(sd > 0)) throw new Error('Standard deviation must be > 0');

  const points = series.map((p) => {
    const z = (p.value - mean) / sd;
    return { value: p.value, z, side: sgn(z) };
  });

  const violations: QcViolation[] = [];

  points.forEach((p, i) => {
    const abs = Math.abs(p.z);
    if (abs > 3) {
      violations.push({ rule: '1-3s', severity: 'reject', index: i, message: `1-3s: point ${i + 1} is ${abs.toFixed(2)}SD from mean (limit 3SD)` });
    } else if (abs > 2) {
      violations.push({ rule: '1-2s', severity: 'warning', index: i, message: `1-2s: point ${i + 1} is ${abs.toFixed(2)}SD from mean (warning)` });
    }

    // 2-2s — two consecutive beyond same 2SD side
    if (i >= 1) {
      const prev = points[i - 1];
      if (Math.abs(prev.z) > 2 && Math.abs(p.z) > 2 && prev.side === p.side) {
        violations.push({ rule: '2-2s', severity: 'reject', index: i, message: `2-2s: two consecutive points beyond ${p.side > 0 ? '+' : '-'}2SD` });
      }
      // R-4s — opposite sides, combined range > 4SD
      if (Math.abs(prev.z) > 2 && Math.abs(p.z) > 2 && prev.side !== p.side) {
        violations.push({ rule: 'R-4s', severity: 'reject', index: i, message: 'R-4s: range between consecutive points exceeds 4SD' });
      }
    }

    // 4-1s — four consecutive beyond same 1SD side
    if (i >= 3) {
      const window = points.slice(i - 3, i + 1);
      if (window.every((w) => Math.abs(w.z) > 1 && w.side === p.side)) {
        violations.push({ rule: '4-1s', severity: 'reject', index: i, message: `4-1s: four consecutive points beyond ${p.side > 0 ? '+' : '-'}1SD` });
      }
    }

    // 10x — ten consecutive on same side of mean
    if (i >= 9) {
      const window = points.slice(i - 9, i + 1);
      if (window.every((w) => w.side === p.side && w.side !== 0)) {
        violations.push({ rule: '10x', severity: 'reject', index: i, message: `10x: ten consecutive points on the ${p.side > 0 ? 'positive' : 'negative'} side of the mean` });
      }
    }
  });

  const lastIndex = points.length - 1;
  const currentRunViolations = violations.filter((v) => v.index === lastIndex);

  const verdict: QcEvaluation['verdict'] = currentRunViolations.some((v) => v.severity === 'reject')
    ? 'reject'
    : currentRunViolations.some((v) => v.severity === 'warning')
      ? 'warning'
      : 'accept';

  const cv = (sd / mean) * 100;

  return {
    points,
    violations,
    currentRunViolations,
    verdict,
    mean,
    sd,
    cv: Math.round(cv * 100) / 100,
  };
}
