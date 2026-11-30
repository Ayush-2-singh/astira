/**
 * Report-archive checks — retention maths, integrity, local driver, SigV4.
 *
 * Two things here would be catastrophic if wrong: purging a report before its
 * 7 years are up, and handing an auditor a link that S3 rejects (or that never
 * expires). So both the calendar edge cases and the signature are asserted.
 */

const BACKEND_ROOT = require('node:path').resolve(__dirname, '..');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const base = BACKEND_ROOT + '/dist/archive';
const core = require(`${base}/archive.core.js`);
const { LocalArchiveDriver, localToken, verifyLocalToken } = require(`${base}/archive.storage.js`);
const { presignUrl, signHeaders, uriEncode, presignedUrlIsValid } = require(`${base}/sigv4.js`);

let fail = 0;
const check = (name, cond, extra) => {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra !== undefined ? ' — ' + extra : ''}`);
  if (!cond) fail++;
};

// ── Object key layout ──
check(
  'key laid out by year/month',
  core.archiveKey('LAB-2201', new Date('2026-11-22T10:00:00Z')) === 'reports/2026/11/LAB-2201.pdf',
  core.archiveKey('LAB-2201', new Date('2026-11-22T10:00:00Z')),
);
check(
  'unsafe characters in lab number are neutralised',
  core.archiveKey('LAB/22 01', new Date('2026-01-05T00:00:00Z')) === 'reports/2026/01/LAB_22_01.pdf',
  core.archiveKey('LAB/22 01', new Date('2026-01-05T00:00:00Z')),
);
check('month is zero padded', core.archiveKey('X', new Date('2026-03-01T00:00:00Z')).includes('/2026/03/'));

// ── Retention (7 years, calendar-based) ──
check(
  'retention is +7 calendar years',
  core.retentionUntil(new Date('2026-11-22T00:00:00Z')).toISOString().slice(0, 10) === '2033-11-22',
  core.retentionUntil(new Date('2026-11-22T00:00:00Z')).toISOString().slice(0, 10),
);
check(
  '29 Feb retention lands on 28 Feb, not 1 Mar',
  core.retentionUntil(new Date('2024-02-29T00:00:00Z')).toISOString().slice(0, 10) === '2031-02-28',
  core.retentionUntil(new Date('2024-02-29T00:00:00Z')).toISOString().slice(0, 10),
);
check(
  '31st never rolls into the next month',
  core.retentionUntil(new Date('2026-08-31T00:00:00Z')).toISOString().slice(0, 10) === '2033-08-31',
  core.retentionUntil(new Date('2026-08-31T00:00:00Z')).toISOString().slice(0, 10),
);
check(
  'retention is not 7×365 days',
  core.retentionUntil(new Date('2026-01-01T00:00:00Z')).toISOString().slice(0, 10) !==
    new Date(Date.parse('2026-01-01') + 7 * 365 * 86400000).toISOString().slice(0, 10),
);

// ── Purge boundaries ──
{
  const rec = { retentionUntil: new Date('2033-11-22T00:00:00Z') };
  check('not purgeable one day early', core.isPurgeable(rec, new Date('2033-11-21T23:59:59Z')) === false);
  check('purgeable on the retention date', core.isPurgeable(rec, new Date('2033-11-22T00:00:00Z')) === true);
  check('days remaining reported', core.daysUntilRetentionEnd(rec, new Date('2033-11-12T00:00:00Z')) === 10,
    String(core.daysUntilRetentionEnd(rec, new Date('2033-11-12T00:00:00Z'))));
  check('expiringWithin 90 days catches 10', core.expiringWithin(rec, 90, new Date('2033-11-12T00:00:00Z')) === true);
  check('expiringWithin ignores already expired', core.expiringWithin(rec, 90, new Date('2034-01-01T00:00:00Z')) === false);
  check('negative days when overdue', core.daysUntilRetentionEnd(rec, new Date('2034-01-01T00:00:00Z')) < 0);
}

// ── Integrity ──
{
  const buf = Buffer.from('%PDF-1.4 fake report body');
  const sha = core.sha256Hex(buf);
  check('sha256 is 64 hex chars', /^[0-9a-f]{64}$/.test(sha), sha.slice(0, 16) + '…');
  check('matching checksum verifies', core.integrityMatches(sha, buf) === true);
  check('tampered byte fails verification', core.integrityMatches(sha, Buffer.from('%PDF-1.4 fake report body.')) === false);
  check('empty checksum never verifies', core.integrityMatches('', buf) === false);
  check('humanBytes formats KB', core.humanBytes(2048) === '2.0 KB', core.humanBytes(2048));
  check('humanBytes formats MB', core.humanBytes(5 * 1024 * 1024) === '5.00 MB', core.humanBytes(5 * 1024 * 1024));
}

// ── Local signed links ──
{
  const secret = 'test-secret';
  const token = localToken('reports/2026/11/LAB-1.pdf', Date.now() + 60_000, secret);
  check('signed token verifies', verifyLocalToken('reports/2026/11/LAB-1.pdf', token, secret).ok === true);
  check('expired token rejected', verifyLocalToken('reports/2026/11/LAB-1.pdf', token, secret, Date.now() + 61_000).reason === 'expired');
  check('wrong secret rejected', verifyLocalToken('reports/2026/11/LAB-1.pdf', token, 'other').reason === 'bad-signature');
  check('token bound to the key', verifyLocalToken('reports/2026/11/LAB-2.pdf', token, secret).ok === false);
  check('garbage token rejected', verifyLocalToken('k', 'not-a-token', secret).ok === false);
}

// ── Local driver round trip on a temp directory ──
(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sandose-archive-'));
  const driver = new LocalArchiveDriver(root, 'test-secret');
  const body = Buffer.from('%PDF-1.7 archived report');

  const put = await driver.put('reports/2026/11/LAB-2201.pdf', body);
  check('local put reports byte length', put.bytes === body.byteLength);
  check('local object exists after put', (await driver.exists('reports/2026/11/LAB-2201.pdf')) === true);
  const read = await driver.get('reports/2026/11/LAB-2201.pdf');
  check('local read returns identical bytes', read.equals(body));
  check('checksum matches after round trip', core.integrityMatches(core.sha256Hex(body), read));

  const link = await driver.link('reports/2026/11/LAB-2201.pdf', 900);
  const url = new URL(link, 'http://localhost');
  check('local link carries key + token', url.searchParams.has('key') && url.searchParams.has('token'));
  check(
    'local link token verifies',
    verifyLocalToken(url.searchParams.get('key'), url.searchParams.get('token'), 'test-secret').ok === true,
  );

  let escaped = false;
  try {
    await driver.put('../../etc/passwd', Buffer.from('nope'));
  } catch {
    escaped = true;
  }
  check('driver refuses keys escaping the archive root', escaped);

  await driver.remove('reports/2026/11/LAB-2201.pdf');
  check('local remove deletes the object', (await driver.exists('reports/2026/11/LAB-2201.pdf')) === false);
  fs.rmSync(root, { recursive: true, force: true });

  // ── SigV4 presigning ─────────────────────────────────────────────────────
  const credentials = {
    accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
    secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  };
  const now = new Date('2026-11-22T10:00:00Z');
  const signed = presignUrl({
    host: 's3.ap-south-1.amazonaws.com',
    bucket: 'sandose-reports',
    key: 'reports/2026/11/LAB-2201.pdf',
    region: 'ap-south-1',
    credentials,
    now,
    expiresIn: 900,
  });

  check('presigned URL points at the object', signed.startsWith('https://s3.ap-south-1.amazonaws.com/sandose-reports/reports/2026/11/LAB-2201.pdf?'));
  const q = new URL(signed).searchParams;
  check('uses AWS4-HMAC-SHA256', q.get('X-Amz-Algorithm') === 'AWS4-HMAC-SHA256');
  check('credential scope has date/region/service', q.get('X-Amz-Credential') === 'AKIAIOSFODNN7EXAMPLE/20261122/ap-south-1/s3/aws4_request', q.get('X-Amz-Credential'));
  check('X-Amz-Date is ISO basic', q.get('X-Amz-Date') === '20261122T100000Z', q.get('X-Amz-Date'));
  check('expiry is 900 s', q.get('X-Amz-Expires') === '900');
  check('signature is 64 hex chars', /^[0-9a-f]{64}$/.test(q.get('X-Amz-Signature')), (q.get('X-Amz-Signature') || '').slice(0, 16) + '…');

  // Independent recomputation straight from the AWS spec — if these disagree,
  // S3 will answer 403 SignatureDoesNotMatch.
  const sha256 = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
  const hmac = (k, s) => crypto.createHmac('sha256', k).update(s, 'utf8').digest();
  const canonicalQuery = [...q.entries()]
    .filter(([k]) => k !== 'X-Amz-Signature')
    .map(([k, v]) => [k, v])
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())}`)
    .join('&');
  const canonicalRequest = [
    'GET',
    '/sandose-reports/reports/2026/11/LAB-2201.pdf',
    canonicalQuery,
    'host:s3.ap-south-1.amazonaws.com\n',
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    '20261122T100000Z',
    '20261122/ap-south-1/s3/aws4_request',
    sha256(canonicalRequest),
  ].join('\n');
  const kSigning = hmac(
    hmac(hmac(hmac('AWS4' + credentials.secretAccessKey, '20261122'), 'ap-south-1'), 's3'),
    'aws4_request',
  );
  const expected = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');
  check('signature matches an independent SigV4 implementation', q.get('X-Amz-Signature') === expected, `${q.get('X-Amz-Signature').slice(0, 12)} vs ${expected.slice(0, 12)}`);

  // Determinism + expiry cap
  const again = presignUrl({ host: 's3.ap-south-1.amazonaws.com', bucket: 'sandose-reports', key: 'reports/2026/11/LAB-2201.pdf', region: 'ap-south-1', credentials, now, expiresIn: 900 });
  check('same inputs → same URL (deterministic)', again === signed);
  const week = new URL(presignUrl({ host: 's3.ap-south-1.amazonaws.com', bucket: 'b', key: 'k', region: 'ap-south-1', credentials, now, expiresIn: 999_999 })).searchParams;
  check('expiry capped at 7 days', week.get('X-Amz-Expires') === '604800', week.get('X-Amz-Expires'));

  check('presigned link is valid inside its window', presignedUrlIsValid(signed, new Date('2026-11-22T10:10:00Z')) === true);
  check('presigned link is invalid after expiry', presignedUrlIsValid(signed, new Date('2026-11-22T10:20:00Z')) === false);
  check('non-presigned URL is not treated as valid', presignedUrlIsValid('https://example.com/report.pdf') === false);

  // Session tokens must appear when using STS credentials
  const sts = new URL(presignUrl({ host: 's3.ap-south-1.amazonaws.com', bucket: 'b', key: 'k', region: 'ap-south-1', credentials: { ...credentials, sessionToken: 'TOKEN123' }, now, expiresIn: 60 })).searchParams;
  check('session token included for STS credentials', sts.get('X-Amz-Security-Token') === 'TOKEN123');

  // Header signing for uploads
  const headers = signHeaders({
    method: 'PUT',
    host: 's3.ap-south-1.amazonaws.com',
    path: '/sandose-reports/reports/2026/11/LAB-2201.pdf',
    region: 'ap-south-1',
    credentials,
    now,
    payload: Buffer.from('%PDF-1.7 x'),
    contentType: 'application/pdf',
  });
  check('upload headers carry an Authorization', /^AWS4-HMAC-SHA256 Credential=.*SignedHeaders=.*Signature=[0-9a-f]{64}$/.test(headers.Authorization));
  check('payload hash header is the sha256 of the body', headers['x-amz-content-sha256'] === crypto.createHash('sha256').update('%PDF-1.7 x').digest('hex'));
  check('content-type signed in', headers.Authorization.includes('content-type'));
  check('uri encoding escapes reserved characters', uriEncode('a b/c') === 'a%20b%2Fc', uriEncode('a b/c'));

  console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
  process.exit(fail === 0 ? 0 : 1);
})();
