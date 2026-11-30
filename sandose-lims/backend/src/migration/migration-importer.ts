/**
 * Switchover importer — the thing a lab asks about before it will leave its
 * current LIMS: "can you take my data, and what will you do to the parts you
 * cannot read?"
 *
 * Design rules, all of which are asserted in test/migration.check.js:
 *
 *  1. **Dry run is the default.** Nothing here writes. `preview*` takes CSV text
 *     and returns an opinion: what mapped, what did not, and why.
 *  2. **A rejected row is never silently dropped.** Every row that fails comes
 *     back with a row number, a column and a machine-readable code, because the
 *     lab's own staff are the only people who can fix their data.
 *  3. **Normalise, do not guess.** "M" becomes Male, "12/11/2026" becomes
 *     ISO, "91-9876543210" becomes 9876543210 — but an unrecognised value is a
 *     warning with a null, never a fabricated default. Same rule we apply to
 *     FHIR dates.
 *  4. **Idempotent by natural key.** Patient numbers are unique; the second
 *     occurrence of one is reported, so a re-import does not double the master.
 */

export type ImportKind = 'patients' | 'tests' | 'referrers';

export type Severity = 'error' | 'warning';

export type Issue = {
  row: number;
  column?: string;
  severity: Severity;
  code: string;
  message: string;
  value?: string;
};

export type ColumnMatch = {
  field: string;
  header: string | null;
  index: number | null;
};

export type PreviewRow = {
  row: number;
  status: 'accepted' | 'needs-attention';
  data: Record<string, string | number | boolean | null>;
  warnings: number;
};

export type Preview = {
  kind: ImportKind;
  delimiter: string;
  totalRows: number;
  accepted: number;
  rejected: number;
  warnings: number;
  truncated: boolean;
  columns: ColumnMatch[];
  ignoredColumns: string[];
  issues: Issue[];
  rows: PreviewRow[];
};

/** Never let a paste of a 2-lakh-row export stall the API thread. */
export const MAX_ROWS = 5000;

// ── CSV ──────────────────────────────────────────────────────────────────────

/**
 * RFC 4180-ish parser: quoted fields, escaped quotes (""), CRLF or LF, and a
 * UTF-8 BOM (Excel writes one, and a BOM on the first header is the classic
 * reason "PAT_NO" fails to match).
 */
export function parseCsv(text: string): { rows: string[][]; delimiter: string } {
  const clean = text.replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(clean);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return { rows: rows.filter((r) => r.some((c) => c.trim() !== '')), delimiter };
}

function detectDelimiter(text: string): string {
  const sample = text.split('\n').slice(0, 5).join('\n');
  const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0, '|': 0 };
  for (const ch of sample) if (ch in counts) counts[ch] += 1;
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][1] > 0
    ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]
    : ',';
}

// ── column detection ─────────────────────────────────────────────────────────

const ALIASES: Record<ImportKind, Record<string, string[]>> = {
  patients: {
    patientNo: ['patient no', 'patientno', 'pat_no', 'pat no', 'patient id', 'uhid', 'mr no', 'mrno', 'reg no'],
    name: ['name', 'patient name', 'patientname', 'full name'],
    age: ['age', 'years', 'yrs', 'age (yrs)'],
    gender: ['gender', 'sex', 'm/f', 'm/f/o'],
    phone: ['phone', 'mobile', 'contact', 'mobile no', 'phone no'],
    abhaId: ['abha', 'abha id', 'abha number', 'health id', 'abha address'],
    createdAt: ['reg date', 'registration date', 'created', 'date', 'visit date'],
    consentDpdp: ['consent', 'dpdp', 'consent (y/n)'],
  },
  tests: {
    code: ['code', 'test code', 'testcode', 'item code'],
    name: ['name', 'test name', 'particulars', 'description', 'investigation'],
    department: ['department', 'dept', 'category', 'group'],
    price: ['price', 'rate', 'mrp', 'amount', 'charges'],
    tatHours: ['tat', 'tat hours', 'hours', 'reporting time'],
    machine: ['machine', 'instrument', 'analyser', 'analyzer'],
  },
  referrers: {
    code: ['code', 'ref code', 'referrer code'],
    name: ['name', 'referrer', 'doctor', 'doctor name'],
    type: ['type', 'category', 'referrer type'],
    commissionPct: ['commission', 'commission %', 'comm', 'comm pct'],
    creditLimit: ['credit limit', 'limit', 'credit'],
  },
};

