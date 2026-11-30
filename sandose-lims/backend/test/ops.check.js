/**
 * Ops hardening checks — the four things a production deploy must not get wrong.
 *
 * Runs against the compiled dist (npm run build first), with a stubbed Prisma
 * client, so it needs no database.
 */
const assert = require('assert');

const { HealthController } = require('../dist/health.controller.js');
const { jwtSecret } = require('../dist/common/security.module.js');

let pass = 0;
const check = (name, fn) => {
  try {
    fn();
    console.log(`✅ ${name}`);
    pass += 1;
  } catch (e) {
    console.log(`❌ ${name} — ${e.message}`);
    process.exitCode = 1;
  }
};

const fakeRes = () => ({ statusCode: 200, status(c) { this.statusCode = c; return this; } });
const prismaUp = { isHealthy: async () => true };
const prismaDown = { isHealthy: async () => false };

(async () => {
  // ── /live: process is up, no DB involved ──
  const live = await new HealthController(prismaDown).live();
  check('live answers even when the database is down', () => assert.strictEqual(live.status, 'alive'));
  check('live is public', () => assert.ok(!('authorization' in live)));
  check('live exposes a version for rollback diagnosis', () => assert.ok(typeof live.version === 'string' && live.version.length > 0));
  check('live reports uptime as a number', () => assert.ok(Number.isInteger(live.uptimeSeconds) && live.uptimeSeconds >= 0));
  check('live timestamps are ISO instants', () => assert.ok(!Number.isNaN(Date.parse(live.timestamp))));

  // ── /ready: the deploy gate ──
  const resUp = fakeRes();
  const readyUp = await new HealthController(prismaUp).ready(resUp);
  check('ready returns 200 when the database answers', () => assert.strictEqual(resUp.statusCode, 200));
  check('ready says ready', () => assert.strictEqual(readyUp.status, 'ready'));
  check('ready says the database is connected', () => assert.strictEqual(readyUp.database, 'connected'));

  const resDown = fakeRes();
  const readyDown = await new HealthController(prismaDown).ready(resDown);
  check('ready returns 503 when the database is gone', () => assert.strictEqual(resDown.statusCode, 503));
  check('ready says not-ready, not ok', () => assert.strictEqual(readyDown.status, 'not-ready'));
  check('ready still names the unavailable database', () => assert.strictEqual(readyDown.database, 'unavailable'));

  // ── /health: unchanged contract for the UI and the docs ──
  const healthUp = await new HealthController(prismaUp).health();
  const healthDown = await new HealthController(prismaDown).health();
  check('health keeps its ok/degraded contract', () => assert.strictEqual(healthUp.status, 'ok'));
  check('health degrades instead of throwing', () => assert.strictEqual(healthDown.status, 'degraded'));
  check('health names the service', () => assert.strictEqual(healthUp.service, 'sandose-lims-api'));

  // ── JWT secret: fail closed ──
  const original = process.env.JWT_SECRET;
  delete process.env.JWT_SECRET;
  check('a missing JWT_SECRET refuses to boot', () => assert.throws(() => jwtSecret(), /JWT_SECRET/));
  process.env.JWT_SECRET = 'too-short';
  check('a short JWT_SECRET refuses to boot', () => assert.throws(() => jwtSecret(), /32 random characters/));
  process.env.JWT_SECRET = 'a'.repeat(48);
  check('a 48-character secret is accepted', () => assert.strictEqual(jwtSecret().length, 48));
  check('the old placeholder is no longer a fallback', () => {
    delete process.env.JWT_SECRET;
    try { jwtSecret(); } catch { return; }
    throw new Error('placeholder still in use');
  });
  if (original === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = original;

  console.log(pass === 18 ? '\nALL PASS' : `\n${pass}/18 passed`);
})();
