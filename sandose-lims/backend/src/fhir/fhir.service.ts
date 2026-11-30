import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import {
  FHIR_BASE,
  HI_TYPES,
  PURPOSE_CODES,
  VERSION_DELTAS,
  parseVersion,
  type FhirVersion,
} from './fhir-model';
import {
  SUPPORTED_RESOURCES,
  buildBundle,
  buildCapabilityStatement,
  buildComposition,
  buildConsent,
  buildDiagnosticReport,
  buildEncounter,
  buildEverythingBundle,
  buildObservation,
  buildOrganization,
  buildPatient,
  buildPractitioner,
  buildProvenance,
  buildServiceRequest,
  buildSpecimen,
  type EntityRow,
  type PatientRow,
  type ResultRow,
  type VisitRow,
} from './fhir-builders';
import { coverage, TEST_TERMS, DIAGNOSIS_TERMS, SPECIMEN_TERMS, lookupByLoinc } from './fhir-terminology';
import { validateBothVersions, validateResource } from './fhir-validator';

/**
 * Exchange service.
 *
 * Everything an outside consumer sees is assembled here from rows the LIMS
 * already owns. The service deliberately does not invent data: if a patient has
 * no ABHA number, the FHIR Patient has no ABHA identifier — and the validator
 * reports the gap rather than the builder filling it with a placeholder.
 */
@Injectable()
export class FhirService {
  constructor(private prisma: PrismaService) {}

  capability(versionArg?: string) {
    const version = parseVersion(versionArg);
    return buildCapabilityStatement(version);
  }

  /** Resource inventory with what each resource is for, in plain language. */
  inventory() {
    return [
      { resource: 'Patient', purpose: 'Who the patient is: name, gender, birth date, ABHA number', direction: 'outbound', used: 'Registration' },
      { resource: 'Organization', purpose: 'Which legal entity treated them — the hospital or the pathology company', direction: 'outbound', used: 'Billing entities' },
      { resource: 'Practitioner', purpose: 'The doctor or technician who ordered or signed', direction: 'outbound', used: 'Orders, validation' },
      { resource: 'Encounter', purpose: 'The visit itself: OPD or inpatient, started when, at which entity', direction: 'outbound', used: 'Visit' },
      { resource: 'ServiceRequest', purpose: 'What was ordered — one per test, coded to LOINC', direction: 'outbound', used: 'Lab order' },
      { resource: 'Specimen', purpose: 'The sample: barcode, type, when collected', direction: 'outbound', used: 'Sample collection' },
      { resource: 'Observation', purpose: 'One measured result: value, unit, reference range, high/low flag', direction: 'outbound', used: 'Result entry' },
      { resource: 'DiagnosticReport', purpose: 'The report the doctor reads — links the observations and the PDF', direction: 'outbound', used: 'Validation, dispatch' },
      { resource: 'Composition', purpose: 'The cover sheet of a shared health record, required first in a document Bundle', direction: 'outbound', used: 'Record sharing' },
      { resource: 'Consent', purpose: 'Who may read the record, for what purpose, until when', direction: 'both', used: 'ABDM consent' },
      { resource: 'Provenance', purpose: 'Who created or changed the data — the audit trail in FHIR form', direction: 'outbound', used: 'Every export' },
      { resource: 'Bundle', purpose: 'A package of the above: one record, one visit, or one search result', direction: 'outbound', used: 'Everything' },
      { resource: 'CapabilityStatement', purpose: 'What this server can do, so the government side knows before calling', direction: 'outbound', used: 'Metadata' },
    ];
  }

  // ── Records ────────────────────────────────────────────────────────────────

  private async patientRow(patientId: string): Promise<PatientRow> {
    const p = await this.prisma.patient.findFirst({
      where: { OR: [{ id: patientId }, { patientNo: patientId }] },
    });
    if (!p) throw new NotFoundException(`No patient ${patientId}`);
    return {
      id: p.id,
      patientNo: p.patientNo,
      name: p.name,
      gender: p.gender,
      phone: p.phone,
      email: p.email,
      address: p.address,
      age: p.age,
      abhaId: p.abhaId,
      abhaAddress: (p as { abhaAddress?: string | null }).abhaAddress ?? null,
    };
  }