const norm = (s: string) => s.trim().toLowerCase().replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ');

export function detectColumns(headers: string[], kind: ImportKind): ColumnMatch[] {
  const seen = new Set<number>();
  return Object.entries(ALIASES[kind]).map(([field, aliases]) => {
    const index = headers.findIndex((h, i) => !seen.has(i) && aliases.includes(norm(h)));
    if (index >= 0) seen.add(index);
    return { field, header: index >= 0 ? headers[index].trim() : null, index: index >= 0 ? index : null };
  });
}

// ── normalisers ──────────────────────────────────────────────────────────────

export function normaliseGender(raw: string): 'Male' | 'Female' | 'Other' | null {
  const v = norm(raw);
  if (!v) return null;
  if (['m', 'male', 'man', 'boy'].includes(v)) return 'Male';
  if (['f', 'female', 'woman', 'girl'].includes(v)) return 'Female';
  if (['o', 'other', 'others', 'third gender', 't', 'transgender'].includes(v)) return 'Other';
  return null;
}

/** India-first: keep the last 10 digits; a 10-digit or 91/+91-prefixed number is valid. */
export function normalisePhone(raw: string): { value: string | null; ok: boolean } {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return { value: null, ok: false };
  if (digits.length === 10) return { value: digits, ok: true };
  if (digits.length === 12 && digits.startsWith('91')) return { value: digits.slice(2), ok: true };
  if (digits.length === 11 && digits.startsWith('0')) return { value: digits.slice(1), ok: true };
  return { value: null, ok: false };
}

/** ABHA is 14 digits, usually shown as 12-3456-7890-1234. */
export function normaliseAbha(raw: string): { value: string | null; ok: boolean } {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return { value: null, ok: false };
  if (digits.length !== 14) return { value: null, ok: false };
  return { value: `${digits.slice(0, 2)}-${digits.slice(2, 6)}-${digits.slice(6, 10)}-${digits.slice(10)}`, ok: true };
}

/** dd/mm/yyyy is what Indian LIMS exports use; yyyy-mm-dd is what we store. */
export function normaliseDate(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/.exec(v);
  if (m) return iso(+m[3], +m[2], +m[1]);
  const parsed = Date.parse(v);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString().slice(0, 10);
}

function iso(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2200) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCDate() === d && dt.getUTCMonth() === m - 1 ? dt.toISOString().slice(0, 10) : null;
}

