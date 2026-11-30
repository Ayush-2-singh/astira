/**
 * Terminology: the part of FHIR compliance that is bookkeeping, not code.
 *
 * A government consumer does not read "CBC" or "HbA1c" — it reads LOINC codes,
 * and it rejects a lab result whose unit is "gm/dl" instead of UCUM `g/dL`. So
 * every reportable test carries a LOINC panel/item code and every numeric unit
 * carries a UCUM code. This table is the mapping we stand behind; `coverage()`
 * reports what it does and does not cover, honestly, so a "98% mapped" claim on
 * the screen is a computed number rather than a marketing one.
 */

export type TestTerm = {
  /** Internal catalogue name, lower-case match key fragments. */
  match: string[];
  display: string;
  loinc: string;
  specimen: string;
  unit?: string;
  /** Value range that makes a result abnormal, used for the interpretation. */
  low?: number;
  high?: number;
  criticalLow?: number;
  criticalHigh?: number;
};

export type SpecimenTerm = { match: string[]; display: string; snomed: string };

/** LOINC codes for the tests this lab actually reports. */
export const TEST_TERMS: TestTerm[] = [
  { match: ['cbc', 'complete blood count', 'haemogram', 'hemogram'], display: 'CBC panel - Blood by Automated count', loinc: '58410-2', specimen: 'Blood' },
  { match: ['hemoglobin', 'haemoglobin', 'hb'], display: 'Hemoglobin [Mass/volume] in Blood', loinc: '718-7', specimen: 'Blood', unit: 'g/dL', low: 12, high: 17, criticalLow: 7, criticalHigh: 20 },
  { match: ['wbc', 'leukocyte', 'total count'], display: 'Leukocytes [#/volume] in Blood', loinc: '6690-2', specimen: 'Blood', unit: '10*3/uL', low: 4, high: 11, criticalLow: 2, criticalHigh: 30 },
  { match: ['platelet'], display: 'Platelets [#/volume] in Blood', loinc: '777-3', specimen: 'Blood', unit: '10*3/uL', low: 150, high: 410, criticalLow: 50, criticalHigh: 1000 },
  { match: ['hba1c', 'glycated', 'glycosylated'], display: 'Hemoglobin A1c/Hemoglobin.total in Blood', loinc: '4548-4', specimen: 'Blood', unit: '%', low: 4, high: 5.7, criticalHigh: 12 },
  { match: ['fasting glucose', 'glucose fasting', 'fbs'], display: 'Glucose [Mass/volume] in Blood', loinc: '2345-7', specimen: 'Blood', unit: 'mg/dL', low: 70, high: 100, criticalLow: 40, criticalHigh: 500 },
  { match: ['tsh', 'thyrotropin', 'thyroid stimulating'], display: 'Thyrotropin [Units/volume] in Serum or Plasma', loinc: '3016-3', specimen: 'Serum', unit: 'mIU/L', low: 0.4, high: 4.2 },
  { match: ['ft4', 'free t4', 'free thyroxine'], display: 'Thyroxine (T4) free [Mass/volume] in Serum or Plasma', loinc: '3024-7', specimen: 'Serum', unit: 'ng/dL', low: 0.8, high: 1.8 },
  { match: ['cholesterol total', 'total cholesterol'], display: 'Cholesterol [Mass/volume] in Serum or Plasma', loinc: '2093-3', specimen: 'Serum', unit: 'mg/dL', high: 200 },
  { match: ['ldl'], display: 'Cholesterol in LDL [Mass/volume] in Serum or Plasma', loinc: '13457-7', specimen: 'Serum', unit: 'mg/dL', high: 100 },
  { match: ['hdl'], display: 'Cholesterol in HDL [Mass/volume] in Serum or Plasma', loinc: '2085-9', specimen: 'Serum', unit: 'mg/dL', low: 40 },
  { match: ['triglyceride'], display: 'Triglyceride [Mass/volume] in Serum or Plasma', loinc: '2571-8', specimen: 'Serum', unit: 'mg/dL', high: 150 },
  { match: ['creatinine'], display: 'Creatinine [Mass/volume] in Serum or Plasma', loinc: '2160-0', specimen: 'Serum', unit: 'mg/dL', low: 0.6, high: 1.3, criticalHigh: 10 },
  { match: ['alt', 'sgpt', 'alanine'], display: 'Alanine aminotransferase [Enzymatic activity/volume] in Serum or Plasma', loinc: '1742-6', specimen: 'Serum', unit: 'U/L', low: 7, high: 56 },
  { match: ['ast', 'sgot', 'aspartate'], display: 'Aspartate aminotransferase [Enzymatic activity/volume] in Serum or Plasma', loinc: '1920-8', specimen: 'Serum', unit: 'U/L', low: 8, high: 48 },
  { match: ['bilirubin total', 'total bilirubin'], display: 'Bilirubin.total [Mass/volume] in Serum or Plasma', loinc: '1975-2', specimen: 'Serum', unit: 'mg/dL', low: 0.2, high: 1.2 },
  { match: ['crp', 'c-reactive'], display: 'C reactive protein [Mass/volume] in Serum or Plasma', loinc: '1988-5', specimen: 'Serum', unit: 'mg/L', high: 10 },
  { match: ['esr', 'erythrocyte sedimentation'], display: 'Erythrocyte sedimentation rate by Westergren method', loinc: '4537-7', specimen: 'Blood', unit: 'mm/h', high: 20 },
  { match: ['sodium', 'na+'], display: 'Sodium [Moles/volume] in Serum or Plasma', loinc: '2951-2', specimen: 'Serum', unit: 'mmol/L', low: 135, high: 145, criticalLow: 120, criticalHigh: 160 },
  { match: ['potassium', 'k+'], display: 'Potassium [Moles/volume] in Serum or Plasma', loinc: '2823-3', specimen: 'Serum', unit: 'mmol/L', low: 3.5, high: 5.1, criticalLow: 2.5, criticalHigh: 6.5 },
  { match: ['vitamin d', '25-oh', '25 hydroxy'], display: '25-hydroxyvitamin D3 [Mass/volume] in Serum or Plasma', loinc: '14635-7', specimen: 'Serum', unit: 'ng/mL', low: 30, high: 100 },
  { match: ['urine routine', 'urinalysis'], display: 'Urinalysis panel - Urine by Automated count', loinc: '24357-6', specimen: 'Urine' },
  { match: ['pt', 'prothrombin'], display: 'Prothrombin time (PT) in Platelet poor plasma by Coagulation assay', loinc: '5902-2', specimen: 'Plasma', unit: 's', low: 11, high: 13.5 },
  { match: ['hiv', 'anti-hiv'], display: 'HIV 1+2 Ab [Presence] in Serum', loinc: '75622-1', specimen: 'Serum' },
  { match: ['hbsag', 'hepatitis b surface'], display: 'Hepatitis B virus surface Ag [Presence] in Serum', loinc: '5195-3', specimen: 'Serum' },
];

