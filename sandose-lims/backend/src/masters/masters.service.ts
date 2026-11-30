import { Injectable } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';

@Injectable()
export class MastersService {
  constructor(private prisma: PrismaService) {}

  listPaymentModes() { return this.prisma.paymentMode.findMany({ orderBy: { name: 'asc' } }); }
  createPaymentMode(data: { code: string; name: string; detail?: string }) { return this.prisma.paymentMode.create({ data }); }
  togglePaymentMode(id: string) {
    return this.prisma.paymentMode.update({ where: { id }, data: { isActive: undefined } }).then(async (m) => {
      return this.prisma.paymentMode.update({ where: { id }, data: { isActive: !m.isActive } });
    });
  }

  listConsents() { return this.prisma.consentForm.findMany({ orderBy: { name: 'asc' } }); }
  createConsent(data: { code: string; name: string; detail?: string }) { return this.prisma.consentForm.create({ data }); }

  listHisto() { return this.prisma.histoTemplate.findMany({ orderBy: { name: 'asc' } }); }
  createHisto(data: { code: string; name: string; detail?: string }) { return this.prisma.histoTemplate.create({ data }); }

  listMemberships() { return this.prisma.membershipPlan.findMany({ orderBy: { name: 'asc' } }); }
  createMembership(data: { code: string; name: string; detail?: string }) { return this.prisma.membershipPlan.create({ data }); }

  listTests() { return this.prisma.testMaster.findMany({ orderBy: { name: 'asc' } }); }
  toggleAutoApprove(id: string) {
    return this.prisma.testMaster.findUnique({ where: { id } }).then(async (t) => {
      if (!t) return null;
      return this.prisma.testMaster.update({ where: { id }, data: { autoApprove: !t.autoApprove } });
    });
  }
}
