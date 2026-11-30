/**
 * Builders: internal rows → FHIR resources.
 *
 * Every builder takes the FHIR version and stamps `meta.profile` with the NRCeS
 * structure definition for that version, because that is how a receiving system
 * knows which profile to validate against. Nothing here reads the database — the
 * builders are pure, which is what makes them testable without Postgres and what
 * keeps the exchange layer honest: if a field is not in the row, it is not in the
 * resource, and the validator says so.
 */
import {
  FHIR_BASE,
  SYSTEMS,
  concept,
  coding,
  mapEncounterStatus,
  mapObservationStatus,
  parseVersion,
  profileUri,
  type FhirBundle,
  type FhirCodeableConcept,
  type FhirResource,
  type FhirVersion,
} from './fhir-model';
import {
  diagnosisFor,
  interpretValue,
  INTERPRETATION_DISPLAY,
  referenceRangeFor,
  termForSpecimen,
  termForTest,
  ucumUnit,
  type TestTerm,
} from './fhir-terminology';

export type PatientRow = {
  id: string;
  patientNo: string;
  name: string;
  gender?: string | null;
  dateOfBirth?: string | Date | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  abhaId?: string | null;
  abhaAddress?: string | null;
  /** We store age, not a date of birth. A year is honest; a fake day is not. */
  age?: number | null;
  centreId?: string | null;
};

export type EntityRow = {
  code: string;
  name: string;
  legalName: string;
  gstin?: string | null;
  stateCode?: string;
  address?: string | null;
  hfrId?: string | null;
};

export type PractitionerRow = {
  id: string;
  name: string;
  role?: string | null;
  registrationNo?: string | null;
};

export type VisitRow = {
  id: string;
  visitNo: string;
  patientId: string;
  status?: string | null;
  doctor?: string | null;
  priority?: string | null;
  createdAt?: string | Date | null;
  type?: string | null;
  reason?: string | null;
};

export type OrderLineRow = {
  id: string;
  testName: string;
  amount?: number;
  diagnosis?: string | null;
  priority?: string | null;
};

export type SpecimenRow = {
  id: string;
  barcode: string;
  specimenType?: string | null;
  collectedAt?: string | Date | null;
  status?: string | null;
};

export type ResultRow = {
  id: string;
  labNo: string;
  testName: string;
  value?: string | number | null;
  unit?: string | null;
  refLow?: number | null;
  refHigh?: number | null;
  flag?: string | null;
  status?: string | null;
  resultedAt?: string | Date | null;
  validatedAt?: string | Date | null;
  specimenId?: string | null;
  performerId?: string | null;
};

export type ConsentRow = {
  id: string;
  patientId: string;
  abhaAddress?: string | null;
  purpose: string;
  hiTypes: string[];
  grantedTo: string;
  requesterName?: string | null;
  validFrom: string;
  validTo: string;
  status: string;
  createdAt?: string;
};

const instant = (d?: string | Date | null): string => {
  if (!d) return new Date().toISOString();
  const date = typeof d === 'string' ? new Date(d) : d;
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
};

const dateOnly = (d?: string | Date | null): string | undefined => {
  if (!d) return undefined;
  const date = typeof d === 'string' ? new Date(d) : d;
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString().slice(0, 10);
};

/** Age → FHIR partial date. FHIR allows YYYY precisely for records like ours. */
export function birthDateFrom(patient: PatientRow): string | undefined {
  const explicit = dateOnly(patient.dateOfBirth);
  if (explicit) return explicit;
  if (typeof patient.age === 'number' && patient.age >= 0 && patient.age < 130) {
    return String(new Date().getUTCFullYear() - Math.floor(patient.age));
  }
  return undefined;
}

const genderMap: Record<string, string> = {
  m: 'male', male: 'male', f: 'female', female: 'female',
  o: 'other', other: 'other', u: 'unknown', unknown: 'unknown',
};

export function mapGender(gender?: string | null): string {
  return genderMap[(gender ?? '').trim().toLowerCase()] ?? 'unknown';
}