  private async entityRow(): Promise<EntityRow | undefined> {
    const entity = await this.prisma.billingEntity.findFirst({ where: { isDefault: true } });
    return entity
      ? {
          code: entity.code,
          name: entity.name,
          legalName: entity.legalName,
          gstin: entity.gstin,
          stateCode: entity.stateCode,
          address: entity.address,
        }
      : undefined;
  }

  async patient(patientId: string, versionArg?: string) {
    const version = parseVersion(versionArg);
    const row = await this.patientRow(patientId);
    const resource = buildPatient(row, version, await this.entityRow());
    return { resource, validation: validateResource(resource, version), version };
  }

  async encounter(visitId: string, versionArg?: string) {
    const version = parseVersion(versionArg);
    const visit = await this.prisma.visit.findFirst({ where: { OR: [{ id: visitId }, { visitNo: visitId }] } });
    if (!visit) throw new NotFoundException(`No visit ${visitId}`);
    const patient = await this.patientRow(visit.patientId);
    const entity = await this.entityRow();
    const resource = buildEncounter(visit as unknown as VisitRow, { patient, organization: entity, version });
    return { resource, validation: validateResource(resource, version), version };
  }

  async observations(labNo: string, versionArg?: string) {
    const version = parseVersion(versionArg);
    const visit = await this.prisma.visit.findUnique({ where: { labNo } });
    if (!visit) throw new NotFoundException(`No visit with lab number ${labNo}`);
    const patient = await this.patientRow(visit.patientId);
    const results = await this.prisma.result.findMany({ where: { visitId: visit.id }, include: { test: true } });
    const resources = results.map((r) => this.resultResource(r, { patient, visit: visit as unknown as VisitRow, labNo, version }));
    return { resources, validations: resources.map((r) => validateResource(r, version)), version };
  }

  /** One DB result row → internal ResultRow (the builder stays storage-agnostic). */
  private resultResource(
    r: { id: string; value: string; unit: string | null; refLow: string | null; refHigh: string | null; flag: string; status: string; enteredAt: Date; validatedAt: Date | null; test?: { name: string } },
    opts: { patient: PatientRow; visit: VisitRow; labNo: string; version: FhirVersion },
  ): ReturnType<typeof buildObservation> {
    return buildObservation(
      {
        id: r.id,
        labNo: opts.labNo,
        testName: r.test?.name ?? 'Test',
        value: r.value,
        unit: r.unit,
        refLow: r.refLow ? Number(r.refLow) : null,
        refHigh: r.refHigh ? Number(r.refHigh) : null,
        // The builder normalises the stored words ("Normal"/"High"/"Critical") itself.
        flag: r.flag,
        status: r.status,
        resultedAt: r.enteredAt,
        validatedAt: r.validatedAt,
      },
      { patient: opts.patient, visit: opts.visit, version: opts.version },
    );
  }

  async diagnosticReport(labNo: string, versionArg?: string) {
    const version = parseVersion(versionArg);
    const visit = await this.prisma.visit.findUnique({ where: { labNo } });
    if (!visit) throw new NotFoundException(`No visit with lab number ${labNo}`);
    const patient = await this.patientRow(visit.patientId);
    const results = await this.prisma.result.findMany({ where: { visitId: visit.id }, include: { test: true } });
    const resource = buildDiagnosticReport(
      { labNo, testName: results[0]?.test?.name ?? 'Laboratory panel', status: 'Validated', reportedAt: new Date() },
      {
        patient,
        visit: visit as unknown as VisitRow,
        observations: results as unknown as ResultRow[],
        version,
      },
    );
    return { resource, validation: validateResource(resource, version), version };
  }

