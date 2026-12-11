import { Module } from '@nestjs/common';
import { IntegrationsController } from './integrations.controller';
import { AnalyzerService } from './analyzer.service';
import { BridgeIngestService } from './bridge-ingest.service';
import { BridgeQueueConsumer } from './bridge-queue.consumer';
import { MessagingService } from './whatsapp.service';
import { PaymentsService } from './payments.service';
import { AbdmService } from './abdm.service';
import { GstService } from './gst.service';
import { ReportPdfService } from './report-pdf.service';

@Module({
  controllers: [IntegrationsController],
  providers: [AnalyzerService, BridgeIngestService, BridgeQueueConsumer, MessagingService, PaymentsService, AbdmService, GstService, ReportPdfService],
  exports: [AnalyzerService, BridgeIngestService, MessagingService, ReportPdfService],
})
export class IntegrationsModule {}
