/**
 * Minimal AWS Signature V4 — query-string presigning and header signing.
 *
 * Why hand-rolled: the archive only needs "upload one object, hand back a
 * short-lived GET link". Pulling the full @aws-sdk/client-s3 (~8 MB, dozens of
 * transitive packages) into an API that runs on a 512 MB container is a poor
 * trade for two operations, and this keeps the signing path unit-checkable with
 * a fixed clock.
 *
 * Reference: AWS "Signature Version 4 signing process" (sigv4 query parameters
 * for presigned URLs).
 */
import { createHash, createHmac } from 'crypto';

export const ALGORITHM = 'AWS4-HMAC-SHA256';
export const UNSIGNED_PAYLOAD = 'UNSIGNED-PAYLOAD';

const sha256Hex = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const hmac = (key: Buffer | string, s: string) => createHmac('sha256', key).update(s, 'utf8').digest();

/** RFC 3986 encoding — AWS requires it; encodeURIComponent leaves !'()* alone. */
export function uriEncode(value: string, encodeSlash = true) {
  let out = '';
  for (const ch of value) {
    if (/[A-Za-z0-9\-._~]/.test(ch)) out += ch;
    else if (ch === '/') out += encodeSlash ? '%2F' : '/';
    else out += '%' + Buffer.from(ch, 'utf8').toString('hex').toUpperCase();
  }
  return out;
}

export type Credentials = { accessKeyId: string; secretAccessKey: string; sessionToken?: string };

export function amzDates(now: Date) {
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, ''); // 20261122T133000Z
  return { amzDate, datestamp: amzDate.slice(0, 8) };
}

export function signingKey(secretAccessKey: string, datestamp: string, region: string, service: string) {
  const kDate = hmac('AWS4' + secretAccessKey, datestamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  return hmac(kService, 'aws4_request');
}

/**
 * Presigned GET (or PUT) URL, path-style: https://host/bucket/key?X-Amz-…
 * `expiresIn` is capped at 604800 s (7 days) by S3 itself.
 */
export function presignUrl(opts: {
  host: string;
  bucket: string;
  key: string;
  region: string;
  credentials: Credentials;
  now: Date;
  expiresIn?: number;
  method?: 'GET' | 'PUT';
}): string {
  const { host, bucket, key, region, credentials, now } = opts;
  const expiresIn = Math.min(opts.expiresIn ?? 900, 604_800);
  const service = 's3';
  const { amzDate, datestamp } = amzDates(now);
  const scope = `${datestamp}/${region}/${service}/aws4_request`;

  const canonicalUri = `/${uriEncode(bucket)}/${key.split('/').map((s) => uriEncode(s)).join('/')}`;

  const params: Record<string, string> = {
    'X-Amz-Algorithm': ALGORITHM,
    'X-Amz-Credential': `${credentials.accessKeyId}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expiresIn),
    'X-Amz-SignedHeaders': 'host',
  };
  if (credentials.sessionToken) params['X-Amz-Security-Token'] = credentials.sessionToken;

  const canonicalQuery = Object.keys(params)
    .sort()
    .map((k) => `${uriEncode(k)}=${uriEncode(params[k])}`)
    .join('&');

  const canonicalRequest = [
    opts.method ?? 'GET',
    canonicalUri,
    canonicalQuery,
    `host:${host}\n`,
    'host',
    UNSIGNED_PAYLOAD,
  ].join('\n');

  const stringToSign = [ALGORITHM, amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
  const signature = createHmac('sha256', signingKey(credentials.secretAccessKey, datestamp, region, service))
    .update(stringToSign, 'utf8')
    .digest('hex');

  return `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

/**
 * Header-signed request (used for the actual upload). Returns the headers to
 * merge into a fetch() call.
 */
export function signHeaders(opts: {
  method: string;
  host: string;
  path: string;
  region: string;
  credentials: Credentials;
  now: Date;
  payload: Buffer;
  contentType?: string;
}): Record<string, string> {
  const { method, host, path, region, credentials, now, payload } = opts;
  const service = 's3';
  const { amzDate, datestamp } = amzDates(now);
  const scope = `${datestamp}/${region}/${service}/aws4_request`;
  const payloadHash = createHash('sha256').update(payload).digest('hex');

  const headers: Record<string, string> = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (opts.contentType) headers['content-type'] = opts.contentType;
  if (credentials.sessionToken) headers['x-amz-security-token'] = credentials.sessionToken;

  const sorted = Object.keys(headers).sort();
  const canonicalHeaders = sorted.map((h) => `${h}:${headers[h]}\n`).join('');
  const signedHeaders = sorted.join(';');

  const canonicalRequest = [method, path, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const stringToSign = [ALGORITHM, amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
  const signature = createHmac('sha256', signingKey(credentials.secretAccessKey, datestamp, region, service))
    .update(stringToSign, 'utf8')
    .digest('hex');

  return {
    ...headers,
    Authorization: `${ALGORITHM} Credential=${credentials.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

/** True when the URL is an X-Amz presigned link that has not yet expired. */
export function presignedUrlIsValid(url: string, now = new Date()) {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const sig = parsed.searchParams.get('X-Amz-Signature');
  const date = parsed.searchParams.get('X-Amz-Date');
  const expires = Number(parsed.searchParams.get('X-Amz-Expires'));
  if (!sig || !date || !Number.isFinite(expires)) return false;
  const issued = Date.parse(
    `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T${date.slice(9, 11)}:${date.slice(11, 13)}:${date.slice(13, 15)}Z`,
  );
  if (Number.isNaN(issued)) return false;
  return now.getTime() <= issued + expires * 1000;
}
