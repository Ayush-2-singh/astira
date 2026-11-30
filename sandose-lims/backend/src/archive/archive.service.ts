import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import {
  archiveKey,
  DEFAULT_LINK_TTL_SECONDS,
  daysUntilRetentionEnd,
  expiringWithin,
  humanBytes,
  integrityMatches,
  isPurgeable,
  RETENTION_YEARS,
  retentionUntil,
  sha256Hex,
} from './archive.core';
import { LocalArchiveDriver, S3ArchiveDriver, type ArchiveDriver } from './archive.storage';
import { join } from 'path';

/**
 * Report archive.
 *
 * Every dispatched report is written once and never mutated, so the archive can
 * be:
 *   - immutable by contract (status only moves Archived → Purged),
 *   - integrity-checked at read time (SHA-256 stored at write time),
 *   - retained for 7 years, then purged by a scheduled job.
 *
 * Driver choice: `ARCHIVE_DRIVER=s3` (or S3 credentials present) → S3, else the
 * local disk. The API is identical either way, so a deployment can start local
 * and switch to S3 without touching callers.
 */
@Injectable()
export class ArchiveService {
  private readonly logger = new Logger(ArchiveService.name);
  private readonly driver: ArchiveDriver;

  constructor(private prisma: PrismaService) {
    this.driver = buildArchiveDriver();
    this.logger.log(`Report archive driver: ${this.driver.name}`);
  }

  driverInfo() {
    return {
      ...this.driver.describe(),
      retentionYears: RETENTION_YEARS,
      defaultLinkTtlSeconds: DEFAULT_LINK_TTL_SECONDS,
      integrity: 'sha256',
    };
  }

  /** Write a report into the archive and register its retention clock. */
  async archive(input: {
    labNo: string;
    pdf: Buffer;
    patientName?: string;
    centreCode?: string;
    archivedBy?: string;
    archivedAt?: Date;
  }) {
    if (!input.labNo?.trim()) throw new BadRequestException('labNo is required');
    if (!input.pdf?.byteLength) throw new BadRequestException('report bytes are required');

    const archivedAt = input.archivedAt ?? new Date();
    const key = archiveKey(input.labNo, archivedAt);
    const sha256 = sha256Hex(input.pdf);

    const put = await this.driver.put(key, input.pdf, 'application/pdf');
    const record = await this.prisma.reportArchive.create({
      data: {
        labNo: input.labNo,
        patientName: input.patientName,
        centreCode: input.centreCode,
        storageKey: key,
        driver: this.driver.name,
        bytes: put.bytes,
        sha256,
        archivedAt,
        retentionUntil: retentionUntil(archivedAt),
        archivedBy: input.archivedBy,
      },
    });

    return {
      ...record,
      sizeLabel: humanBytes(record.bytes),
      daysToRetentionEnd: daysUntilRetentionEnd(record),
      checksumShort: record.sha256.slice(0, 12),
    };
  }

  async list(filter: { labNo?: string; centreCode?: string; limit?: number } = {}) {
    const rows = await this.prisma.reportArchive.findMany({
      where: {
        labNo: filter.labNo ? { contains: filter.labNo, mode: 'insensitive' } : undefined,
        centreCode: filter.centreCode || undefined,
      },
      orderBy: { archivedAt: 'desc' },
      take: Math.min(filter.limit ?? 100, 500),
    });
    return rows.map((r) => ({
      ...r,
      sizeLabel: humanBytes(r.bytes),
      daysToRetentionEnd: daysUntilRetentionEnd(r),
      checksumShort: r.sha256.slice(0, 12),
      purgeable: isPurgeable(r),
    }));
  }

  async findOne(id: string) {
    const row = await this.prisma.reportArchive.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Archived report not found');
    return row;
  }

  /** Short-lived download link — presigned for S3, HMAC token on local disk. */
  async link(id: string, ttl = DEFAULT_LINK_TTL_SECONDS) {
    const row = await this.findOne(id);
    if (row.status === 'Purged') throw new BadRequestException('This report has been purged after retention');
    return {
      id: row.id,
      labNo: row.labNo,
      url: await this.driver.link(row.storageKey, ttl),
      expiresInSeconds: ttl,
      expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
      driver: this.driver.name,
    };
  }

