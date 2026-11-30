/**
 * A small, honest FHIR validator.
 *
 * This is not the HL7 Java validator and it does not pretend to be. It checks the
 * rules that actually cause rejections at a gateway: required elements, code
 * values that differ between releases, reference integrity inside a Bundle, the
 * exactly-one `value[x]` rule, `meta.profile` presence, identifier systems, and
 * the document-Bundle shape (Composition first).
 *
 * The important design choice: results come back as an **OperationOutcome** with
 * `severity` / `code` / `expression`, i.e. the same shape a real FHIR server
 * returns, so the UI can show them and a client can branch on them.
 */
import {
  BUNDLE_TYPES,
  DIAGNOSTIC_REPORT_STATUSES,
  ENCOUNTER_STATUSES,
  OBSERVATION_STATUSES,
  PURPOSE_CODES,
  SYSTEMS,
  parseVersion,
  type FhirBundle,
  type FhirIssue,
  type FhirResource,
  type FhirVersion,
} from './fhir-model';

export type ValidationResult = {
  valid: boolean;
  version: FhirVersion;
  resourceType: string;
  issues: FhirIssue[];
  counts: { error: number; warning: number; information: number };
  operationOutcome: FhirResource;
};

const err = (expression: string, diagnostics: string, code = 'required'): FhirIssue => ({
  severity: 'error', code, expression, diagnostics,
});
const warn = (expression: string, diagnostics: string, code = 'business-rule'): FhirIssue => ({
  severity: 'warning', code, expression, diagnostics,
});
const info = (expression: string, diagnostics: string, code = 'informational'): FhirIssue => ({
  severity: 'information', code, expression, diagnostics,
});

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const nonEmptyString = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
// FHIR permits partial dates: YYYY, YYYY-MM, YYYY-MM-DD. Enforcing a full date
// would force us to invent a day for records that only carry an age.
const ISO_DATE = /^\d{4}(-\d{2}(-\d{2})?)?$/;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/** Reference targets collected from a bundle, for integrity checks. */
function bundleTargets(bundle: FhirBundle): { refs: Set<string>; ids: Set<string> } {
  const refs = new Set<string>();
  const ids = new Set<string>();
  for (const entry of bundle.entry ?? []) {
    const r = entry?.resource;
    if (!r?.resourceType) continue;
    refs.add(`${r.resourceType}/${r.id}`);
    ids.add(String(r.id));
    if (entry.fullUrl) refs.add(entry.fullUrl);
    if (entry.fullUrl?.startsWith('urn:uuid:')) refs.add(`${r.resourceType}/${r.id}`);
  }
  return { refs, ids };
}

/** Every `reference` string anywhere in the resource, with its path. */
function collectReferences(node: unknown, path: string, out: Array<{ path: string; reference: string }> = []) {
  if (Array.isArray(node)) {
    node.forEach((item, i) => collectReferences(item, `${path}[${i}]`, out));
    return out;
  }
  if (isObject(node)) {
    if (nonEmptyString(node.reference)) out.push({ path: `${path}.reference`, reference: node.reference });
    for (const [key, value] of Object.entries(node)) {
      if (key === 'contained') continue;
      collectReferences(value, path ? `${path}.${key}` : key, out);
    }
  }
  return out;
}

function requireString(resource: Record<string, unknown>, field: string, issues: FhirIssue[], path = '') {
  if (!nonEmptyString(resource[field])) {
    issues.push(err(`${resource.resourceType}${path}.${field}`, `${field} is required (1..1)`));
  }
}

function requireCode(resource: Record<string, unknown>, field: string, allowed: string[], issues: FhirIssue[], version: FhirVersion) {
  const value = resource[field];
  if (!nonEmptyString(value)) {
    issues.push(err(`${resource.resourceType}.${field}`, `${field} is required`));
    return;
  }
  if (!allowed.includes(value)) {
    issues.push(
      err(
        `${resource.resourceType}.${field}`,
        `"${value}" is not a valid ${resource.resourceType}.${field} in ${version}. Allowed: ${allowed.join(', ')}`,
        'code-invalid',
      ),
    );
  }
}

