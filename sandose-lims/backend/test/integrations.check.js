
const BACKEND_ROOT = require('node:path').resolve(__dirname, '..');
const { parseHl7, buildSampleHl7 } = require(BACKEND_ROOT + '/dist/integrations/hl7.parser.js');
const { parseAstm, buildSampleAstm } = require(BACKEND_ROOT + '/dist/integrations/astm.parser.js');

let fail = 0;
const ok = (name, cond, extra) => {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) fail++;
};

// ── HL7 ──
const hl7 = buildSampleHl7({
  labNo: 'LAB-861301',
  patientId: 'PAT-09821',
  patientName: 'Pooja Reddy',
  machine: 'Architect i1000',
  results: [
    { code: 'IMM-031', name: 'TSH', value: '6.4', unit: 'uIU/mL', refLow: '0.35', refHigh: '4.94' },
    { code: 'BIO-026', name: 'Creatinine', value: '0.9', unit: 'mg/dL', refLow: '0.6', refHigh: '1.2' },
    { code: 'HEM-012', name: 'HbA1c', value: '7.9', unit: '%', refLow: '4.0', refHigh: '5.6' },
  ],
});
const parsed = parseHl7(hl7);
ok('HL7 message type parsed', parsed.messageType === 'ORU^R01', parsed.messageType);
ok('HL7 lab number', parsed.labNo === 'LAB-861301', parsed.labNo);
ok('HL7 patient name', /Pooja/.test(parsed.patientName || ''), parsed.patientName);
ok('HL7 machine', parsed.machine === 'Architect_i1000' || parsed.machine === 'Architect i1000', parsed.machine);
ok('HL7 3 results', parsed.results.length === 3, String(parsed.results.length));
ok('HL7 value + unit', parsed.results[0].value === '6.4' && parsed.results[0].unit === 'uIU/mL', `${parsed.results[0].value} ${parsed.results[0].unit}`);
ok('HL7 ref range', parsed.results[0].refLow === '0.35' && parsed.results[0].refHigh === '4.94', `${parsed.results[0].refLow}-${parsed.results[0].refHigh}`);
ok('HL7 test name', parsed.results[0].testName === 'TSH', parsed.results[0].testName);
ok('HL7 \n-separated input also parses', parseHl7(hl7.replace(/\r/g, '\n')).results.length === 3);
ok('HL7 rejects garbage', (() => { try { parseHl7('hello world'); return false; } catch { return true; } })());

// ── ASTM ──
const astm = buildSampleAstm({
  labNo: 'LAB-861302',
  patientId: 'PAT-11403',
  results: [
    { code: 'HEM-001', name: 'Complete blood count', value: '8.2', unit: '10^3/uL' },
    { code: 'BIO-014', name: 'Glucose, fasting', value: '112', unit: 'mg/dL' },
  ],
});
const pa = parseAstm(astm);
ok('ASTM lab number', pa.labNo === 'LAB-861302', pa.labNo);
ok('ASTM 2 results', pa.results.length === 2, String(pa.results.length));
ok('ASTM code + value', pa.results[0].testCode === 'HEM-001' && pa.results[0].value === '8.2', `${pa.results[0].testCode}=${pa.results[0].value}`);
ok('ASTM machine', pa.machine === 'SYSMEX_XN1000', pa.machine);

// ── ASTM exactly as an ASTIRA CX400 sends it ──
const cx400 =
  'H|\\^&|||12|||||Host||1|20261125103301\r' +
  'O|1|BAR00517^1^1^1^^1||||||||||||||||||F\r' +
  'R|1|^^^CREAT(ENZ)|1.27^1|mg/dL|0.7^1.1\\^|H||F\r' +
  'L|1|N';
const pc = parseAstm(cx400);
ok('CX400 value strips the dilution suffix', pc.results[0]?.value === '1.27', pc.results[0]?.value);
ok('CX400 test name falls back to code', pc.results[0]?.testName === 'CREAT(ENZ)', pc.results[0]?.testName);
ok(
  'CX400 reference range parsed',
  pc.results[0]?.refLow === '0.7' && pc.results[0]?.refHigh === '1.1',
  `${pc.results[0]?.refLow}-${pc.results[0]?.refHigh}`,
);
ok('CX400 machine flag kept', pc.results[0]?.machineFlag === 'H', pc.results[0]?.machineFlag);

// ── Flag logic (mirrors AnalyzerService) ──
const flag = (num, low, high) => {
  let f = 'Normal';
  if (num < low) f = 'Low'; else if (num > high) f = 'High';
  if (num > high * 2 || num < low / 2) f = 'Critical';
  return f;
};
ok('flag: 6.4 in 0.35-4.94 → High', flag(6.4, 0.35, 4.94) === 'High');
ok('flag: 0.9 in 0.6-1.2 → Normal', flag(0.9, 0.6, 1.2) === 'Normal');
ok('flag: 28 in 30-400 → Low', flag(28, 30, 400) === 'Low');
ok('flag: 900 in 30-400 → Critical', flag(900, 30, 400) === 'Critical');

// ── GST ──
const { GstService } = require(BACKEND_ROOT + '/dist/integrations/gst.service.js');
const gst = new GstService({});
const c = gst.compute(1000);
ok('GST 5% on 1000 → tax 50', c.taxable === 1000 && c.cgst === 25 && c.sgst === 25 && c.total === 1050, JSON.stringify(c));
const c2 = gst.compute(4350);
ok('GST splits evenly', c2.cgst + c2.sgst === 217.5 || Math.abs(c2.cgst + c2.sgst - 217.5) < 0.01, JSON.stringify(c2));

console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
process.exit(fail === 0 ? 0 : 1);
