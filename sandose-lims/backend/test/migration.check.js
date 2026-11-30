/**
 * Switchover importer checks.
 *
 * The fixtures are deliberately the mess a real itDose-style export contains:
 * a BOM, quoted commas in names, M/F instead of Male/Female, dd/mm/yyyy dates,
 * a blank age, an 11-digit phone with a leading zero, an ABHA without dashes,
 * an unknown gender and a duplicated patient number.
 *
 * Run `npm run build` first — this loads dist/.
 */

const BACKEND_ROOT = require('node:path').resolve(__dirname, '..');
const assert = require('assert');
const fs = require('fs');

const base = BACKEND_ROOT + '/dist/migration/migration-importer.js';
const {
  parseCsv, detectColumns, normaliseGender, normalisePhone, normaliseAbha,
  normaliseDate, previewPatients, previewTests, previewReferrers, preview,
  cutoverPlan, PARITY, MAX_ROWS,
} = require(base);

let pass = 0;
const check = (name, fn) => {
  try { fn(); console.log(`✅ ${name}`); pass += 1; }
  catch (e) { console.log(`❌ ${name} — ${e.message}`); process.exitCode = 1; }
};

// ── fixture 1: a patient export with every flavour of dirt ──
const PATIENTS = '\uFEFFPAT_NO,PATIENT NAME,AGE,SEX,MOBILE,ABHA,REG DATE,CONSENT,REMARKS,RATE TYPE\n' +
  'PT-0001,Rahul Verma,34,M,9876543210,91-1234-5678-9012,22/11/2026,Y,repeat customer,CASH\n' +
  'PT-0002,"Sharma, Meera",,F,+91 98123 45678,91123456789012,2026-11-21,,,\n' +
  'PT-0003,Amit Kumar,abc,M,12345,91-1234-5678-901,31/02/2026,Y,,\n' +
  'PT-0001,Duplicate Row,50,O,09876543210,,not-a-date,N,,\n' +
  'PT-0005,Victor Fernandez,70,U,,91-1234-5678-9015,05-11-2026,Maybe,,\n' +
  'PT-0006,,45,M,,,,Y,,\n';

const p1 = previewPatients(PATIENTS);

check('BOM is stripped from the first header', () => assert.strictEqual(p1.columns[0].header, 'PAT_NO'));
check('Excel-style header PAT_NO maps to patientNo', () => assert.strictEqual(p1.columns.find((c) => c.field === 'patientNo').index, 0));
check('SEX and MOBILE map even though the header differs from our field names', () => {
  assert.strictEqual(p1.columns.find((c) => c.field === 'gender').header, 'SEX');
  assert.strictEqual(p1.columns.find((c) => c.field === 'phone').header, 'MOBILE');
});
check('unmapped columns are named, not silently dropped', () => {
  assert.ok(p1.ignoredColumns.includes('REMARKS'));
  assert.ok(p1.ignoredColumns.includes('RATE TYPE'));
});
check('six data rows are read', () => assert.strictEqual(p1.totalRows, 6));
check('a quoted comma inside a name survives parsing', () => assert.strictEqual(p1.rows[1].data.name, 'Sharma, Meera'));
check('4 accepted, 2 need attention — a warning is not a rejection', () => {
  assert.strictEqual(p1.accepted, 4);
  assert.strictEqual(p1.rejected, 2);
});
check('a blank age imports as null and raises nothing (nothing to fix)', () => {
  const row = p1.rows[1];
  assert.strictEqual(row.status, 'accepted');
  assert.strictEqual(row.data.age, null);
  assert.ok(!p1.issues.some((i) => i.row === 3 && i.code === 'invalid_age'));
});
check('age "abc" is refused rather than turned into 0', () => {
  assert.strictEqual(p1.rows[2].data.age, null);
  assert.ok(p1.issues.some((i) => i.code === 'invalid_age' && i.row === 4));
});
check('M / F / O normalise to Male / Female / Other', () => {
  assert.strictEqual(p1.rows[0].data.gender, 'Male');
  assert.strictEqual(p1.rows[1].data.gender, 'Female');
  assert.strictEqual(p1.rows[3].data.gender, 'Other');
});
check('an unknown gender ("U") is blank plus a warning, never a guess', () => {
  assert.strictEqual(p1.rows[4].data.gender, null);
  assert.ok(p1.issues.some((i) => i.code === 'unmapped_gender' && i.value === 'U'));
});
check('+91 prefixed phone keeps only the 10 digits', () => assert.strictEqual(p1.rows[1].data.phone, '9812345678'));
check('leading-zero phone is repaired', () => assert.strictEqual(p1.rows[3].data.phone, '9876543210'));
check('5-digit phone is rejected with a warning', () => {
  assert.strictEqual(p1.rows[2].data.phone, null);
  assert.ok(p1.issues.some((i) => i.code === 'invalid_phone'));
});
check('ABHA with dashes is preserved', () => assert.strictEqual(p1.rows[0].data.abhaId, '91-1234-5678-9012'));
check('ABHA without dashes is reformatted', () => assert.strictEqual(p1.rows[1].data.abhaId, '91-1234-5678-9012'));
check('a 13-digit ABHA is refused, not padded', () => {
  assert.strictEqual(p1.rows[2].data.abhaId, null);
  assert.ok(p1.issues.some((i) => i.code === 'invalid_abha'));
});
check('dd/mm/yyyy becomes ISO', () => assert.strictEqual(p1.rows[0].data.createdAt, '2026-11-22'));
check('31 February is refused (no rollover into March)', () => {
  assert.strictEqual(p1.rows[2].data.createdAt, null);
  assert.ok(p1.issues.some((i) => i.code === 'unparseable_date' && i.value === '31/02/2026'));
});
check('duplicate patient number is an error on the later row', () => {
  assert.strictEqual(p1.rows[3].status, 'needs-attention');
  assert.ok(p1.issues.some((i) => i.code === 'duplicate_patient_no' && i.row === 5));
});
check('missing name is an error', () => assert.ok(p1.issues.some((i) => i.code === 'missing_name' && i.row === 7)));
check('consent defaults to captured when the column is unreadable, with a warning', () => {
  assert.strictEqual(p1.rows[4].data.consentDpdp, true);
  assert.ok(p1.issues.some((i) => i.code === 'unreadable_consent' && i.row === 6));
});
check('N in the consent column means no', () => assert.strictEqual(p1.rows[3].data.consentDpdp, false));
check('every issue carries a row and a machine code', () => {
  assert.ok(p1.issues.every((i) => Number.isInteger(i.row) && i.row >= 2 && typeof i.code === 'string' && i.code.length > 0));
});
check('issues are not invented for a clean row', () => {
  const clean = previewPatients('PAT_NO,NAME,AGE,SEX\nPT-9,Clean Row,30,F\n');
  assert.strictEqual(clean.rejected, 0);
  assert.strictEqual(clean.issues.length, 0);
  assert.strictEqual(clean.rows[0].data.gender, 'Female');
});

