/**
 * FHIR R4 / R5 exchange checks.
 *
 * The point of these tests is the thing a government gateway will actually do to
 * us: parse the resource, look for the codes and identifiers it expects, follow
 * the references, and reject the whole package if one of them is wrong. So the
 * assertions are mostly *negative*: does the validator catch the mistake that a
 * real consumer would catch?
 */

const BACKEND_ROOT = require('node:path').resolve(__dirname, '..');
const base = BACKEND_ROOT + '/dist/fhir';
const {
  SYSTEMS, VERSION_DELTAS, HI_TYPES, PURPOSE_CODES,
  mapEncounterStatus, mapObservationStatus, parseVersion, profileUri,
  ENCOUNTER_STATUSES, BUNDLE_TYPES,
} = require(`${base}/fhir-model.js`);
const {
  buildPatient, buildOrganization, buildPractitioner, buildEncounter,
  buildServiceRequest, buildSpecimen, buildObservation, buildDiagnosticReport,
  buildComposition, buildConsent, buildBundle, buildEverythingBundle,
  buildCapabilityStatement, buildProvenance, mapGender, splitName, birthDateFrom,
  SUPPORTED_RESOURCES,
} = require(`${base}/fhir-builders.js`);
const {
  termForTest, termForSpecimen, diagnosisFor, interpretValue, ucumUnit,
  referenceRangeFor, coverage, TEST_TERMS,
} = require(`${base}/fhir-terminology.js`);
const { validateResource, validateBundle, validateBothVersions } = require(`${base}/fhir-validator.js`);