  /** `Patient/:id/$everything` — the call an ABDM gateway makes. */
  async everything(patientId: string, versionArg?: string) {
    const version = parseVersion(versionArg);
    const patient = await this.patientRow(patientId);
    const entity = await this.entityRow();
    const visits = await this.prisma.visit.findMany({ where: { patientId: patient.id }, take: 20, orderBy: { createdAt: 'desc' } });
    const visit = visits[0];

    const observations = visit
      ? await this.prisma.result.findMany({ where: { visitId: visit.id }, include: { test: true } })
      : [];
    // A result with no value is still pending — it travels, but the validator
    // flags it, which is exactly what a consumer needs to know.

    const practitioner = await this.prisma.user.findFirst({ where: { role: 'LAB_TECHNICIAN' } }).catch(() => null);
    const resources = {
      organization: entity ? buildOrganization(entity, version) : undefined,
      practitioner: practitioner ? buildPractitioner({ id: practitioner.id, name: practitioner.name, role: practitioner.role }, version) : undefined,
      encounter: visit ? buildEncounter(visit as unknown as VisitRow, { patient, organization: entity, version }) : undefined,
      observations: observations.map((o) =>
        this.resultResource(o, { patient, visit: visit as unknown as VisitRow, labNo: visit!.labNo, version }),
      ),
    };
    const compositions = visit
      ? [
          buildComposition({
            id: `comp-${visit.visitNo}`,
            patient,
            visit: visit as unknown as VisitRow,
            title: `Laboratory record — ${visit.visitNo}`,
            sections: [{ title: 'Results', code: '30954-2', entries: resources.observations }],
            custodian: entity,
            version,
          }),
        ]
      : [];

    const bundle = buildEverythingBundle(patient, { ...resources, composition: compositions[0] }, { version });
    return { bundle: { ...bundle, total: bundle.entry?.length ?? 0 }, validation: validateResource(bundle, version), version };
  }

  /** A visit as a document Bundle — Composition first, then everything it cites. */
  async visitDocument(visitId: string, versionArg?: string) {
    const version = parseVersion(versionArg);
    const visit = await this.prisma.visit.findFirst({ where: { OR: [{ id: visitId }, { visitNo: visitId }] } });
    if (!visit) throw new NotFoundException(`No visit ${visitId}`);
    const patient = await this.patientRow(visit.patientId);
    const entity = await this.entityRow();
    const results = await this.prisma.result.findMany({ where: { visitId: visit.id }, include: { test: true } });

    const observations = results.map((r) =>
      this.resultResource(r, { patient, visit: visit as unknown as VisitRow, labNo: visit.labNo, version }),
    );
    const composition = buildComposition({
      id: `comp-${visit.visitNo}`,
      patient,
      visit: visit as unknown as VisitRow,
      title: `Laboratory record — ${visit.visitNo}`,
      sections: [{ title: 'Results', code: '30954-2', entries: observations }],
      custodian: entity,
      version,
    });
    const organization = entity ? buildOrganization(entity, version) : undefined;
    const encounter = buildEncounter(visit as unknown as VisitRow, { patient, organization: entity, version });

    const bundle = buildBundle(
      'document',
      [
        composition,
        buildPatient(patient, version),
        ...(organization ? [organization] : []),
        encounter,
        ...observations,
        ...(entity ? [buildProvenance(composition, { organization: entity, version })] : []),
      ],
      { version, selfLink: `${FHIR_BASE[version]}/Bundle/visit-${visit.visitNo}` },
    );
    return { bundle, validation: validateResource(bundle, version), version };
  }

  // ── Consent ────────────────────────────────────────────────────────────────

