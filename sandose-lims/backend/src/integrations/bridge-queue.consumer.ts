import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import amqp = require('amqplib');
import { BridgeIngestService } from './bridge-ingest.service';
import {
  assertBridgeTopology,
  BRIDGE_EXCHANGE,
  BRIDGE_MAX_ATTEMPTS,
  BRIDGE_QUEUE,
  BRIDGE_ROUTING_KEY,
  parseBridgeQueueMessage,
  rabbitmqUrl,
} from './bridge-queue';

/**
 * Sits on the API side of the queue. The bridge publisher (lab PC) is the
 * producer; this process never reads the result folder when RABBITMQ_URL is set.
 */
@Injectable()
export class BridgeQueueConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BridgeQueueConsumer.name);
  private stopped = false;
  private conn?: amqp.ChannelModel;
  private consumed = 0;
  private loop?: Promise<void>;

  constructor(private readonly bridge: BridgeIngestService) {}

  onModuleInit() {
    if (process.env.BRIDGE_ENABLED !== 'true') return;
    if (!rabbitmqUrl()) return;
    this.loop = this.run();
  }

  async onModuleDestroy() {
    this.stopped = true;
    await this.conn?.close().catch(() => undefined);
    await this.loop?.catch(() => undefined);
  }

  private async run() {
    while (!this.stopped) {
      try {
        await this.consumeUntilClosed();
      } catch (e) {
        const message = (e as Error).message;
        this.bridge.noteQueue({ connected: false, lastError: message });
        this.logger.error(`Bridge queue connection failed: ${message}`);
      }
      if (this.stopped) return;
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }

  private async consumeUntilClosed() {
    const conn = await amqp.connect(rabbitmqUrl());
    this.conn = conn;
    const channel = await conn.createChannel();
    await assertBridgeTopology(channel);
    await channel.prefetch(1);
    this.bridge.noteQueue({ connected: true, lastError: null });
    this.logger.log(`Consuming bridge results from ${BRIDGE_QUEUE}`);

    const closed = new Promise<void>((resolve) => {
      conn.on('close', () => resolve());
      conn.on('error', (err: Error) => {
        this.bridge.noteQueue({ connected: false, lastError: err.message });
      });
    });

    channel.consume(BRIDGE_QUEUE, (msg) => {
      if (!msg) return;
      void this.handle(channel, msg);
    });

    await closed;
    this.bridge.noteQueue({ connected: false });
  }

  private async handle(channel: amqp.Channel, msg: amqp.ConsumeMessage) {
    try {
      const parsed = parseBridgeQueueMessage(msg.content.toString('utf8'));
      if (!parsed) {
        this.logger.warn('Dropping a bridge message that is not a result line');
        channel.ack(msg);
        return;
      }
      await this.bridge.ingestLine(parsed.line, parsed.sourceFile);
      channel.ack(msg);
      this.consumed += 1;
      this.bridge.noteQueue({ connected: true, consumed: this.consumed, lastError: null });
    } catch (e) {
      const message = (e as Error).message;
      const retries = Number(msg.properties.headers?.['x-retries'] ?? 0);
      this.bridge.noteQueue({ connected: true, lastError: message });
      this.logger.error(`Bridge message failed (attempt ${retries + 1}): ${message}`);
      if (retries + 1 >= BRIDGE_MAX_ATTEMPTS) {
        channel.nack(msg, false, false);
        return;
      }
      channel.publish(BRIDGE_EXCHANGE, BRIDGE_ROUTING_KEY, msg.content, {
        persistent: true,
        contentType: 'application/json',
        headers: { ...(msg.properties.headers ?? {}), 'x-retries': retries + 1 },
      });
      channel.ack(msg);
    }
  }
}
