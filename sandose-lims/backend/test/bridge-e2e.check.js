/**
 * End-to-end check: real Postgres + running API + a bridge-shaped Result file.
 *
 * Needs:
 *   - a migrated + seeded database (`npm run prisma:migrate`, `npm run prisma:seed`)
 *   - the API running with BRIDGE_ENABLED=true pointed at BRIDGE_RESULT_DIR
 *
 * Run:
 *   API_URL=http://127.0.0.1:3001 \
 *   BRIDGE_RESULT_DIR=/path/to/lis-bridge/Result \
 *   node test/bridge-e2e.check.js
 */
const fs = require('node:fs');
const path = require('node:path');

const API = (process.env.API_URL ?? 'http://127.0.0.1:3001').replace(/\/$/, '');
const RESULT_DIR = process.env.BRIDGE_RESULT_DIR;
const EMAIL = process.env.ADMIN_EMAIL ?? 'admin@lapetos.in';
const PASSWORD = process.env.ADMIN_PASSWORD ?? 'Admin@123';
const MACHINE = 'ASTIRA_CMS-467';

let fail = 0;
const ok = (name, cond, extra) => {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra !== undefined ? ' — ' + extra : ''}`);
  if (!cond) fail++;
};

async function call(method, route, body, token) {
  const res = await fetch(`${API}/api/v1${route}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${route} → ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

