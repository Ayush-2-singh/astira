/**
 * Parser for the ASTM bridge's result files (lis-bridge → SanDose LIMS).
 *
 * The Windows bridge writes one line per test to `Result/YYYYMMDD_.txt`:
 *
 *   LabNo:BAR00517,Machine_ID:ASTIRA_CMS-467,Machine_ParamID:ASTIRA_CMS-467_CREAT(ENZ),Suffix:,
 *   Reading:1.27,Result:,EntryDate:20261125103301,CompanyId:467,Units:mg/dL,RefRange:0.7-1.1,Flag:H
 *
 * Keys follow the ElabPro/ITDose payload. `Units`, `RefRange` and `Flag` are
 * appended by current bridge builds and may be missing on older copies, so every
 * one of them is optional here.
 *
 * Nothing in this file touches the database or the filesystem: it is pure, so the
 * node checks in test/bridge.check.js can run it without Postgres.
 */

export type MachineFlag = 'H' | 'L' | 'N' | '';

export type BridgeResultRow = {
  labNo: string;
  machineId?: string;
  machineParamId?: string;
  /** Machine_ParamID without the "<machine>_" prefix, e.g. CREAT(ENZ). */
  param: string;
  value: string;
  unit?: string;
  refLow?: string;
  refHigh?: string;
  /** Normal | High | Low | Critical — machine flag wins over the computed one. */
  flag: 'Normal' | 'High' | 'Low' | 'Critical';
  machineFlag?: MachineFlag;
  /** Instrument timestamp, YYYYMMDDHHmmss. */
  entryDate?: string;
  companyId?: string;
  suffix?: string;
  raw: string;
};

const FLAG_MAP: Record<string, 'Normal' | 'High' | 'Low'> = {
  H: 'High',
  L: 'Low',
  N: 'Normal',
};

/** Split one `Key:Value,Key:Value` line. Unknown keys are kept, blanks dropped. */
export function parseKeyValueLine(line: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of line.split(',')) {
    const idx = part.indexOf(':');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) out[key] = value;
  }
  return out;
}

/**
 * Read a reference range the bridge produced ("0.7-1.1", "<0.5", ">5", "0.7 - 1.1").
 * Returns undefined bounds when the text is not a usable range.
 */
export function parseRefRange(text?: string): { low?: string; high?: string } {
  if (!text) return {};
  const raw = text.trim();
  if (!raw) return {};

  // "<0.5" / ">5" style one-sided limits.
  const oneSided = /^(<=|>=|<|>)\s*(-?\d+(?:\.\d+)?)$/.exec(raw);
  if (oneSided) {
    return oneSided[1].startsWith('<') ? { high: oneSided[2] } : { low: oneSided[2] };
  }

  // "low-high" — the separator is the hyphen that is not a minus sign in front of
  // the first number.
  const both = /^(-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)$/.exec(raw);
  if (both) return { low: both[1], high: both[2] };

  return {};
}

/**
 * Decide the result flag.
 *
 * The analyser already marked H/L itself — that is the laboratory's own
 * instrument, so it wins. Without a machine flag the value is compared with the
 * reference range, and a value beyond twice the range becomes Critical (same
 * convention as AnalyzerService and WorkflowService).
 */
export function decideFlag(
  value: string,
  refLow?: string,
  refHigh?: string,
  machineFlag?: MachineFlag,
): 'Normal' | 'High' | 'Low' | 'Critical' {
  const num = Number(value);
  const low = refLow !== undefined && refLow !== '' ? Number(refLow) : NaN;
  const high = refHigh !== undefined && refHigh !== '' ? Number(refHigh) : NaN;

  const flagged = machineFlag ? FLAG_MAP[machineFlag.toUpperCase()] : undefined;

  if (!Number.isFinite(num)) return flagged ?? 'Normal';

  if (flagged === 'High' || flagged === 'Low') {
    if (Number.isFinite(low) && Number.isFinite(high)) {
      if (num > high * 2 || (low > 0 && num < low / 2)) return 'Critical';
    }
    return flagged;
  }

  if (!Number.isFinite(low) || !Number.isFinite(high)) return 'Normal';

  if (num < low) return low > 0 && num < low / 2 ? 'Critical' : 'Low';
  if (num > high) return num > high * 2 ? 'Critical' : 'High';
  return 'Normal';
}

/** Parse one Result line; null when the line is not a bridge result. */
export function parseBridgeResultLine(line: string): BridgeResultRow | null {
  const text = line.replace(/\r$/, '').trim();
  if (!text || text.startsWith('#')) return null;

  const kv = parseKeyValueLine(text);
  const labNo = kv.LabNo ?? kv.Lab_No ?? '';
  const reading = kv.Reading ?? '';
  if (!labNo || !reading) return null;

  const machineId = kv.Machine_ID || kv.MachineId || undefined;
  const machineParamId = kv.Machine_ParamID || kv.MachineParamID || undefined;

  let param = machineParamId ?? kv.Param ?? '';
  if (machineId && param.startsWith(`${machineId}_`)) {
    param = param.slice(machineId.length + 1);
  }

  const { low, high } = parseRefRange(kv.RefRange);
  const machineFlag = (kv.Flag ?? '').toUpperCase() as MachineFlag;

  return {
    labNo,
    machineId,
    machineParamId,
    param,
    value: reading,
    unit: kv.Units || undefined,
    refLow: low,
    refHigh: high,
    machineFlag: machineFlag === 'H' || machineFlag === 'L' || machineFlag === 'N' ? machineFlag : '',
    flag: decideFlag(reading, low, high, machineFlag),
    entryDate: kv.EntryDate || undefined,
    companyId: kv.CompanyId || undefined,
    suffix: kv.Suffix || undefined,
    raw: text,
  };
}

/** Parse a whole Result file body (CRLF or LF). */
export function parseBridgeResultFile(content: string): BridgeResultRow[] {
  return content
    .split(/\r?\n/)
    .map((line) => parseBridgeResultLine(line))
    .filter((row): row is BridgeResultRow => row !== null);
}
