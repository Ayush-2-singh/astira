/**
 * Minimal HL7 v2.x parser — enough for analyzer result ingestion.
 *
 * Handles the OBX-bearing messages real analyzers emit (ORU^R01, ORU^R01^ORU_R01).
 * Delimiters come from MSH-1 (field) and MSH-2 (encoding chars).
 */

export type Hl7Result = {
  labNo: string;
  testCode: string;
  testName: string;
  value: string;
  unit?: string;
  refLow?: string;
  refHigh?: string;
  abnormalFlag?: string;
  /** OBX-8 reduced to the H / L / N the analyser actually marked. */
  machineFlag?: 'H' | 'L' | 'N' | '';
};

export type ParsedHl7 = {
  messageType: string;
  controlId?: string;
  sendingApp?: string;
  patientId?: string;
  patientName?: string;
  labNo?: string;
  machine?: string;
  timestamp?: string;
  results: Hl7Result[];
};

/** OBX-8 → H / L / N; anything else (A, NORMAL, …) is treated as unmarked. */
export function normalizeAbnormalFlag(value?: string): 'H' | 'L' | 'N' | '' {
  const flag = (value ?? '').trim().toUpperCase();
  return flag === 'H' || flag === 'L' || flag === 'N' ? flag : '';
}

export function parseHl7(raw: string): ParsedHl7 {
  const text = raw.replace(/\r\n/g, '\r').replace(/\n/g, '\r').trim();
  const segments = text.split('\r').filter(Boolean);

  const msh = segments.find((s) => s.startsWith('MSH'));
  if (!msh) throw new Error('Not an HL7 message: MSH segment missing');

  const fieldSep = msh[3] || '|';
  const enc = msh[4] || '^';
  const comp = enc[0] || '^';
  const rep = enc[1] || '~';
  const sub = enc[2] || '&';

  const fields = (seg: string) => seg.split(fieldSep);

  const out: ParsedHl7 = { messageType: 'UNKNOWN', results: [] };

  // MSH: 3=sendingApp 9=type 10=controlId 12=version 7=timestamp
  const mshF = fields(msh);
  out.sendingApp = (mshF[2] ?? '').split(comp)[0] || undefined;
  out.messageType = (mshF[8] ?? 'UNKNOWN').split(comp).slice(0, 2).join('^');
  out.controlId = mshF[9] || undefined;
  out.timestamp = mshF[6] || undefined;
  out.machine = out.sendingApp;

  for (const seg of segments) {
    const f = fields(seg);
    const id = (seg.split(fieldSep)[0] ?? '').slice(0, 3);

    if (id === 'PID') {
      // PID-3 = patient id list, PID-5 = name
      const pid3 = f[3] ?? '';
      out.patientId = pid3.split(rep)[0].split(comp)[0] || undefined;
      const nameParts = (f[5] ?? '').split(comp);
      const name = nameParts.filter(Boolean).slice(0, 2).reverse().join(' ').trim();
      out.patientName = name || undefined;
    }

    if (id === 'OBR') {
      // OBR-3 = filler order number (our lab no), OBR-2 = placer order number
      const filler = (f[3] ?? '').split(comp)[0];
      const placer = (f[2] ?? '').split(comp)[0];
      out.labNo = filler || placer || out.labNo;
    }

    if (id === 'OBX') {
      // OBX-2 = value type, OBX-3 = identifier (comp1=code, comp2=name),
      // OBX-5 = value, OBX-6 = units, OBX-7 = reference range, OBX-8 = abnormal flag
      const ident = (f[3] ?? '').split(comp);
      const range = (f[7] ?? '').split('-');
      out.results.push({
        labNo: out.labNo ?? '',
        testCode: ident[0] || '',
        testName: ident[1] || ident[0] || '',
        value: (f[5] ?? '').split(comp)[0],
        unit: (f[6] ?? '').split(comp)[0] || undefined,
        refLow: range[0]?.trim() || undefined,
        refHigh: range[1]?.trim() || undefined,
        abnormalFlag: f[8]?.trim() || undefined,
        machineFlag: normalizeAbnormalFlag(f[8]),
      });
    }
  }

  // Fallback: derive lab number from OBR-4 universal service id if absent
  if (!out.labNo) {
    const obr = segments.find((s) => s.startsWith('OBR'));
    if (obr) out.labNo = (fields(obr)[3] ?? '').split(comp)[0] || undefined;
  }

  // strip sub-component/escape artifacts that analyzers love to add
  out.results = out.results
    .map((r) => ({
      ...r,
      value: r.value.split(sub)[0].trim(),
      testName: r.testName.trim(),
    }))
    .filter((r) => r.value !== '');

  return out;
}

/** Build a sample HL7 ORU^R01 message — used by the demo/seed endpoint. */
export function buildSampleHl7(input: {
  labNo: string;
  patientId: string;
  patientName: string;
  machine?: string;
  results: Array<{ code: string; name: string; value: string; unit?: string; refLow?: string; refHigh?: string }>;
}): string {
  const now = new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 14);
  const ctrl = `MSG${Date.now().toString().slice(-8)}`;
  const machine = (input.machine ?? 'ANALYZER').replace(/\s+/g, '_');
  const lines = [
    `MSH|^~\\&|${machine}|SANDOSE|LIMS|LAPETOS|${now}||ORU^R01|${ctrl}|P|2.5`,
    `PID|1||${input.patientId}||${input.patientName.replace(/\s+/g, '^')}|||||||||||||||||||||||||`,
    `OBR|1|${input.labNo}|${input.labNo}|PANEL^Panel|||${now}`,
    ...input.results.map(
      (r, i) =>
        `OBX|${i + 1}|NM|${r.code}^${r.name}^L||${r.value}|${r.unit ?? ''}|${r.refLow ?? ''}-${r.refHigh ?? ''}|N|||F`,
    ),
  ];
  return lines.join('\r');
}