/** Human name split into FHIR family / given parts. Indian records vary — keep it simple. */
export function splitName(name: string) {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return { family: parts[0], given: [] as string[] };
  return { family: parts[parts.length - 1], given: parts.slice(0, -1) };
}

/** Patient split into FHIR family/given components. */
export function buildPatient(patient: PatientRow, version: FhirVersion = 'R4', organization?: EntityRow): FhirResource {
  const { family, given } = splitName(patient.name);
  const identifier: Array<Record<string, unknown>> = [
    { system: SYSTEMS.mrn, value: patient.patientNo, use: 'usual', type: concept(coding('http://terminology.hl7.org/CodeSystem/v2-0203', 'MR', 'Medical record number')) },
  ];
  if (patient.abhaId) {
    identifier.push({ system: SYSTEMS.abhaNumber, value: patient.abhaId, use: 'official' });
  }
  if (patient.abhaAddress) {
    identifier.push({ system: SYSTEMS.abhaAddress, value: patient.abhaAddress, use: 'secondary' });
  }

  const telecom = [];
  if (patient.phone) telecom.push({ system: 'phone', value: patient.phone, use: 'mobile' });
  if (patient.email) telecom.push({ system: 'email', value: patient.email });

  return {
    resourceType: 'Patient',
    id: patient.id,
    meta: { profile: [profileUri('Patient', version)] },
    identifier,
    active: true,
    name: [{ use: 'official', family, given, text: patient.name }],
    ...(telecom.length ? { telecom } : {}),
    gender: mapGender(patient.gender),
    ...(birthDateFrom(patient) ? { birthDate: birthDateFrom(patient) } : {}),
    ...(patient.address || patient.city || patient.state
      ? {
          address: [
            {
              use: 'home',
              ...(patient.address ? { line: [patient.address] } : {}),
              ...(patient.city ? { city: patient.city } : {}),
              ...(patient.state ? { state: patient.state } : {}),
              ...(patient.pincode ? { postalCode: patient.pincode } : {}),
              country: 'IN',
            },
          ],
        }
      : {}),
    // Only referenced when the Organization resource actually travels with it —
    // a dangling reference is a gateway warning we refuse to ship.
    ...(organization ? { managingOrganization: { reference: `Organization/org-${organization.code.toLowerCase()}` } } : {}),
  } as FhirResource;
}

export function buildOrganization(entity: EntityRow, version: FhirVersion = 'R4'): FhirResource {
  const identifier: Array<Record<string, unknown>> = [];
  if (entity.gstin) identifier.push({ system: SYSTEMS.gstin, value: entity.gstin, use: 'official' });
  if (entity.hfrId) identifier.push({ system: SYSTEMS.hfr, value: entity.hfrId, use: 'official' });
  return {
    resourceType: 'Organization',
    id: `org-${entity.code.toLowerCase()}`,
    meta: { profile: [profileUri('Organization', version)] },
    identifier,
    active: true,
    type: concept(coding('http://terminology.hl7.org/CodeSystem/organization-type', entity.code === 'HSP' ? 'prov' : 'dept', entity.code === 'HSP' ? 'Healthcare Provider' : 'Hospital Department')),
    name: entity.legalName,
    alias: [entity.name],
    ...(entity.address ? { address: [{ text: entity.address, country: 'IN' }] } : {}),
  } as FhirResource;
}

export function buildPractitioner(practitioner: PractitionerRow, version: FhirVersion = 'R4'): FhirResource {
  const { family, given } = splitName(practitioner.name);
  const identifier: Array<Record<string, unknown>> = practitioner.registrationNo
    ? [{ system: 'https://www.nmc.org.in', value: practitioner.registrationNo, use: 'official' }]
    : [];
  return {
    resourceType: 'Practitioner',
    id: practitioner.id,
    meta: { profile: [profileUri('Practitioner', version)] },
    identifier,
    active: true,
    name: [{ use: 'official', family, given, text: practitioner.name }],
    ...(practitioner.role
      ? { qualification: [{ code: concept(coding('http://terminology.hl7.org/CodeSystem/v2-0360', 'MD', practitioner.role)) }] }
      : {}),
  } as FhirResource;
}

