/**
 * Client-side FHIR projection (demo mode).
 *
 * The screen has to work without a backend — that is a standing rule for this
 * app — so the interchange layer is mirrored here. It is deliberately the *same*
 * shape as the server (`backend/src/fhir/*`): same resource builders, same
 * version deltas, same validation rules. When the API is connected the screens
 * swap to it; the JSON you see in demo mode is what the API returns.
 */

export type FhirVersion = "R4" | "R5";

export const SYSTEMS = {
  mrn: "https://lapetos.in/fhir/sid/mrn",
  abhaNumber: "https://healthid.ndhm.gov.in",
  abhaAddress: "https://abdm.gov.in/abha-address",
  gstin: "https://www.gst.gov.in/identification/gstin",
  loinc: "http://loinc.org",
  snomed: "http://snomed.info/sct",
  icd10: "http://hl7.org/fhir/sid/icd-10",
  ucum: "http://unitsofmeasure.org",
  interpretation: "http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation",
  observationCategory: "http://terminology.hl7.org/CodeSystem/observation-category",
  v2Status: "http://terminology.hl7.org/CodeSystem/v2-0074",
} as const;

export const profileUri = (resource: string, version: FhirVersion) =>
  `https://nrces.in/ndhm/fhir/${version.toLowerCase()}/StructureDefinition/${resource}`;

export const PURPOSE_CODES = [
  { code: "CAREMGT", display: "Care management" },
  { code: "BTG", display: "Break the glass (emergency)" },
  { code: "PUBHLTH", display: "Public health" },
  { code: "HPAYMT", display: "Healthcare payment" },
  { code: "DSRCH", display: "Disease specific research" },
  { code: "PATRQT", display: "Self-requested" },
  { code: "TREAT", display: "Treatment" },
] as const;

export const HI_TYPES = [
  "OPConsultation",
  "DiagnosticReport",
  "DischargeSummary",
  "Prescription",
  "ImmunizationRecord",
  "WellnessRecord",
  "HealthDocumentRecord",
] as const;

export const ENCOUNTER_STATUSES: Record<FhirVersion, string[]> = {
  R4: ["planned", "arrived", "triaged", "in-progress", "onleave", "finished", "cancelled", "entered-in-error", "unknown"],
  R5: ["planned", "in-progress", "on-hold", "discharged", "completed", "cancelled", "discontinued", "entered-in-error", "unknown"],
};

export const VERSION_DELTAS = [
  {
    element: "Encounter.status",
    r4: "… arrived · triaged · finished …",
    r5: "… in-progress · completed · discharged …",
    handling: "Visit status translated per version; R5 no longer has 'finished'",
  },
  {
    element: "Consent.provision",
    r4: "provision.type = permit",
    r5: "provision.action = access",
    handling: "Same artefact, projected twice",
  },
  {
    element: "Bundle.type",
    r4: "… collection · searchset",
    r5: "same + subscription-notification",
    handling: "Only document / collection / searchset emitted, valid in both",
  },
  {
    element: "Observation.status",
    r4: "registered · preliminary · final …",
    r5: "same value set",
    handling: "No translation needed",
  },
];

/** Internal visit status → version-specific Encounter.status (mirrors the server). */
export function mapEncounterStatus(internal: string, version: FhirVersion): string {
  const key = (internal ?? "").trim().toLowerCase();
  if (version === "R5") {
    if (["ordered", "registered"].includes(key)) return "planned";
    if (["collected", "in process", "in-process", "result entered", "validated", "arrived", "triaged"].includes(key)) return "in-progress";
    if (["dispatched", "verified", "finished", "completed"].includes(key)) return "completed";
    if (key === "cancelled") return "cancelled";
    return "unknown";
  }
  if (["ordered", "registered"].includes(key)) return "planned";
  if (key === "arrived") return "arrived";
  if (key === "triaged") return "triaged";
  if (["collected", "in process", "in-process", "result entered", "validated"].includes(key)) return "in-progress";
  if (["dispatched", "verified", "completed", "finished"].includes(key)) return "finished";
  if (key === "cancelled") return "cancelled";
  return "unknown";
}

// ── Terminology (the slice the demo reports) ────────────────────────────────

export type TestTerm = {
  key: string;
  display: string;
  loinc: string;
  specimen: string;
  unit?: string;
  low?: number;
  high?: number;
  criticalLow?: number;
  criticalHigh?: number;
};

