/**
 * Westgard QC rule tests. A false "accept" here would release bad patient results,
 * so every rule is exercised on both sides (triggers where it should, stays quiet where it shouldn't).
 */

const BACKEND_ROOT = require('node:path').resolve(__dirname, '..');
const { evaluateSeries } = require(BACKEND_ROOT + '/dist/qc/westgard.js');

let fail = 0;
const check = (name, cond, extra) => {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) fail++;
};
const vals = (arr) => arr.map((value) => ({ value }));
const rules = (r) => r.violations.map((v) => v.rule);
const MEAN = 100;
const SD = 5;

// ── Baseline: everything inside ±1SD → accept ──
{
  const r = evaluateSeries(vals([100, 101, 99, 102, 98]), MEAN, SD);
  check('all in-range series → accept', r.verdict === 'accept', r.verdict);
  check('no violations on clean run', r.violations.length === 0, `${r.violations.length}`);
  check('z-scores computed', Math.abs(r.points[1].z - 0.2) < 1e-9, String(r.points[1].z));
  check('CV = sd/mean %', r.cv === 5, String(r.cv));
}

// ── 1-3s ──
{
  const r = evaluateSeries(vals([100, 100, 116]), MEAN, SD); // +3.2SD
  check('1-3s triggers reject', r.verdict === 'reject' && rules(r).includes('1-3s'), rules(r).join(','));
}
{
  const r = evaluateSeries(vals([100, 84]), MEAN, SD); // -3.2SD
  check('1-3s triggers on the low side too', rules(r).includes('1-3s'), rules(r).join(','));
}

// ── 1-2s (warning only) ──
{
  const r = evaluateSeries(vals([100, 100, 111.5]), MEAN, SD); // +2.3SD
  check('1-2s is a warning, not a reject', r.verdict === 'warning' && rules(r).includes('1-2s'), `${r.verdict} / ${rules(r).join(',')}`);
}

// ── 2-2s ── classified as 2-2s on the second point
{
  const r = evaluateSeries(vals([111, 112]), MEAN, SD); // +2.2SD, +2.4SD
  check('2-2s triggers (two points > +2SD)', rules(r).includes('2-2s'), rules(r).join(','));
  check('2-2s rejects', r.verdict === 'reject', r.verdict);
}
{
  const r = evaluateSeries(vals([111, 89]), MEAN, SD); // +2.2 then -2.2
  check('2-2s does NOT fire on opposite sides', !rules(r).includes('2-2s'), rules(r).join(','));
}

// ── R-4s ──
{
  const r = evaluateSeries(vals([111, 89]), MEAN, SD); // +2.2 → -2.2 = 4.4SD range
  check('R-4s triggers across the mean', rules(r).includes('R-4s'), rules(r).join(','));
  check('R-4s rejects', r.verdict === 'reject', r.verdict);
}
{
  const r = evaluateSeries(vals([106, 94]), MEAN, SD); // +1.2 → -1.2 = 2.4SD, not enough
  check('R-4s does not fire under 4SD range', !rules(r).includes('R-4s'), rules(r).join(','));
}

// ── 4-1s ──
{
  const r = evaluateSeries(vals([106, 107, 106, 108]), MEAN, SD); // all > +1SD, same side
  check('4-1s triggers (four > +1SD)', rules(r).includes('4-1s'), rules(r).join(','));
  check('4-1s rejects', r.verdict === 'reject', r.verdict);
}
{
  const r = evaluateSeries(vals([106, 107, 104, 108]), MEAN, SD); // 104 is inside 1SD → breaks the run
  check('4-1s does not fire when a point is inside 1SD', !rules(r).includes('4-1s'), rules(r).join(','));
}

// ── 10x ──
{
  const r = evaluateSeries(vals([101, 102, 103, 104, 101, 102, 103, 104, 101, 102]), MEAN, SD);
  check('10x triggers (ten points above the mean)', rules(r).includes('10x'), rules(r).join(','));
  check('10x rejects', r.verdict === 'reject', r.verdict);
}
{
  const r = evaluateSeries(vals([101, 102, 103, 104, 101, 102, 103, 104, 101, 99]), MEAN, SD);
  check('10x does not fire when the run crosses the mean', !rules(r).includes('10x'), rules(r).join(','));
}

// ── Current-run semantics ──
// A violation that has already been corrected must not block today's run.
{
  const r = evaluateSeries(vals([100, 100, 116, 100, 95]), MEAN, SD);
  check('a past 1-3s does not reject a clean current run', r.verdict === 'accept', `${r.verdict}`);
  check('but the historical violation is still reported', r.violations.length > 0, `${r.violations.length}`);
  check('currentRunViolations is empty for the clean run', r.currentRunViolations.length === 0);
}
{
  const r = evaluateSeries(vals([100, 100, 116]), MEAN, SD);
  check('the rejecting run itself still rejects', r.verdict === 'reject' && r.currentRunViolations.length > 0, r.verdict);
}

// ── Guard rails ──
{
  let threw = false;
  try { evaluateSeries(vals([100]), MEAN, 0); } catch { threw = true; }
  check('rejects sd = 0 instead of dividing by zero', threw);
}
{
  const r = evaluateSeries([], MEAN, SD);
  check('empty series → accept, no crash', r.verdict === 'accept' && r.violations.length === 0);
}

console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
process.exit(fail === 0 ? 0 : 1);