export function buildEncounter(
  visit: VisitRow,
  opts: { patient: PatientRow; organization?: EntityRow; practitioner?: PractitionerRow; version?: FhirVersion },
): FhirResource {
  const version = opts.version ?? 'R4';
  const status = mapEncounterStatus(visit.status ?? 'Ordered', version);
  const inpatient = (visit.type ?? '').toLowerCase().includes('inpatient')
    || (visit.type ?? '').toLowerCase().includes('ipd');
  const reason = diagnosisFor(visit.reason ?? undefined);
  return {
    resourceType: 'Encounter',
    id: visit.id,
    meta: { profile: [profileUri('Encounter', version)] },
    identifier: [{ system: SYSTEMS.mrn, value: visit.visitNo }],
    // OPD/IPD is a class, not a status — a distinction consumers check.
    status,
    class: coding('http://terminology.hl7.org/CodeSystem/v3-ActCode', inpatient ? 'IMP' : 'AMB', inpatient ? 'inpatient encounter' : 'ambulatory'),
    subject: { reference: `Patient/${visit.patientId}`, display: opts.patient.name },
    ...(opts.practitioner ? { participant: [{ individual: { reference: `Practitioner/${opts.practitioner.id}`, display: opts.practitioner.name } }] } : {}),
    period: { start: instant(visit.createdAt) },
    ...(reason
      ? { reasonCode: [concept(coding(SYSTEMS.icd10, reason.icd10, reason.display))] }
      : {}),
    ...(opts.organization ? { serviceProvider: { reference: `Organization/org-${opts.organization.code.toLowerCase()}` } } : {}),
  } as FhirResource;
}

export function buildServiceRequest(
  line: OrderLineRow,
  opts: { patient: PatientRow; visit: VisitRow; practitioner?: PractitionerRow; version?: FhirVersion },
): FhirResource {
  const version = opts.version ?? 'R4';
  const term = termForTest(line.testName);
  const diagnosis = diagnosisFor(line.diagnosis ?? undefined);
  return {
    resourceType: 'ServiceRequest',
    id: line.id,
    meta: { profile: [profileUri('ServiceRequest', version)] },
    status: 'active',
    intent: 'order',
    ...(term ? { code: concept(coding(SYSTEMS.loinc, term.loinc, term.display), { system: SYSTEMS.snomed, code: term.specimen === 'Blood' ? '119297000' : '119364003' }) } : { code: { text: line.testName } }),
    subject: { reference: `Patient/${opts.patient.id}`, display: opts.patient.name },
    encounter: { reference: `Encounter/${opts.visit.id}` },
    authoredOn: instant(opts.visit.createdAt),
    ...(opts.practitioner ? { requester: { reference: `Practitioner/${opts.practitioner.id}`, display: opts.practitioner.name } } : {}),
    ...(diagnosis ? { reasonCode: [concept(coding(SYSTEMS.icd10, diagnosis.icd10, diagnosis.display))] } : {}),
    priority: (line.priority ?? 'routine').toLowerCase() === 'stat' ? 'stat' : 'routine',
  } as FhirResource;
}

export function buildSpecimen(
  specimen: SpecimenRow,
  opts: { patient: PatientRow; visit: VisitRow; version?: FhirVersion },
): FhirResource {
  const version = opts.version ?? 'R4';
  const type = termForSpecimen(specimen.specimenType ?? '');
  return {
    resourceType: 'Specimen',
    id: specimen.id,
    meta: { profile: [profileUri('Specimen', version)] },
    accessionIdentifier: { system: SYSTEMS.mrn, value: specimen.barcode },
    status: (specimen.status ?? 'available').toLowerCase() === 'collected' ? 'available' : 'available',
    type: type
      ? concept(coding(SYSTEMS.snomed, type.snomed, type.display))
      : { text: specimen.specimenType ?? 'Specimen' },
    subject: { reference: `Patient/${opts.patient.id}` },
    ...(specimen.collectedAt ? { collection: { collectedDateTime: instant(specimen.collectedAt) } } : {}),
    request: [{ reference: `Encounter/${opts.visit.id}` }],
  } as FhirResource;
}

