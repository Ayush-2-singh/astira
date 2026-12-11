/**
 * Parser for the RabbitMQ envelope the bridge publisher sends.
 * No broker and no database: npm run build && node test/bridge-queue.check.js
 */
const path = require('node:path');

const { parseBridgeQueueMessage, BRIDGE_QUEUE, BRIDGE_EXCHANGE } = require(
  path.resolve(__dirname, '../dist/integrations/bridge-queue.js'),
);

let fail = 0;
const ok = (name, cond, extra) => {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra !== undefined ? ' — ' + extra : ''}`);
  if (!cond) fail++;
};

const line = 'LabNo:BAR00517,Machine_ID:ASTIRA,Machine_ParamID:ASTIRA_UREA,Reading:12';

const wrapped = parseBridgeQueueMessage(
  JSON.stringify({ line, sourceFile: '20261126_.txt', publishedAt: '2026-11-26T00:00:00.000Z' }),
);
ok('json envelope keeps the line and file', wrapped && wrapped.line === line && wrapped.sourceFile === '20261126_.txt');

const bare = parseBridgeQueueMessage(line);
ok('bare result line is accepted', bare && bare.line === line && bare.sourceFile === 'rabbitmq');

ok('empty body is dropped', parseBridgeQueueMessage('   ') === null);
ok('json without a line is dropped', parseBridgeQueueMessage('{"sourceFile":"x"}') === null);
ok('unrelated text is dropped', parseBridgeQueueMessage('hello') === null);
ok('queue names are stable', BRIDGE_QUEUE === 'sandose.bridge.results' && BRIDGE_EXCHANGE === 'sandose.bridge');

console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
process.exit(fail === 0 ? 0 : 1);