export const TEST_TERMS: TestTerm[] = [
  { key: "CBC", display: "CBC panel - Blood by Automated count", loinc: "58410-2", specimen: "Blood" },
  { key: "Hemoglobin", display: "Hemoglobin [Mass/volume] in Blood", loinc: "718-7", specimen: "Blood", unit: "g/dL", low: 12, high: 17, criticalLow: 7 },
  { key: "WBC", display: "Leukocytes [#/volume] in Blood", loinc: "6690-2", specimen: "Blood", unit: "10*3/uL", low: 4, high: 11, criticalHigh: 30 },
  { key: "Platelet", display: "Platelets [#/volume] in Blood", loinc: "777-3", specimen: "Blood", unit: "10*3/uL", low: 150, high: 410 },
  { key: "HbA1c", display: "Hemoglobin A1c/Hemoglobin.total in Blood", loinc: "4548-4", specimen: "Blood", unit: "%", low: 4, high: 5.7 },
  { key: "TSH", display: "Thyrotropin [Units/volume] in Serum or Plasma", loinc: "3016-3", specimen: "Serum", unit: "mIU/L", low: 0.4, high: 4.2 },
  { key: "Creatinine", display: "Creatinine [Mass/volume] in Serum or Plasma", loinc: "2160-0", specimen: "Serum", unit: "mg/dL", low: 0.6, high: 1.3 },
  { key: "Cholesterol", display: "Cholesterol [Mass/volume] in Serum or Plasma", loinc: "2093-3", specimen: "Serum", unit: "mg/dL", high: 200 },
  { key: "HIV", display: "HIV 1+2 Ab [Presence] in Serum", loinc: "75622-1", specimen: "Serum" },
];

export const DIAGNOSIS_TERMS = [
  { key: "Type 2 diabetes", display: "Type 2 diabetes mellitus without complications", icd10: "E11.9" },
  { key: "Hypertension", display: "Essential (primary) hypertension", icd10: "I10" },
  { key: "Iron deficiency anaemia", display: "Iron deficiency anaemia, unspecified", icd10: "D50.9" },
  { key: "CKD stage 3", display: "Chronic kidney disease, stage 3 (moderate)", icd10: "N18.3" },
  { key: "Hypothyroidism", display: "Hypothyroidism, unspecified", icd10: "E03.9" },
  { key: "Fever", display: "Fever, unspecified", icd10: "R50.9" },
];

export const termForTest = (name: string): TestTerm | undefined => {
  const n = name.toLowerCase();
  return TEST_TERMS.find((t) => n.includes(t.key.toLowerCase())) ?? undefined;
};

export type InterpretationCode = "N" | "L" | "H" | "LL" | "HH" | "A";
export const INTERPRETATION_DISPLAY: Record<InterpretationCode, string> = {
  N: "Normal", L: "Low", H: "High", LL: "Critical low", HH: "Critical high", A: "Abnormal",
};

export function interpretValue(value: number, term?: TestTerm): InterpretationCode | undefined {
  if (!term || !Number.isFinite(value)) return undefined;
  if (term.criticalLow !== undefined && value <= term.criticalLow) return "LL";
  if (term.criticalHigh !== undefined && value >= term.criticalHigh) return "HH";
  if (term.low !== undefined && value < term.low) return "L";
  if (term.high !== undefined && value > term.high) return "H";
  return "N";
}

// ── Resource builders ───────────────────────────────────────────────────────

export type FhirResource = { resourceType: string; id?: string; [key: string]: unknown };

export type DemoPatient = {
  id: string;
  patientNo: string;
  name: string;
  gender: string;
  birthDate?: string;
  age?: number;
  phone?: string;
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  abhaId?: string;
  abhaAddress?: string;
};

export type DemoVisit = {
  id: string;
  visitNo: string;
  labNo: string;
  status: string;
  type: string;
  doctor: string;
  createdAt: string;
  reason?: string;
};

export type DemoResult = {
  id: string;
  testName: string;
  value: string;
  unit?: string;
  flag?: "Normal" | "High" | "Low" | "Critical";
  status?: string;
  validatedAt?: string;
};