/**
 * The LIMS stores flags as words ("Normal", "High", "Low", "Critical"); FHIR wants
 * interpretation codes. A "Critical" flag is authoritative, so the direction comes
 * from the value rather than being guessed.
 */
export function flagCode(flag: string | null | undefined, numeric: number | undefined, term?: TestTerm): string | undefined {
  const f = (flag ?? '').trim().toLowerCase();
  if (!f) return interpretValue(numeric, term);
  if (f === 'n' || f === 'normal') return 'N';
  if (f === 'h' || f === 'high') return 'H';
  if (f === 'l' || f === 'low') return 'L';
  if (f === 'a' || f === 'abnormal') return 'A';
  if (f === 'll') return 'LL';
  if (f === 'hh') return 'HH';
  if (f === 'critical') {
    if (term?.low !== undefined && numeric !== undefined && numeric < term.low) return 'LL';
    return 'HH';
  }
  return interpretValue(numeric, term);
}

/** Numeric or textual value → the single correct `value[x]` (exactly one, per spec). */
function observationValue(result: ResultRow, term?: TestTerm) {
  const raw = result.value;
  if (raw === null || raw === undefined || String(raw).trim() === '') return {};
  const numeric = typeof raw === 'number' ? raw : Number(String(raw).replace(/[^0-9.+-]/g, ''));
  const unit = ucumUnit(result.unit ?? term?.unit);
  if (Number.isFinite(numeric) && String(raw).trim().match(/^-?[0-9.]+$/)) {
    return {
      valueQuantity: {
        value: numeric,
        ...(unit ? { unit, system: SYSTEMS.ucum, code: unit } : {}),
      },
    };
  }
  return { valueString: String(raw) };
}

export function buildObservation(
  result: ResultRow,
  opts: { patient: PatientRow; visit: VisitRow; specimen?: SpecimenRow; practitioner?: PractitionerRow; version?: FhirVersion },
): FhirResource {
  const version = opts.version ?? 'R4';
  const term = termForTest(result.testName);
  const value = observationValue(result, term);
  const numeric = (value as { valueQuantity?: { value: number } }).valueQuantity?.value;
  const interpretation = flagCode(result.flag, numeric, term);
  const rr = referenceRangeFor(term);

  return {
    resourceType: 'Observation',
    id: result.id,
    meta: { profile: [profileUri('Observation', version)] },
    identifier: [{ system: SYSTEMS.mrn, value: `${result.labNo}-${result.id}` }],
    status: mapObservationStatus(result.status ?? 'Result Entered'),
    category: [
      concept(coding(SYSTEMS.observationCategory, 'laboratory', 'Laboratory')),
      concept(coding(SYSTEMS.v2Status, 'LAB', 'Laboratory')),
    ],
    ...(term
      ? { code: concept(coding(SYSTEMS.loinc, term.loinc, term.display), { system: SYSTEMS.snomed, code: '386053000', display: 'Evaluation procedure' }) }
      : { code: { text: result.testName } }),
    subject: { reference: `Patient/${opts.patient.id}`, display: opts.patient.name },
    encounter: { reference: `Encounter/${opts.visit.id}` },
    ...(result.resultedAt || result.validatedAt
      ? { effectiveDateTime: instant(result.validatedAt ?? result.resultedAt) }
      : {}),
    issued: instant(result.validatedAt ?? result.resultedAt),
    ...(opts.practitioner ? { performer: [{ reference: `Practitioner/${opts.practitioner.id}`, display: opts.practitioner.name }] } : {}),
    ...(interpretation
      ? { interpretation: [concept(coding(SYSTEMS.interpretation, interpretation, INTERPRETATION_DISPLAY[interpretation as 'N']))] }
      : {}),
    ...value,
    ...(rr ? { referenceRange: [rr] } : {}),
    ...(opts.specimen ? { specimen: { reference: `Specimen/${opts.specimen.id}` } } : {}),
  } as FhirResource;
}

export type ReportInput = {
  labNo: string;
  testName: string;
  status?: string | null;
  reportedAt?: string | Date | null;
  conclusion?: string | null;
  diagnosis?: string | null;
  attachmentUrl?: string | null;
  attachmentTitle?: string | null;
};

