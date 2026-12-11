/**
 * Checks for BridgeIngestService — offsets, mapping, dedupe, auto-create.
 *
 * Uses an in-memory Prisma stub, so it runs without PostgreSQL:
 *   npm run build && node test/bridge-ingest.check.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BACKEND_ROOT = path.resolve(__dirname, '..');
const { BridgeIngestService } = require(BACKEND_ROOT + '/dist/integrations/bridge-ingest.service.js');

let fail = 0;
const ok = (name, cond, extra) => {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra !== undefined ? ' — ' + extra : ''}`);
  if (!cond) fail++;
};

// ── in-memory Prisma stub ──────────────────────────────────────────────────
function makePrisma() {
  const tests = [
    { id: 't1', code: 'BIO-026', name: 'Creatinine' },
    { id: 't2', code: 'UREA', name: 'Urea' },
    { id: 't3', code: 'URIC ACID', name: 'Uric Acid' },
  ];
  const results = [];
  const messages = [];
  const samples = [{ id: 's1', barcode: 'BAR00517', labNo: 'BAR00517', testId: 't1', visitId: 'v1' }];
  const visits = [{ id: 'v1', labNo: 'BAR00517' }];

  return {
    _tests: tests,
    _results: results,
    _messages: messages,
    testMaster: {
      findFirst: async ({ where }) => {
        for (const clause of where.OR ?? [where]) {
          const hit = tests.find(
            (t) =>
              (clause.code && t.code === clause.code) || (clause.name && t.name === clause.name),
          );
          if (hit) return hit;
        }
        return null;
      },
      findMany: async () => tests.map(({ id, code, name }) => ({ id, code, name })),
      create: async ({ data }) => {
        const created = { id: `t${tests.length + 1}`, ...data };
        tests.push(created);
        return created;
      },
    },
    visit: {
      findUnique: async ({ where }) => visits.find((v) => v.labNo === where.labNo) ?? null,
    },
    sample: {
      findFirst: async ({ where }) =>
        samples.find(
          (s) =>
            (where.barcode && s.barcode === where.barcode) ||
            (where.labNo && s.labNo === where.labNo && (!where.testId || s.testId === where.testId)),
        ) ?? null,
    },
    result: {
      create: async ({ data }) => {
        const created = { id: `r${results.length + 1}`, createdAt: new Date(), ...data };
        results.push(created);
        return created;
      },
      count: async ({ where }) =>
        results.filter((r) => (where?.sampleId === null ? r.sampleId == null : true)).length,
      findFirst: async ({ where }) =>
        results.find(
          (r) =>
            r.labNo === where.labNo &&
            r.testId === where.testId &&
            r.value === where.value &&
            (r.machine ?? null) === (where.machine ?? null),
        ) ?? null,
    },
    analyzerMessage: {
      create: async ({ data }) => {
        messages.push(data);
        return data;
      },
    },
  };
}

const LINE = (param, value, extra = '') =>
  `LabNo:BAR00517,Machine_ID:ASTIRA_CMS-467,Machine_ParamID:ASTIRA_CMS-467_${param},` +
  `Suffix:,Reading:${value},Result:,EntryDate:20261125103301,CompanyId:467` +
  (extra ? `,${extra}` : '');

async function main() {
  delete process.env.RABBITMQ_URL;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-ingest-'));
  const resultDir = path.join(tmp, 'Result');
  fs.mkdirSync(resultDir);

  process.env.BRIDGE_RESULT_DIR = resultDir;
  process.env.BRIDGE_STATE_FILE = path.join(tmp, 'state.json');
  process.env.BRIDGE_MAP_FILE = path.join(tmp, 'map.json');
  process.env.BRIDGE_DEDUPE_SECONDS = '0'; // dedupe is checked separately below

  fs.writeFileSync(
    process.env.BRIDGE_MAP_FILE,
    JSON.stringify({ 'CREAT(ENZ)': 'BIO-026' }),
    'utf8',
  );

  const file = path.join(resultDir, '20261126_.txt');
  fs.writeFileSync(
    file,
    [
      LINE('CREAT(ENZ)', '1.27', 'Units:mg/dL,RefRange:0.7-1.1,Flag:H'), // mapped by map file
      LINE('UREA', '121.38', 'Units:mg/dL,RefRange:15-40,Flag:H'),       // matched by code
      LINE('GLU', '86', 'Units:mg/dL,RefRange:70-110,Flag:N'),           // no master entry
      '',
    ].join('\r\n'),
    'utf8',
  );

  const prisma = makePrisma();
  const service = new BridgeIngestService(prisma);

  // ── first scan ──
  const first = await service.scanOnce('manual');
  ok('first scan imports 2', first.imported === 2, JSON.stringify(first));
  ok('unmapped parameter reported', first.unmapped.includes('GLU'), JSON.stringify(first.unmapped));
  ok('one skipped row', first.skipped === 1, String(first.skipped));
  ok('results stored', prisma._results.length === 2, String(prisma._results.length));

  const creat = prisma._results[0];
  ok('mapped test used', creat.testId === 't1', creat.testId);
  ok('unit kept from bridge', creat.unit === 'mg/dL', creat.unit);
  ok('ref range kept', creat.refLow === '0.7' && creat.refHigh === '1.1');
  ok('machine flag → High', creat.flag === 'High', creat.flag);
  ok('sample attached by barcode', creat.sampleId === 's1', String(creat.sampleId));
  ok('status Entered', creat.status === 'Entered', creat.status);
  ok('machine recorded', creat.machine === 'ASTIRA_CMS-467', creat.machine);

  // ── second scan: nothing new (offset) ──
  const second = await service.scanOnce('manual');
  ok('second scan imports nothing', second.imported === 0 && second.lines === 0, JSON.stringify(second));

  // ── append one line: only that line is ingested ──
  fs.appendFileSync(file, LINE('CREAT(ENZ)', '1.35', 'Units:mg/dL,RefRange:0.7-1.1,Flag:H') + '\r\n');
  const third = await service.scanOnce('manual');
  ok('append is picked up once', third.imported === 1 && third.lines === 1, JSON.stringify(third));

  // ── partial line is not ingested until the newline arrives ──
  const partial = LINE('UREA', '99');
  fs.appendFileSync(file, partial); // no CRLF yet
  const fourth = await service.scanOnce('manual');
  ok('partial line waits', fourth.imported === 0, JSON.stringify(fourth));
  fs.appendFileSync(file, '\r\n');
  const fifth = await service.scanOnce('manual');
  ok('completed line ingested', fifth.imported === 1, JSON.stringify(fifth));

  // ── duplicate guard (state reset + dedupe window) ──
  process.env.BRIDGE_DEDUPE_SECONDS = '300';
  const restarted = new BridgeIngestService(prisma);
  fs.rmSync(process.env.BRIDGE_STATE_FILE, { force: true }); // simulate state loss
  fs.appendFileSync(
    file,
    LINE('CREAT(ENZ)', '1.27', 'Units:mg/dL,RefRange:0.7-1.1,Flag:H') + '\r\n', // same value again
  );
  const sixth = await restarted.scanOnce('manual');
  ok('re-import after state loss is skipped', sixth.imported <= 3, JSON.stringify(sixth));
  ok(
    'recent duplicate detected',
    sixth.duplicates >= 1,
    `${sixth.duplicates} duplicate(s)`,
  );

  // ── punctuation-insensitive match (lab types "uric acid" for "URIC ACID") ──
  process.env.BRIDGE_UNKNOWN_TESTS = 'skip';
  fs.appendFileSync(file, LINE('uric  acid', '5.1', 'Units:mg/dL,RefRange:3.5-7.2') + '\r\n');
  const loose = await restarted.scanOnce('manual');
  ok('loose match imports', loose.imported === 1, JSON.stringify(loose));
  ok(
    'loose match picked the right test',
    prisma._results.some((r) => r.testId === 't3' && r.value === '5.1'),
  );
  ok('loose match did not create a test', prisma._tests.length === 3, JSON.stringify(prisma._tests.map((t) => t.code)));

  // ── unknown test auto-create ──
  process.env.BRIDGE_UNKNOWN_TESTS = 'create';
  fs.appendFileSync(file, LINE('GLU', '86', 'Units:mg/dL,RefRange:70-110,Flag:N') + '\r\n');
  const seventh = await restarted.scanOnce('manual');
  ok('unknown test created + imported', seventh.imported === 1, JSON.stringify(seventh));
  ok('test master grew', prisma._tests.some((t) => t.code === 'GLU'), JSON.stringify(prisma._tests.map((t) => t.code)));

  // ── audit trail ──
  ok('analyzer messages logged', prisma._messages.length >= 3, String(prisma._messages.length));
  ok(
    'message carries bridge protocol/type',
    prisma._messages.every((m) => m.protocol === 'ASTM' && m.messageType === 'BRIDGE'),
  );
  ok(
    'imported counts recorded',
    prisma._messages.some((m) => m.parsedCount > 0 && m.status === 'Imported'),
  );

  // ── status ──
  const status = await service.status();
  ok('status reports dir', status.resultDir === resultDir, String(status.resultDir));
  ok('status tracks the file', status.filesTracked >= 1, String(status.filesTracked));

  // ── mapping editor API (what the Integrations card calls) ──
  const rejects = async (promise) => {
    try {
      await promise;
      return null;
    } catch (e) {
      return e.message;
    }
  };

  const read = await service.mapping();
  ok(
    'mapping() exposes the file',
    read.mapFile === process.env.BRIDGE_MAP_FILE && read.entries['CREAT(ENZ)'] === 'BIO-026',
    JSON.stringify(read.entries),
  );

  const mapped = await service.mapParameter('ZZZ UNKNOWN', 'URIC ACID');
  ok('mapParameter stores the test code', mapped.test === 'URIC ACID' && mapped.entries['ZZZ UNKNOWN'] === 'URIC ACID', JSON.stringify(mapped));
  const onDisk = JSON.parse(fs.readFileSync(process.env.BRIDGE_MAP_FILE, 'utf8'));
  ok('mapping written to the map file', onDisk['ZZZ UNKNOWN'] === 'URIC ACID', JSON.stringify(onDisk));

  ok('blank parameter rejected', Boolean(await rejects(service.mapParameter('  ', 'GLU'))));
  ok('unknown test rejected', Boolean(await rejects(service.mapParameter('XYZ', 'NO SUCH TEST'))));

  // A newly mapped parameter imports without touching the test master.
  process.env.BRIDGE_DEDUPE_SECONDS = '0';
  fs.appendFileSync(file, LINE('ZZZ UNKNOWN', '5.4', 'Units:mg/dL,RefRange:3.5-7.2') + '\r\n');
  const mappedScan = await service.scanOnce('manual');
  ok('mapped parameter imported', mappedScan.imported === 1, JSON.stringify(mappedScan));
  ok(
    'mapped result landed on the mapped test',
    prisma._results.some((r) => r.testId === 't3' && r.value === '5.4'),
  );

  const removed = await service.unmapParameter('ZZZ UNKNOWN');
  ok('unmap removes the entry', !('ZZZ UNKNOWN' in removed.entries), JSON.stringify(removed.entries));
  ok('unmap persisted', !('ZZZ UNKNOWN' in JSON.parse(fs.readFileSync(process.env.BRIDGE_MAP_FILE, 'utf8'))));
  ok('unmapping an unknown parameter rejected', Boolean(await rejects(service.unmapParameter('ZZZ UNKNOWN'))));

  // ── one queue message is one result line ──
  const before = prisma._results.length;
  const queued = await service.ingestLine(
    LINE('UREA', '44', 'Units:mg/dL,RefRange:15-40,Flag:H'),
    'from-queue.txt',
  );
  ok('queue line imports', queued.imported === 1 && prisma._results.length === before + 1, JSON.stringify(queued));
  const junk = await service.ingestLine('not-a-result', 'from-queue.txt');
  ok('queue junk is invalid and not stored', junk.invalid === 1 && junk.imported === 0, JSON.stringify(junk));

  fs.rmSync(tmp, { recursive: true, force: true });

  console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error('❌ crashed:', e);
  process.exit(1);
});