const coding = (system: string, code: string, display?: string) => (display ? { system, code, display } : { system, code });
const concept = (...c: ReturnType<typeof coding>[]) => ({ coding: c });
const splitName = (name: string) => {
  const parts = name.trim().split(/\s+/);
  return parts.length === 1
    ? { family: parts[0], given: [] as string[] }
    : { family: parts[parts.length - 1], given: parts.slice(0, -1) };
};
const genderCode = (g: string) => {
  const k = g.toLowerCase();
  return k.startsWith("m") ? "male" : k.startsWith("f") ? "female" : "other";
};

export function buildPatient(p: DemoPatient, version: FhirVersion, orgCode = "HSP"): FhirResource {
  const { family, given } = splitName(p.name);
  const identifier: Array<Record<string, unknown>> = [
    { system: SYSTEMS.mrn, value: p.patientNo, use: "usual" },
  ];
  if (p.abhaId) identifier.push({ system: SYSTEMS.abhaNumber, value: p.abhaId, use: "official" });
  if (p.abhaAddress) identifier.push({ system: SYSTEMS.abhaAddress, value: p.abhaAddress, use: "secondary" });
  return {
    resourceType: "Patient",
    id: p.id,
    meta: { profile: [profileUri("Patient", version)] },
    identifier,
    active: true,
    name: [{ use: "official", family, given, text: p.name }],
    ...(p.phone ? { telecom: [{ system: "phone", value: p.phone, use: "mobile" }] } : {}),
    gender: genderCode(p.gender),
    ...(p.birthDate || p.age ? { birthDate: p.birthDate ?? String(new Date().getFullYear() - (p.age ?? 30)) } : {}),
    ...(p.address || p.city
      ? {
          address: [
            {
              use: "home",
              ...(p.address ? { line: [p.address] } : {}),
              ...(p.city ? { city: p.city } : {}),
              ...(p.state ? { state: p.state } : {}),
              ...(p.pincode ? { postalCode: p.pincode } : {}),
              country: "IN",
            },
          ],
        }
      : {}),
    managingOrganization: { reference: `Organization/org-${orgCode.toLowerCase()}` },
  } as FhirResource;
}

export function buildEncounter(visit: DemoVisit, patient: DemoPatient, version: FhirVersion): FhirResource {
  return {
    resourceType: "Encounter",
    id: visit.id,
    meta: { profile: [profileUri("Encounter", version)] },
    identifier: [{ system: SYSTEMS.mrn, value: visit.visitNo }],
    status: mapEncounterStatus(visit.status, version),
    class: coding("http://terminology.hl7.org/CodeSystem/v3-ActCode", visit.type === "Inpatient" ? "IMP" : "AMB", visit.type),
    subject: { reference: `Patient/${patient.id}`, display: patient.name },
    participant: [{ individual: { display: visit.doctor } }],
    period: { start: new Date(visit.createdAt).toISOString() },
    serviceProvider: { reference: "Organization/org-hsp" },
  } as FhirResource;
}

export function buildObservation(result: DemoResult, patient: DemoPatient, visit: DemoVisit, version: FhirVersion): FhirResource {
  const term = termForTest(result.testName);
  const numeric = Number(String(result.value).replace(/[^0-9.+-]/g, ""));
  const isNumeric = Number.isFinite(numeric) && /^-?[0-9.]+$/.test(String(result.value).trim());
  const interpretation =
    result.flag === "Critical"
      ? term?.low !== undefined && numeric < term.low
        ? "LL"
        : "HH"
      : result.flag === "High"
        ? "H"
        : result.flag === "Low"
          ? "L"
          : result.flag === "Normal"
            ? "N"
            : interpretValue(numeric, term);
  return {
    resourceType: "Observation",
    id: result.id,
    meta: { profile: [profileUri("Observation", version)] },
    status: "final",
    category: [concept(coding(SYSTEMS.observationCategory, "laboratory", "Laboratory"))],
    ...(term
      ? { code: concept(coding(SYSTEMS.loinc, term.loinc, term.display)) }
      : { code: { text: result.testName } }),
    subject: { reference: `Patient/${patient.id}`, display: patient.name },
    encounter: { reference: `Encounter/${visit.id}` },
    effectiveDateTime: new Date(result.validatedAt ?? visit.createdAt).toISOString(),
    issued: new Date(result.validatedAt ?? visit.createdAt).toISOString(),
    ...(interpretation
      ? { interpretation: [concept(coding(SYSTEMS.interpretation, interpretation, INTERPRETATION_DISPLAY[interpretation as InterpretationCode]))] }
      : {}),
    ...(isNumeric
      ? { valueQuantity: { value: numeric, ...(term?.unit || result.unit ? { unit: term?.unit ?? result.unit, system: SYSTEMS.ucum, code: term?.unit ?? result.unit } : {}) } }
      : { valueString: String(result.value) }),
    ...(term?.low !== undefined || term?.high !== undefined
      ? {
          referenceRange: [
            {
              ...(term.low !== undefined ? { low: { value: term.low, unit: term.unit, system: SYSTEMS.ucum, code: term.unit } } : {}),
              ...(term.high !== undefined ? { high: { value: term.high, unit: term.unit, system: SYSTEMS.ucum, code: term.unit } } : {}),
              text: `${term.low ?? ""}–${term.high ?? ""} ${term.unit ?? ""}`.trim(),
            },
          ],
        }
      : {}),
  } as FhirResource;
}

