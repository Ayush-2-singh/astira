import type { Channel } from 'amqplib';

/** Direct exchange the lab-PC publisher writes to. */
export const BRIDGE_EXCHANGE = 'sandose.bridge';
export const BRIDGE_ROUTING_KEY = 'result';
/** Durable queue the API consumes. One message is one bridge result line. */
export const BRIDGE_QUEUE = 'sandose.bridge.results';
/** Messages that still fail after BRIDGE_MAX_ATTEMPTS land here. */
export const BRIDGE_DLQ = 'sandose.bridge.results.dlq';
export const BRIDGE_MAX_ATTEMPTS = 5;

export type BridgeQueueMessage = {
  /** The raw `LabNo:…,Reading:…` line lis-bridge wrote. */
  line: string;
  /** Result file the line came from, for the analyzer audit row. */
  sourceFile: string;
  publishedAt?: string;
};

export function rabbitmqUrl(): string {
  return (process.env.RABBITMQ_URL ?? '').trim();
}

/** Declare the exchange, the results queue and its dead-letter queue. */
export async function assertBridgeTopology(channel: Channel): Promise<void> {
  await channel.assertExchange(BRIDGE_EXCHANGE, 'direct', { durable: true });
  await channel.assertQueue(BRIDGE_DLQ, { durable: true });
  await channel.assertQueue(BRIDGE_QUEUE, {
    durable: true,
    arguments: {
      'x-dead-letter-exchange': '',
      'x-dead-letter-routing-key': BRIDGE_DLQ,
    },
  });
  await channel.bindQueue(BRIDGE_QUEUE, BRIDGE_EXCHANGE, BRIDGE_ROUTING_KEY);
}

/**
 * Accept either the publisher's JSON envelope or a bare result line.
 * Returns null when the body is not something the importer can read.
 */
export function parseBridgeQueueMessage(body: string): { line: string; sourceFile: string } | null {
  const text = body.replace(/^\uFEFF/, '').trim();
  if (!text) return null;

  if (text.startsWith('{')) {
    try {
      const json = JSON.parse(text) as Partial<BridgeQueueMessage>;
      if (typeof json.line !== 'string' || !json.line.trim()) return null;
      const sourceFile = typeof json.sourceFile === 'string' && json.sourceFile.trim()
        ? json.sourceFile.trim()
        : 'rabbitmq';
      return { line: json.line.trim(), sourceFile };
    } catch {
      return null;
    }
  }

  if (text.includes('LabNo:')) return { line: text, sourceFile: 'rabbitmq' };
  return null;
}