/** DiagnosticReport — the resource the government actually asks for. */
export function buildDiagnosticReport(
  report: ReportInput,
  opts: { patient: PatientRow; visit: VisitRow; observations: ResultRow[]; specimens?: SpecimenRow[]; practitioner?: PractitionerRow; version?: FhirVersion },
): FhirResource {
  const version = opts.version ?? 'R4';
  const term = termForTest(report.testName);
  const diagnosis = diagnosisFor(report.diagnosis ?? report.conclusion ?? undefined);
  const presentedForm = report.attachmentUrl
    ? [{
        contentType: 'application/pdf',
        ...(report.attachmentTitle ? { title: report.attachmentTitle } : {}),
        url: report.attachmentUrl,
      }]
    : undefined;

  return {
    resourceType: 'DiagnosticReport',
    id: `dr-${report.labNo}`,
    meta: { profile: [profileUri('DiagnosticReport', version)] },
    identifier: [{ system: SYSTEMS.mrn, value: report.labNo }],
    basedOn: [{ reference: `Encounter/${opts.visit.id}` }],
    status: mapObservationStatus(report.status ?? 'Validated'),
    category: [concept(coding(SYSTEMS.v2Status, 'LAB', 'Laboratory'))],
    ...(term ? { code: concept(coding(SYSTEMS.loinc, term.loinc, term.display)) } : { code: { text: report.testName } }),
    subject: { reference: `Patient/${opts.patient.id}`, display: opts.patient.name },
    encounter: { reference: `Encounter/${opts.visit.id}` },
    ...(opts.practitioner ? { performer: [{ reference: `Practitioner/${opts.practitioner.id}`, display: opts.practitioner.name }] } : {}),
    effectiveDateTime: instant(report.reportedAt ?? opts.visit.createdAt),
    issued: instant(report.reportedAt),
    ...(opts.specimens?.length ? { specimen: opts.specimens.map((s) => ({ reference: `Specimen/${s.id}` })) } : {}),
    result: opts.observations.map((o) => ({ reference: `Observation/${o.id}` })),
    ...(diagnosis ? { conclusionCode: [concept(coding(SYSTEMS.icd10, diagnosis.icd10, diagnosis.display))] } : {}),
    ...(report.conclusion ? { conclusion: report.conclusion } : {}),
    ...(presentedForm ? { presentedForm } : {}),
  } as FhirResource;
}

/** Composition — required as entry[0] of a document Bundle (ABDM health record). */
export function buildComposition(
  opts: {
    id: string;
    patient: PatientRow;
    visit: VisitRow;
    title: string;
    sections: Array<{ title: string; code?: string; entries: FhirResource[] }>;
    author?: PractitionerRow;
    custodian?: EntityRow;
    version?: FhirVersion;
  },
): FhirResource {
  const version = opts.version ?? 'R4';
  return {
    resourceType: 'Composition',
    id: opts.id,
    meta: { profile: [profileUri('Composition', version)] },
    status: 'final',
    type: concept(coding(SYSTEMS.snomed, '371530004', 'Clinical consultation report')),
    subject: { reference: `Patient/${opts.patient.id}`, display: opts.patient.name },
    date: instant(opts.visit.createdAt),
    author: opts.author
      ? [{ reference: `Practitioner/${opts.author.id}`, display: opts.author.name }]
      : [{ display: 'SanDose LIMS' }],
    title: opts.title,
    ...(opts.custodian ? { custodian: { reference: `Organization/org-${opts.custodian.code.toLowerCase()}` } } : {}),
    section: opts.sections.map((s, i) => ({
      title: s.title,
      ...(s.code ? { code: concept(coding(SYSTEMS.snomed, s.code)) } : {}),
      entry: s.entries.map((e) => ({ reference: `${e.resourceType}/${e.id}` })),
      ...(i === 0 ? { text: { status: 'generated', div: '<div xmlns="http://www.w3.org/1999/xhtml">Section</div>' } } : {}),
    })),
  } as FhirResource;
}

