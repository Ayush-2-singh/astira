/**
 * Storage drivers for the report archive.
 *
 * `local` is the development / on-prem driver (a directory on disk, links
 * served back through the API with an HMAC token). `s3` is the production
 * driver (S3-compatible: AWS ap-south-1 for DPDP residency, or MinIO on-prem).
 * Both expose the same four operations so the service never branches.
 */
import { createHmac, timingSafeEqual } from 'crypto';
import { existsSync } from 'fs';
import { mkdir, readFile, rm, stat, writeFile } from 'fs/promises';
import { dirname, resolve, sep } from 'path';
import { ARCHIVE_CACHE_CONTROL } from './archive.core';
import { presignUrl, signHeaders, type Credentials } from './sigv4';

export type PutResult = { key: string; bytes: number; cachedAt: string };

export interface ArchiveDriver {
  readonly name: 'local' | 's3';
  put(key: string, body: Buffer, contentType?: string): Promise<PutResult>;
  get(key: string): Promise<Buffer>;
  exists(key: string): Promise<boolean>;
  remove(key: string): Promise<void>;
  /** Short-lived download link. `ttl` in seconds. */
  link(key: string, ttl: number): Promise<string>;
  describe(): Record<string, unknown>;
}

// ── Local disk ────────────────────────────────────────────────────────────────

export function localToken(key: string, expiresAt: number, secret: string) {
  const payload = `${key}:${expiresAt}`;
  const mac = createHmac('sha256', secret).update(payload).digest('base64url');
  return `${expiresAt}.${mac}`;
}

export function verifyLocalToken(key: string, token: string, secret: string, now = Date.now()) {
  const [expiresRaw, mac] = token.split('.');
  const expiresAt = Number(expiresRaw);
  if (!Number.isFinite(expiresAt) || !mac) return { ok: false, reason: 'malformed' as const };
  const expected = createHmac('sha256', secret).update(`${key}:${expiresAt}`).digest('base64url');
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: 'bad-signature' as const };
  if (now > expiresAt) return { ok: false, reason: 'expired' as const };
  return { ok: true, reason: 'valid' as const, expiresAt };
}

export class LocalArchiveDriver implements ArchiveDriver {
  readonly name = 'local' as const;

  constructor(
    private root: string,
    private secret: string,
    private publicBase = '/api/v1/archive/raw',
  ) {}

  private file(key: string) {
    // key is generated internally, but resolve + prefix-check anyway so a bad
    // record can never escape the archive directory.
    const target = resolve(this.root, key);
    if (!target.startsWith(resolve(this.root) + sep)) throw new Error('archive key escapes root');
    return target;
  }

  async put(key: string, body: Buffer): Promise<PutResult> {
    const file = this.file(key);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, body);
    return { key, bytes: body.byteLength, cachedAt: new Date().toISOString() };
  }

  async get(key: string) {
    return readFile(this.file(key));
  }

  async exists(key: string) {
    return existsSync(this.file(key));
  }

  async remove(key: string) {
    await rm(this.file(key), { force: true });
  }

  async link(key: string, ttl: number) {
    const expiresAt = Date.now() + ttl * 1000;
    return `${this.publicBase}?key=${encodeURIComponent(key)}&token=${encodeURIComponent(localToken(key, expiresAt, this.secret))}`;
  }

  async size(key: string) {
    const s = await stat(this.file(key));
    return s.size;
  }

  describe() {
    return { driver: this.name, root: this.root, cacheControl: ARCHIVE_CACHE_CONTROL };
  }
}

// ── S3 (path-style; AWS or MinIO) ─────────────────────────────────────────────

export type S3Config = {
  bucket: string;
  region: string;
  /** Host only, e.g. s3.ap-south-1.amazonaws.com — no scheme. */
  endpoint: string;
  credentials: Credentials;
  forcePathStyle?: boolean;
};

export class S3ArchiveDriver implements ArchiveDriver {
  readonly name = 's3' as const;

  constructor(private cfg: S3Config, private now: () => Date = () => new Date()) {}

  private objectPath(key: string) {
    return this.cfg.forcePathStyle === false ? `/${key}` : `/${this.cfg.bucket}/${key}`;
  }

  async put(key: string, body: Buffer, contentType = 'application/pdf'): Promise<PutResult> {
    const pathOnly = this.objectPath(key);
    const headers = signHeaders({
      method: 'PUT',
      host: this.cfg.endpoint,
      path: pathOnly,
      region: this.cfg.region,
      credentials: this.cfg.credentials,
      now: this.now(),
      payload: body,
      contentType,
    });

    const res = await fetch(`https://${this.cfg.endpoint}${pathOnly}`, {
      method: 'PUT',
      headers: { ...headers, 'cache-control': ARCHIVE_CACHE_CONTROL },
      body: new Uint8Array(body),
    });
    if (!res.ok) {
      throw new Error(`S3 PUT failed: ${res.status} ${await res.text().catch(() => '')}`.trim());
    }
    return { key, bytes: body.byteLength, cachedAt: this.now().toISOString() };
  }

  async get(key: string) {
    const res = await fetch(await this.link(key, 300));
    if (!res.ok) throw new Error(`S3 GET failed: ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }

  async exists(key: string) {
    const res = await fetch(await this.link(key, 60), { method: 'HEAD' });
    return res.ok;
  }

  async remove(key: string) {
    const pathOnly = this.objectPath(key);
    const headers = signHeaders({
      method: 'DELETE',
      host: this.cfg.endpoint,
      path: pathOnly,
      region: this.cfg.region,
      credentials: this.cfg.credentials,
      now: this.now(),
      payload: Buffer.alloc(0),
    });
    const res = await fetch(`https://${this.cfg.endpoint}${pathOnly}`, { method: 'DELETE', headers });
    if (!res.ok && res.status !== 404) throw new Error(`S3 DELETE failed: ${res.status}`);
  }

  async link(key: string, ttl: number) {
    return presignUrl({
      host: this.cfg.endpoint,
      bucket: this.cfg.bucket,
      key,
      region: this.cfg.region,
      credentials: this.cfg.credentials,
      now: this.now(),
      expiresIn: ttl,
    });
  }

  describe() {
    return {
      driver: this.name,
      bucket: this.cfg.bucket,
      region: this.cfg.region,
      endpoint: this.cfg.endpoint,
      pathStyle: this.cfg.forcePathStyle !== false,
      cacheControl: ARCHIVE_CACHE_CONTROL,
    };
  }
}