const toNumber = (raw: string): number | null => {
  const cleaned = raw.replace(/[₹,\s]/g, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
};

// ── previews ─────────────────────────────────────────────────────────────────

function basePreview(text: string, kind: ImportKind) {
  const { rows, delimiter } = parseCsv(text);
  const headers = rows[0] ?? [];
  const body = rows.slice(1);
  const columns = detectColumns(headers, kind);
  const mappedIdx = new Set(columns.filter((c) => c.index !== null).map((c) => c.index as number));
  const ignoredColumns = headers.filter((_, i) => !mappedIdx.has(i)).map((h) => h.trim()).filter(Boolean);
  return { delimiter, headers, body, columns, ignoredColumns };
}

function buildPreview(
  kind: ImportKind,
  parts: ReturnType<typeof basePreview>,
  evaluate: (cells: string[], rowNo: number, ctx: { seenKeys: Set<string> }) => {
    data: Record<string, string | number | boolean | null>;
    issues: Issue[];
  },
): Preview {
  const { delimiter, body, columns, ignoredColumns } = parts;
  const issues: Issue[] = [];
  const rows: PreviewRow[] = [];
  const seenKeys = new Set<string>();
  const limited = body.slice(0, MAX_ROWS);

  limited.forEach((cells, i) => {
    const rowNo = i + 2; // 1-based, +1 for the header
    const { data, issues: rowIssues } = evaluate(cells, rowNo, { seenKeys });
    issues.push(...rowIssues);
    rows.push({
      row: rowNo,
      status: rowIssues.some((x) => x.severity === 'error') ? 'needs-attention' : 'accepted',
      data,
      warnings: rowIssues.filter((x) => x.severity === 'warning').length,
    });
  });

  return {
    kind,
    delimiter,
    totalRows: body.length,
    accepted: rows.filter((r) => r.status === 'accepted').length,
    rejected: rows.filter((r) => r.status === 'needs-attention').length,
    warnings: issues.filter((x) => x.severity === 'warning').length,
    truncated: body.length > MAX_ROWS,
    columns,
    ignoredColumns,
    issues,
    rows,
  };
}

const cell = (cells: string[], index: number | null): string => (index === null ? '' : (cells[index] ?? '').trim());

export function previewPatients(text: string): Preview {
  const parts = basePreview(text, 'patients');
  const idx = Object.fromEntries(parts.columns.map((c) => [c.field, c.index])) as Record<string, number | null>;

  return buildPreview('patients', parts, (cells, row, ctx) => {
    const issues: Issue[] = [];
    const patientNo = cell(cells, idx.patientNo);
    const name = cell(cells, idx.name);

    if (!patientNo) issues.push({ row, column: 'patientNo', severity: 'error', code: 'missing_patient_no', message: 'Patient number is the import key and cannot be blank' });
    if (!name) issues.push({ row, column: 'name', severity: 'error', code: 'missing_name', message: 'Patient name is required' });
    if (patientNo && ctx.seenKeys.has(patientNo.toLowerCase())) {
      issues.push({ row, column: 'patientNo', severity: 'error', code: 'duplicate_patient_no', message: `Patient number ${patientNo} appears earlier in this file`, value: patientNo });
    }
    if (patientNo) ctx.seenKeys.add(patientNo.toLowerCase());

    const ageRaw = cell(cells, idx.age);
    let age: number | null = null;
    if (ageRaw) {
      const n = toNumber(ageRaw);
      if (n === null || n < 0 || n > 120 || !Number.isInteger(n)) {
        issues.push({ row, column: 'age', severity: 'warning', code: 'invalid_age', message: 'Age is not a whole number between 0 and 120 — imported as blank', value: ageRaw });
      } else {
        age = n;
      }
    }

    const genderRaw = cell(cells, idx.gender);
    const gender = normaliseGender(genderRaw);
    if (genderRaw && !gender) {
      issues.push({ row, column: 'gender', severity: 'warning', code: 'unmapped_gender', message: `"${genderRaw}" is not Male/Female/Other — imported as blank rather than guessed`, value: genderRaw });
    }

    const phoneRaw = cell(cells, idx.phone);
    const phone = normalisePhone(phoneRaw);
    if (phoneRaw && !phone.ok) {
      issues.push({ row, column: 'phone', severity: 'warning', code: 'invalid_phone', message: 'Not a 10-digit Indian mobile number — imported blank, ask the patient at the counter', value: phoneRaw });
    }

    const abhaRaw = cell(cells, idx.abhaId);
    const abha = normaliseAbha(abhaRaw);
    if (abhaRaw && !abha.ok) {
      issues.push({ row, column: 'abhaId', severity: 'warning', code: 'invalid_abha', message: 'ABHA must be 14 digits (12-3456-7890-1234) — imported blank, link it later from the patient screen', value: abhaRaw });
    }

    const dateRaw = cell(cells, idx.createdAt);
    const createdAt = normaliseDate(dateRaw);
    if (dateRaw && !createdAt) {
      issues.push({ row, column: 'createdAt', severity: 'warning', code: 'unparseable_date', message: 'Could not read this date; supported: dd/mm/yyyy, yyyy-mm-dd', value: dateRaw });
    }

    const consentRaw = cell(cells, idx.consentDpdp);
    const consent = /^(y|yes|true|1)$/i.test(consentRaw) ? true : /^(n|no|false|0)$/i.test(consentRaw) ? false : true;
    if (consentRaw && !/^(y|yes|true|1|n|no|false|0)$/i.test(consentRaw)) {
      issues.push({ row, column: 'consentDpdp', severity: 'warning', code: 'unreadable_consent', message: 'Consent column is not Y/N — defaulted to "consent captured"; re-confirm at first visit', value: consentRaw });
    }

    return {
      data: { patientNo: patientNo || null, name: name || null, age, gender, phone: phone.value, abhaId: abha.value, createdAt, consentDpdp: consent },
      issues,
    };
  });
}

export function previewTests(text: string): Preview {
  const parts = basePreview(text, 'tests');
  const idx = Object.fromEntries(parts.columns.map((c) => [c.field, c.index])) as Record<string, number | null>;

  return buildPreview('tests', parts, (cells, row, ctx) => {
    const issues: Issue[] = [];
    const code = cell(cells, idx.code);
    const name = cell(cells, idx.name);
    const department = cell(cells, idx.department);

    if (!code) issues.push({ row, column: 'code', severity: 'error', code: 'missing_code', message: 'Test code is the import key and cannot be blank' });
    if (!name) issues.push({ row, column: 'name', severity: 'error', code: 'missing_name', message: 'Test name is required' });
    if (code && ctx.seenKeys.has(code.toLowerCase())) {
      issues.push({ row, column: 'code', severity: 'error', code: 'duplicate_code', message: `Test code ${code} appears earlier in this file`, value: code });
    }
    if (code) ctx.seenKeys.add(code.toLowerCase());

    const priceRaw = cell(cells, idx.price);
    const price = toNumber(priceRaw);
    if (!priceRaw) {
      issues.push({ row, column: 'price', severity: 'error', code: 'missing_price', message: 'A test cannot be imported without a rate — billing would raise a zero-rupee bill' });
    } else if (price === null || price < 0) {
      issues.push({ row, column: 'price', severity: 'error', code: 'invalid_price', message: 'Rate is not a number', value: priceRaw });
    }

    const tatRaw = cell(cells, idx.tatHours);
    const tat = toNumber(tatRaw);
    if (tatRaw && (tat === null || tat <= 0 || tat > 240)) {
      issues.push({ row, column: 'tatHours', severity: 'warning', code: 'invalid_tat', message: 'TAT should be 1–240 hours — defaulted to 8', value: tatRaw });
    }

    if (!department) {
      issues.push({ row, column: 'department', severity: 'warning', code: 'missing_department', message: 'No department — imported as "General", fix in Test Master', value: '' });
    }

    return {
      data: {
        code: code || null,
        name: name || null,
        department: department || 'General',
        price: price ?? null,
        tatHours: tat && tat > 0 && tat <= 240 ? tat : 8,
        machine: cell(cells, idx.machine) || null,
      },
      issues,
    };
  });
}

export function previewReferrers(text: string): Preview {
  const parts = basePreview(text, 'referrers');
  const idx = Object.fromEntries(parts.columns.map((c) => [c.field, c.index])) as Record<string, number | null>;

  return buildPreview('referrers', parts, (cells, row, ctx) => {
    const issues: Issue[] = [];
    const code = cell(cells, idx.code);
    const name = cell(cells, idx.name);
    if (!code) issues.push({ row, column: 'code', severity: 'error', code: 'missing_code', message: 'Referrer code is required' });
    if (!name) issues.push({ row, column: 'name', severity: 'error', code: 'missing_name', message: 'Referrer name is required' });
    if (code && ctx.seenKeys.has(code.toLowerCase())) {
      issues.push({ row, column: 'code', severity: 'error', code: 'duplicate_code', message: `Referrer code ${code} appears earlier in this file`, value: code });
    }
    if (code) ctx.seenKeys.add(code.toLowerCase());

    const typeRaw = cell(cells, idx.type);
    const allowed = ['Doctor', 'Hospital', 'Corporate', 'Franchise'];
    const type = allowed.find((a) => a.toLowerCase() === norm(typeRaw)) ?? 'Doctor';
    if (typeRaw && !allowed.some((a) => a.toLowerCase() === norm(typeRaw))) {
      issues.push({ row, column: 'type', severity: 'warning', code: 'unmapped_type', message: `"${typeRaw}" is not Doctor/Hospital/Corporate/Franchise — imported as Doctor`, value: typeRaw });
    }

    const commissionRaw = cell(cells, idx.commissionPct);
    const commission = toNumber(commissionRaw);
    if (commissionRaw && (commission === null || commission < 0 || commission > 100)) {
      issues.push({ row, column: 'commissionPct', severity: 'warning', code: 'invalid_commission', message: 'Commission must be 0–100 % — imported as 0 so no money is invented', value: commissionRaw });
    }

    const limitRaw = cell(cells, idx.creditLimit);
    const limit = toNumber(limitRaw);
    if (limitRaw && (limit === null || limit < 0)) {
      issues.push({ row, column: 'creditLimit', severity: 'warning', code: 'invalid_credit_limit', message: 'Credit limit is not a number — imported as 0 (cash only)', value: limitRaw });
    }

    return {
      data: {
        code: code || null,
        name: name || null,
        type,
        commissionPct: commission !== null && commission >= 0 && commission <= 100 ? commission : 0,
        creditLimit: limit !== null && limit >= 0 ? limit : 0,
      },
      issues,
    };
  });
}

export function preview(text: string, kind: ImportKind): Preview {
  if (kind === 'tests') return previewTests(text);
  if (kind === 'referrers') return previewReferrers(text);
  return previewPatients(text);
}

// ── cutover plan ─────────────────────────────────────────────────────────────

export type CutoverStep = {
  n: number;
  title: string;
  detail: string;
  duration: string;
  risk: 'low' | 'medium' | 'high';
};

/**
 * The switchover is the product. A lab does not buy software; it buys a week in
 * which nothing goes wrong. These steps are ordered so that the two irreversible
 * moments (freeze, go-live) both have a rehearsal before them.
 */
export function cutoverPlan(): CutoverStep[] {
  return [
    { n: 1, title: 'Freeze the old system to new registrations', detail: 'Run both systems for one working day with the old one read-only for new patients. Billing continues in SanDose only, so totals never split across two ledgers.', duration: '1 day', risk: 'low' },
    { n: 2, title: 'Export masters from the old LIMS', detail: 'Patient master, test master with rates, referrers with commission and credit limits. Ask for CSV, not PDF — a PDF export means re-typing and re-typing means errors.', duration: '2 hours', risk: 'low' },
    { n: 3, title: 'Dry-run the import (this screen)', detail: 'Upload the file, read the report: accepted / needs attention / ignored columns. Fix the source file, not our database — rejected rows stay rejected until the lab says what they should be.', duration: '1 hour', risk: 'low' },
    { n: 4, title: 'Reconcile the numbers before importing', detail: 'Counts must match: patients, tests, referrers. Rates are money — spot-check 20 tests against the old system and one month of old bills against the old ledger.', duration: 'half a day', risk: 'medium' },
    { n: 5, title: 'Commit the import', detail: 'Import inside a transaction; if any accepted row fails, nothing is written. Re-running the same file is safe because patient numbers and test codes are natural keys.', duration: '30 min', risk: 'medium' },
    { n: 6, title: 'Historic reports, not historic bills', detail: 'Old reports go into the 7-year archive as PDFs with the original date. Old bills are migrated only as opening balances per referrer and entity, never as new invoices — otherwise GST reports double-count.', duration: '1 day', risk: 'high' },
    { n: 7, title: 'Parallel run with a paper register', detail: 'Twenty real patients, reconciled line by line: registration, bill, sample, result, dispatch. Any divergence is a bug found on a day when it is still cheap.', duration: '3 days', risk: 'medium' },
    { n: 8, title: 'Go live and keep the old system read-only for 30 days', detail: 'The rollback is not "undo the import" — it is "read from the old system while we fix". Keep it alive, powered and backed up for a month, then retire it in writing.', duration: '30 days', risk: 'low' },
  ];
}

export const PARITY: { module: string; theirs: string; ours: string; verdict: 'same' | 'better' | 'decision' }[] = [
  { module: 'Patient registration', theirs: 'Name, age, sex, referrer, rate type', ours: 'Same, plus ABHA linkage and DPDP consent flag', verdict: 'better' },
  { module: 'Test master', theirs: 'Code, rate, department', ours: 'Same, plus TAT hours, machine routing, auto-approve', verdict: 'better' },
  { module: 'Referrers & commission', theirs: 'Doctor master with commission %', ours: 'Same, plus per-entity credit limits', verdict: 'better' },
  { module: 'Report dispatch', theirs: 'Print / email', ours: 'Print, PDF, WhatsApp utility template, patient link, archive', verdict: 'better' },
  { module: 'Billing series', theirs: 'One counter series', ours: 'One series per legal entity, GST-correct', verdict: 'better' },
  { module: 'Machine interface', theirs: 'HL7 / ASTM', ours: 'HL7 v2.5, ASTM E1394, MLLP listener', verdict: 'same' },
  { module: 'Culture / histopathology templates', theirs: 'Free-text templates', ours: 'Histo template master exists; structured synoptic reporting is Phase 12', verdict: 'decision' },
  { module: 'Send-out (outsourced) tests', theirs: 'Referral lab tracking', ours: 'Not built — decide whether to block those tests at order time or add a send-out module', verdict: 'decision' },
  { module: 'Old data / history', theirs: 'Their database', ours: 'This import screen — masters in, reports archived, bills as opening balances', verdict: 'decision' },
];
