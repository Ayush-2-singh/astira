/**
 * Checks for the lis-bridge result parser (no DB, no Postgres needed).
 * Run: npm run test:bridge   (after npm run build)
 */
const BACKEND_ROOT = require('node:path').resolve(__dirname, '..');
const {
  parseBridgeResultLine,
  parseBridgeResultFile,
  parseRefRange,
  decideFlag,
  parseKeyValueLine,
} = require(BACKEND_ROOT + '/dist/integrations/bridge.parser.js');

let fail = 0;
const ok = (name, cond, extra) => {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra !== undefined ? ' — ' + extra : ''}`);
  if (!cond) fail++;
};

// ── Exactly what the bridge writes today (with Units/RefRange/Flag) ──
const LINE =
  'LabNo:BAR00517,Machine_ID:ASTIRA_CMS-467,Machine_ParamID:ASTIRA_CMS-467_CREAT(ENZ),' +
  'Suffix:,Reading:1.27,Result:,EntryDate:20261125103301,CompanyId:467,' +
  'Units:mg/dL,RefRange:0.7-1.1,Flag:H';

const row = parseBridgeResultLine(LINE);
ok('line parses', row !== null);
ok('lab number', row.labNo === 'BAR00517', row.labNo);
ok('machine id', row.machineId === 'ASTIRA_CMS-467', row.machineId);
ok('param: machine prefix stripped', row.param === 'CREAT(ENZ)', row.param);
ok('full machine param kept', row.machineParamId === 'ASTIRA_CMS-467_CREAT(ENZ)', row.machineParamId);
ok('reading', row.value === '1.27', row.value);
ok('unit', row.unit === 'mg/dL', row.unit);
ok('ref range split', row.refLow === '0.7' && row.refHigh === '1.1', `${row.refLow}-${row.refHigh}`);
ok('machine flag H', row.machineFlag === 'H', row.machineFlag);
ok('flag High wins over in-range calc', row.flag === 'High', row.flag);
ok('entry date kept', row.entryDate === '20261125103301', row.entryDate);
ok('company id', row.companyId === '467', row.companyId);

// ── Old bridge build: no Units/RefRange/Flag ──
const legacy = parseBridgeResultLine(
  'LabNo:BAR00518,Machine_ID:ASTIRA_CMS-467,Machine_ParamID:ASTIRA_CMS-467_GLU,' +
    'Suffix:,Reading:86,Result:,EntryDate:20261125103400,CompanyId:467',
);
ok('legacy line parses', legacy !== null);
ok('legacy has no unit', legacy.unit === undefined, String(legacy.unit));
ok('legacy flag defaults to Normal', legacy.flag === 'Normal', legacy.flag);
ok('legacy ref bounds empty', legacy.refLow === undefined && legacy.refHigh === undefined);

// ── Real CX400 names: parentheses must survive parsing ──
ok('param with parentheses', parseBridgeResultLine(LINE).param === 'CREAT(ENZ)');
ok(
  'param URIC ACID (space)',
  parseBridgeResultLine('LabNo:X,Machine_ID:M,Machine_ParamID:M_URIC ACID,Reading:5.1').param === 'URIC ACID',
);
ok(
  'unknown machine prefix is not stripped',
  parseBridgeResultLine('LabNo:X,Machine_ID:A,Machine_ParamID:B_CREAT,Reading:1').param === 'B_CREAT',
);

// ── Reference ranges ──
ok('range 0.7-1.1', JSON.stringify(parseRefRange('0.7-1.1')) === '{"low":"0.7","high":"1.1"}');
ok('range with spaces', parseRefRange('15 - 40').high === '40');
ok('range <0.5', parseRefRange('<0.5').high === '0.5' && parseRefRange('<0.5').low === undefined);
ok('range >5', parseRefRange('>5').low === '5');
ok('range empty', Object.keys(parseRefRange('')).length === 0);
ok('range words ignored', Object.keys(parseRefRange('Negative')).length === 0);

// ── Flag rules ──
ok('flag: H from machine', decideFlag('1.27', '0.7', '1.1', 'H') === 'High');
ok('flag: L from machine', decideFlag('0.9', '1.0', '2.0', 'L') === 'Low');
ok('flag: N from machine', decideFlag('1.0', '0.6', '1.2', 'N') === 'Normal');
ok('flag: computed high', decideFlag('2.0', '0.6', '1.2') === 'High');
ok('flag: computed low', decideFlag('0.4', '0.6', '1.2') === 'Low');
ok('flag: critical high', decideFlag('5.0', '0.6', '1.2') === 'Critical');
ok('flag: critical low', decideFlag('0.2', '0.6', '1.2') === 'Critical');
ok('flag: in range', decideFlag('0.9', '0.6', '1.2') === 'Normal');
ok('flag: no range = Normal', decideFlag('1234', undefined, undefined) === 'Normal');
ok('flag: non-numeric value', decideFlag('POSITIVE', '0.6', '1.2') === 'Normal');
ok('flag: zero-lower range does not go critical', decideFlag('0.1', '0', '5') === 'Normal');

// ── Robustness ──
ok('comment line ignored', parseBridgeResultLine('# 20261125 results') === null);
ok('blank line ignored', parseBridgeResultLine('   ') === null);
ok('line without Reading ignored', parseBridgeResultLine('LabNo:BAR1,Machine_ID:M') === null);
ok('line without LabNo ignored', parseBridgeResultLine('Machine_ID:M,Reading:1') === null);
ok('CRLF handled', parseBridgeResultLine(LINE + '\r') !== null);
ok('unknown keys ignored', parseBridgeResultLine('LabNo:B1,Reading:2,Weird:zzz').value === '2');
ok(
  'key/value split keeps colons in values',
  parseKeyValueLine('LabNo:A,B:http://x').B === 'http://x',
);

const file = parseBridgeResultFile(`${LINE}\r\n\r\n# tail\nLabNo:B1,Machine_ID:M,Reading:2\r\n`);
ok('file parse: 2 rows', file.length === 2, String(file.length));
ok('file parse order', file[0].labNo === 'BAR00517' && file[1].labNo === 'B1');

console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
process.exit(fail === 0 ? 0 : 1);
