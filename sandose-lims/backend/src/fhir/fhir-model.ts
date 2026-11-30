/**
 * FHIR R4 / R5 exchange model.
 *
 * The website has to hand data to the government (ABDM / NDHM, NRCeS profiles,
 * insurer and public-health requests). Those consumers speak HL7 FHIR, and the
 * binding version today is **R4** — ABDM publishes R4 profiles and NRCeS
 * structure definitions are R4. R5 is supported so a future gateway does not
 * force a rewrite, but it is a *projection* of the same internal data, never a
 * second source of truth.
 *
 * So: one internal model, two version-aware projections, one validator that
 * knows the difference. `VERSION_DELTAS` below is the whole reason this file
 * exists — the places where R4 and R5 genuinely disagree are listed once, in
 * data, and both the builders and the validator read from it.
 */

export type FhirVersion = 'R4' | 'R5';

export const FHIR_VERSIONS: FhirVersion[] = ['R4', 'R5'];

export const FHIR_BASE: Record<FhirVersion, string> = {
  R4: 'http://hl7.org/fhir/R4',
  R5: 'http://hl7.org/fhir/R5',
};

export function parseVersion(value?: string): FhirVersion {
  const v = (value ?? 'r4').toUpperCase();
  return v === 'R5' ? 'R5' : 'R4';
}

/** Code systems. Getting these URIs wrong is the single most common rejection. */
export const SYSTEMS = {
  /** Billing / medical record number issued by us. */
  mrn: 'https://lapetos.in/fhir/sid/mrn',
  /** ABHA number (14-digit, formerly health ID). */
  abhaNumber: 'https://healthid.ndhm.gov.in',
  /** ABHA address (PHR address, `name@abdm`). */
  abhaAddress: 'https://abdm.gov.in/abha-address',
  /** ABDM facility / HFR id. */
  hfr: 'https://facility.abdm.gov.in',
  gstin: 'https://www.gst.gov.in/identification/gstin',
  loinc: 'http://loinc.org',
  snomed: 'http://snomed.info/sct',
  icd10: 'http://hl7.org/fhir/sid/icd-10',
  ucum: 'http://unitsofmeasure.org',
  observationCategory: 'http://terminology.hl7.org/CodeSystem/observation-category',
  v2Status: 'http://terminology.hl7.org/CodeSystem/v2-0074',
  interpretation: 'http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation',
  consentScope: 'http://terminology.hl7.org/CodeSystem/consentscope',
  consentCategory: 'http://terminology.hl7.org/CodeSystem/consentcategorycodes',
  consentPolicy: 'http://terminology.hl7.org/CodeSystem/v3-ActCode',
  provenanceActivity: 'http://terminology.hl7.org/CodeSystem/v3-DataOperation',
  participantType: 'http://terminology.hl7.org/CodeSystem/v3-ParticipationType',
  contactPoint: 'http://terminology.hl7.org/CodeSystem/contact-point-system',
  addressUse: 'http://hl7.org/fhir/address-use',
  identifierUse: 'http://hl7.org/fhir/identifier-use',
} as const;

/** ABDM health-information types. A consent names the ones it covers. */
export const HI_TYPES = [
  'OPConsultation',
  'DiagnosticReport',
  'DischargeSummary',
  'Prescription',
  'ImmunizationRecord',
  'WellnessRecord',
  'HealthDocumentRecord',
] as const;

export type HiType = (typeof HI_TYPES)[number];

/** Consent purpose codes (ABDM / DPDP lawful purposes). */
export const PURPOSE_CODES = [
  { code: 'CAREMGT', display: 'Care management' },
  { code: 'BTG', display: 'Break the glass (emergency)' },
  { code: 'PUBHLTH', display: 'Public health' },
  { code: 'HPAYMT', display: 'Healthcare payment' },
  { code: 'DSRCH', display: 'Disease specific research' },
  { code: 'PATRQT', display: 'Self-requested' },
  { code: 'TREAT', display: 'Treatment' },
] as const;

/** NRCeS / ABDM structure definitions we claim conformance to. */
export function profileUri(resource: string, version: FhirVersion): string {
  const v = version.toLowerCase();
  return `https://nrces.in/ndhm/fhir/${v}/StructureDefinition/${resource}`;
}

export type VersionDelta = {
  element: string;
  r4: string;
  r5: string;
  /** How this code base handles the difference. */
  handling: string;
};

/**
 * The R4 → R5 differences that actually affect this data set. Everything not
 * listed here is identical in both releases for our resources.
 */
export const VERSION_DELTAS: VersionDelta[] = [
  {
    element: 'Encounter.status',
    r4: 'planned · arrived · triaged · in-progress · onleave · finished · cancelled · entered-in-error · unknown',
    r5: 'planned · in-progress · on-hold · discharged · completed · cancelled · discontinued · entered-in-error · unknown',
    handling:
      'Internal visit statuses map per version: Collected → in-progress in both; Dispatched/Verified → finished (R4) / completed (R5); "arrived"/"triaged" are only emitted for R4 because R5 removed them.',
  },
  {
    element: 'Observation.status',
    r4: 'registered · preliminary · final · amended · corrected · cancelled · entered-in-error · unknown',
    r5: 'same value set (no change)',
    handling: 'Emitted identically; the validator still checks it per version.',
  },
  {
    element: 'Bundle.type',
    r4: 'document · message · transaction · … · collection · searchset',
    r5: 'same, plus subscription-notification',
    handling: 'Only document / collection / searchset are emitted, which both releases accept.',
  },
  {
    element: 'Consent.provision',
    r4: 'provision.type = permit | deny',
    r5: 'provision.action = access | … (type deprecated)',
    handling:
      'Consent artefacts are projected as provision.type in R4 and provision.action in R5, from the same stored artefact.',
  },
  {
    element: 'DiagnosticReport.issued',
    r4: 'instant, 1..1',
    r5: 'instant, 1..1 (unchanged)',
    handling: 'Always emitted as a full ISO instant, never a bare date.',
  },
  {
    element: 'MedicationRequest / Subscription',
    r4: 'MedicationRequest is the prescription resource; Subscription is criteria-based',
    r5: 'MedicationRequest.dispenseRequest unchanged; Subscription is topic-based (SubscriptionTopic)',
    handling:
      'Not emitted yet. When prescriptions go out, MedicationRequest is safe in both; the R5 subscription topic model must be used for ABDM callbacks.',
  },
];