export function buildDiagnosticReport(
  visit: DemoVisit,
  patient: DemoPatient,
  observations: FhirResource[],
  version: FhirVersion,
): FhirResource {
  const panel = termForTest("CBC");
  return {
    resourceType: "DiagnosticReport",
    id: `dr-${visit.labNo}`,
    meta: { profile: [profileUri("DiagnosticReport", version)] },
    identifier: [{ system: SYSTEMS.mrn, value: visit.labNo }],
    status: "final",
    category: [concept(coding(SYSTEMS.v2Status, "LAB", "Laboratory"))],
    code: concept(coding(SYSTEMS.loinc, panel?.loinc ?? "58410-2", panel?.display ?? "Laboratory panel")),
    subject: { reference: `Patient/${patient.id}`, display: patient.name },
    encounter: { reference: `Encounter/${visit.id}` },
    effectiveDateTime: new Date(visit.createdAt).toISOString(),
    issued: new Date().toISOString(),
    result: observations.map((o) => ({ reference: `Observation/${o.id}` })),
    presentedForm: [{ contentType: "application/pdf", title: `Report ${visit.labNo}`, url: `https://lapetos.in/reports/${visit.labNo}.pdf` }],
    conclusion: "Microcytic hypochromic anaemia — correlate clinically",
  } as FhirResource;
}

export function buildComposition(visit: DemoVisit, patient: DemoPatient, observations: FhirResource[], version: FhirVersion): FhirResource {
  return {
    resourceType: "Composition",
    id: `comp-${visit.visitNo}`,
    meta: { profile: [profileUri("Composition", version)] },
    status: "final",
    type: concept(coding(SYSTEMS.snomed, "371530004", "Clinical consultation report")),
    subject: { reference: `Patient/${patient.id}`, display: patient.name },
    date: new Date(visit.createdAt).toISOString(),
    author: [{ display: visit.doctor }],
    title: `Laboratory record — ${visit.visitNo}`,
    custodian: { reference: "Organization/org-hsp" },
    section: [
      {
        title: "Results",
        code: concept(coding(SYSTEMS.snomed, "30954-2")),
        entry: observations.map((o) => ({ reference: `Observation/${o.id}` })),
      },
    ],
  } as FhirResource;
}

export function buildOrganization(version: FhirVersion): FhirResource {
  return {
    resourceType: "Organization",
    id: "org-hsp",
    meta: { profile: [profileUri("Organization", version)] },
    identifier: [
      { system: SYSTEMS.gstin, value: "36AABCH1234M1ZQ", use: "official" },
      { system: "https://facility.abdm.gov.in", value: "IN2910000123", use: "official" },
    ],
    active: true,
    name: "Lapetos Healthcare Pvt Ltd",
    alias: ["Lapetos Hospital"],
    address: [{ text: "Jubilee Hills, Hyderabad 500033", city: "Hyderabad", state: "Telangana", country: "IN" }],
  } as FhirResource;
}

export function buildPractitioner(version: FhirVersion): FhirResource {
  return {
    resourceType: "Practitioner",
    id: "prac-1",
    meta: { profile: [profileUri("Practitioner", version)] },
    identifier: [{ system: "https://www.nmc.org.in", value: "TSMC-45120", use: "official" }],
    active: true,
    name: [{ use: "official", family: "Rao", given: ["Anjali"], text: "Dr Anjali Rao" }],
  } as FhirResource;
}

