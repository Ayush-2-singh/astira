import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { FhirService } from './fhir.service';

const READ = ['SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN', 'VIEWER'] as const;
const WRITE = ['SUPER_ADMIN', 'CENTRE_ADMIN'] as const;

/**
 * Static routes are declared before the `:version` routes on purpose: Nest matches
 * in declaration order, and `/fhir/metadata` must not be read as a version.
 */
@Controller('fhir')
@UseGuards(JwtAuthGuard, RolesGuard)
export class FhirController {
  constructor(private svc: FhirService) {}

  @Get('metadata')
  @Roles(...READ)
  metadata(@Query('version') version?: string) {
    return this.svc.capability(version);
  }

  @Get('compliance')
  @Roles(...READ)
  compliance() {
    return this.svc.compliance();
  }

  @Get('mapping')
  @Roles(...READ)
  mapping() {
    return { fields: this.svc.mapping(), inventory: this.svc.inventory() };
  }

  @Get('terminology')
  @Roles(...READ)
  terminology(@Query('q') q?: string) {
    return this.svc.terminology(q);
  }

  @Get('terminology/loinc/:code')
  @Roles(...READ)
  lookup(@Param('code') code: string) {
    return this.svc.lookup(code);
  }

  @Post('validate')
  @Roles(...READ)
  validate(@Body() body: { resource: unknown; version?: string }) {
    return this.svc.validate(body);
  }

  // ── Consent ──
  @Get('consent')
  @Roles(...READ)
  consents(@Query('patientId') patientId?: string) {
    return this.svc.consents(patientId);
  }

  @Post('consent')
  @Roles(...WRITE)
  grant(@Body() body: { patientId: string; purpose: string; hiTypes: string[]; grantedTo: string; validFrom: string; validTo: string; requesterName?: string }) {
    return this.svc.grantConsent(body);
  }

  @Post('consent/:id/revoke')
  @Roles(...WRITE)
  revoke(@Param('id') id: string) {
    return this.svc.revokeConsent(id);
  }

  // ── Version-scoped reads (R4 | R5) ──
  @Get(':version/Patient/:patientId')
  @Roles(...READ)
  patient(@Param('version') version: string, @Param('patientId') patientId: string) {
    return this.svc.patient(patientId, version);
  }

  @Get(':version/Patient/:patientId/$everything')
  @Roles(...READ)
  everything(@Param('version') version: string, @Param('patientId') patientId: string) {
    return this.svc.everything(patientId, version);
  }

  @Get(':version/Encounter/:visitId')
  @Roles(...READ)
  encounter(@Param('version') version: string, @Param('visitId') visitId: string) {
    return this.svc.encounter(visitId, version);
  }

  @Get(':version/Observation')
  @Roles(...READ)
  observations(@Param('version') version: string, @Query('labNo') labNo: string) {
    return this.svc.observations(labNo, version);
  }

  @Get(':version/DiagnosticReport')
  @Roles(...READ)
  report(@Param('version') version: string, @Query('labNo') labNo: string) {
    return this.svc.diagnosticReport(labNo, version);
  }

  @Get(':version/Bundle/visit/:visitId')
  @Roles(...READ)
  visitDocument(@Param('version') version: string, @Param('visitId') visitId: string) {
    return this.svc.visitDocument(visitId, version);
  }
}