function checkProfile(resource: Record<string, unknown>, issues: FhirIssue[]) {
  // Bundles and CapabilityStatements are not profiled by NRCeS.
  if (['Bundle', 'CapabilityStatement'].includes(String(resource.resourceType))) return;
  const meta = resource.meta as { profile?: unknown } | undefined;
  if (!meta?.profile || !Array.isArray(meta.profile) || meta.profile.length === 0) {
    issues.push(warn(`${resource.resourceType}.meta.profile`, 'No meta.profile — a gateway cannot tell which NRCeS/ABDM profile to validate against', 'structure'));
  }
}

function checkIdentifiers(resource: Record<string, unknown>, issues: FhirIssue[]) {
  const identifiers = resource.identifier;
  if (!Array.isArray(identifiers)) return;
  identifiers.forEach((id, i) => {
    if (!isObject(id)) return;
    if (!nonEmptyString(id.system)) issues.push(err(`${resource.resourceType}.identifier[${i}].system`, 'identifier.system is required — a value without a system is not a compilable identifier'));
    if (!nonEmptyString(id.value)) issues.push(err(`${resource.resourceType}.identifier[${i}].value`, 'identifier.value is required'));
  });
}

function checkPatient(r: Record<string, unknown>, issues: FhirIssue[]) {
  const names = r.name;
  if (!Array.isArray(names) || names.length === 0) {
    issues.push(err('Patient.name', 'Patient.name is required (1..*)'));
  } else {
    const n = names[0] as Record<string, unknown>;
    if (!nonEmptyString(n.family) && !nonEmptyString(n.text)) {
      issues.push(warn('Patient.name[0].family', 'No family name and no text — the receiving UI may show an empty name'));
    }
  }
  const gender = r.gender;
  if (!nonEmptyString(gender)) {
    issues.push(err('Patient.gender', 'Patient.gender is required'));
  } else if (!['male', 'female', 'other', 'unknown'].includes(gender)) {
    issues.push(err('Patient.gender', `"${gender}" is not an administrative gender code`, 'code-invalid'));
  }
  if (r.birthDate !== undefined) {
    if (!nonEmptyString(r.birthDate) || !ISO_DATE.test(r.birthDate)) {
      issues.push(err('Patient.birthDate', 'birthDate must be a date (YYYY, YYYY-MM or YYYY-MM-DD)'));
    }
  } else {
    issues.push(warn('Patient.birthDate', 'No date of birth — ABDM linkage usually needs one'));
  }
  checkIdentifiers(r, issues);
}

function checkEncounter(r: Record<string, unknown>, issues: FhirIssue[], version: FhirVersion) {
  requireCode(r, 'status', ENCOUNTER_STATUSES[version], issues, version);
  const cls = r.class as { code?: string; system?: string } | undefined;
  if (!cls || !nonEmptyString(cls.code)) issues.push(err('Encounter.class', 'Encounter.class is required (AMB / IMP / EMER)'));
  if (!isObject(r.subject)) issues.push(err('Encounter.subject', 'Encounter.subject is required — an encounter without a patient is orphaned'));
  const period = r.period as { start?: string } | undefined;
  if (period?.start && !ISO_INSTANT.test(period.start)) {
    issues.push(warn('Encounter.period.start', 'period.start should be a full ISO instant'));
  }
}

