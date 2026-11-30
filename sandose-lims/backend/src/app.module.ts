import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module';
import { ApprovalsModule } from './approvals/approvals.module';
import { BillingModule } from './billing/billing.module';
import { ReportsModule } from './reports/reports.module';
import { MastersModule } from './masters/masters.module';
import { LabModule } from './lab/lab.module';
import { PatientsModule } from './patients/patients.module';
import { WorkflowModule } from './workflow/workflow.module';
import { IntegrationsModule } from './integrations/integrations.module';
import { QcModule } from './qc/qc.module';
import { MisModule } from './mis/mis.module';
import { PortalModule } from './portal/portal.module';
import { InvoicingModule } from './invoicing/invoicing.module';
import { ArchiveModule } from './archive/archive.module';
import { BillingEntitiesModule } from './entities/billing-entities.module';
import { FhirModule } from './fhir/fhir.module';
import { MigrationModule } from './migration/migration.module';
import { PrismaModule } from './common/prisma.module';
import { SecurityModule } from './common/security.module';
import { HealthController } from './health.controller';

@Module({
  imports: [
    // Global rate limit: 120 requests/minute per IP.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    PrismaModule,
    SecurityModule,
    AuthModule,
    ApprovalsModule,
    BillingModule,
    ReportsModule,
    MastersModule,
    LabModule,
    PatientsModule,
    WorkflowModule,
    IntegrationsModule,
    QcModule,
    MisModule,
    PortalModule,
    InvoicingModule,
    ArchiveModule,
    BillingEntitiesModule,
    FhirModule,
    MigrationModule,
  ],
  controllers: [HealthController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
