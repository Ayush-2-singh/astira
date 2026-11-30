import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';

type Channel = 'WhatsApp' | 'SMS' | 'Email' | 'Print';

@Injectable()
export class MessagingService {
  private readonly logger = new Logger(MessagingService.name);

  constructor(private prisma: PrismaService) {}

  private get provider(): 'meta' | 'interakt' | 'msg91' | 'dry-run' {
    if (process.env.WHATSAPP_API_TOKEN && process.env.WHATSAPP_PHONE_ID) return 'meta';
    if (process.env.INTERAKT_API_KEY) return 'interakt';
    if (process.env.MSG91_AUTH_KEY) return 'msg91';
    return 'dry-run';
  }

  /** Provider-agnostic send. Falls back to dry-run (logged, not sent) without credentials. */
  async send(input: {
    channel: Channel;
    recipient: string;
    body: string;
    labNo?: string;
    template?: string;
    documentUrl?: string;
  }) {
    if (!input.recipient?.trim()) throw new BadRequestException('Recipient is required');

    const log = await this.prisma.messageLog.create({
      data: {
        channel: input.channel,
        recipient: input.recipient,
        body: input.body,
        labNo: input.labNo ?? null,
        template: input.template ?? null,
        provider: this.provider,
        status: 'Queued',
      },
    });

    try {
      const ref = await this.dispatch(input);
      return this.prisma.messageLog.update({
        where: { id: log.id },
        data: { status: 'Sent', providerRef: ref, sentAt: new Date() },
      });
    } catch (e) {
      return this.prisma.messageLog.update({
        where: { id: log.id },
        data: { status: 'Failed', error: (e as Error).message },
      });
    }
  }

  private async dispatch(input: {
    channel: Channel;
    recipient: string;
    body: string;
    documentUrl?: string;
  }): Promise<string> {
    const p = this.provider;
    if (p === 'dry-run') {
      this.logger.log(`[dry-run] ${input.channel} → ${input.recipient}: ${input.body.slice(0, 80)}`);
      return `dry-${Date.now()}`;
    }

    if (p === 'meta') {
      const res = await fetch(`https://graph.facebook.com/v20.0/${process.env.WHATSAPP_PHONE_ID}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.WHATSAPP_API_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: input.recipient.replace(/\D/g, ''),
          type: 'document',
          document: { link: input.documentUrl, caption: input.body },
        }),
      });
      const json = (await res.json()) as { messages?: Array<{ id: string }>; error?: { message: string } };
      if (!res.ok) throw new Error(json.error?.message ?? `Meta API ${res.status}`);
      return json.messages?.[0]?.id ?? 'unknown';
    }

    if (p === 'interakt') {
      const res = await fetch('https://api.interakt.ai/v1/public/message/', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${process.env.INTERAKT_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          countryCode: '+91',
          phoneNumber: input.recipient.replace(/\D/g, '').slice(-10),
          type: 'Document',
          data: { mediaUrl: input.documentUrl, caption: input.body },
        }),
      });
      if (!res.ok) throw new Error(`Interakt API ${res.status}`);
      return `interakt-${Date.now()}`;
    }

    // msg91
    const res = await fetch('https://api.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/', {
      method: 'POST',
      headers: { authkey: process.env.MSG91_AUTH_KEY ?? '', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        integrated_number: process.env.MSG91_NUMBER,
        content_type: 'template',
        payload: { to: input.recipient.replace(/\D/g, ''), type: 'text', text: input.body },
      }),
    });
    if (!res.ok) throw new Error(`MSG91 API ${res.status}`);
    return `msg91-${Date.now()}`;
  }

  async status() {
    return {
      provider: this.provider,
      configured: this.provider !== 'dry-run',
      channels: ['WhatsApp', 'SMS', 'Email', 'Print'],
      note: this.provider === 'dry-run' ? 'Set WHATSAPP_API_TOKEN + WHATSAPP_PHONE_ID to go live (dry-run logs only)' : 'Live',
    };
  }

  async listLogs(limit = 100) {
    return this.prisma.messageLog.findMany({ orderBy: { createdAt: 'desc' }, take: limit });
  }

  /** Webhook target for delivery receipts from Meta/Interakt. */
  async markDelivered(providerRef: string, status: 'Delivered' | 'Failed', error?: string) {
    const log = await this.prisma.messageLog.findFirst({ where: { providerRef } });
    if (!log) return { updated: false };
    await this.prisma.messageLog.update({
      where: { id: log.id },
      data: { status, error: error ?? null },
    });
    return { updated: true };
  }
}
