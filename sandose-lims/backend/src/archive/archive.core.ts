/**
 * Report archive — pure retention / key / integrity helpers.
 *
 * NABL + DPDP both expect a report to be retrievable for years after it was
 * issued; the commercial requirement here is 7 years. These helpers are kept
 * free of I/O so the retention maths can be checked directly (including leap
 * days and month-end edges) in backend/test/archive.check.js.
 */
import { createHash } from 'crypto';

export const RETENTION_YEARS = 7;
/** Links handed to a browser are short-lived; the archive copy never moves. */
export const DEFAULT_LINK_TTL_SECONDS = 900;

/** Object key laid out by year/month so lifecycle rules and listing are cheap. */
export function archiveKey(labNo: string, archivedAt: Date, ext = 'pdf') {
  const y = archivedAt.getUTCFullYear();
  const m = String(archivedAt.getUTCMonth() + 1).padStart(2, '0');
  const safe = labNo.replace(/[^A-Za-z0-9._-]/g, '_');
  return `reports/${y}/${m}/${safe}.${ext.replace(/^\./, '')}`;
}

/**
 * Retention end date. Set in UTC and by calendar year (not 7×365 days) so a
 * report archived on 29 Feb 2024 expires 28 Feb 2031 rather than drifting a day.
 */
export function retentionUntil(archivedAt: Date, years = RETENTION_YEARS) {
  const d = new Date(archivedAt.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1); // avoid 31 Feb rolling into March
  d.setUTCFullYear(d.getUTCFullYear() + years);
  const daysInMonth = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, daysInMonth));
  return d;
}

export function sha256Hex(data: Buffer | string) {
  return createHash('sha256').update(data).digest('hex');
}

/** Integrity check used on every read-back of an archived report. */
export function integrityMatches(expectedSha256: string, data: Buffer | string) {
  const actual = sha256Hex(data);
  if (!expectedSha256 || expectedSha256.length !== actual.length) return false;
  // constant-time compare — cheap insurance against byte-by-byte leakage
  let diff = 0;
  for (let i = 0; i < actual.length; i += 1) diff |= actual.charCodeAt(i) ^ expectedSha256.charCodeAt(i);
  return diff === 0;
}

export function isPurgeable(record: { retentionUntil: Date }, asOf = new Date()) {
  return record.retentionUntil.getTime() <= asOf.getTime();
}

export function daysUntilRetentionEnd(record: { retentionUntil: Date }, asOf = new Date()) {
  return Math.ceil((record.retentionUntil.getTime() - asOf.getTime()) / 86_400_000);
}

export function expiringWithin(record: { retentionUntil: Date }, days: number, asOf = new Date()) {
  const left = daysUntilRetentionEnd(record, asOf);
  return left >= 0 && left <= days;
}

export function humanBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/** Long-lived cache header for archived objects — bytes never change. */
export const ARCHIVE_CACHE_CONTROL = 'private, max-age=31536000, immutable';
