import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { promises as fs } from 'fs';
import { dirname, join, resolve } from 'path';
import { PrismaService } from '../common/prisma.service';
import { BridgeResultRow, parseBridgeResultLine } from './bridge.parser';
import { BRIDGE_QUEUE } from './bridge-queue';

/**
 * Turns one bridge result line into ERP Results.
 *
 * File mode (no RABBITMQ_URL):
 *   analyser → lis-bridge → Result/YYYYMMDD_.txt → this service polls → Results
 *
 * Queue mode (RABBITMQ_URL set):
 *   analyser → lis-bridge → Result/*.txt → bridge-publisher → RabbitMQ → ingestLine
 *
 * The publisher owns the file offsets in queue mode, so this process does not
 * poll the result folder and does not need to see it.
 */
export type BridgeScanSummary = {
  scannedAt: string;
  files: number;
  lines: number;
  imported: number;
  duplicates: number;
  skipped: number;
  invalid: number;
  unmapped: string[];
  /** Imported, but no LIMS sample carried that lab number/barcode. */
  unlinked: number;
  unlinkedLabNos: string[];
  errors: string[];
};

const DEFAULT_POLL_MS = 5000;
const DEFAULT_DEDUPE_SECONDS = 300;

@Injectable()
export class BridgeIngestService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BridgeIngestService.name);
  private timer?: NodeJS.Timeout;
  private scanning = false;
  private offsets: Record<string, number> = {};
  private lastScanAt: string | null = null;
  private lastSummary: BridgeScanSummary | null = null;
  private lastError: string | null = null;
  private queueRuntime: { connected: boolean; consumed: number; lastError: string | null } = {
    connected: false,
    consumed: 0,
    lastError: null,
  };
  /** Test master snapshot for one scan — reset at the start of every scan. */
  private testCache: Array<{ id: string; code: string; name: string }> | null = null;

  constructor(private prisma: PrismaService) {}

  // ── configuration ─────────────────────────────────────────────────────────

  private get enabled(): boolean {
    return process.env.BRIDGE_ENABLED === 'true';
  }

  private get resultDir(): string {
    return (process.env.BRIDGE_RESULT_DIR ?? '').trim();
  }

  private get pollMs(): number {
    const value = Number(process.env.BRIDGE_POLL_MS ?? DEFAULT_POLL_MS);
    return Number.isFinite(value) && value >= 1000 ? value : DEFAULT_POLL_MS;
  }

  private get stateFile(): string {
    return resolve(process.env.BRIDGE_STATE_FILE ?? './var/bridge-state.json');
  }

  private get mapFile(): string {
    return resolve(process.env.BRIDGE_MAP_FILE ?? './var/bridge-map.json');
  }

  /** Queue mode: the lab-PC publisher reads the files; this API only consumes. */
  private get usesQueue(): boolean {
    return (process.env.RABBITMQ_URL ?? '').trim().length > 0;
  }

  /** create = make a TestMaster from an unknown machine parameter (pilot only). */
  private get autoCreateTests(): boolean {
    return process.env.BRIDGE_UNKNOWN_TESTS === 'create';
  }

  private get dedupeSeconds(): number {
    const value = Number(process.env.BRIDGE_DEDUPE_SECONDS ?? DEFAULT_DEDUPE_SECONDS);
    return Number.isFinite(value) && value >= 0 ? value : DEFAULT_DEDUPE_SECONDS;
  }

  // ── lifecycle ─────────────────────────────────────────────────────────────

  onModuleInit() {
    if (!this.enabled) return;
    if (this.usesQueue) {
      this.logger.log('Bridge results arrive on RabbitMQ; file polling is off');
      return;
    }
    if (!this.resultDir) {
      this.logger.warn('BRIDGE_ENABLED=true but BRIDGE_RESULT_DIR is empty — bridge ingest is idle');
      return;
    }

    this.timer = setInterval(() => {
      this.scanOnce('auto').catch((e: Error) => {
        this.lastError = e.message;
        this.logger.error(`Bridge scan failed: ${e.message}`);
      });
    }, this.pollMs);
    this.timer.unref?.();

    this.logger.log(`Bridge ingest watching "${this.resultDir}" every ${this.pollMs} ms`);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async status() {
    return {
      enabled: this.enabled,
      resultDir: this.resultDir || null,
      pollMs: this.pollMs,
      stateFile: this.stateFile,
      mapFile: this.mapFile,
      unknownTests: this.autoCreateTests ? 'create' : 'skip',
      filesTracked: Object.keys(this.offsets).length,
      lastScanAt: this.lastScanAt,
      lastError: this.queueRuntime.lastError ?? this.lastError,
      lastSummary: this.lastSummary,
      unlinkedResults: await this.prisma.result.count({ where: { sampleId: null } }),
      transport: this.usesQueue ? 'rabbitmq' : 'file',
      queue: this.usesQueue
        ? {
            name: BRIDGE_QUEUE,
            connected: this.queueRuntime.connected,
            consumed: this.queueRuntime.consumed,
            lastError: this.queueRuntime.lastError,
          }
        : null,
    };
  }

  /** Consumer health, so the Integrations card can show the queue. */
  noteQueue(update: { connected?: boolean; consumed?: number; lastError?: string | null }) {
    if (update.connected !== undefined) this.queueRuntime.connected = update.connected;
    if (update.consumed !== undefined) this.queueRuntime.consumed = update.consumed;
    if (update.lastError !== undefined) this.queueRuntime.lastError = update.lastError;
  }

  /**
   * Import one result line delivered by RabbitMQ. Throws when the database
   * write failed so the consumer can retry; an unreadable line is counted
   * invalid and does not throw.
   */
  async ingestLine(line: string, sourceFile: string): Promise<BridgeScanSummary> {
    this.testCache = null;
    const summary: BridgeScanSummary = {
      scannedAt: new Date().toISOString(),
      files: 0,
      lines: 1,
      imported: 0,
      duplicates: 0,
      skipped: 0,
      invalid: 0,
      unmapped: [],
      unlinked: 0,
      unlinkedLabNos: [],
      errors: [],
    };

    const row = parseBridgeResultLine(line);
    if (!row) {
      summary.invalid = 1;
      this.foldSummary(summary);
      return summary;
    }

    const outcome = await this.ingestRows([row], sourceFile);
    summary.imported = outcome.imported;
    summary.duplicates = outcome.duplicates;
    summary.skipped = outcome.skipped;
    summary.unmapped = outcome.unmapped;
    summary.unlinked = outcome.unlinked;
    summary.unlinkedLabNos = outcome.unlinkedLabNos;
    summary.errors = outcome.errors;

    if (outcome.errors.length) {
      throw new Error(outcome.errors.join('; '));
    }

    this.foldSummary(summary);
    if (summary.imported > 0) {
      this.logger.log(`Bridge queue: imported ${row.param}=${row.value} for ${row.labNo}`);
    }
    return summary;
  }

  private foldSummary(summary: BridgeScanSummary) {
    const didSomething =
      summary.imported > 0 ||
      summary.duplicates > 0 ||
      summary.skipped > 0 ||
      summary.unlinked > 0 ||
      summary.invalid > 0 ||
      summary.errors.length > 0;
    if (!didSomething) return;

    if (!this.usesQueue || !this.lastSummary) {
      this.lastSummary = summary;
      this.lastScanAt = summary.scannedAt;
      return;
    }

    const prev = this.lastSummary;
    this.lastSummary = {
      scannedAt: summary.scannedAt,
      files: prev.files + summary.files,
      lines: prev.lines + summary.lines,
      imported: prev.imported + summary.imported,
      duplicates: prev.duplicates + summary.duplicates,
      skipped: prev.skipped + summary.skipped,
      invalid: prev.invalid + summary.invalid,
      unmapped: [...new Set([...prev.unmapped, ...summary.unmapped])],
      unlinked: prev.unlinked + summary.unlinked,
      unlinkedLabNos: [...new Set([...prev.unlinkedLabNos, ...summary.unlinkedLabNos])],
      errors: [...prev.errors, ...summary.errors].slice(-20),
    };
    this.lastScanAt = summary.scannedAt;
  }

  // ── scanning ──────────────────────────────────────────────────────────────

  async scanOnce(trigger: 'auto' | 'manual' = 'manual'): Promise<BridgeScanSummary> {
    const summary: BridgeScanSummary = {
      scannedAt: new Date().toISOString(),
      files: 0,
      lines: 0,
      imported: 0,
      duplicates: 0,
      skipped: 0,
      invalid: 0,
      unmapped: [],
      unlinked: 0,
      unlinkedLabNos: [],
      errors: [],
    };

    if (this.usesQueue) {
      throw new BadRequestException(
        'Results are delivered through RabbitMQ. The bridge publisher on the lab PC reads the result folder.',
      );
    }

    if (this.scanning) {
      summary.errors.push('A scan is already running');
      return summary;
    }

    if (!this.resultDir) {
      throw new BadRequestException('BRIDGE_RESULT_DIR is not set — cannot read bridge results');
    }

    this.scanning = true;
    try {
      await this.loadState();
      this.testCache = null; // the master may have changed since the last scan

      let names: string[];
      try {
        names = await fs.readdir(this.resultDir);
      } catch (e) {
        throw new BadRequestException(
          `Cannot read BRIDGE_RESULT_DIR "${this.resultDir}": ${(e as Error).message}`,
        );
      }

      // Result files are named YYYYMMDD_.txt — oldest first so imports stay in order.
      const files = names.filter((n) => n.toLowerCase().endsWith('.txt')).sort();
      this.lastScanAt = summary.scannedAt;

      for (const name of files) {
        const full = join(this.resultDir, name);
        let size = 0;
        try {
          size = (await fs.stat(full)).size;
        } catch {
          continue; // file vanished between readdir and stat
        }

        let offset = this.offsets[name] ?? 0;
        if (offset > size) offset = 0; // file was replaced/truncated → start over
        if (offset === size) continue;

        summary.files += 1;

        const buffer = await fs.readFile(full);
        const slice = buffer.subarray(offset);
        const lastNewline = slice.lastIndexOf(0x0a);
        if (lastNewline === -1) continue; // bridge is mid-line; wait for the next scan

        const chunk = slice.subarray(0, lastNewline + 1).toString('utf8');
        this.offsets[name] = offset + lastNewline + 1;

        const lines = chunk.split(/\r?\n/).filter((l) => l.trim().length > 0);
        summary.lines += lines.length;

        const rows: BridgeResultRow[] = [];
        for (const line of lines) {
          const row = parseBridgeResultLine(line);
          if (row) rows.push(row);
          else summary.invalid += 1;
        }

        if (rows.length) {
          const outcome = await this.ingestRows(rows, name);
          summary.imported += outcome.imported;
          summary.duplicates += outcome.duplicates;
          summary.skipped += outcome.skipped;
          summary.unmapped.push(...outcome.unmapped);
          summary.unlinked += outcome.unlinked;
          summary.unlinkedLabNos.push(...outcome.unlinkedLabNos);
          summary.errors.push(...outcome.errors);
        }
      }

      // The same parameter/lab number can appear in several files/chunks — report once.
      summary.unmapped = [...new Set(summary.unmapped)];
      summary.unlinkedLabNos = [...new Set(summary.unlinkedLabNos)];

      await this.saveState();
      // The poller runs every few seconds; an empty scan must not wipe the
      // counters the UI shows, so only scans that saw something become "last".
      const didSomething =
        summary.imported > 0 ||
        summary.duplicates > 0 ||
        summary.skipped > 0 ||
        summary.unlinked > 0 ||
        summary.invalid > 0 ||
        summary.errors.length > 0;
      if (didSomething) this.lastSummary = summary;

      if (summary.imported > 0 || summary.errors.length > 0) {
        this.logger.log(
          `Bridge ${trigger} scan: ${summary.imported} imported, ` +
            `${summary.duplicates} duplicates, ${summary.skipped} skipped, ` +
            `${summary.invalid} invalid`,
        );
      }
      if (summary.unlinkedLabNos.length) {
        this.logger.warn(
          `Imported results with no matching sample/order: ${summary.unlinkedLabNos.join(', ')} ` +
            '(check the sample ID typed on the analyser against the LIMS lab number/barcode)',
        );
      }
      if (summary.unmapped.length) {
        this.logger.warn(
          `Machine parameters with no test in the master: ${summary.unmapped.join(', ')} ` +
            `(add them to the test master or ${this.mapFile})`,
        );
      }

      return summary;
    } finally {
      this.scanning = false;
    }
  }

  // ── ingest ────────────────────────────────────────────────────────────────

  private async ingestRows(rows: BridgeResultRow[], sourceFile: string) {
    const imported: string[] = [];
    const unmapped = new Set<string>();
    const unlinkedLabNos = new Set<string>();
    const errors: string[] = [];
    let duplicates = 0;
    let skipped = 0;
    let unlinked = 0;

    for (const row of rows) {
      try {
        const test = await this.resolveTest(row);
        if (!test) {
          unmapped.add(row.param || row.machineParamId || 'unknown');
          skipped += 1;
          continue;
        }

        if (await this.isRecentDuplicate(row, test.id)) {
          duplicates += 1;
          continue;
        }

        // The machine may send the LIMS lab number or the sample barcode; accept
        // both so a `BC-…-01` entry on the analyser still lands on the order.
        const sample =
          (await this.prisma.sample.findFirst({ where: { barcode: row.labNo } })) ??
          (await this.prisma.sample.findFirst({ where: { labNo: row.labNo, testId: test.id } })) ??
          (await this.prisma.sample.findFirst({ where: { labNo: row.labNo } }));

        const visit =
          sample?.visitId
            ? { id: sample.visitId }
            : await this.prisma.visit.findUnique({ where: { labNo: row.labNo }, select: { id: true } });

        if (!sample) {
          unlinked += 1;
          unlinkedLabNos.add(row.labNo);
        }

        await this.prisma.result.create({
          data: {
            labNo: row.labNo,
            testId: test.id,
            sampleId: sample?.id ?? null,
            visitId: visit?.id ?? null,
            value: row.value,
            unit: row.unit ?? null,
            refLow: row.refLow ?? null,
            refHigh: row.refHigh ?? null,
            flag: row.flag,
            machine: row.machineId ?? null,
            status: 'Entered',
          },
        });

        imported.push(`${row.param}=${row.value}`);
      } catch (e) {
        skipped += 1;
        errors.push(`${row.labNo}/${row.param}: ${(e as Error).message}`);
      }
    }

    await this.prisma.analyzerMessage
      .create({
        data: {
          protocol: 'ASTM',
          machine: rows[0]?.machineId ?? null,
          rawMessage: rows.map((r) => r.raw).join('\n').slice(0, 20_000),
          controlId: sourceFile,
          labNo: new Set(rows.map((r) => r.labNo)).size === 1 ? rows[0].labNo : null,
          messageType: 'BRIDGE',
          parsedCount: imported.length,
          status: imported.length ? 'Imported' : 'Parsed',
          error: skipped ? `${skipped} skipped` : null,
        },
      })
      .catch((e: Error) => this.logger.warn(`Could not log bridge message: ${e.message}`));

    return {
      imported: imported.length,
      duplicates,
      skipped,
      unmapped: [...unmapped],
      unlinked,
      unlinkedLabNos: [...unlinkedLabNos],
      errors,
    };
  }

  /** Uppercase and drop punctuation so "Uric Acid" matches "URIC ACID" / "URICACID". */
  private static normalise(value: string): string {
    return value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  /**
   * Tests are matched in memory (one query per scan). A lab types the machine's
   * parameter by hand once, so exact match first, then a punctuation/space-free
   * match that only counts when it is unambiguous.
   */
  private async loadTests(): Promise<Array<{ id: string; code: string; name: string }>> {
    if (!this.testCache) {
      this.testCache = await this.prisma.testMaster.findMany({
        select: { id: true, code: true, name: true },
      });
    }
    return this.testCache;
  }

  /** Map a machine parameter to a TestMaster row. */
  private async resolveTest(row: BridgeResultRow): Promise<{ id: string } | null> {
    const tests = await this.loadTests();
    const mapping = await this.loadMapping();
    const candidates = new Set<string>(
      [row.machineParamId, row.param].map((v) => (v ?? '').trim()).filter(Boolean),
    );

    const exact = (value: string) =>
      tests.find((t) => t.code === value || t.name === value) ?? null;

    const loose = (value: string) => {
      const wanted = BridgeIngestService.normalise(value);
      if (!wanted) return null;
      const hits = tests.filter(
        (t) =>
          BridgeIngestService.normalise(t.code) === wanted ||
          BridgeIngestService.normalise(t.name) === wanted,
      );
      return hits.length === 1 ? hits[0] : null; // ambiguous is not a match
    };

    for (const candidate of candidates) {
      const mappedCode = mapping[candidate] ?? mapping[candidate.toLowerCase()];
      if (!mappedCode) continue;
      const mapped = exact(mappedCode) ?? loose(mappedCode);
      if (mapped) return { id: mapped.id };
    }

    for (const candidate of candidates) {
      const direct = exact(candidate);
      if (direct) return { id: direct.id };
    }

    for (const candidate of candidates) {
      const direct = loose(candidate);
      if (direct) {
        this.logger.log(`Bridge parameter "${candidate}" matched test "${direct.code}" (punctuation-insensitive)`);
        return { id: direct.id };
      }
    }

    if (!this.autoCreateTests) return null;

    const code = row.param || row.machineParamId || '';
    if (!code) return null;

    try {
      const created = await this.prisma.testMaster.create({
        data: {
          code,
          name: code,
          department: 'Biochemistry',
          machine: row.machineId ?? null,
          price: 0,
        },
      });
      this.logger.warn(`Created test master "${code}" from machine parameter (BRIDGE_UNKNOWN_TESTS=create)`);
      tests.push({ id: created.id, code: created.code, name: created.name });
      return { id: created.id };
    } catch {
      // Another scan inserted it first.
      const existing = await this.prisma.testMaster.findFirst({ where: { code } });
      return existing ? { id: existing.id } : null;
    }
  }

  private async isRecentDuplicate(row: BridgeResultRow, testId: string): Promise<boolean> {
    if (this.dedupeSeconds <= 0) return false;
    const since = new Date(Date.now() - this.dedupeSeconds * 1000);

    const existing = await this.prisma.result.findFirst({
      where: {
        labNo: row.labNo,
        testId,
        value: row.value,
        machine: row.machineId ?? null,
        createdAt: { gte: since },
      },
      select: { id: true },
    });
    return Boolean(existing);
  }

  // ── mapping file ──────────────────────────────────────────────────────────

  /** Current machine-parameter → test-code map, for the Integrations UI. */
  async mapping(): Promise<{ mapFile: string; entries: Record<string, string> }> {
    return { mapFile: this.mapFile, entries: await this.loadMapping() };
  }

  /**
   * Point a machine parameter at a test. The test is looked up by code or name
   * and stored by its code, so renames in the master do not break the mapping.
   */
  async mapParameter(param: string, testCode: string) {
    const machineParam = (param ?? '').trim();
    const wanted = (testCode ?? '').trim();
    if (!machineParam) throw new BadRequestException('Machine parameter is required');
    if (!wanted) throw new BadRequestException('Choose a test to map the parameter to');

    const test = await this.prisma.testMaster.findFirst({
      where: { OR: [{ code: wanted }, { name: wanted }] },
      select: { code: true, name: true },
    });
    if (!test) throw new BadRequestException(`No test master entry for "${wanted}"`);

    const entries = await this.loadMapping();
    entries[machineParam] = test.code;
    await this.writeMapping(entries);

    // A later scan should see the new mapping immediately.
    this.lastSummary = null;
    return { param: machineParam, test: test.code, entries };
  }

  async unmapParameter(param: string) {
    const machineParam = (param ?? '').trim();
    if (!machineParam) throw new BadRequestException('Machine parameter is required');

    const entries = await this.loadMapping();
    if (!(machineParam in entries)) throw new BadRequestException(`"${machineParam}" is not mapped`);
    delete entries[machineParam];
    await this.writeMapping(entries);
    this.lastSummary = null;
    return { param: machineParam, entries };
  }

  private async writeMapping(entries: Record<string, string>) {
    const dir = dirname(this.mapFile);
    await fs.mkdir(dir, { recursive: true });
    const tmp = `${this.mapFile}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(entries, null, 2) + '\n', 'utf8');
    await fs.rename(tmp, this.mapFile);
  }

  private async loadMapping(): Promise<Record<string, string>> {
    try {
      const text = await fs.readFile(this.mapFile, 'utf8');
      const json = JSON.parse(text) as Record<string, string>;
      const map: Record<string, string> = {};
      for (const [key, value] of Object.entries(json)) {
        if (typeof value === 'string' && key.trim() && value.trim()) {
          map[key.trim()] = value.trim();
        }
      }
      return map;
    } catch {
      return {}; // no mapping file — fall back to matching code/name directly
    }
  }

  // ── state file (byte offsets) ─────────────────────────────────────────────

  private async loadState() {
    try {
      const text = await fs.readFile(this.stateFile, 'utf8');
      const json = JSON.parse(text) as { files?: Record<string, number> };
      this.offsets = {};
      for (const [name, offset] of Object.entries(json.files ?? {})) {
        if (typeof offset === 'number' && offset >= 0) this.offsets[name] = offset;
      }
    } catch {
      this.offsets = {}; // first run, or state file missing/corrupt
    }
  }

  private async saveState() {
    const payload = JSON.stringify({ files: this.offsets }, null, 2);
    const tmp = `${this.stateFile}.tmp`;
    try {
      await fs.mkdir(dirname(this.stateFile), { recursive: true });
      await fs.writeFile(tmp, payload, 'utf8');
      await fs.rename(tmp, this.stateFile);
    } catch (e) {
      // Never fail an import because bookkeeping could not be written.
      this.logger.warn(`Could not save bridge state (${this.stateFile}): ${(e as Error).message}`);
    }
  }
}