function checkObservation(r: Record<string, unknown>, issues: FhirIssue[], version: FhirVersion) {
  requireCode(r, 'status', OBSERVATION_STATUSES[version], issues, version);
  if (!isObject(r.subject)) issues.push(err('Observation.subject', 'Observation.subject is required'));
  const code = r.code as { coding?: Array<{ system?: string; code?: string }>; text?: string } | undefined;
  if (!code) {
    issues.push(err('Observation.code', 'Observation.code is required'));
  } else if (code.coding?.length) {
    if (!code.coding.some((c) => c.system === SYSTEMS.loinc)) {
      issues.push(warn('Observation.code.coding', 'No LOINC coding — a consumer cannot match this result to its own catalogue'));
    }
    code.coding.forEach((c, i) => {
      if (!nonEmptyString(c?.code)) issues.push(err(`Observation.code.coding[${i}].code`, 'coding.code is required alongside coding.system'));
    });
  } else if (nonEmptyString(code.text)) {
    issues.push(warn('Observation.code', 'Text-only code — a consumer cannot match this result to its own catalogue without LOINC'));
  } else {
    issues.push(err('Observation.code', 'Either a coding or text is required'));
  }

  const valueKeys = Object.keys(r).filter((k) => k.startsWith('value') && k !== 'valueSet');
  if (valueKeys.length === 0) {
    issues.push(warn('Observation.value[x]', 'No value — acceptable only for a cancelled or pending result'));
  }
  if (valueKeys.length > 1) {
    issues.push(err('Observation.value[x]', `Exactly one value[x] is allowed, found ${valueKeys.join(' + ')}`));
  }
  const q = r.valueQuantity as { value?: number; unit?: string; system?: string; code?: string } | undefined;
  if (q) {
    if (typeof q.value !== 'number' || !Number.isFinite(q.value)) issues.push(err('Observation.valueQuantity.value', 'valueQuantity.value must be a number'));
    if (!nonEmptyString(q.unit)) issues.push(warn('Observation.valueQuantity.unit', 'No human unit — the report will show a bare number'));
    if (!q.system) issues.push(warn('Observation.valueQuantity.system', 'No unit system — UCUM is expected'));
    if (!q.code) issues.push(warn('Observation.valueQuantity.code', 'No UCUM code — "g/dL" is display text, the code is what is compared'));
  }
  const rr = r.referenceRange;
  if (Array.isArray(rr)) {
    rr.forEach((range, i) => {
      const low = (range as { low?: { value?: number } }).low?.value;
      const high = (range as { high?: { value?: number } }).high?.value;
      if (typeof low === 'number' && typeof high === 'number' && low > high) {
        issues.push(err(`Observation.referenceRange[${i}]`, 'Reference range low is greater than high'));
      }
    });
  }
  const issued = r.issued;
  if (issued !== undefined && (!nonEmptyString(issued) || !ISO_INSTANT.test(issued))) {
    issues.push(err('Observation.issued', 'issued must be a full ISO instant'));
  }
}

function checkDiagnosticReport(r: Record<string, unknown>, issues: FhirIssue[], version: FhirVersion) {
  requireCode(r, 'status', DIAGNOSTIC_REPORT_STATUSES[version], issues, version);
  requireString(r, 'issued', issues);
  const issued = r.issued;
  if (nonEmptyString(issued) && !ISO_INSTANT.test(issued)) {
    issues.push(err('DiagnosticReport.issued', 'issued must be a full ISO instant, not a date'));
  }
  if (!isObject(r.subject)) issues.push(err('DiagnosticReport.subject', 'DiagnosticReport.subject is required'));
  if (!isObject(r.code)) issues.push(err('DiagnosticReport.code', 'DiagnosticReport.code is required'));
  const result = r.result;
  if (Array.isArray(result)) {
    result.forEach((ref, i) => {
      if (!isObject(ref) || !nonEmptyString((ref as { reference?: string }).reference)) {
        issues.push(err(`DiagnosticReport.result[${i}]`, 'result entries must be references to Observation'));
      }
    });
  } else {
    issues.push(warn('DiagnosticReport.result', 'No result references — a report with no observations is a cover letter'));
  }
}

function checkConsent(r: Record<string, unknown>, issues: FhirIssue[]) {
  if (!['active', 'inactive'].includes(String(r.status))) {
    issues.push(err('Consent.status', 'Consent.status must be active or inactive', 'code-invalid'));
  }
  if (!isObject(r.patient)) issues.push(err('Consent.patient', 'Consent.patient is required'));
  const provision = r.provision as Record<string, unknown> | undefined;
  if (!provision) {
    issues.push(err('Consent.provision', 'Consent.provision is required'));
    return;
  }
  if (!provision.type && !provision.action) {
    issues.push(err('Consent.provision', 'A provision needs type (R4) or action (R5) — otherwise it permits nothing'));
  }
  const period = provision.period as { start?: string; end?: string } | undefined;
  if (period?.start && period?.end && new Date(period.end) <= new Date(period.start)) {
    issues.push(err('Consent.provision.period', 'Consent end date must be after the start date'));
  }
  const purpose = provision.purpose as { coding?: Array<{ code?: string }> } | undefined;
  const code = purpose?.coding?.[0]?.code;
  if (code && !PURPOSE_CODES.some((p) => p.code === code)) {
    issues.push(warn('Consent.provision.purpose', `"${code}" is not an ABDM purpose code`, 'code-invalid'));
  }
}