export const SPECIMEN_TERMS: SpecimenTerm[] = [
  { match: ['blood', 'edta', 'whole blood'], display: 'Blood specimen', snomed: '119297000' },
  { match: ['serum'], display: 'Serum specimen', snomed: '119364003' },
  { match: ['plasma'], display: 'Plasma specimen', snomed: '119361006' },
  { match: ['urine'], display: 'Urine specimen', snomed: '122575003' },
  { match: ['swab', 'throat'], display: 'Swab specimen', snomed: '258529004' },
  { match: ['stool'], display: 'Stool specimen', snomed: '119339001' },
  { match: ['sputum'], display: 'Sputum specimen', snomed: '119334006' },
];

/** ICD-10 diagnoses a lab report commonly carries as reasonCode / conclusion. */
export const DIAGNOSIS_TERMS = [
  { match: ['type 2 diabetes', 't2dm', 'diabetes mellitus type 2'], display: 'Type 2 diabetes mellitus without complications', icd10: 'E11.9' },
  { match: ['type 1 diabetes', 't1dm'], display: 'Type 1 diabetes mellitus without complications', icd10: 'E10.9' },
  { match: ['hypertension', 'htn'], display: 'Essential (primary) hypertension', icd10: 'I10' },
  { match: ['anaemia', 'anemia', 'iron deficiency'], display: 'Iron deficiency anaemia, unspecified', icd10: 'D50.9' },
  { match: ['ckd', 'chronic kidney'], display: 'Chronic kidney disease, stage 3 (moderate)', icd10: 'N18.3' },
  { match: ['pneumonia'], display: 'Pneumonia, unspecified organism', icd10: 'J18.9' },
  { match: ['gastritis'], display: 'Gastritis, unspecified', icd10: 'K29.7' },
  { match: ['hypothyroid'], display: 'Hypothyroidism, unspecified', icd10: 'E03.9' },
  { match: ['fever', 'pyrexia'], display: 'Fever, unspecified', icd10: 'R50.9' },
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9+%. ]/g, ' ').replace(/\s+/g, ' ').trim();

/** Best-match a catalogue test name to a LOINC term. Longest match wins. */
export function termForTest(name: string): TestTerm | undefined {
  const n = norm(name);
  if (!n) return undefined;
  let best: TestTerm | undefined;
  let bestLen = 0;
  for (const term of TEST_TERMS) {
    for (const key of term.match) {
      if (n.includes(key) && key.length > bestLen) {
        best = term;
        bestLen = key.length;
      }
    }
  }
  return best;
}

export function termForSpecimen(name: string): SpecimenTerm | undefined {
  const n = norm(name);
  return SPECIMEN_TERMS.find((s) => s.match.some((k) => n.includes(k)));
}

export function diagnosisFor(text?: string) {
  if (!text) return undefined;
  const n = norm(text);
  return DIAGNOSIS_TERMS.find((d) => d.match.some((k) => n.includes(k)));
}

