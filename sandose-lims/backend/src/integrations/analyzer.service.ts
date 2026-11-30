import { Injectable, BadRequestException, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { parseHl7, buildSampleHl7, ParsedHl7 } from './hl7.parser';
import { parseAstm, buildSampleAstm } from './astm.parser';
import { decideFlag } from './bridge.parser';
import { MllpListener } from './mllp.listener';

@Injectable()
export class AnalyzerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AnalyzerService.name);
  private listener?: MllpListener;

  constructor(private prisma: PrismaService) {}

  onModuleInit() {
    if (process.env.MLLP_ENABLED !== 'true') return;
    const port = Number(process.env.MLLP_PORT ?? 6661);
    this.listener = new MllpListener(async (payload) => {
      // Auto-ingest anything an analyzer pushes over TCP
      await this.ingest('HL7', payload);
    });
    this.listener.start(port);
  }

  onModuleDestroy() {
    this.listener?.stop();
  }

  mllpStatus() {
    return {
      enabled: process.env.MLLP_ENABLED === 'true',
      port: Number(process.env.MLLP_PORT ?? 6661),
      running: Boolean(this.listener),
    };
  }

  /** Dry-run parse — no DB, safe to call from the UI to preview a message. */
  parse(protocol: 'HL7' | 'ASTM', raw: string) {
    try {
      return protocol === 'ASTM' ? parseAstm(raw) : parseHl7(raw);
    } catch (e) {
      throw new BadRequestException(`Parse failed: ${(e as Error).message}`);
    }
  }

  /** Ingest: parse, log the raw message, then materialise Results. */
  async ingest(protocol: 'HL7' | 'ASTM', raw: string) {
    if (!raw?.trim()) throw new BadRequestException('Empty message');

    let parsed: ParsedHl7;
    try {
      parsed = (protocol === 'ASTM' ? parseAstm(raw) : parseHl7(raw)) as ParsedHl7;
    } catch (e) {
      await this.prisma.analyzerMessage
        .create({
          data: { protocol, rawMessage: raw, status: 'Failed', error: (e as Error).message },
        })
        .catch(() => undefined);
      throw new BadRequestException(`Parse failed: ${(e as Error).message}`);
    }

    const log = await this.prisma.analyzerMessage.create({
      data: {
        protocol,
        machine: parsed.machine ?? null,
        rawMessage: raw,
        controlId: parsed.controlId ?? null,
        labNo: parsed.labNo ?? null,
        messageType: parsed.messageType ?? protocol,
        parsedCount: parsed.results?.length ?? 0,
        status: 'Parsed',
      },
    });

    const imported: string[] = [];
    const skipped: Array<{ test: string; reason: string }> = [];

    for (const r of parsed.results ?? []) {
      const test = await this.prisma.testMaster
        .findFirst({ where: { OR: [{ code: r.testCode }, { name: r.testName }] } })
        .catch(() => null);

      if (!test || !parsed.labNo) {
        skipped.push({ test: r.testName, reason: test ? 'No lab number in message' : 'Test not in master' });
        continue;
      }

      // One flag rule for HL7, ASTM and the bridge: the analyser's own H/L/N
      // marking wins, otherwise the value is compared with the reference range.
      const flag = decideFlag(r.value, r.refLow, r.refHigh, r.machineFlag);

      await this.prisma.result.create({
        data: {
          labNo: parsed.labNo,
          testId: test.id,
          value: r.value,
          unit: r.unit ?? null,
          refLow: r.refLow ?? null,
          refHigh: r.refHigh ?? null,
          flag,
          machine: parsed.machine ?? null,
          status: 'Entered',
        },
      });
      imported.push(`${r.testName}=${r.value}`);
    }

    await this.prisma.analyzerMessage.update({
      where: { id: log.id },
      data: {
        status: imported.length ? 'Imported' : 'Parsed',
        parsedCount: imported.length,
        error: skipped.length ? `${skipped.length} skipped` : null,
      },
    });

    this.logger.log(`Analyzer ${protocol} → ${imported.length} results imported`);
    return { messageId: log.id, protocol, labNo: parsed.labNo, imported: imported.length, skipped, results: parsed.results };
  }

  /** Demo message so the UI has something to show without a real analyzer. */
  demoMessage(protocol: 'HL7' | 'ASTM') {
    if (protocol === 'ASTM') {
      return buildSampleAstm({
        labNo: 'LAB-861301',
        patientId: 'PAT-09821',
        results: [
          { code: 'HEM-001', name: 'Complete blood count', value: '8.2', unit: '10^3/uL' },
          { code: 'BIO-014', name: 'Glucose, fasting', value: '112', unit: 'mg/dL' },
        ],
      });
    }
    return buildSampleHl7({
      labNo: 'LAB-861301',
      patientId: 'PAT-09821',
      patientName: 'Pooja Reddy',
      machine: 'Architect i1000',
      results: [
        { code: 'IMM-031', name: 'TSH', value: '6.4', unit: 'uIU/mL', refLow: '0.35', refHigh: '4.94' },
        { code: 'BIO-026', name: 'Creatinine', value: '0.9', unit: 'mg/dL', refLow: '0.6', refHigh: '1.2' },
        { code: 'HEM-012', name: 'HbA1c', value: '7.9', unit: '%', refLow: '4.0', refHigh: '5.6' },
      ],
    });
  }

  async listMessages(limit = 50) {
    return this.prisma.analyzerMessage.findMany({ orderBy: { receivedAt: 'desc' }, take: limit });
  }
}