/**
 * Validate one resource, or a Bundle (which also validates every entry and the
 * references between them).
 */
export function validateResource(input: unknown, versionArg?: string | FhirVersion): ValidationResult {
  const version = parseVersion(typeof versionArg === 'string' ? versionArg : undefined);
  const issues: FhirIssue[] = [];

  if (!isObject(input)) {
    issues.push(err('resource', 'A FHIR resource is an object'));
    return finish('Unknown', version, issues);
  }
  const resourceType = String(input.resourceType ?? '');
  if (!nonEmptyString(resourceType)) {
    issues.push(err('resourceType', 'resourceType is required and is the first field a consumer reads'));
    return finish('Unknown', version, issues);
  }
  checkProfile(input, issues);

  switch (resourceType) {
    case 'Patient':
      checkPatient(input, issues);
      break;
    case 'Encounter':
      checkEncounter(input, issues, version);
      break;
    case 'Observation':
      checkObservation(input, issues, version);
      break;
    case 'DiagnosticReport':
      checkDiagnosticReport(input, issues, version);
      break;
    case 'Consent':
      checkConsent(input, issues);
      break;
    case 'ServiceRequest':
      requireCode(input, 'status', ['draft', 'active', 'on-hold', 'revoked', 'completed', 'entered-in-error', 'unknown'], issues, version);
      requireCode(input, 'intent', ['proposal', 'plan', 'directive', 'order', 'original-order', 'reflex-order', 'filler-order', 'instance-order', 'option'], issues, version);
      if (!isObject(input.subject)) issues.push(err('ServiceRequest.subject', 'ServiceRequest.subject is required'));
      break;
    case 'Specimen':
      if (!isObject(input.subject)) issues.push(err('Specimen.subject', 'Specimen.subject is required'));
      if (!input.type) issues.push(warn('Specimen.type', 'No specimen type — a consumer cannot tell blood from urine'));
      if (!input.accessionIdentifier && !input.identifier) {
        issues.push(warn('Specimen.accessionIdentifier', 'No accession identifier — the lab cannot trace the sample back'));
      }
      break;
    case 'Composition':
      requireCode(input, 'status', ['preliminary', 'final', 'amended', 'entered-in-error'], issues, version);
      requireString(input, 'title', issues);
      if (!isObject(input.subject)) issues.push(err('Composition.subject', 'Composition.subject is required'));
      if (!isObject(input.author) && !Array.isArray(input.author)) issues.push(err('Composition.author', 'Composition.author is required'));
      if (!Array.isArray(input.section) || input.section.length === 0) {
        issues.push(err('Composition.section', 'A Composition needs at least one section, otherwise the record is empty'));
      }
      break;
    case 'Bundle':
      return validateBundle(input as unknown as FhirBundle, version);
    case 'Organization':
      if (!nonEmptyString(input.name)) issues.push(err('Organization.name', 'Organization.name is required'));
      checkIdentifiers(input, issues);
      break;
    case 'Practitioner':
      if (!Array.isArray(input.name) || input.name.length === 0) issues.push(err('Practitioner.name', 'Practitioner.name is required'));
      break;
    case 'Provenance':
      if (!Array.isArray(input.target) || input.target.length === 0) issues.push(err('Provenance.target', 'Provenance.target is required'));
      requireString(input, 'recorded', issues);
      break;
    case 'CapabilityStatement':
      requireString(input, 'fhirVersion', issues);
      requireString(input, 'status', issues);
      break;
    default:
      issues.push(warn(`resourceType`, `"${resourceType}" is not a resource this LIMS emits — the validator only checks the exchange set`, 'not-supported'));
  }

  return finish(resourceType, version, issues);
}

