/**
 * Lab-PC side of the queue. lis-bridge keeps writing Result/*.txt; this process
 * tails new lines and publishes each one to RabbitMQ. The API consumes that
 * queue and does not need a share of the result folder.
 *
 *   RABBITMQ_URL=amqp://sandose:sandose@127.0.0.1:5672 \
 *   BRIDGE_RESULT_DIR='C:\lis-bridge\Result' \
 *   npm run bridge:publish
 */
import { readFileSync, promises as fs } from 'fs';
import { dirname, join, resolve } from 'path';
import amqp = require('amqplib');
import {
  assertBridgeTopology,
  BRIDGE_EXCHANGE,
  BRIDGE_ROUTING_KEY,
  type BridgeQueueMessage,
} from './integrations/bridge-queue';

const DEFAULT_POLL_MS = 2000;

function loadEnvFile() {
  // Prefer .env, then the lab-PC helper file. Always apply file values so an
  // empty shell variable cannot hide a correct .env (common on Windows).
  for (const name of ['.env', 'lab-pc.publish.env']) {
    let text: string;
    try {
      text = readFileSync(resolve(process.cwd(), name), 'utf8');
    } catch {
      continue;
    }
    text = text.replace(/^\uFEFF/, ''); // Windows Notepad / VS Code UTF-8 BOM
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const idx = line.indexOf('=');
      if (idx === -1) continue;
      const key = line.slice(0, idx).trim().replace(/^\uFEFF/, '');
      let value = line.slice(idx + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (key) process.env[key] = value;
    }
  }
}

function pollMs(): number {
  const value = Number(process.env.BRIDGE_POLL_MS ?? DEFAULT_POLL_MS);
  return Number.isFinite(value) && value >= 500 ? value : DEFAULT_POLL_MS;
}

function stateFile(): string {
  return resolve(process.env.BRIDGE_PUBLISH_STATE_FILE ?? './var/bridge-publish-state.json');
}

async function loadOffsets(): Promise<Record<string, number>> {
  try {
    const json = JSON.parse(await fs.readFile(stateFile(), 'utf8')) as { files?: Record<string, number> };
    const offsets: Record<string, number> = {};
    for (const [name, offset] of Object.entries(json.files ?? {})) {
      if (typeof offset === 'number' && offset >= 0) offsets[name] = offset;
    }
    return offsets;
  } catch {
    return {};
  }
}

async function saveOffsets(offsets: Record<string, number>) {
  const file = stateFile();
  await fs.mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, JSON.stringify({ files: offsets }, null, 2), 'utf8');
  await fs.rename(tmp, file);
}

async function publishNewLines(channel: amqp.ConfirmChannel, resultDir: string, offsets: Record<string, number>) {
  let names: string[];
  try {
    names = await fs.readdir(resultDir);
  } catch (e) {
    console.error(`Cannot read BRIDGE_RESULT_DIR "${resultDir}": ${(e as Error).message}`);
    return;
  }

  let published = 0;
  for (const name of names.filter((n) => n.toLowerCase().endsWith('.txt')).sort()) {
    const full = join(resultDir, name);
    let size = 0;
    try {
      size = (await fs.stat(full)).size;
    } catch {
      continue;
    }
    let offset = offsets[name] ?? 0;
    if (offset > size) offset = 0;
    if (offset === size) continue;

    const buffer = await fs.readFile(full);
    const slice = buffer.subarray(offset);
    const lastNewline = slice.lastIndexOf(0x0a);
    if (lastNewline === -1) continue;

    const chunk = slice.subarray(0, lastNewline + 1).toString('utf8');
    const lines = chunk.split(/\r?\n/).filter((line) => line.trim().length > 0);
    for (const line of lines) {
      const body: BridgeQueueMessage = {
        line,
        sourceFile: name,
        publishedAt: new Date().toISOString(),
      };
      channel.publish(BRIDGE_EXCHANGE, BRIDGE_ROUTING_KEY, Buffer.from(JSON.stringify(body)), {
        persistent: true,
        contentType: 'application/json',
      });
      published += 1;
    }
    await channel.waitForConfirms();
    offsets[name] = offset + lastNewline + 1;
    await saveOffsets(offsets);
  }

  if (published > 0) console.log(`Published ${published} bridge line(s)`);
}

async function main() {
  loadEnvFile();
  const url = (process.env.RABBITMQ_URL ?? '').trim();
  const resultDir = (process.env.BRIDGE_RESULT_DIR ?? '').trim();
  if (!url || !resultDir) {
    console.error('Set RABBITMQ_URL and BRIDGE_RESULT_DIR. This process runs next to lis-bridge, not inside the API.');
    console.error(`  RABBITMQ_URL=${url ? '(set)' : '(missing)'}  BRIDGE_RESULT_DIR=${resultDir ? '(set)' : '(missing)'}`);
    console.error(`  cwd=${process.cwd()}`);
    console.error(`  Tip (PowerShell): $env:RABBITMQ_URL="amqp://sandose:sandose@192.168.101.66:5672"; $env:BRIDGE_RESULT_DIR="C:\\lis-bridge\\Result"; npm run bridge:publish`);
    process.exit(1);
  }

  const offsets = await loadOffsets();
  let stopped = false;
  let conn: amqp.ChannelModel | undefined;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    await conn?.close().catch(() => undefined);
    process.exit(0);
  };
  process.on('SIGINT', () => void stop());
  process.on('SIGTERM', () => void stop());

  while (!stopped) {
    try {
      conn = await amqp.connect(url);
      const channel = await conn.createConfirmChannel();
      await assertBridgeTopology(channel);
      console.log(`Bridge publisher watching "${resultDir}" → ${url.replace(/:\/\/.*@/, '://')}`);
      while (!stopped) {
        await publishNewLines(channel, resultDir, offsets);
        await new Promise((resolve) => setTimeout(resolve, pollMs()));
      }
    } catch (e) {
      console.error(`Publish failed, retrying in 3s: ${(e as Error).message}`);
      await conn?.close().catch(() => undefined);
      conn = undefined;
      if (!stopped) await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error((e as Error).message);
    process.exit(1);
  });
}