// ── fixture 2: test master (rates are money) ──
const TESTS = 'TEST CODE,PARTICULARS,DEPARTMENT,RATE,TAT,MACHINE\n' +
  'HEM-001,Haemoglobin,Haematology,₹120.50,4,Architect i1000\n' +
  'BIO-026,Creatinine,Biochemistry,"1,100",,AU480\n' +
  'BIO-026,Creatinine duplicate,Biochemistry,900,8,AU480\n' +
  ',Missing code,Serology,500,8,\n' +
  'IMM-031,TSH,Immunology,,8,\n' +
  'MIC-001,Urine culture,,-50,300,\n';
const t1 = previewTests(TESTS);

check('test headers map to code/name/price', () => {
  assert.strictEqual(t1.columns.find((c) => c.field === 'code').header, 'TEST CODE');
  assert.strictEqual(t1.columns.find((c) => c.field === 'price').header, 'RATE');
});
check('rupee sign and thousands separator are handled', () => {
  assert.strictEqual(t1.rows[0].data.price, 120.5);
  assert.strictEqual(t1.rows[1].data.price, 1100);
});
check('duplicate test code is refused', () => {
  assert.strictEqual(t1.rows[2].status, 'needs-attention');
  assert.ok(t1.issues.some((i) => i.code === 'duplicate_code'));
});
check('a test with no rate cannot be imported (no zero-rupee bills)', () => {
  assert.ok(t1.issues.some((i) => i.code === 'missing_price' && i.row === 6));
  assert.strictEqual(t1.rows[4].status, 'needs-attention');
});
check('a negative rate is refused', () => assert.ok(t1.issues.some((i) => i.code === 'invalid_price')));
check('blank TAT defaults to 8 hours silently (a default, not a defect)', () => {
  assert.strictEqual(t1.rows[1].data.tatHours, 8);
  assert.ok(!t1.issues.some((i) => i.code === 'invalid_tat' && i.row === 3));
});
check('an absurd TAT is clamped and flagged', () => {
  assert.strictEqual(t1.rows[5].data.tatHours, 8);
  assert.ok(t1.issues.some((i) => i.code === 'invalid_tat'));
});
check('missing department falls back to General with a warning', () => {
  assert.strictEqual(t1.rows[5].data.department, 'General');
  assert.ok(t1.issues.some((i) => i.code === 'missing_department' && i.row === 7));
});
check('4 of 6 test rows are blocked, and a blank department is only a warning', () => {
  assert.strictEqual(t1.rejected, 4);
  assert.strictEqual(t1.accepted, 2);
  // duplicate code, missing code, missing rate and a negative rate all block;
  // the empty department on the last row is a warning and does not block on its own
  const blocking = [...new Set(t1.issues.filter((i) => i.severity === 'error').map((i) => i.code))].sort();
  assert.deepStrictEqual(blocking, ['duplicate_code', 'invalid_price', 'missing_code', 'missing_price']);
});