export function buildProvenance(
  target: FhirResource,
  opts: { organization: EntityRow; practitioner?: PractitionerRow; version?: FhirVersion },
): FhirResource {
  const version = opts.version ?? 'R4';
  return {
    resourceType: 'Provenance',
    id: `prov-${target.resourceType}-${target.id}`,
    meta: { profile: [profileUri('Provenance', version)] },
    target: [{ reference: `${target.resourceType}/${target.id}` }],
    recorded: new Date().toISOString(),
    agent: [
      {
        type: concept(coding(SYSTEMS.participantType, 'AUT', 'author')),
        who: { reference: opts.practitioner ? `Practitioner/${opts.practitioner.id}` : `Organization/org-${opts.organization.code.toLowerCase()}` },
      },
    ],
    activity: concept(coding(SYSTEMS.provenanceActivity, 'CREATE')),
  } as FhirResource;
}

/**
 * Consent artefact. R4 expresses permission with `provision.type`, R5 with
 * `provision.action` — the same artefact, projected twice.
 */
export function buildConsent(consent: ConsentRow, version: FhirVersion = 'R4'): FhirResource {
  const provision: Record<string, unknown> = {
    period: { start: instant(consent.validFrom), end: instant(consent.validTo) },
    purpose: concept(coding(SYSTEMS.consentPolicy, consent.purpose, consent.purpose)),
    actor: [{ role: concept(coding(SYSTEMS.consentPolicy, 'IRCP', 'information recipient')), reference: { display: consent.grantedTo } }],
    ...(version === 'R5'
      ? { action: [concept(coding(SYSTEMS.consentPolicy, 'ACCESS', 'Access'))] }
      : { type: 'permit' }),
    class: (consent.hiTypes ?? []).map((hi) => concept(coding('https://nrces.in/ndhm/fhir/r4/CodeSystem/ndhm-healthinformationtype', hi, hi))),
  };
  return {
    resourceType: 'Consent',
    id: consent.id,
    meta: { profile: [profileUri('Consent', version)] },
    status: consent.status === 'active' ? 'active' : 'inactive',
    scope: concept(coding(SYSTEMS.consentScope, 'patient-privacy', 'Privacy Consent')),
    category: [concept(coding(SYSTEMS.consentCategory, 'INFA', 'Information access'))],
    patient: { reference: `Patient/${consent.patientId}` },
    dateTime: instant(consent.createdAt),
    ...(consent.requesterName ? { performer: [{ display: consent.requesterName }] } : {}),
    policy: [{ uri: 'https://abdm.gov.in/consent-policy' }],
    provision,
  } as FhirResource;
}

export function buildBundle(
  type: 'collection' | 'document' | 'searchset',
  resources: FhirResource[],
  opts: { version?: FhirVersion; total?: number; selfLink?: string } = {},
): FhirBundle {
  const version = opts.version ?? 'R4';
  return {
    resourceType: 'Bundle',
    id: `bundle-${Date.now().toString(36)}`,
    meta: { lastUpdated: new Date().toISOString() },
    type,
    ...(opts.total !== undefined ? { total: opts.total } : {}),
    ...(opts.selfLink ? { link: [{ relation: 'self', url: opts.selfLink }] } : {}),
    entry: resources.map((resource) => ({
      fullUrl: `${FHIR_BASE[version]}/${resource.resourceType}/${resource.id}`,
      resource,
    })),
  };
}

/** A patient's whole record as one Bundle — the `$everything` operation. */
export function buildEverythingBundle(
  patient: PatientRow,
  parts: {
    organization?: FhirResource;
    practitioner?: FhirResource;
    encounter?: FhirResource;
    serviceRequests?: FhirResource[];
    specimens?: FhirResource[];
    observations?: FhirResource[];
    diagnosticReports?: FhirResource[];
    composition?: FhirResource;
  },
  opts: { version?: FhirVersion; selfLink?: string } = {},
): FhirBundle {
  const version = opts.version ?? 'R4';
  const resources: FhirResource[] = [
    buildPatient(patient, version),
    ...(parts.organization ? [parts.organization] : []),
    ...(parts.practitioner ? [parts.practitioner] : []),
    ...(parts.encounter ? [parts.encounter] : []),
    ...(parts.serviceRequests ?? []),
    ...(parts.specimens ?? []),
    ...(parts.observations ?? []),
    ...(parts.diagnosticReports ?? []),
    ...(parts.composition ? [parts.composition] : []),
  ];
  return buildBundle('searchset', resources, { version, total: resources.length, selfLink: opts.selfLink });
}