async function raw(route, token) {
  return fetch(`${API}/api/v1${route}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

async function main() {
  if (!RESULT_DIR) {
    console.error('Set BRIDGE_RESULT_DIR to the folder the API watches.');
    process.exit(2);
  }
  if (!fs.existsSync(RESULT_DIR)) throw new Error(`BRIDGE_RESULT_DIR does not exist: ${RESULT_DIR}`);

  // ── login ──
  const login = await call('POST', '/auth/login', { email: EMAIL, password: PASSWORD });
  const token = login.accessToken;
  const centreId = login.user.centreId;
  ok('login', Boolean(token), `${login.user.email} / ${login.user.role}`);

  // ── seeded CX400 panel ──
  const wanted = ['CREAT(ENZ)', 'UREA', 'GLU'];
  const tests = await call('GET', '/masters/tests', null, token);
  const picked = wanted.map((code) => tests.find((t) => t.code === code));
  ok('CX400 panel in the test master', picked.every(Boolean), wanted.join(', '));
  if (!picked.every(Boolean)) throw new Error('Run `npm run prisma:seed` first');

  // ── patient + order (one sample per test, like the UI does) ──
  const phone = '9' + String(Date.now()).slice(-9);
  const patient = await call(
    'POST',
    '/patients',
    { name: 'Bridge E2E Patient', age: 41, gender: 'Male', phone, centreId },
    token,
  );
  ok('patient registered', Boolean(patient.patientNo), patient.patientNo);

  const order = await call(
    'POST',
    '/workflow/orders',
    { patientNo: patient.patientNo, centreId, testIds: picked.map((t) => t.id), priority: 'Routine' },
    token,
  );
  ok('order created', order.samples?.length === 3, `${order.labNo} · ${order.samples?.length} sample(s)`);

  // ── bridge-shaped result file ──
  const values = {
    'CREAT(ENZ)': ['1.27', 'mg/dL', '0.7-1.1', 'H'],
    UREA: ['121.38', 'mg/dL', '15-40', 'H'],
    GLU: ['86', 'mg/dL', '70-100', 'N'],
  };
  const codeById = new Map(picked.map((t) => [t.id, t.code]));
  const line = (labNo, param, [value, unit, ref, flag]) =>
    `LabNo:${labNo},Machine_ID:${MACHINE},Machine_ParamID:${MACHINE}_${param},Suffix:,` +
    `Reading:${value},Result:,EntryDate:20261126113000,CompanyId:467,` +
    `Units:${unit},RefRange:${ref},Flag:${flag}`;

  const rows = order.samples.map((s) => line(s.barcode, codeById.get(s.testId), values[codeById.get(s.testId)]));
  // a parameter nobody has a test for — must be reported, not silently dropped
  rows.push(line(order.samples[0].barcode, 'ZZZ UNKNOWN', ['1', 'mg/dL', '0-1', 'N']));

  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const file = path.join(RESULT_DIR, `${stamp}_e2e_${Date.now()}.txt`);
  fs.writeFileSync(file, rows.join('\r\n') + '\r\n', 'utf8');
  ok('result file written', fs.existsSync(file), path.basename(file));

  // ── scan ──
  const scan = await call('POST', '/integrations/bridge/scan', {}, token);
  ok('scan imported every test', scan.imported === 3, JSON.stringify(scan));
  ok('unknown parameter reported', scan.unmapped.includes('ZZZ UNKNOWN'), JSON.stringify(scan.unmapped));
  ok('unknown parameter skipped', scan.skipped === 1, String(scan.skipped));

  const again = await call('POST', '/integrations/bridge/scan', {}, token);
  ok('second scan imports nothing', again.imported === 0 && again.lines === 0, JSON.stringify(again));

  // ── results landed in Postgres, attached to the order ──
  const results = await call('GET', '/workflow/results', null, token);
  const mine = results.filter((r) => order.samples.some((s) => s.barcode === r.labNo) && r.machine === MACHINE);
  ok('three results stored', mine.length === 3, `${mine.length} row(s)`);
  ok('every result attached to its sample', mine.every((r) => r.sampleId), mine.map((r) => r.sampleId).join(','));
  ok('unit kept', mine.every((r) => r.unit === 'mg/dL'));
  ok('reference range kept', mine.every((r) => r.refLow && r.refHigh), mine.map((r) => `${r.refLow}-${r.refHigh}`).join(' '));
  ok('status Entered', mine.every((r) => r.status === 'Entered'), [...new Set(mine.map((r) => r.status))].join(','));

  const byCode = Object.fromEntries(mine.map((r) => [r.test.code, r]));
  ok('CREAT(ENZ) 1.27 flagged High', byCode['CREAT(ENZ)']?.value === '1.27' && byCode['CREAT(ENZ)']?.flag === 'High', byCode['CREAT(ENZ)']?.flag);
  // 121 vs 15–40 is beyond 2× the upper limit, so the shared rule says Critical.
  ok('UREA 121.38 flagged Critical', byCode.UREA?.flag === 'Critical', byCode.UREA?.flag);
  ok('GLU 86 flagged Normal', byCode.GLU?.flag === 'Normal', byCode.GLU?.flag);
  ok('machine recorded', mine.every((r) => r.machine === MACHINE));
  ok('results carry the patient name', mine.every((r) => r.patient === patient.name), mine[0]?.patient);
  ok('results report themselves as linked', mine.every((r) => r.linked === true));
  ok('scan reported no unlinked results', scan.unlinked === 0 && scan.unlinkedLabNos.length === 0, JSON.stringify(scan.unlinkedLabNos));

  // ── an orphan result: the ID typed on the machine has no sample ──
  const orphanLab = `ORPHAN-${Date.now()}`;
  const orphanFile = path.join(RESULT_DIR, `${stamp}_e2e_orphan_${Date.now()}.txt`);
  fs.writeFileSync(orphanFile, line(orphanLab, 'GLU', ['77', 'mg/dL', '70-100', 'N']) + '\r\n', 'utf8');
  const orphanScan = await call('POST', '/integrations/bridge/scan', {}, token);
  ok('orphan result imported', orphanScan.imported === 1, JSON.stringify(orphanScan));
  ok('orphan result reported as unlinked', orphanScan.unlinked === 1 && orphanScan.unlinkedLabNos.includes(orphanLab), JSON.stringify(orphanScan.unlinkedLabNos));

  const orphans = await call('GET', '/workflow/results/unlinked', null, token);
  const orphanGroup = orphans.groups.find((g) => g.labNo === orphanLab);
  ok('unlinked endpoint groups by lab number', Boolean(orphanGroup), `${orphans.count} row(s) / ${orphans.labNos} lab no(s)`);
  ok('unlinked group lists the test', orphanGroup?.tests?.[0]?.code === 'GLU', JSON.stringify(orphanGroup?.tests?.[0]));

  const orphanStatus = await call('GET', '/integrations/bridge/status', null, token);
  ok('bridge status counts unlinked results', orphanStatus.unlinkedResults >= 1, String(orphanStatus.unlinkedResults));

  // ── report gate: nothing prints before a pathologist signs ──
  const pdfBefore = await raw(`/integrations/reports/${order.labNo}/pdf`, token);
  ok('report blocked before validation', pdfBefore.status === 400, `HTTP ${pdfBefore.status}`);

  for (const r of mine) await call('POST', `/workflow/results/${r.id}/validate`, {}, token);
  const validated = await call('GET', '/workflow/results', null, token);
  const mineValidated = validated.filter((r) => mine.some((m) => m.id === r.id));
  ok('results validated', mineValidated.every((r) => r.status === 'Validated'), [...new Set(mineValidated.map((r) => r.status))].join(','));

  const pdf = await raw(`/integrations/reports/${order.labNo}/pdf`, token);
  const pdfBytes = Buffer.from(await pdf.arrayBuffer());
  ok('report available after validation', pdf.status === 200 && pdfBytes.subarray(0, 4).toString() === '%PDF', `${pdf.status} · ${pdfBytes.length} byte(s)`);

  const dispatched = await call('POST', `/workflow/results/${mine[0].id}/dispatch`, { channel: 'Print' }, token);
  ok('validated result dispatches', dispatched.status === 'Dispatched', dispatched.status);

  // ── status board ──
  const status = await call('GET', '/integrations/bridge/status', null, token);
  ok('bridge status enabled', status.enabled === true);
  // The last scan is the orphan one, so just prove a summary is retained.
  ok('status keeps last summary', (status.lastSummary?.imported ?? 0) >= 1, JSON.stringify(status.lastSummary?.imported));
  ok('status tracks the file', status.filesTracked >= 1, String(status.filesTracked));

  const board = await call('GET', '/integrations/status', null, token);
  ok('integration board exposes bridge', Boolean(board.bridge), JSON.stringify(board.bridge?.resultDir));

  console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error('❌ crashed:', e.message);
  process.exit(1);
});