export function buildSpecimen(visit: DemoVisit, patient: DemoPatient, version: FhirVersion): FhirResource {
  return {
    resourceType: "Specimen",
    id: `spec-${visit.labNo}`,
    meta: { profile: [profileUri("Specimen", version)] },
    accessionIdentifier: { system: SYSTEMS.mrn, value: `BC-${visit.labNo}` },
    status: "available",
    type: concept(coding(SYSTEMS.snomed, "119297000", "Blood specimen")),
    subject: { reference: `Patient/${patient.id}` },
    collection: { collectedDateTime: new Date(visit.createdAt).toISOString() },
    request: [{ reference: `Encounter/${visit.id}` }],
  } as FhirResource;
}

export function buildServiceRequest(result: DemoResult, visit: DemoVisit, patient: DemoPatient, version: FhirVersion): FhirResource {
  const term = termForTest(result.testName);
  return {
    resourceType: "ServiceRequest",
    id: `sr-${result.id}`,
    meta: { profile: [profileUri("ServiceRequest", version)] },
    status: "active",
    intent: "order",
    ...(term ? { code: concept(coding(SYSTEMS.loinc, term.loinc, term.display)) } : { code: { text: result.testName } }),
    subject: { reference: `Patient/${patient.id}`, display: patient.name },
    encounter: { reference: `Encounter/${visit.id}` },
    authoredOn: new Date(visit.createdAt).toISOString(),
    ...(visit.reason ? { reasonCode: [concept(coding(SYSTEMS.icd10, "D50.9", "Iron deficiency anaemia, unspecified"))] } : {}),
    priority: "routine",
  } as FhirResource;
}

export type DemoConsent = {
  id: string;
  patientId: string;
  patientName: string;
  purpose: string;
  hiTypes: string[];
  grantedTo: string;
  validFrom: string;
  validTo: string;
  status: "Active" | "Revoked" | "Expired";
};

export function buildConsent(c: DemoConsent, version: FhirVersion): FhirResource {
  return {
    resourceType: "Consent",
    id: c.id,
    meta: { profile: [profileUri("Consent", version)] },
    status: c.status === "Active" ? "active" : "inactive",
    scope: concept(coding("http://terminology.hl7.org/CodeSystem/consentscope", "patient-privacy", "Privacy Consent")),
    category: [concept(coding("http://terminology.hl7.org/CodeSystem/consentcategorycodes", "INFA", "Information access"))],
    patient: { reference: `Patient/${c.patientId}`, display: c.patientName },
    dateTime: new Date(c.validFrom).toISOString(),
    policy: [{ uri: "https://abdm.gov.in/consent-policy" }],
    provision: {
      ...(version === "R5"
        ? { action: [concept(coding("http://terminology.hl7.org/CodeSystem/v3-ActCode", "ACCESS", "Access"))] }
        : { type: "permit" }),
      period: { start: new Date(c.validFrom).toISOString(), end: new Date(c.validTo).toISOString() },
      purpose: concept(coding("http://terminology.hl7.org/CodeSystem/v3-ActCode", c.purpose, c.purpose)),
      actor: [{ role: concept(coding("http://terminology.hl7.org/CodeSystem/v3-ActCode", "IRCP", "information recipient")), reference: { display: c.grantedTo } }],
      class: c.hiTypes.map((h) => concept(coding("https://nrces.in/ndhm/fhir/r4/CodeSystem/ndhm-healthinformationtype", h, h))),
    },
  } as FhirResource;
}

export function buildBundle(
  type: "collection" | "document" | "searchset",
  resources: FhirResource[],
  version: FhirVersion,
): FhirResource {
  return {
    resourceType: "Bundle",
    id: `bundle-${type}`,
    type,
    total: resources.length,
    entry: resources.map((r) => ({
      fullUrl: `http://hl7.org/fhir/${version}/${r.resourceType}/${r.id}`,
      resource: r,
    })),
  } as FhirResource;
}