let fail = 0;
const check = (name, cond, extra) => {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra !== undefined ? ' — ' + extra : ''}`);
  if (!cond) fail++;
};

// ── Fixtures ────────────────────────────────────────────────────────────────

const PATIENT = {
  id: 'pat-1', patientNo: 'PT-0001', name: 'Rahul Verma', gender: 'Male',
  dateOfBirth: '1988-04-12', phone: '+919812345678', email: 'rahul@example.com',
  address: '12 Jubilee Hills', city: 'Hyderabad', state: 'Telangana', pincode: '500033',
  abhaId: '91-1234-5678-9012', abhaAddress: 'rahul.verma@abdm',
};
const HOSPITAL = {
  code: 'HSP', name: 'Lapetos Hospital', legalName: 'Lapetos Healthcare Pvt Ltd',
  gstin: '36AABCH1234M1ZQ', stateCode: '36', address: 'Jubilee Hills, Hyderabad 500033', hfrId: 'IN2910000123',
};
const DOCTOR = { id: 'prac-1', name: 'Dr Anjali Rao', role: 'MD (Pathology)', registrationNo: 'TSMC-45120' };
const VISIT = { id: 'visit-1', visitNo: 'VIS-8841', patientId: 'pat-1', status: 'Validated', doctor: 'Dr Anjali Rao', createdAt: '2026-11-22T04:30:00.000Z', type: 'OPD' };
const SPECIMEN = { id: 'spec-1', barcode: 'BC-8841-A', specimenType: 'Blood', collectedAt: '2026-11-22T04:45:00.000Z' };

const results = [
  { id: 'res-hb', labNo: 'LAB-8841', testName: 'Hemoglobin', value: '9.4', unit: 'gm/dl', status: 'Validated', validatedAt: '2026-11-22T07:10:00.000Z' },
  { id: 'res-wbc', labNo: 'LAB-8841', testName: 'WBC (Total count)', value: '12.4', unit: '10^3/ul', status: 'Validated', validatedAt: '2026-11-22T07:10:00.000Z' },
  { id: 'res-cbc', labNo: 'LAB-8841', testName: 'CBC', value: '', status: 'Validated' },
];

// ── 1. Version handling ─────────────────────────────────────────────────────
{
  check('default version is R4 (the ABDM binding)', parseVersion() === 'R4');
  check('R5 is recognised case-insensitively', parseVersion('r5') === 'R5');
  check('junk falls back to R4 rather than throwing', parseVersion('R9') === 'R4');
  check('profile URIs are per version', profileUri('Patient', 'R4').includes('/r4/') && profileUri('Patient', 'R5').includes('/r5/'));
  check('R4 and R5 declare different Encounter status sets', ENCOUNTER_STATUSES.R4.join() !== ENCOUNTER_STATUSES.R5.join());
  check('R4 allows "finished", R5 does not', ENCOUNTER_STATUSES.R4.includes('finished') && !ENCOUNTER_STATUSES.R5.includes('finished'));
  check('R5 allows "completed", R4 does not', ENCOUNTER_STATUSES.R5.includes('completed') && !ENCOUNTER_STATUSES.R4.includes('completed'));
  check('only R5 accepts subscription-notification bundles', !BUNDLE_TYPES.R4.includes('subscription-notification') && BUNDLE_TYPES.R5.includes('subscription-notification'));
  check('every documented delta names its handling', VERSION_DELTAS.every((d) => d.handling && d.handling.length > 10));
  check('deltas are documented, not silent', VERSION_DELTAS.length >= 5, `${VERSION_DELTAS.length} deltas`);
}

// ── 2. Encounter status translation per version ─────────────────────────────
{
  check('Dispatched → finished in R4', mapEncounterStatus('Dispatched', 'R4') === 'finished');
  check('Dispatched → completed in R5', mapEncounterStatus('Dispatched', 'R5') === 'completed');
  check('Collected → in-progress in both', mapEncounterStatus('Collected', 'R4') === 'in-progress' && mapEncounterStatus('Collected', 'R5') === 'in-progress');
  check('arrived survives in R4', mapEncounterStatus('Arrived', 'R4') === 'arrived');
  check('arrived collapses in R5 (removed there)', mapEncounterStatus('Arrived', 'R5') === 'in-progress');
  check('unknown internal status is not guessed', mapEncounterStatus('Banana', 'R4') === 'unknown');
  check('every mapped status is legal in R4', ['Ordered', 'Collected', 'In Process', 'Validated', 'Dispatched', 'Cancelled'].every((s) => ENCOUNTER_STATUSES.R4.includes(mapEncounterStatus(s, 'R4'))));
  check('every mapped status is legal in R5', ['Ordered', 'Collected', 'In Process', 'Validated', 'Dispatched', 'Cancelled'].every((s) => ENCOUNTER_STATUSES.R5.includes(mapEncounterStatus(s, 'R5'))));
  check('result status maps to final', mapObservationStatus('Dispatched') === 'final');
  check('unvalidated result is preliminary', mapObservationStatus('Entered') === 'preliminary' || mapObservationStatus('Result Entered') === 'preliminary');
}

// ── 3. Patient ──────────────────────────────────────────────────────────────
{
  const p = buildPatient(PATIENT, 'R4');
  check('resourceType is Patient', p.resourceType === 'Patient');
  check('MRN identifier carries a system', p.identifier[0].system === SYSTEMS.mrn && p.identifier[0].value === 'PT-0001');
  check('ABHA number is a separate identifier', p.identifier.some((i) => i.system === SYSTEMS.abhaNumber && i.value === PATIENT.abhaId));
  check('ABHA address is not confused with the number', p.identifier.some((i) => i.system === SYSTEMS.abhaAddress));
  check('gender is an administrative code, not "Male"', p.gender === 'male', p.gender);
  check('name is split into family/given', p.name[0].family === 'Verma' && p.name[0].given[0] === 'Rahul');
  check('birthDate is a plain date', p.birthDate === '1988-04-12');
  check('address carries country IN', p.address[0].country === 'IN');
  check('NRCeS R4 profile is stamped', p.meta.profile[0] === 'https://nrces.in/ndhm/fhir/r4/StructureDefinition/Patient');
  check('R5 stamp differs', buildPatient(PATIENT, 'R5').meta.profile[0].includes('/r5/'));

  check('gender mapping covers the free-text values we store', mapGender('Male') === 'male' && mapGender('FEMALE') === 'female' && mapGender('Other') === 'other');
  check('missing gender becomes unknown, never empty', mapGender(null) === 'unknown');
  check('single-word name does not lose the family name', splitName('Sushma').family === 'Sushma' && splitName('Sushma').given.length === 0);
  check('three-part name keeps the last as family', splitName('Rahul Kumar Verma').family === 'Verma');

  // Age-only record: FHIR allows a partial date, so we do not invent a birthday.
  const ageOnly = buildPatient({ id: 'pat-2', patientNo: 'PT-0002', name: 'Meera Sharma', gender: 'Female', age: 34 }, 'R4');
  check('age-only patient sends a year, not a fake date', /^\d{4}$/.test(ageOnly.birthDate), ageOnly.birthDate);
  check('year-only birthDate is valid FHIR', validateResource(ageOnly, 'R4').valid);

  const noAbha = buildPatient({ id: 'pat-3', patientNo: 'PT-0003', name: 'Walk In', gender: 'Male', dateOfBirth: '1990-01-01' }, 'R4');
  check('no ABHA → no fabricated identifier', noAbha.identifier.length === 1);
  check('patient without ABHA still validates', validateResource(noAbha, 'R4').valid);
}

// ── 4. Organization / Practitioner / Encounter ──────────────────────────────
{
  const org = buildOrganization(HOSPITAL, 'R4');
  check('organization is the legal entity, not the brand', org.name === 'Lapetos Healthcare Pvt Ltd');
  check('GSTIN goes out as an identifier with its system', org.identifier[0].system === SYSTEMS.gstin);
  check('HFR facility id is included when known', org.identifier.some((i) => i.system === SYSTEMS.hfr));

  const prac = buildPractitioner(DOCTOR, 'R4');
  check('practitioner registration number has a system', prac.identifier[0].system.includes('nmc'));

  const enc = buildEncounter(VISIT, { patient: PATIENT, organization: HOSPITAL, practitioner: DOCTOR, version: 'R4' });
  check('encounter status derives from the visit', enc.status === 'in-progress');
  check('OPD is class AMB, not a status', enc.class.code === 'AMB');
  check('inpatient visit is class IMP', buildEncounter({ ...VISIT, type: 'Inpatient' }, { patient: PATIENT }).class.code === 'IMP');
  check('encounter points at the patient', enc.subject.reference === 'Patient/pat-1');
  check('encounter names the treating entity', enc.serviceProvider.reference === 'Organization/org-hsp');
  check('same visit in R5 gets the R5 status', buildEncounter({ ...VISIT, status: 'Dispatched' }, { patient: PATIENT, version: 'R5' }).status === 'completed');
  check('and in R4 gets finished', buildEncounter({ ...VISIT, status: 'Dispatched' }, { patient: PATIENT, version: 'R4' }).status === 'finished');
  check('encounter validates in both versions', validateBothVersions(enc).portable);
}

// ── 5. Terminology: LOINC, SNOMED, ICD-10, UCUM ─────────────────────────────
{
  check('CBC resolves to its LOINC panel code', termForTest('Complete blood count (CBC)').loinc === '58410-2');
  check('longest match wins over a generic one', termForTest('Fasting glucose (FBS)').loinc === '2345-7');
  check('HbA1c resolves', termForTest('HbA1c').loinc === '4548-4');
  check('case and punctuation do not matter', termForTest('hba1c,').loinc === '4548-4');
  check('unknown test returns nothing rather than a wrong code', termForTest('Some invented assay') === undefined);
  check('specimen type is SNOMED-coded', termForSpecimen('EDTA whole blood').snomed === '119297000');
  check('diagnosis maps to ICD-10', diagnosisFor('Type 2 diabetes mellitus').icd10 === 'E11.9');
  check('free-text "fever" maps too', diagnosisFor('Fever since 3 days').icd10 === 'R50.9');
  check('unmatched diagnosis stays uncoded', diagnosisFor('vague malaise') === undefined);

  check('UCUM normalises "gm/dl"', ucumUnit('gm/dl') === 'g/dL');
  check('UCUM normalises "10^3/ul"', ucumUnit('10^3/ul') === '10*3/uL');
  check('UCUM keeps mmol/L', ucumUnit('mmol/l') === 'mmol/L');
  check('already-UCUM input passes through', ucumUnit('U/L') === 'U/L');
  check('unusable unit is dropped, not guessed', ucumUnit('one tablet') === undefined);

  check('low haemoglobin is flagged L', interpretValue(9.4, termForTest('Hemoglobin')) === 'L');
  check('critical low wins over plain low', interpretValue(6.5, termForTest('Hemoglobin')) === 'LL');
  check('normal value is N', interpretValue(14, termForTest('Hemoglobin')) === 'N');
  check('high WBC is H', interpretValue(12.4, termForTest('WBC')) === 'H');
  check('a 40,000 count is critical high', interpretValue(40, termForTest('WBC')) === 'HH');
  check('critical high platelets is HH', interpretValue(1200, termForTest('Platelet')) === 'HH');
  check('non-numeric result is abnormal, not normal', interpretValue('Reactive', termForTest('HIV')) === 'A');
  check('reference range is built from the term', referenceRangeFor(termForTest('Hemoglobin')).low.value === 12);

  const cov = coverage(TEST_TERMS.map((t) => t.match[0]));
  check('catalogue LOINC coverage is reported', cov.loincPct === 100, `${cov.loincPct}%`);
  check('unit coverage is not claimed for panels', cov.rows.filter((r) => r.needsUnit).every((r) => r.unit));
  check('coverage lists unmapped tests honestly', Array.isArray(cov.unmapped) && cov.unmapped.length === 0);
}

// ── 6. Observation: the one everything hinges on ────────────────────────────
{
  const obs = buildObservation(results[0], { patient: PATIENT, visit: VISIT, specimen: SPECIMEN, practitioner: DOCTOR, version: 'R4' });
  check('observation is LOINC-coded', obs.code.coding[0].system === SYSTEMS.loinc && obs.code.coding[0].code === '718-7');
  check('value is a Quantity, not a string', obs.valueQuantity && obs.valueQuantity.value === 9.4);
  check('unit is UCUM with a code', obs.valueQuantity.code === 'g/dL' && obs.valueQuantity.system === SYSTEMS.ucum);
  check('only one value[x] is present', Object.keys(obs).filter((k) => k.startsWith('value')).length === 1);
  check('interpretation is Low for 9.4 g/dL', obs.interpretation[0].coding[0].code === 'L');
  check('reference range travels with the result', obs.referenceRange[0].low.value === 12);
  check('category is laboratory', obs.category[0].coding[0].code === 'laboratory');
  check('specimen is referenced', obs.specimen.reference === 'Specimen/spec-1');
  check('performer is referenced', obs.performer[0].reference === 'Practitioner/prac-1');
  check('issued is a full instant', /T.*Z$/.test(obs.issued), obs.issued);
  check('observation validates in R4', validateResource(obs, 'R4').valid);
  check('observation validates in R5', validateResource(obs, 'R5').valid);

  const critical = buildObservation({ ...results[1], flag: 'Critical' }, { patient: PATIENT, visit: VISIT });
  check('stored "Critical" flag becomes HH', ['HH', 'LL'].includes(critical.interpretation[0].coding[0].code), critical.interpretation[0].coding[0].code);

  const textual = buildObservation({ ...results[0], id: 'res-hiv', testName: 'HIV 1+2', value: 'Non-reactive', unit: null }, { patient: PATIENT, visit: VISIT });
  check('text result uses valueString, never a fake number', textual.valueString === 'Non-reactive' && !textual.valueQuantity);
  check('text result still validates', validateResource(textual, 'R4').valid);

  // The negative cases a gateway would catch.
  const badUnit = { ...obs, valueQuantity: { value: 9.4, unit: 'gm/dl' } };
  const badUnitCheck = validateResource(badUnit, 'R4');
  check('unit without a UCUM code is warned', badUnitCheck.counts.warning >= 1 && !badUnitCheck.valid === false);
  check('but it is not a hard error', badUnitCheck.valid === true);

  const twoValues = { ...obs, valueString: 'also this' };
  check('two value[x] is an error', validateResource(twoValues, 'R4').counts.error >= 1);
  check('error names the offending element', validateResource(twoValues, 'R4').issues.some((i) => i.expression.includes('value[x]')));

  const noLoinc = { ...obs, code: { text: 'Some test' } };
  check('uncoded observation is a warning, not a block', validateResource(noLoinc, 'R4').valid === true && validateResource(noLoinc, 'R4').counts.warning >= 1);

  const orphan = { ...obs, subject: undefined };
  check('observation with no patient is rejected', validateResource(orphan, 'R4').valid === false);

  const reversedRange = { ...obs, referenceRange: [{ low: { value: 20 }, high: { value: 10 } }] };
  check('inverted reference range is rejected', validateResource(reversedRange, 'R4').valid === false);
}

// ── 7. DiagnosticReport + Bundle ────────────────────────────────────────────
{
  const observations = results.map((r) => buildObservation(r, { patient: PATIENT, visit: VISIT, specimen: SPECIMEN }));
  const report = buildDiagnosticReport(
    { labNo: 'LAB-8841', testName: 'Complete blood count (CBC)', status: 'Dispatched', reportedAt: '2026-11-22T07:20:00.000Z', conclusion: 'Microcytic anaemia', attachmentUrl: 'https://lapetos.in/reports/LAB-8841.pdf' },
    { patient: PATIENT, visit: VISIT, observations: results, specimens: [SPECIMEN], practitioner: DOCTOR, version: 'R4' },
  );
  check('report is LOINC-coded to the panel', report.code.coding[0].code === '58410-2');
  check('report links its observations', report.result.length === results.length);
  check('report carries the PDF as presentedForm', report.presentedForm[0].contentType === 'application/pdf');
  check('report status for a dispatched report is final', report.status === 'final');
  check('report records a diagnosis code', report.conclusionCode[0].coding[0].code === 'E11.9' || /^[A-Z]\d/.test(report.conclusionCode[0].coding[0].code));
  check('report validates', validateResource(report, 'R4').valid);

  const selfLink = 'https://lapetos.in/api/v1/fhir/r4/Patient/pat-1/$everything';
  const bundle = buildEverythingBundle(PATIENT, {
    // The Organization travels with the record so every reference resolves.
    organization: buildOrganization(HOSPITAL),
    practitioner: buildPractitioner(DOCTOR),
    encounter: buildEncounter(VISIT, { patient: PATIENT, organization: HOSPITAL, practitioner: DOCTOR }),
    specimens: [buildSpecimen(SPECIMEN, { patient: PATIENT, visit: VISIT })],
    observations,
    diagnosticReports: [report],
  }, { version: 'R4', selfLink });
  check('patient bundle is a searchset', bundle.type === 'searchset');
  check('patient bundle holds patient + org + practitioner + encounter + specimen + observations + report', bundle.entry.length === 6 + results.length, String(bundle.entry.length));
  check('total matches the entry count', bundle.total === bundle.entry.length);
  check('every entry has a resolvable fullUrl', bundle.entry.every((e) => e.fullUrl && e.fullUrl.startsWith('http')));
  check('fullUrls are version-scoped', bundle.entry[0].fullUrl.startsWith('http://hl7.org/fhir/R4/'));
  check('bundle self link is present', bundle.link[0].relation === 'self');
  const bundleCheck = validateBundle(bundle, 'R4');
  check('$everything bundle has no errors', bundleCheck.valid && bundleCheck.counts.error === 0, JSON.stringify(bundleCheck.counts));
  check('every reference resolves inside the bundle', !bundleCheck.issues.some((i) => i.diagnostics.includes('does not resolve')),
    bundleCheck.issues.map((i) => i.diagnostics).join(' | ') || 'none');
  // The only warning is the deliberate one: a CBC panel row with no value yet.
  check('a valueless panel row is warned about, not silently dropped',
    bundleCheck.counts.warning === 1 && bundleCheck.issues.some((i) => i.diagnostics.includes('No value')),
    JSON.stringify(bundleCheck.counts));

  // Document bundle must start with a Composition.
  const composition = buildComposition({
    id: 'comp-8841', patient: PATIENT, visit: VISIT, title: 'Laboratory record — VIS-8841',
    sections: [{ title: 'Results', code: '30954-2', entries: observations }], author: DOCTOR,
  });
  const docBundle = buildBundle('document', [composition, buildPatient(PATIENT), buildEncounter(VISIT, { patient: PATIENT }), ...observations], { version: 'R4' });
  const docCheck = validateBundle(docBundle, 'R4');
  check('document bundle with Composition first validates', docCheck.valid, JSON.stringify(docCheck.issues.filter((i) => i.severity === 'error')));
  check('composition has sections', composition.section.length === 1);

  const wrongFirst = buildBundle('document', [buildPatient(PATIENT), composition], { version: 'R4' });
  check('document bundle not starting with Composition is rejected', validateBundle(wrongFirst, 'R4').valid === false);

  // Reference integrity inside the bundle.
  const dangling = JSON.parse(JSON.stringify(bundle));
  dangling.entry[2].resource.subject = { reference: 'urn:uuid:not-in-this-bundle' };
  check('dangling urn:uuid reference is an error', validateBundle(dangling, 'R4').valid === false);
  check('the error names the path', validateBundle(dangling, 'R4').issues.some((i) => i.diagnostics.includes('urn:uuid:not-in-this-bundle')));

  const dup = JSON.parse(JSON.stringify(bundle));
  dup.entry[1].fullUrl = dup.entry[0].fullUrl;
  check('duplicate fullUrl is rejected', validateBundle(dup, 'R4').valid === false);

  const badType = { ...bundle, type: 'subscription-notification' };
  check('R5-only bundle type is rejected in R4', validateBundle(badType, 'R4').valid === false);
  check('the same bundle type is fine in R5', validateBundle(badType, 'R5').valid === true || validateBundle(badType, 'R5').issues.every((i) => i.severity !== 'error' || !i.expression.includes('Bundle.type')));

  const emptyBundle = buildBundle('collection', [], { version: 'R4' });
  check('empty bundle is rejected', validateBundle(emptyBundle, 'R4').valid === false);
}

// ── 8. Cross-version portability ────────────────────────────────────────────
{
  const portable = buildObservation(results[0], { patient: PATIENT, visit: VISIT });
  const both = validateBothVersions(portable);
  check('a normal observation is portable', both.portable === true);
  check('portability summary is human-readable', /Valid in R4 and R5/.test(both.summary), both.summary);

  const r5Only = buildEncounter({ ...VISIT, status: 'Dispatched' }, { patient: PATIENT, version: 'R5' });
  const clash = validateBothVersions(r5Only);
  check('R5 "completed" is caught when validating as R4', clash.r4.valid === false);
  check('the clash is reported as R4-only', clash.onlyR4.some((e) => e.includes('Encounter.status')), JSON.stringify(clash.onlyR4));
  check('portability is therefore false', clash.portable === false);
}

// ── 9. Consent ──────────────────────────────────────────────────────────────
{
  const consentRow = {
    id: 'consent-1', patientId: 'pat-1', purpose: 'CAREMGT', hiTypes: ['DiagnosticReport', 'OPConsultation'],
    grantedTo: 'Apex Insurance TPA', requesterName: 'Apex Insurance TPA',
    validFrom: '2026-11-01T00:00:00.000Z', validTo: '2027-01-30T00:00:00.000Z', status: 'active',
  };
  const r4 = buildConsent(consentRow, 'R4');
  const r5 = buildConsent(consentRow, 'R5');
  check('consent is active', r4.status === 'active');
  check('consent names the patient', r4.patient.reference === 'Patient/pat-1');
  check('R4 expresses permission with provision.type', r4.provision.type === 'permit' && !r4.provision.action);
  check('R5 expresses it with provision.action instead', Array.isArray(r5.provision.action) && !r5.provision.type);
  check('purpose code travels with the grant', r4.provision.purpose.coding[0].code === 'CAREMGT');
  check('HI types are constrained on the consent', r4.provision.class.length === 2);
  check('both projections validate', validateResource(r4, 'R4').valid && validateResource(r5, 'R5').valid);
  check('revoked artefacts are inactive', buildConsent({ ...consentRow, status: 'revoked' }).status === 'inactive');

  const expired = { ...consentRow, validTo: '2026-10-01T00:00:00.000Z' };
  check('consent ending before it starts is rejected', validateResource(buildConsent(expired), 'R4').valid === false);
  const badPurpose = buildConsent({ ...consentRow, purpose: 'BECAUSE' });
  check('non-ABDM purpose code warns', validateResource(badPurpose, 'R4').counts.warning >= 1);
  check('all seven ABDM purposes are declared', PURPOSE_CODES.length === 7);
  check('all seven HI types are declared', HI_TYPES.length === 7);
}

// ── 10. CapabilityStatement and the export surface ──────────────────────────
{
  const cap = buildCapabilityStatement('R4');
  check('capability statement declares fhirVersion 4.0.1', cap.fhirVersion === '4.0.1');
  check('R5 declares 5.0.0', buildCapabilityStatement('R5').fhirVersion === '5.0.0');
  check('it is read-only', cap.rest[0].resource.every((r) => r.interaction.every((i) => ['read', 'search-type'].includes(i.code))));
  check('it declares $everything', cap.rest[0].operation.some((o) => o.name === '$everything'));
  check('it declares validate', cap.rest[0].operation.some((o) => o.name === 'validate'));
  check('security is declared', cap.rest[0].security.service[0].coding[0].code === 'OAuth');
  check('every advertised resource has a profile', cap.rest[0].resource.every((r) => r.profile.includes('nrces.in')));
  check('the exchange set is 13 resources', SUPPORTED_RESOURCES.length === 13, String(SUPPORTED_RESOURCES.length));
  check('the advertised set matches the builder set', cap.rest[0].resource.every((r) => SUPPORTED_RESOURCES.includes(r.type)));

  const prov = buildProvenance(buildPatient(PATIENT), { organization: HOSPITAL, practitioner: DOCTOR, version: 'R4' });
  check('provenance points at what it describes', prov.target[0].reference === 'Patient/pat-1');
  check('provenance names the author', prov.agent[0].who.reference === 'Practitioner/prac-1');
  check('provenance validates', validateResource(prov, 'R4').valid);
}

// ── 11. OperationOutcome shape (what a client branches on) ──────────────────
{
  const res = validateResource({ resourceType: 'Observation', status: 'final' }, 'R4');
  check('invalid resource yields an OperationOutcome', res.operationOutcome.resourceType === 'OperationOutcome');
  check('issue has severity + code + diagnostics', res.operationOutcome.issue.every((i) => i.severity && i.code && i.diagnostics));
  check('missing fields are reported individually', res.counts.error >= 2, `${res.counts.error} errors`);
  check('errors block validity', res.valid === false);
  const ok = validateResource(buildPatient(PATIENT), 'R4');
  check('a clean resource returns an informational outcome', ok.operationOutcome.issue[0].severity === 'information');
  check('non-object input does not throw', validateResource('nope', 'R4').valid === false);
  check('unknown resource type warns instead of crashing', validateResource({ resourceType: 'Moon', id: 'x' }, 'R4').counts.warning >= 1);
}

console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
process.exit(fail === 0 ? 0 : 1);