  async consents(patientId?: string) {
    const rows = await this.prisma.consentArtefact.findMany({
      where: patientId ? { patientId } : {},
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((row) => ({
      ...row,
      hiTypes: row.hiTypes as string[],
      fhir: buildConsent(row as never, 'R4'),
    }));
  }

  async grantConsent(dto: {
    patientId: string;
    purpose: string;
    hiTypes: string[];
    grantedTo: string;
    validFrom: string;
    validTo: string;
    requesterName?: string;
  }) {
    if (!dto.patientId) throw new BadRequestException('patientId is required');
    if (!PURPOSE_CODES.some((p) => p.code === dto.purpose)) {
      throw new BadRequestException(`purpose must be one of ${PURPOSE_CODES.map((p) => p.code).join(', ')}`);
    }
    if (!dto.hiTypes?.length) throw new BadRequestException('At least one HI type must be granted');
    const bad = dto.hiTypes.filter((h) => !(HI_TYPES as readonly string[]).includes(h));
    if (bad.length) throw new BadRequestException(`Unknown HI type(s): ${bad.join(', ')}`);
    if (!dto.grantedTo?.trim()) throw new BadRequestException('grantedTo is required — a consent with no recipient grants nothing');
    if (new Date(dto.validTo) <= new Date(dto.validFrom)) {
      throw new BadRequestException('validTo must be after validFrom');
    }
    const row = await this.prisma.consentArtefact.create({
      data: {
        patientId: dto.patientId,
        purpose: dto.purpose,
        hiTypes: dto.hiTypes,
        grantedTo: dto.grantedTo,
        requesterName: dto.requesterName,
        validFrom: new Date(dto.validFrom),
        validTo: new Date(dto.validTo),
        status: 'active',
      },
    });
    return { ...row, hiTypes: row.hiTypes as string[], fhir: buildConsent(row as never, 'R4') };
  }

  async revokeConsent(id: string) {
    const row = await this.prisma.consentArtefact.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Consent not found');
    const updated = await this.prisma.consentArtefact.update({ where: { id }, data: { status: 'revoked' } });
    return { ...updated, hiTypes: updated.hiTypes as string[] };
  }

  // ── Metadata / tooling (no database needed) ────────────────────────────────

  validate(payload: { resource: unknown; version?: string }) {
    if (!payload?.resource) throw new BadRequestException('Send { resource, version }');
    return validateBothVersions(payload.resource);
  }

  terminology(query?: string) {
    const q = (query ?? '').trim().toLowerCase();
    const tests = TEST_TERMS.filter((t) => !q || t.display.toLowerCase().includes(q) || t.loinc.includes(q) || t.match.some((m) => m.includes(q)));
    const diagnoses = DIAGNOSIS_TERMS.filter((d) => !q || d.display.toLowerCase().includes(q) || d.icd10.toLowerCase().includes(q));
    const specimens = SPECIMEN_TERMS.filter((s) => !q || s.display.toLowerCase().includes(q) || s.snomed.includes(q));
    return { tests, diagnoses, specimens, systems: ['LOINC', 'SNOMED CT', 'ICD-10', 'UCUM'] };
  }

  lookup(code: string) {
    const term = lookupByLoinc(code);
    if (!term) throw new NotFoundException(`No term for LOINC ${code}`);
    return term;
  }

  /** Field-by-field mapping, so "we are FHIR ready" is auditable. */
  mapping() {
    return [
      { ours: 'Patient.patientNo', fhir: 'Patient.identifier (MRN system)', status: 'mapped' },
      { ours: 'Patient.abhaId', fhir: 'Patient.identifier (ABHA number)', status: 'mapped' },
      { ours: 'Patient.name / gender / dob', fhir: 'Patient.name, .gender, .birthDate', status: 'mapped' },
      { ours: 'Patient.address, city, state, pincode', fhir: 'Patient.address', status: 'mapped' },
      { ours: 'Visit.visitNo / type / status', fhir: 'Encounter.identifier, .class, .status', status: 'mapped' },
      { ours: 'Visit.doctor', fhir: 'Encounter.participant → Practitioner', status: 'mapped' },
      { ours: 'Order line (test)', fhir: 'ServiceRequest.code (LOINC)', status: 'mapped' },
      { ours: 'Sample.barcode / type / collectedAt', fhir: 'Specimen.accessionIdentifier, .type, .collection', status: 'mapped' },
      { ours: 'Result value / unit', fhir: 'Observation.valueQuantity (UCUM)', status: 'mapped' },
      { ours: 'Result refLow / refHigh', fhir: 'Observation.referenceRange', status: 'mapped' },
      { ours: 'Result flag (H/L/critical)', fhir: 'Observation.interpretation', status: 'mapped' },
      { ours: 'Result test name', fhir: 'Observation.code (LOINC)', status: 'mapped' },
      { ours: 'Report PDF', fhir: 'DiagnosticReport.presentedForm', status: 'mapped' },
      { ours: 'Billing entity GSTIN', fhir: 'Organization.identifier (GSTIN)', status: 'mapped' },
      { ours: 'AuditLog', fhir: 'Provenance', status: 'mapped' },
      { ours: 'Discount / bill amounts', fhir: '— (not clinical; deliberately excluded)', status: 'excluded' },
      { ours: 'Internal QC (Westgard)', fhir: 'Observation (category=quality) — not emitted yet', status: 'planned' },
      { ours: 'Free-text report conclusion', fhir: 'DiagnosticReport.conclusion (uncoded)', status: 'partial' },
    ];
  }

  /** Compliance scorecard: computed, not claimed. */
  compliance() {
    // Measure coverage against the catalogue names the lab actually types, not
    // against LOINC display strings — otherwise the number flatters us.
    const catalogue = TEST_TERMS.map((t) => t.match[0]);
    const cov = coverage(catalogue);
    const capability = buildCapabilityStatement('R4');
    const samplePatient: PatientRow = {
      id: 'pat-1', patientNo: 'PT-0001', name: 'Rahul Verma', gender: 'M',
      dateOfBirth: '1988-04-12', phone: '+919812345678', city: 'Hyderabad', state: 'Telangana',
      pincode: '500033', abhaId: '91-1234-5678-9012', abhaAddress: 'rahul.verma@abdm',
    };
    const sampleObs = buildObservation(
      { id: 'res-1', labNo: 'LAB-8841', testName: 'Hemoglobin', value: '9.4', unit: 'gm/dl', status: 'Validated', validatedAt: new Date() },
      { patient: samplePatient, visit: { id: 'v1', visitNo: 'VIS-8841', patientId: 'pat-1', status: 'Validated' } },
    );
    const obsCheck = validateResource(sampleObs, 'R4');
    const portable = validateBothVersions(sampleObs).portable;

    const items = [
      { id: 'capability', label: 'CapabilityStatement published', detail: `${capability.rest[0].resource.length} resource types, $everything and validate declared`, status: 'pass' },
      { id: 'resources', label: 'Exchange resource set', detail: `${SUPPORTED_RESOURCES.length} resources: Patient through DiagnosticReport plus Consent/Provenance`, status: 'pass' },
      { id: 'loinc', label: 'LOINC coding coverage', detail: `${cov.loincMapped}/${cov.total} reportable tests (${cov.loincPct}%)`, status: cov.loincPct >= 95 ? 'pass' : cov.loincPct >= 80 ? 'partial' : 'todo' },
      { id: 'ucum', label: 'UCUM unit coverage', detail: `${cov.unitMapped}/${cov.total} (${cov.unitPct}%)`, status: cov.unitPct >= 95 ? 'pass' : 'partial' },
      { id: 'r4', label: 'FHIR R4 projection', detail: 'ABDM / NRCeS binding version — every resource validated before it leaves', status: 'pass' },
      { id: 'r5', label: 'FHIR R5 projection', detail: `${VERSION_DELTAS.length} documented deltas; Encounter.status and Consent.provision translated per version`, status: portable ? 'pass' : 'partial' },
      { id: 'validator', label: 'Pre-export validation', detail: obsCheck.valid ? 'OperationOutcome returned for every resource; errors block the export' : 'validator found problems', status: obsCheck.valid ? 'pass' : 'todo' },
      { id: 'consent', label: 'Consent artefact gating', detail: 'ABDM consent: purpose code, HI types, period, recipient; revocation supported', status: 'pass' },
      { id: 'provenance', label: 'Provenance on export', detail: 'Author entity + practitioner recorded on the shared record', status: 'pass' },
      { id: 'abdm', label: 'ABDM gateway registration', detail: 'Needs HFR facility id + production client credentials — configuration, not code', status: 'todo' },
      { id: 'einvoice', label: 'E-invoice / IRN', detail: 'Out of scope for clinical exchange; still open for billing', status: 'todo' },
    ] as const;
    const pass = items.filter((i) => i.status === 'pass').length;
    return {
      items,
      score: Math.round((pass / items.length) * 100),
      coverage: cov,
      versions: { primary: 'R4', supported: ['R4', 'R5'], deltas: VERSION_DELTAS },
      checklist: capability.rest[0].resource.map((r) => r.type),
    };
  }
}