export function validateBundle(bundle: FhirBundle, version: FhirVersion = 'R4'): ValidationResult {
  const issues: FhirIssue[] = [];
  if (bundle.resourceType !== 'Bundle') issues.push(err('resourceType', 'Expected a Bundle'));
  if (!BUNDLE_TYPES[version].includes(String(bundle.type))) {
    issues.push(err('Bundle.type', `"${bundle.type}" is not a Bundle.type in ${version}`, 'code-invalid'));
  }
  const entries = bundle.entry ?? [];
  if (!entries.length) issues.push(err('Bundle.entry', 'A Bundle with no entries tells the consumer nothing'));

  const { refs } = bundleTargets(bundle);
  const seen = new Set<string>();

  entries.forEach((entry, i) => {
    if (!entry?.fullUrl) {
      issues.push(warn(`Bundle.entry[${i}].fullUrl`, 'No fullUrl — references by urn:uuid will not resolve', 'structure'));
    } else if (seen.has(entry.fullUrl)) {
      issues.push(err(`Bundle.entry[${i}].fullUrl`, 'Duplicate fullUrl inside one Bundle'));
    } else {
      seen.add(entry.fullUrl);
    }
    const resource = entry?.resource as unknown;
    if (!isObject(resource) || !nonEmptyString(resource.resourceType)) {
      issues.push(err(`Bundle.entry[${i}].resource`, 'Every entry needs a resource with a resourceType'));
      return;
    }
    const inner = validateResource(resource, version);
    for (const issue of inner.issues) {
      issues.push({ ...issue, expression: `Bundle.entry[${i}].resource.${issue.expression}` });
    }
    // Reference integrity, inside the bundle.
    for (const ref of collectReferences(resource, resource.resourceType)) {
      if (ref.reference.startsWith('urn:uuid:')) {
        if (!refs.has(ref.reference)) {
          issues.push(err(`Bundle.entry[${i}].resource.${ref.path}`, `Reference ${ref.reference} is not in this Bundle`));
        }
        continue;
      }
      if (ref.reference.startsWith('http')) continue;
      if (ref.reference.includes('/') && !refs.has(ref.reference)) {
        issues.push(warn(`Bundle.entry[${i}].resource.${ref.path}`, `Reference ${ref.reference} does not resolve inside this Bundle`));
      }
    }
  });

  if (bundle.type === 'document') {
    const first = entries[0]?.resource;
    if (first?.resourceType !== 'Composition') {
      issues.push(err('Bundle.entry[0].resource', 'A document Bundle must start with a Composition (FHIR R4/R5 §Bundle)'));
    }
    if (!bundle.entry?.some((e) => e.resource?.resourceType === 'Patient')) {
      issues.push(warn('Bundle.entry', 'Document Bundle has no Patient — the consumer cannot file it'));
    }
  }

  if (bundle.type === 'searchset' && bundle.total === undefined) {
    issues.push(info('Bundle.total', 'searchset without total is legal, but consumers paginate better with it'));
  }

  return finish('Bundle', version, issues);
}

function finish(resourceType: string, version: FhirVersion, issues: FhirIssue[]): ValidationResult {
  const counts = {
    error: issues.filter((i) => i.severity === 'error').length,
    warning: issues.filter((i) => i.severity === 'warning').length,
    information: issues.filter((i) => i.severity === 'information').length,
  };
  const operationOutcome: FhirResource = {
    resourceType: 'OperationOutcome',
    id: `oo-${Math.random().toString(36).slice(2, 8)}`,
    issue: issues.length
      ? issues.map((i) => ({
          severity: i.severity,
          code: i.code,
          expression: [i.expression],
          diagnostics: i.diagnostics,
        }))
      : [{ severity: 'information', code: 'informational', diagnostics: `${resourceType} is valid for ${version}` }],
  };
  return { valid: counts.error === 0, version, resourceType, issues, counts, operationOutcome };
}

/** Cross-version check used by the "R4 vs R5" panel: does this survive both? */
export function validateBothVersions(resource: unknown) {
  const r4 = validateResource(resource, 'R4');
  const r5 = validateResource(resource, 'R5');
  const r4Errors = new Set(r4.issues.filter((i) => i.severity === 'error').map((i) => i.expression));
  const r5Errors = new Set(r5.issues.filter((i) => i.severity === 'error').map((i) => i.expression));
  const onlyR4 = [...r4Errors].filter((e) => !r5Errors.has(e));
  const onlyR5 = [...r5Errors].filter((e) => !r4Errors.has(e));
  return {
    r4,
    r5,
    portable: r4.valid && r5.valid,
    onlyR4,
    onlyR5,
    summary:
      r4.valid && r5.valid
        ? 'Valid in R4 and R5 — safe to send anywhere'
        : `Version-specific problems: ${[...onlyR4, ...onlyR5].join(', ') || 'none'}`,
  };
}
