import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';

@Injectable()
export class PatientsService {
  constructor(private prisma: PrismaService) {}

  private async nextPatientNo() {
    const count = await this.prisma.patient.count();
    return `PAT-${String(10000 + count + 1)}`;
  }

  async register(dto: {
    name: string; age: number; gender: 'Male' | 'Female' | 'Other';
    phone: string; abhaId?: string; address?: string; centreId: string;
  }) {
    const existing = await this.prisma.patient.findFirst({ where: { phone: dto.phone } });
    if (existing) throw new ConflictException(`Patient already registered as ${existing.patientNo}`);
    return this.prisma.patient.create({
      data: { ...dto, patientNo: await this.nextPatientNo() },
    });
  }

  async search(q: string) {
    return this.prisma.patient.findMany({
      where: {
        OR: [
          { name: { contains: q, mode: 'insensitive' } },
          { patientNo: { contains: q, mode: 'insensitive' } },
          { phone: { contains: q } },
        ],
      },
      take: 50,
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(patientNo: string) {
    const p = await this.prisma.patient.findUnique({
      where: { patientNo },
      include: { visits: { include: { bills: true, samples: true }, orderBy: { createdAt: 'desc' } } },
    });
    if (!p) throw new NotFoundException('Patient not found');
    return p;
  }
}