export function buildCapabilityStatement(version: FhirVersion): FhirResource {
  return {
    resourceType: "CapabilityStatement",
    id: "sandose-lims-fhir",
    name: "SanDoseLimsFhir",
    title: "SanDose LIMS — laboratory record exchange",
    status: "active",
    fhirVersion: version === "R5" ? "5.0.0" : "4.0.1",
    format: ["json", `application/fhir+json; fhirVersion=${version === "R5" ? "5.0" : "4.0"}`],
    implementation: { description: "Dual-entity laboratory record exchange for ABDM / NRCeS consumers", url: "https://lapetos.in/api/v1/fhir" },
    rest: [
      {
        mode: "server",
        security: { service: [{ coding: [{ system: "http://terminology.hl7.org/CodeSystem/restful-security-service", code: "OAuth" }] }] },
        resource: ["Patient", "Encounter", "ServiceRequest", "Specimen", "Observation", "DiagnosticReport", "Composition", "Consent", "Organization", "Practitioner"].map((type) => ({
          type,
          profile: profileUri(type, version),
          interaction: [{ code: "read" }, { code: "search-type" }],
        })),
        operation: [{ name: "$everything" }, { name: "validate" }],
      },
    ],
  } as FhirResource;
}

// ── Validation (same rules as the server, condensed) ───────────────────────

export type FhirIssue = {
  severity: "error" | "warning" | "information";
  code: string;
  expression: string;
  diagnostics: string;
};

export type CheckResult = { valid: boolean; version: FhirVersion; issues: FhirIssue[]; errors: number; warnings: number };

const ISO_DATE = /^\d{4}(-\d{2}(-\d{2})?)?$/;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