  /**
   * Read the object back and compare its SHA-256 with what was written. This is
   * the check an auditor asks for: "prove the report you hand me is the one you
   * issued".
   */
  async verify(id: string) {
    const row = await this.findOne(id);
    const exists = await this.driver.exists(row.storageKey);
    if (!exists) {
      return { id, labNo: row.labNo, ok: false, reason: 'object-missing', storageKey: row.storageKey };
    }
    const bytes = await this.driver.get(row.storageKey);
    const ok = integrityMatches(row.sha256, bytes);
    await this.prisma.reportArchive
      .update({ where: { id }, data: { lastVerifiedAt: new Date() } })
      .catch(() => undefined);
    return {
      id,
      labNo: row.labNo,
      ok,
      reason: ok ? 'checksum-match' : 'checksum-mismatch',
      bytes: bytes.byteLength,
      sha256: sha256Hex(bytes),
      storageKey: row.storageKey,
    };
  }

  async summary() {
    const rows = await this.prisma.reportArchive.findMany();
    const bytes = rows.reduce((s, r) => s + r.bytes, 0);
    const oldest = rows.reduce<Date | null>(
      (acc, r) => (acc === null || r.archivedAt < acc ? r.archivedAt : acc),
      null,
    );
    return {
      archived: rows.length,
      bytes,
      sizeLabel: humanBytes(bytes),
      oldestArchivedAt: oldest,
      expiringIn90Days: rows.filter((r) => expiringWithin(r, 90)).length,
      purgeable: rows.filter((r) => isPurgeable(r)).length,
      retentionYears: RETENTION_YEARS,
      driver: this.driver.name,
    };
  }

  /**
   * Retention sweep. Dry-run by default: deleting a medical record is not
   * something a scheduler should be able to do by accident.
   */
  async purgeExpired(opts: { dryRun?: boolean; asOf?: Date } = {}) {
    const dryRun = opts.dryRun !== false;
    const asOf = opts.asOf ?? new Date();
    const rows = await this.prisma.reportArchive.findMany({ where: { status: 'Archived' } });
    const expired = rows.filter((r) => isPurgeable(r, asOf));

    if (!dryRun) {
      for (const row of expired) {
        await this.driver.remove(row.storageKey);
        await this.prisma.reportArchive.update({ where: { id: row.id }, data: { status: 'Purged' } });
      }
    }

    return {
      dryRun,
      asOf,
      candidates: expired.length,
      bytes: expired.reduce((s, r) => s + r.bytes, 0),
      labNos: expired.slice(0, 25).map((r) => r.labNo),
    };
  }

  /** Local driver only: resolve a signed link back to bytes. */
  async readByKey(key: string) {
    return this.driver.get(key);
  }

  archiveRoot() {
    return process.env.ARCHIVE_DIR ?? join(process.cwd(), 'var', 'archive');
  }
}

export function buildArchiveDriver(): ArchiveDriver {
  const bucket = process.env.ARCHIVE_S3_BUCKET;
  const region = process.env.ARCHIVE_S3_REGION ?? 'ap-south-1';
  const endpoint = process.env.ARCHIVE_S3_ENDPOINT ?? `s3.${region}.amazonaws.com`;
  const accessKeyId = process.env.ARCHIVE_S3_ACCESS_KEY_ID;
  const secretAccessKey = process.env.ARCHIVE_S3_SECRET_ACCESS_KEY;
  const driver = process.env.ARCHIVE_DRIVER ?? (bucket && accessKeyId && secretAccessKey ? 's3' : 'local');

  if (driver === 's3') {
    if (!bucket || !accessKeyId || !secretAccessKey) {
      throw new Error('ARCHIVE_DRIVER=s3 requires ARCHIVE_S3_BUCKET, ARCHIVE_S3_ACCESS_KEY_ID and ARCHIVE_S3_SECRET_ACCESS_KEY');
    }
    return new S3ArchiveDriver({
      bucket,
      region,
      endpoint,
      forcePathStyle: process.env.ARCHIVE_S3_PATH_STYLE !== 'false',
      credentials: {
        accessKeyId,
        secretAccessKey,
        sessionToken: process.env.ARCHIVE_S3_SESSION_TOKEN,
      },
    });
  }

  return new LocalArchiveDriver(
    process.env.ARCHIVE_DIR ?? join(process.cwd(), 'var', 'archive'),
    process.env.ARCHIVE_SECRET ?? 'dev-archive-secret-change-me',
  );
}
