import { Controller, Get, Post, Put, Delete, Body, Param, Query, Res, Headers, UseGuards, Req, BadRequestException } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Public } from '../common/decorators/public.decorator';
import { AnalyzerService } from './analyzer.service';
import { BridgeIngestService } from './bridge-ingest.service';
import { MessagingService } from './whatsapp.service';
import { PaymentsService } from './payments.service';
import { AbdmService } from './abdm.service';
import { GstService } from './gst.service';
import { ReportPdfService } from './report-pdf.service';

type AuthReq = { user: { sub: string } };

@Controller('integrations')
export class IntegrationsController {
  constructor(
    private analyzer: AnalyzerService,
    private bridge: BridgeIngestService,
    private messaging: MessagingService,
    private payments: PaymentsService,
    private abdm: AbdmService,
    private gst: GstService,
    private pdf: ReportPdfService,
  ) {}

  // ── Status board (all in one call for the Integrations page) ──
  @Get('status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'VIEWER')
  async status() {
    const [whatsapp, payments, analyzerCount, bridge] = await Promise.all([
      this.messaging.status(),
      this.payments.reconcile().catch(() => ({ created: 0, paid: 0, live: false })),
      this.analyzer.listMessages(1).catch(() => []),
      this.bridge.status(),
    ]);
    return {
      whatsapp,
      abdm: this.abdm.status(),
      gst: this.gst.meta(),
      payments,
      analyzer: { protocol: 'HL7 v2.5 + ASTM E1394', lastMessage: analyzerCount[0]?.receivedAt ?? null, mllp: this.analyzer.mllpStatus() },
      bridge,
      pdf: { engine: 'pdfkit', nablStyled: true, eSignature: true },
    };
  }

  // ── Analyzer (HL7 / ASTM) ──
  @Post('analyzer/parse')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN')
  parse(@Body() body: { protocol: 'HL7' | 'ASTM'; raw?: string }) {
    const raw = body.raw?.trim() || this.analyzer.demoMessage(body.protocol ?? 'HL7');
    return { raw, parsed: this.analyzer.parse(body.protocol ?? 'HL7', raw) };
  }

  @Post('analyzer/hl7')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN')
  ingestHl7(@Body() body: { raw?: string }) {
    return this.analyzer.ingest('HL7', body.raw?.trim() || this.analyzer.demoMessage('HL7'));
  }

  @Post('analyzer/astm')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN')
  ingestAstm(@Body() body: { raw?: string }) {
    return this.analyzer.ingest('ASTM', body.raw?.trim() || this.analyzer.demoMessage('ASTM'));
  }

  // ── ASTM bridge (lis-bridge → Result/ folder → ERP) ──
  @Post('bridge/scan')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN')
  bridgeScan() {
    return this.bridge.scanOnce('manual');
  }

  @Get('bridge/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN', 'VIEWER')
  bridgeStatus() {
    return this.bridge.status();
  }

  // Machine parameter → test mapping, editable from the Integrations page.
  @Get('bridge/mapping')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN', 'VIEWER')
  bridgeMapping() {
    return this.bridge.mapping();
  }

  @Put('bridge/mapping')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN')
  bridgeMap(@Body() body: { param?: string; testCode?: string }) {
    return this.bridge.mapParameter(body.param ?? '', body.testCode ?? '');
  }

  @Delete('bridge/mapping')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN')
  bridgeUnmap(@Query('param') param?: string) {
    return this.bridge.unmapParameter(param ?? '');
  }

  @Get('analyzer/messages')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN', 'VIEWER')
  messages(@Query('limit') limit?: string) {
    return this.analyzer.listMessages(Number(limit) || 50);
  }

  // ── Messaging (WhatsApp / SMS / Email) ──
  @Post('messages/send')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN', 'RECEPTIONIST')
  send(@Body() body: { channel?: 'WhatsApp' | 'SMS' | 'Email' | 'Print'; recipient: string; body: string; labNo?: string; documentUrl?: string }) {
    return this.messaging.send({ channel: body.channel ?? 'WhatsApp', ...body });
  }

  @Get('messages')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'VIEWER')
  messageLogs(@Query('limit') limit?: string) {
    return this.messaging.listLogs(Number(limit) || 100);
  }

  /** Delivery receipt webhook (provider → us). Public, verified by provider signature. */
  @Post('messages/webhook')
  @Public()
  webhook(@Body() body: { id?: string; status?: string; errors?: Array<{ message: string }> }) {
    return this.messaging.markDelivered(
      body.id ?? '',
      body.status === 'failed' ? 'Failed' : 'Delivered',
      body.errors?.[0]?.message,
    );
  }

  // ── Payments (Razorpay UPI) ──
  @Post('payments/link')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'BILLING_EXECUTIVE')
  createLink(@Body() body: { amount: number; labNo?: string; billId?: string; patientName?: string; phone?: string }) {
    return this.payments.createLink(body);
  }

  @Get('payments')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'BILLING_EXECUTIVE', 'VIEWER')
  paymentList(@Query('limit') limit?: string) {
    return this.payments.list(Number(limit) || 100);
  }

  @Get('payments/:reference')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'BILLING_EXECUTIVE', 'VIEWER')
  paymentStatus(@Param('reference') reference: string) {
    return this.payments.status(reference);
  }

  @Post('payments/webhook')
  @Public()
  paymentWebhook(@Body() _body: unknown, @Headers('x-razorpay-signature') sig: string, @Req() req: { rawBody?: Buffer }) {
    const raw = req.rawBody?.toString('utf8') ?? JSON.stringify(_body);
    return this.payments.handleWebhook(raw, sig);
  }

  // ── ABDM / ABHA ──
  @Get('abdm/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'VIEWER')
  abdmStatus() {
    return this.abdm.status();
  }

  @Post('abdm/verify')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'RECEPTIONIST')
  verifyAbha(@Body() body: { abhaNumber: string }) {
    return this.abdm.verifyAbha(body.abhaNumber);
  }

  @Post('abdm/link')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'RECEPTIONIST')
  linkAbha(@Body() body: { patientNo: string; abhaNumber: string }) {
    return this.abdm.linkToPatient(body.patientNo, body.abhaNumber);
  }

  // ── GST ──
  @Get('gst/meta')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'BILLING_EXECUTIVE', 'VIEWER')
  gstMeta() {
    return this.gst.meta();
  }

  @Get('gst/invoice/:labNo')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'BILLING_EXECUTIVE')
  gstInvoice(@Param('labNo') labNo: string) {
    return this.gst.invoiceJson(labNo);
  }

  @Get('gst/gstr1')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'BILLING_EXECUTIVE')
  async gstr1(@Query('from') from: string, @Query('to') to: string, @Res() res: Response) {
    if (!from || !to) throw new BadRequestException('from and to are required');
    const { csv, summary } = await this.gst.gstr1Csv(from, to);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="GSTR1_${from}_${to}.csv"`);
    res.setHeader('X-Summary', JSON.stringify(summary));
    res.send(csv);
  }

  // ── Report PDF ──
  @Get('reports/:labNo/pdf')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'LAB_TECHNICIAN', 'PATHOLOGIST', 'RECEPTIONIST')
  async reportPdf(@Param('labNo') labNo: string, @Req() _req: AuthReq, @Res() res: Response) {
    // Validate before writing headers so a 400/404 still reaches the client.
    await this.pdf.ready(labNo);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${labNo}.pdf"`);
    await this.pdf.build(labNo, res);
  }
}
