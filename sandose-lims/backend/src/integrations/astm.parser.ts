/**
 * Minimal ASTM E1381/E1394 parser (for older Sysmex / semi-auto analyzers).
 * Frames: STX + frameNo + text + ETX + checksum + CR/LF
 */
import { parseRefRange } from './bridge.parser';

export type ParsedAstm = {
  patientId?: string;
  labNo?: string;
  machine?: string;
  results: Array<{
    testCode: string;
    testName: string;
    value: string;
    unit?: string;
    refLow?: string;
    refHigh?: string;
    /** The analyser's own H / L / N marking on the R record, when it sent one. */
    machineFlag?: 'H' | 'L' | 'N' | '';
  }>;
};

export function parseAstm(raw: string): ParsedAstm {
  // strip frame envelope characters
  const cleaned = raw.replace(/[\x02\x03\x04\x05\x06\x17]/g, '').replace(/\r\n/g, '\r').replace(/\n/g, '\r');
  const records = cleaned
    .split('\r')
    .map((r) => r.trim())
    .filter(Boolean);

  const out: ParsedAstm = { results: [] };
  let pendingTestName = '';

  for (const rec of records) {
    const fields = rec.split('|');
    const type = fields[0];

    if (type === 'H') out.machine = (fields[4] ?? '').split('^')[0] || undefined;

    if (type === 'P') {
      out.patientId = fields[2] || undefined;
      const name = fields[5] ?? '';
      if (name) out.patientId = `${fields[2] ?? ''}`;
    }

    if (type === 'O') {
      out.labNo = fields[2] || fields[3] || out.labNo;
    }

    if (type === 'R') {
      // R|1|^^^CODE^Name|value^dilution|unit|refLow^refHigh|flag||status
      // Real analysers (ASTIRA CX400, Sysmex) put `value^1` in field 3 and leave
      // the test name out — so take the first component and fall back to the code.
      const testField = fields[2] ?? '';
      const parts = testField.split('^');
      const code = parts[3] || '';
      const name = parts[4] || code;
      if (!code) continue;

      const value = (fields[3] ?? '').split('^')[0].trim();
      if (!value) continue;

      // Field 5 is "0.7^1.1\^" on a CX400 and "low^high" elsewhere; the bridge's
      // parser already knows how to read both shapes.
      const refRaw = (fields[5] ?? '').replace(/\\\^/g, '').replace(/\^/g, '-');
      const { low, high } = parseRefRange(refRaw);

      const flag = (fields[6] ?? '').trim().toUpperCase();

      out.results.push({
        testCode: code,
        testName: name,
        value,
        unit: fields[4] || undefined,
        refLow: low,
        refHigh: high,
        machineFlag: flag === 'H' || flag === 'L' || flag === 'N' ? flag : '',
      });
    }
  }

  return out;
}

export function buildSampleAstm(input: { labNo: string; patientId: string; results: Array<{ code: string; name: string; value: string; unit?: string }> }): string {
  const lines = [
    'H|\\^&|||SYSMEX_XN1000^1|||||||P|1|20261122101500',
    `P|1||${input.patientId}||DOE^JOHN`,
    `O|1|${input.labNo}||ALL|R||20261122101500||||||||||||||||||F`,
    ...input.results.map(
      (r, i) => `R|${i + 1}|^^^${r.code}^${r.name}|${r.value}|${r.unit ?? ''}|${''}|N|||||F||||||${i + 1}`,
    ),
    'L|1|N',
  ];
  return lines.join('\r');
}
