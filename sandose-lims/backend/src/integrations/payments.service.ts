import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { PrismaService } from '../common/prisma.service';

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(private prisma: PrismaService) {}

  private get live() {
    return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
  }

  /** Create a UPI-collectable payment link for a bill. */
  async createLink(input: { amount: number; labNo?: string; billId?: string; patientName?: string; phone?: string }) {
    if (!(input.amount > 0)) throw new BadRequestException('Amount must be greater than zero');

    const reference = `SND-${Date.now().toString(36).toUpperCase()}`;
    let providerRef: string | undefined;
    let shortUrl: string | undefined;

    if (this.live) {
      const res = await fetch('https://api.razorpay.com/v1/payment_links', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64')}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: Math.round(input.amount * 100),
          currency: 'INR',
          accept_partial: false,
          reference_id: reference,
          description: `Lab bill ${input.labNo ?? ''}`.trim(),
          customer: { name: input.patientName, contact: input.phone },
          notify: { sms: true, email: false },
          reminder_enable: true,
          notes: { labNo: input.labNo ?? '', billId: input.billId ?? '' },
        }),
      });
      const json = (await res.json()) as { id?: string; short_url?: string; error?: { description: string } };
      if (!res.ok) throw new BadRequestException(json.error?.description ?? `Razorpay ${res.status}`);
      providerRef = json.id;
      shortUrl = json.short_url;
    } else {
      // Dry-run: deterministic mock URL so the UI + QR flow is demoable
      providerRef = `plink_dry_${reference}`;
      shortUrl = `https://rzp.io/i/${reference}`;
    }

    const link = await this.prisma.paymentLink.create({
      data: {
        reference,
        billId: input.billId ?? null,
        labNo: input.labNo ?? null,
        amount: input.amount,
        providerRef,
        shortUrl,
        qrData: `upi://pay?pa=${process.env.UPI_VPA ?? 'lapetos@upi'}&pn=Lapetos%20Healthcare&am=${input.amount}&cu=INR&tn=${reference}`,
        status: 'Created',
      },
    });

    this.logger.log(`Payment link ${reference} for ₹${input.amount} (${this.live ? 'razorpay' : 'dry-run'})`);
    return link;
  }

  /** Razorpay webhook: verify HMAC-SHA256 signature then mark paid. */
  async handleWebhook(rawBody: string, signature: string) {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!secret) throw new BadRequestException('RAZORPAY_WEBHOOK_SECRET not configured');

    const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
    const a = Buffer.from(expected);
    const b = Buffer.from(signature ?? '');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new BadRequestException('Invalid webhook signature');
    }

    const payload = JSON.parse(rawBody) as {
      event: string;
      payload?: { payment_link?: { entity?: { reference_id?: string; status?: string } } };
    };

    const reference = payload.payload?.payment_link?.entity?.reference_id;
    if (!reference) return { ok: true, ignored: 'no reference_id' };

    const link = await this.prisma.paymentLink.findUnique({ where: { reference } });
    if (!link) return { ok: true, ignored: 'unknown reference' };

    if (payload.event === 'payment_link.paid') {
      await this.prisma.paymentLink.update({
        where: { id: link.id },
        data: { status: 'Paid', paidAt: new Date() },
      });
      await this.prisma.auditLog.create({
        data: {
          action: 'PAYMENT_RECEIVED',
          entity: 'PaymentLink',
          entityId: link.id,
          newValue: `${reference} ₹${link.amount}`,
        },
      });
    }
    return { ok: true, reference, event: payload.event };
  }

  async status(reference: string) {
    const link = await this.prisma.paymentLink.findUnique({ where: { reference } });
    if (!link) throw new BadRequestException('Payment link not found');
    return link;
  }

  async list(limit = 100) {
    return this.prisma.paymentLink.findMany({ orderBy: { createdAt: 'desc' }, take: limit });
  }

  async reconcile() {
    const [created, paid] = await Promise.all([
      this.prisma.paymentLink.count({ where: { status: 'Created' } }),
      this.prisma.paymentLink.count({ where: { status: 'Paid' } }),
    ]);
    return { created, paid, live: this.live };
  }
}