/** Internal visit status → version-specific Encounter.status. */
export function mapEncounterStatus(internal: string, version: FhirVersion): string {
  const key = (internal ?? '').trim().toLowerCase();
  if (version === 'R5') {
    switch (key) {
      case 'ordered':
      case 'registered':
        return 'planned';
      case 'collected':
      case 'in process':
      case 'in-process':
      case 'result entered':
      case 'validated':
        return 'in-progress';
      case 'dispatched':
      case 'verified':
      case 'finished':
        return 'completed';
      case 'cancelled':
        return 'cancelled';
      case 'arrived':
      case 'triaged':
        // Removed by R5 — collapse to the nearest surviving concept.
        return 'in-progress';
      default:
        return 'unknown';
    }
  }
  switch (key) {
    case 'ordered':
    case 'registered':
      return 'planned';
    case 'arrived':
      return 'arrived';
    case 'triaged':
      return 'triaged';
    case 'collected':
    case 'in process':
    case 'in-process':
    case 'result entered':
    case 'validated':
      return 'in-progress';
    case 'dispatched':
    case 'verified':
    case 'completed':
      return 'finished';
    case 'cancelled':
      return 'cancelled';
    default:
      return 'unknown';
  }
}

/** Allowed values, per version, for validation. */
export const ENCOUNTER_STATUSES: Record<FhirVersion, string[]> = {
  R4: ['planned', 'arrived', 'triaged', 'in-progress', 'onleave', 'finished', 'cancelled', 'entered-in-error', 'unknown'],
  R5: ['planned', 'in-progress', 'on-hold', 'discharged', 'completed', 'cancelled', 'discontinued', 'entered-in-error', 'unknown'],
};

export const OBSERVATION_STATUSES: Record<FhirVersion, string[]> = {
  R4: ['registered', 'preliminary', 'final', 'amended', 'corrected', 'cancelled', 'entered-in-error', 'unknown'],
  R5: ['registered', 'preliminary', 'final', 'amended', 'corrected', 'cancelled', 'entered-in-error', 'unknown'],
};

export const DIAGNOSTIC_REPORT_STATUSES: Record<FhirVersion, string[]> = {
  R4: ['registered', 'partial', 'preliminary', 'final', 'amended', 'corrected', 'appended', 'cancelled', 'entered-in-error', 'unknown'],
  R5: ['registered', 'partial', 'preliminary', 'final', 'amended', 'corrected', 'appended', 'cancelled', 'entered-in-error', 'unknown'],
};

export const BUNDLE_TYPES: Record<FhirVersion, string[]> = {
  R4: ['document', 'message', 'transaction', 'transaction-response', 'batch', 'batch-response', 'history', 'searchset', 'collection'],
  R5: [
    'document', 'message', 'transaction', 'transaction-response', 'batch', 'batch-response',
    'history', 'searchset', 'collection', 'subscription-notification',
  ],
};

/** Internal result status → Observation.status. */
export function mapObservationStatus(internal: string): string {
  switch ((internal ?? '').trim().toLowerCase()) {
    case 'validated':
    case 'dispatched':
    case 'final':
      return 'final';
    case 'result entered':
    case 'provisional':
      return 'preliminary';
    case 'corrected':
      return 'corrected';
    case 'cancelled':
      return 'cancelled';
    default:
      return 'unknown';
  }
}

export type FhirCoding = { system: string; code: string; display?: string };
export type FhirCodeableConcept = { coding: FhirCoding[]; text?: string };
export type FhirReference = { reference: string; display?: string; type?: string };
export type FhirIdentifier = {
  use?: string;
  type?: FhirCodeableConcept;
  system: string;
  value: string;
};
export type FhirIssue = {
  severity: 'error' | 'warning' | 'information';
  code: string;
  expression: string;
  diagnostics: string;
};

export type FhirBundleEntry = {
  fullUrl?: string;
  resource: FhirResource;
  search?: { mode?: string };
};

export type FhirBundle = {
  resourceType: 'Bundle';
  id?: string;
  meta?: { lastUpdated?: string };
  type: string;
  total?: number;
  link?: Array<{ relation: string; url: string }>;
  entry?: FhirBundleEntry[];
};

export type FhirResource = {
  resourceType: string;
  id?: string;
  meta?: { profile?: string[]; versionId?: string; lastUpdated?: string };
  [key: string]: unknown;
};

export function coding(system: string, code: string, display?: string): FhirCoding {
  return display ? { system, code, display } : { system, code };
}

export function concept(...codes: Array<FhirCoding | undefined>): FhirCodeableConcept {
  const coding = codes.filter(Boolean) as FhirCoding[];
  return { coding };
}

/** Plain-text rendering used by the "what the government sees" panel. */
export function describeConcept(c: FhirCodeableConcept | undefined): string {
  if (!c) return '—';
  return c.coding[0]?.display ?? c.coding[0]?.code ?? c.text ?? '—';
}

export const round = (n: number, places = 2) => Math.round((n + Number.EPSILON) * 10 ** places) / 10 ** places;