// ── fixture 3: referrers ──
const REFS = 'CODE,DOCTOR NAME,CATEGORY,COMM,%\n,,\nDR-001,Dr Anjali Rao,doctor,15\nDR-002,Apex Hospitals,hospital,7.5\nDR-003,Wellness Corp,corporate,200\n';
const r1 = previewReferrers('CODE,DOCTOR NAME,CATEGORY,COMMISSION,CREDIT LIMIT\nDR-001,Dr Anjali Rao,doctor,15,"2,00,000"\nDR-002,Apex Hospitals,hospital,7.5,400000\nDR-003,Wellness Corp,patient,200,-5\n');
check('referrer commission and credit limit parse', () => {
  assert.strictEqual(r1.rows[0].data.commissionPct, 15);
  assert.strictEqual(r1.rows[0].data.creditLimit, 200000);
  assert.strictEqual(r1.rows[1].data.creditLimit, 400000);
});
check('an unmapped referrer type falls back to Doctor with a warning', () => {
  assert.strictEqual(r1.rows[2].data.type, 'Doctor');
  assert.ok(r1.issues.some((i) => i.code === 'unmapped_type'));
});
check('commission above 100 % is zeroed rather than trusted', () => {
  assert.strictEqual(r1.rows[2].data.commissionPct, 0);
  assert.ok(r1.issues.some((i) => i.code === 'invalid_commission'));
});
check('a negative credit limit becomes 0 (cash only, never negative headroom)', () => {
  assert.strictEqual(r1.rows[2].data.creditLimit, 0);
  assert.ok(r1.issues.some((i) => i.code === 'invalid_credit_limit'));
});

// ── parser edge cases ──
check('semicolon-delimited exports are detected', () => {
  const p = parseCsv('PAT_NO;NAME\nPT-1;A\n');
  assert.strictEqual(p.delimiter, ';');
  assert.strictEqual(p.rows[1][0], 'PT-1');
});
check('tab-delimited exports are detected', () => {
  assert.strictEqual(parseCsv('PAT_NO\tNAME\nPT-1\tA\n').delimiter, '\t');
});
check('CRLF does not leak carriage returns into values', () => {
  const p = parseCsv('PAT_NO,NAME\r\nPT-1,Ann\r\n');
  assert.strictEqual(p.rows[1][1], 'Ann');
});
check('escaped quotes are unescaped', () => {
  assert.strictEqual(parseCsv('A,B\n"say ""hi""",2\n').rows[1][0], 'say "hi"');
});
check('blank lines are ignored', () => assert.strictEqual(parseCsv('A,B\n1,2\n\n\n3,4\n').rows.length, 3));
check('trailing empty column does not crash the row', () => {
  const p = previewPatients('PAT_NO,NAME,AGE,\nPT-1,Ann,30,\n');
  assert.strictEqual(p.accepted, 1);
});
check('the row cap is published and enforced by the controller contract', () => assert.strictEqual(MAX_ROWS, 5000));
check('kind dispatch routes to the right preview', () => {
  assert.strictEqual(preview('a,b\n', 'patients').kind, 'patients');
  assert.strictEqual(preview('a,b\n', 'tests').kind, 'tests');
});

// ── the shipped sample file must be the file the page and the tests describe ──
check('docs/samples/patient-export.csv reproduces the documented numbers', () => {
  const csv = fs.readFileSync(require('node:path').resolve(BACKEND_ROOT, '..', 'docs', 'samples', 'patient-export.csv'), 'utf8');
  const p = previewPatients(csv);
  assert.strictEqual(p.totalRows, 6);
  assert.strictEqual(p.accepted, 4);
  assert.strictEqual(p.rejected, 2);
  assert.strictEqual(p.warnings, 7);
  assert.strictEqual(p.issues.length, 9);
  assert.deepStrictEqual(p.ignoredColumns, ['REMARKS', 'RATE TYPE']);
  // and it is byte-for-byte the same opinion as the inline fixture the other checks use
  assert.deepStrictEqual(p, previewPatients(PATIENTS));
});

// ── cutover plan & parity ──
const plan = cutoverPlan();
check('the plan has 8 ordered steps', () => {
  assert.strictEqual(plan.length, 8);
  assert.deepStrictEqual(plan.map((s) => s.n), [1, 2, 3, 4, 5, 6, 7, 8]);
});
check('every step states duration and risk', () => {
  assert.ok(plan.every((s) => s.duration && ['low', 'medium', 'high'].includes(s.risk)));
});
check('the irreversible billing decision is called out as high risk', () => {
  const step = plan.find((s) => /historic/i.test(s.title));
  assert.strictEqual(step.risk, 'high');
});
check('parity table names the modules where we need a decision, not a claim', () => {
  assert.ok(PARITY.some((p) => p.verdict === 'decision'));
  assert.ok(PARITY.filter((p) => p.verdict === 'better').length >= 4);
});

// ── determinism: same file in, same opinion out ──
check('preview is pure — two runs are identical', () => {
  assert.deepStrictEqual(previewPatients(PATIENTS), previewPatients(PATIENTS));
});

console.log(pass === 52 ? '\nALL PASS' : `\n${pass}/52 passed`);