export type InterpretationCode = 'N' | 'L' | 'H' | 'LL' | 'HH' | 'A';

export const INTERPRETATION_DISPLAY: Record<InterpretationCode, string> = {
  N: 'Normal',
  L: 'Low',
  H: 'High',
  LL: 'Critical low',
  HH: 'Critical high',
  A: 'Abnormal',
};

/**
 * Numeric result → interpretation code. Critical limits win over the reference
 * range, which is what a clinician actually needs flagged.
 */
export function interpretValue(value: unknown, term?: TestTerm): InterpretationCode | undefined {
  const n = typeof value === 'number' ? value : Number(value);
  if (!term || !Number.isFinite(n)) return term ? 'A' : undefined;
  if (term.criticalLow !== undefined && n <= term.criticalLow) return 'LL';
  if (term.criticalHigh !== undefined && n >= term.criticalHigh) return 'HH';
  if (term.low !== undefined && n < term.low) return 'L';
  if (term.high !== undefined && n > term.high) return 'H';
  return 'N';
}

/** Reference range as a FHIR `referenceRange` block, when the term has one. */
export function referenceRangeFor(term?: TestTerm) {
  if (!term || (term.low === undefined && term.high === undefined)) return undefined;
  return {
    ...(term.low !== undefined ? { low: { value: term.low, unit: term.unit ?? '', system: 'http://unitsofmeasure.org', code: term.unit ?? '' } } : {}),
    ...(term.high !== undefined ? { high: { value: term.high, unit: term.unit ?? '', system: 'http://unitsofmeasure.org', code: term.unit ?? '' } } : {}),
    ...(term.unit ? { text: `${term.low ?? ''}–${term.high ?? ''} ${term.unit}` } : {}),
  };
}

/** Normalise a human-written unit into UCUM. "gm/dl", "g/dl", "G/DL" → g/dL. */
export function ucumUnit(unit?: string): string | undefined {
  if (!unit) return undefined;
  const key = unit.trim().toLowerCase().replace(/\s+/g, '');
  const table: Record<string, string> = {
    'g/dl': 'g/dL', 'gm/dl': 'g/dL', 'gram/dl': 'g/dL', 'grams/dl': 'g/dL',
    'mg/dl': 'mg/dL', 'mg/l': 'mg/L', 'g/l': 'g/L',
    '10^3/ul': '10*3/uL', '10*3/ul': '10*3/uL', '10^9/l': '10*9/L', '103/ul': '10*3/uL', 'k/ul': '10*3/uL',
    '%': '%', 'iu/l': 'U/L', 'u/l': 'U/L', 'units/l': 'U/L',
    'miu/l': 'mIU/L', 'uiu/ml': 'uIU/mL', 'ng/ml': 'ng/mL', 'ng/dl': 'ng/dL', 'pg/ml': 'pg/mL',
    'mmol/l': 'mmol/L', 'meq/l': 'meq/L', 'mm/h': 'mm/h', 'sec': 's', 'seconds': 's', 's': 's',
    'fl': 'fL', 'pg': 'pg', 'x10^6/ul': '10*6/uL', '10^6/ul': '10*6/uL',
  };
  if (table[key]) return table[key];
  // Already looks like UCUM (mixed case, slash) — keep it.
  if (/^[A-Za-z%][A-Za-z0-9/*^.]*$/.test(unit.trim()) && /[A-Z]/.test(unit.trim())) return unit.trim();
  return undefined;
}

/**
 * Coverage of the catalogue: what percentage of the tests we report carry a
 * LOINC code and a UCUM unit. Reported on the compliance screen verbatim.
 */
export function coverage(testNames: string[]) {
  const rows = testNames.map((name) => {
    const term = termForTest(name);
    const unit = term?.unit ? ucumUnit(term.unit) : undefined;
    return {
      name,
      loinc: term?.loinc,
      display: term?.display,
      specimen: term?.specimen,
      unit,
      // Only tests that declare a unit must resolve one; panels and qualitative
      // assays (HIV, HBsAg) legitimately have none.
      needsUnit: Boolean(term?.unit),
      ok: Boolean(term && (!term.unit || unit)),
    };
  });
  const coded = rows.filter((r) => r.loinc).length;
  const unitReady = rows.filter((r) => !r.needsUnit || r.unit).length;
  return {
    rows,
    total: rows.length,
    loincMapped: coded,
    loincPct: rows.length ? Math.round((coded / rows.length) * 1000) / 10 : 0,
    unitMapped: unitReady,
    unitPct: rows.length ? Math.round((unitReady / rows.length) * 1000) / 10 : 0,
    unmapped: rows.filter((r) => !r.loinc).map((r) => r.name),
  };
}

/** Look a term up by LOINC code (used by the API and the docs). */
export function lookupByLoinc(code: string): TestTerm | undefined {
  return TEST_TERMS.find((t) => t.loinc === code);
}
