/**
 * Read-replica routing checks.
 *
 * The dangerous failure is silent: MIS quietly querying the primary while the
 * dashboard claims "replica". These checks pin the decision function, and assert
 * that an unset replica really does fall back to the primary client.
 */

const BACKEND_ROOT = require('node:path').resolve(__dirname, '..');
const { resolveReadSource, PrismaReadService } = require(BACKEND_ROOT + '/dist/common/prisma-read.service.js');

let fail = 0;
const check = (name, cond, extra) => {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra !== undefined ? ' — ' + extra : ''}`);
  if (!cond) fail++;
};

const PRIMARY = 'postgresql://lab:pw@primary:5432/sandose?schema=public';
const REPLICA = 'postgresql://lab:pw@replica:5432/sandose?schema=public';

check('no replica URL → primary', resolveReadSource({ DATABASE_URL: PRIMARY }) === 'primary');
check('replica URL set → replica', resolveReadSource({ DATABASE_URL: PRIMARY, DATABASE_REPLICA_URL: REPLICA }) === 'replica');
check(
  'replica URL identical to primary → primary (no double connections)',
  resolveReadSource({ DATABASE_URL: PRIMARY, DATABASE_REPLICA_URL: PRIMARY }) === 'primary',
);
check(
  'replica URL identical apart from whitespace → primary',
  resolveReadSource({ DATABASE_URL: PRIMARY, DATABASE_REPLICA_URL: `  ${PRIMARY}  ` }) === 'primary',
);
check(
  'READ_REPLICA_ENABLED=false wins even with a replica URL',
  resolveReadSource({ DATABASE_URL: PRIMARY, DATABASE_REPLICA_URL: REPLICA, READ_REPLICA_ENABLED: 'false' }) === 'primary',
);
check(
  'blank replica URL is ignored',
  resolveReadSource({ DATABASE_URL: PRIMARY, DATABASE_REPLICA_URL: '   ' }) === 'primary',
);

// With no replica configured the service must hand back the primary client.
{
  const original = { ...process.env };
  delete process.env.DATABASE_REPLICA_URL;
  const stubPrimary = { tag: 'primary-client' };
  const svc = new PrismaReadService(stubPrimary);
  check('unconfigured service reports source=primary', svc.source === 'primary');
  check('unconfigured service resolves to primary', svc.resolvedSource === 'primary');
  check('client is the primary when no replica', svc.client === stubPrimary);
  check('no replicaUrl recorded', svc.replicaUrl === null);
  process.env = original;
}

console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
process.exit(fail === 0 ? 0 : 1);