export function validate(resource: FhirResource, version: FhirVersion): CheckResult {
  const issues: FhirIssue[] = [];
  const err = (expression: string, diagnostics: string, code = "required") =>
    issues.push({ severity: "error", code, expression, diagnostics });
  const warn = (expression: string, diagnostics: string) =>
    issues.push({ severity: "warning", code: "business-rule", expression, diagnostics });

  const type = resource.resourceType;
  if (!type) err("resourceType", "resourceType is required");

  // Bundles and the CapabilityStatement are not profiled by NRCeS — warning
  // about them would be noise on every clean export.
  if (!["CapabilityStatement", "Bundle"].includes(type) && !(resource.meta as { profile?: string[] } | undefined)?.profile?.length) {
    warn(`${type}.meta.profile`, "No NRCeS profile stamped — a gateway cannot tell which definition to validate against");
  }

  if (type === "Patient") {
    const names = resource.name as Array<{ family?: string; text?: string }> | undefined;
    if (!names?.length) err("Patient.name", "Patient.name is required");
    if (!resource.gender) err("Patient.gender", "Patient.gender is required");
    if (resource.birthDate && !ISO_DATE.test(String(resource.birthDate))) err("Patient.birthDate", "birthDate must be YYYY, YYYY-MM or YYYY-MM-DD");
    if (!resource.birthDate) warn("Patient.birthDate", "No date of birth — ABDM linkage usually needs one");
  }

  if (type === "Encounter") {
    const status = String(resource.status ?? "");
    if (!status) err("Encounter.status", "Encounter.status is required");
    else if (!ENCOUNTER_STATUSES[version].includes(status)) {
      err("Encounter.status", `"${status}" is not a valid Encounter.status in ${version}. ${version === "R4" ? "Use 'finished', not 'completed'." : "Use 'completed', not 'finished'."}`, "code-invalid");
    }
    if (!resource.class) err("Encounter.class", "Encounter.class is required (AMB / IMP)");
    if (!resource.subject) err("Encounter.subject", "Encounter.subject is required — an encounter with no patient is orphaned");
  }

  if (type === "Observation") {
    const values = Object.keys(resource).filter((k) => k.startsWith("value") && k !== "valueSet");
    if (values.length > 1) err("Observation.value[x]", `Exactly one value[x] is allowed, found ${values.join(" + ")}`);
    if (values.length === 0) warn("Observation.value[x]", "No value yet — acceptable only for a pending result");
    const code = resource.code as { coding?: Array<{ system?: string; code?: string }>; text?: string } | undefined;
    if (!code) err("Observation.code", "Observation.code is required");
    else if (!code.coding?.some((c) => c.system === SYSTEMS.loinc)) {
      warn("Observation.code", "No LOINC coding — a consumer cannot match this result to its own catalogue");
    }
    if (!resource.subject) err("Observation.subject", "Observation.subject is required");
    const q = resource.valueQuantity as { value?: number; code?: string; system?: string } | undefined;
    if (q && typeof q.value !== "number") err("Observation.valueQuantity.value", "valueQuantity.value must be a number");
    if (q && !q.code) warn("Observation.valueQuantity.code", "No UCUM code — 'g/dL' is display text, the code is what is compared");
    if (q && !q.system) warn("Observation.valueQuantity.system", "No unit system — UCUM is expected");
    if (resource.issued && !ISO_INSTANT.test(String(resource.issued))) err("Observation.issued", "issued must be a full instant");
  }

  if (type === "DiagnosticReport") {
    if (!resource.issued) err("DiagnosticReport.issued", "issued is required");
    else if (!ISO_INSTANT.test(String(resource.issued))) err("DiagnosticReport.issued", "issued must be a full instant, not a date");
    if (!resource.subject) err("DiagnosticReport.subject", "DiagnosticReport.subject is required");
    if (!resource.code) err("DiagnosticReport.code", "DiagnosticReport.code is required");
    if (!Array.isArray(resource.result) || (resource.result as unknown[]).length === 0) {
      warn("DiagnosticReport.result", "No observations linked — a report with no results is a cover letter");
    }
  }

  if (type === "Consent") {
    if (!["active", "inactive"].includes(String(resource.status))) err("Consent.status", "Consent.status must be active or inactive", "code-invalid");
    const provision = resource.provision as { type?: string; action?: unknown[]; period?: { start?: string; end?: string } } | undefined;
    if (!provision) err("Consent.provision", "Consent.provision is required");
    else {
      if (!provision.type && !provision.action) err("Consent.provision", "A provision needs type (R4) or action (R5), otherwise it permits nothing");
      if (provision.period?.start && provision.period?.end && new Date(provision.period.end) <= new Date(provision.period.start)) {
        err("Consent.provision.period", "The consent ends before it starts");
      }
    }
    if (!resource.patient) err("Consent.patient", "Consent.patient is required");
  }

  if (type === "Composition") {
    if (!resource.title) err("Composition.title", "Composition.title is required");
    if (!Array.isArray(resource.section) || (resource.section as unknown[]).length === 0) {
      err("Composition.section", "A Composition needs at least one section");
    }
    if (!resource.author) err("Composition.author", "Composition.author is required");
  }

  if (type === "Bundle") {
    const entries = (resource.entry ?? []) as Array<{ fullUrl?: string; resource?: FhirResource }>;
    if (!entries.length) err("Bundle.entry", "A Bundle with no entries tells the consumer nothing");
    const refs = new Set(entries.map((e) => `${e.resource?.resourceType}/${e.resource?.id}`));
    entries.forEach((entry, i) => {
      const inner = validate(entry.resource as FhirResource, version);
      inner.issues.forEach((issue) => issues.push({ ...issue, expression: `Bundle.entry[${i}].resource.${issue.expression}` }));
    });
    if (resource.type === "document" && entries[0]?.resource?.resourceType !== "Composition") {
      err("Bundle.entry[0].resource", "A document Bundle must start with a Composition");
    }
    if (resource.type === "document" && !entries.some((e) => e.resource?.resourceType === "Patient")) {
      warn("Bundle.entry", "Document Bundle has no Patient — the consumer cannot file it");
    }
    // Reference integrity, one level deep.
    for (const entry of entries) {
      const walk = (node: unknown) => {
        if (Array.isArray(node)) return node.forEach(walk);
        if (node && typeof node === "object") {
          const ref = (node as { reference?: string }).reference;
          if (typeof ref === "string" && ref.includes("/") && !ref.startsWith("http") && !ref.startsWith("urn:")) {
            if (!refs.has(ref)) warn(`Bundle.entry.reference`, `Reference ${ref} does not resolve inside this Bundle`);
          }
          Object.values(node as Record<string, unknown>).forEach(walk);
        }
      };
      walk(entry.resource);
    }
  }

  if (type === "Organization" && !resource.name) err("Organization.name", "Organization.name is required");

  const errors = issues.filter((i) => i.severity === "error").length;
  const warnings = issues.filter((i) => i.severity === "warning").length;
  return { valid: errors === 0, version, issues, errors, warnings };
}

export function validateBothVersions(resource: FhirResource) {
  const r4 = validate(resource, "R4");
  const r5 = validate(resource, "R5");
  return {
    r4,
    r5,
    portable: r4.valid && r5.valid,
    onlyR4: r4.issues.filter((i) => i.severity === "error").map((i) => i.expression).filter((e) => !r5.issues.some((x) => x.severity === "error" && x.expression === e)),
    onlyR5: r5.issues.filter((i) => i.severity === "error").map((i) => i.expression).filter((e) => !r4.issues.some((x) => x.severity === "error" && x.expression === e)),
  };
}