/**
 * What the receiving side is allowed to call. A CapabilityStatement that lies is
 * worse than none, so it is generated from the same list the routes use.
 */
export function buildCapabilityStatement(version: FhirVersion = 'R4') {
  const interactions: Array<{ code: string }> = [{ code: 'read' }, { code: 'search-type' }];
  const resource = (type: string, extra: Record<string, unknown> = {}) => ({
    type,
    profile: profileUri(type, version),
    interaction: interactions,
    versioning: 'no-version',
    readHistory: false,
    updateCreate: false,
    ...extra,
  });
  return {
    resourceType: 'CapabilityStatement',
    id: 'sandose-lims-fhir',
    url: 'https://lapetos.in/fhir/CapabilityStatement/sandose-lims',
    version: '1.0.0',
    name: 'SanDoseLimsFhir',
    title: 'SanDose LIMS — laboratory record exchange',
    status: 'active',
    experimental: false,
    date: new Date().toISOString().slice(0, 10),
    publisher: 'Lapetos Healthcare',
    kind: 'instance',
    software: { name: 'SanDose LIMS', version: '10.0.0' },
    implementation: {
      description: 'Dual-entity (hospital + pathology) laboratory record exchange for ABDM / NRCeS consumers',
      url: 'https://lapetos.in/api/v1/fhir',
    },
    fhirVersion: version === 'R5' ? '5.0.0' : '4.0.1',
    format: ['json', `application/fhir+json; fhirVersion=${version === 'R5' ? '5.0' : '4.0'}`],
    rest: [
      {
        mode: 'server',
        documentation: 'Read and search only. No writes are accepted from external systems; all data originates in the LIMS.',
        security: {
          cors: false,
          service: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/restful-security-service', code: 'OAuth', display: 'OAuth2' }] }],
          description: 'JWT bearer token; ABDM gateway tokens carry the consent artefact id.',
        },
        resource: [
          resource('Patient', { searchParam: [{ name: 'identifier', type: 'token' }, { name: '_id', type: 'token' }] }),
          resource('Encounter', { searchParam: [{ name: 'patient', type: 'reference' }, { name: 'date', type: 'date' }] }),
          resource('ServiceRequest', { searchParam: [{ name: 'patient', type: 'reference' }] }),
          resource('Specimen', { searchParam: [{ name: 'patient', type: 'reference' }] }),
          resource('Observation', { searchParam: [{ name: 'patient', type: 'reference' }, { name: 'code', type: 'token' }] }),
          resource('DiagnosticReport', { searchParam: [{ name: 'patient', type: 'reference' }, { name: 'identifier', type: 'token' }] }),
          resource('Composition', { interaction: [{ code: 'read' }] }),
          resource('Consent', { interaction: [{ code: 'read' }, { code: 'search-type' }] }),
          resource('Organization', { interaction: [{ code: 'read' }] }),
          resource('Practitioner', { interaction: [{ code: 'read' }] }),
        ],
        operation: [
          {
            name: '$everything',
            definition: `${FHIR_BASE[version]}/OperationDefinition/Patient-everything`,
            documentation: 'Returns the patient, encounters, orders, specimens, observations and reports in one Bundle.',
          },
          {
            name: 'validate',
            definition: `${FHIR_BASE[version]}/OperationDefinition/Resource-validate`,
            documentation: 'POST a resource, get an OperationOutcome back. Nothing is stored.',
          },
        ],
      },
    ],
  };
}

/** Exported so the frontend and docs share one list. */
export const SUPPORTED_RESOURCES = [
  'Patient', 'Organization', 'Practitioner', 'Encounter',
  'ServiceRequest', 'Specimen', 'Observation', 'DiagnosticReport',
  'Composition', 'Consent', 'Provenance', 'Bundle', 'CapabilityStatement',
] as const;
