import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
// pdfkit ships CJS; import via namespace so both ESM/CJS builds work
import PDFDocument = require('pdfkit');
import { PrismaService } from '../common/prisma.service';

/**
 * NABL-style report PDF. Streams to the HTTP response — no temp files,
 * no headless Chromium (works on any small container).
 */
@Injectable()
export class ReportPdfService {
  constructor(private prisma: PrismaService) {}

  /**
   * A report may only leave the lab once a pathologist has signed the results:
   * unvalidated (machine-imported) values must never print as verified.
   */
  async ready(labNo: string) {
    const visit = await this.prisma.visit.findUnique({
      where: { labNo },
      select: { id: true, results: { select: { status: true } } },
    });
    if (!visit) throw new NotFoundException('Lab number not found');
    const validated = visit.results.filter(
      (r) => r.status === 'Validated' || r.status === 'Dispatched',
    ).length;
    if (!validated) {
      throw new BadRequestException('No validated results for this lab number yet');
    }
    return { validated };
  }

  async build(labNo: string, res: NodeJS.WritableStream) {
    const visit = await this.prisma.visit.findUnique({
      where: { labNo },
      include: {
        patient: true,
        centre: true,
        results: { include: { test: true } },
        samples: true,
        bills: true,
      },
    });
    if (!visit) throw new NotFoundException('Lab number not found');

    const doc = new PDFDocument({ size: 'A4', margin: 44 });
    doc.pipe(res);

    const BRAND = '#7a4a2b';
    const MUTED = '#6b7280';
    const pageWidth = doc.page.width - 88;

    // ── Header ──
    doc.rect(0, 0, doc.page.width, 92).fill(BRAND);
    doc.fillColor('#ffffff').fontSize(18).font('Helvetica-Bold').text('LAPETOS HEALTHCARE', 44, 26);
    doc.fontSize(8).font('Helvetica').fillColor('#f3e6da');
    doc.text(`${visit.centre.name} · Centre ${visit.centre.code}${visit.centre.city ? ` · ${visit.centre.city}` : ''}`, 44, 50);
    doc.text(`NABL accredited · ISO 15189 · GSTIN ${visit.bills[0]?.gstin ?? process.env.LAB_GSTIN ?? '—'}`, 44, 63);
    doc.fontSize(13).font('Helvetica-Bold').fillColor('#ffffff').text('DIAGNOSTIC REPORT', 44, 60, { align: 'right', width: pageWidth });

    // ── Patient block ──
    let y = 112;
    doc.fillColor('#111827').fontSize(10).font('Helvetica-Bold').text('Patient details', 44, y);
    doc.moveTo(44, y + 14).lineTo(44 + pageWidth, y + 14).strokeColor('#e5e7eb').stroke();
    y += 24;

    const left = [
      ['Name', visit.patient.name],
      ['Patient No', visit.patient.patientNo],
      ['Age / Gender', `${visit.patient.age} / ${visit.patient.gender}`],
    ];
    const right = [
      ['Lab No', visit.labNo],
      ['Visit No', visit.visitNo],
      ['Registered', visit.createdAt.toLocaleString('en-IN')],
      ['ABHA', visit.patient.abhaId ?? '—'],
    ];

    doc.fontSize(8.5);
    left.forEach(([k, v], i) => {
      doc.font('Helvetica').fillColor(MUTED).text(`${k}`, 44, y + i * 13, { width: 70 });
      doc.font('Helvetica-Bold').fillColor('#111827').text(String(v), 118, y + i * 13, { width: 180 });
    });
    right.forEach(([k, v], i) => {
      doc.font('Helvetica').fillColor(MUTED).text(`${k}`, 320, y + i * 13, { width: 70 });
      doc.font('Helvetica-Bold').fillColor('#111827').text(String(v), 392, y + i * 13, { width: pageWidth - 348 });
    });
    y += 60;

    // ── Results table ──
    doc.fillColor('#111827').fontSize(10).font('Helvetica-Bold').text('Results', 44, y);
    doc.moveTo(44, y + 14).lineTo(44 + pageWidth, y + 14).strokeColor('#e5e7eb').stroke();
    y += 24;

    const cols = [
      { x: 44, w: 190, label: 'Test' },
      { x: 240, w: 80, label: 'Result' },
      { x: 324, w: 60, label: 'Unit' },
      { x: 390, w: 110, label: 'Reference' },
      { x: 504, w: 48, label: 'Flag' },
    ];

    doc.rect(44, y - 4, pageWidth, 18).fill('#f7f3ef');
    doc.fillColor(BRAND).fontSize(8).font('Helvetica-Bold');
    cols.forEach((c) => doc.text(c.label, c.x + 4, y + 1, { width: c.w }));
    y += 20;

    const flagColor = (f: string) => (f === 'Normal' ? '#111827' : f === 'Critical' ? '#a44640' : '#936219');

    // Only signed-off results are printed on the report.
    const printable = visit.results.filter(
      (r) => r.status === 'Validated' || r.status === 'Dispatched',
    );

    if (!printable.length) {
      doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(8.5).text('No validated results for this visit yet.', 48, y);
      y += 16;
    }

    printable.forEach((r) => {
      const ref = r.refLow && r.refHigh ? `${r.refLow} – ${r.refHigh}` : '—';
      doc.font('Helvetica').fontSize(8.5).fillColor('#111827');
      doc.text(r.test.name, cols[0].x + 4, y, { width: cols[0].w });
      doc.font('Helvetica-Bold').fillColor(flagColor(r.flag)).text(`${r.value}`, cols[1].x + 4, y, { width: cols[1].w });
      doc.font('Helvetica').fillColor('#111827').text(r.unit ?? '—', cols[2].x + 4, y, { width: cols[2].w });
      doc.text(ref, cols[3].x + 4, y, { width: cols[3].w });
      doc.fillColor(flagColor(r.flag)).text(r.flag === 'Normal' ? '' : r.flag, cols[4].x + 4, y, { width: cols[4].w });
      y += 15;
      doc.moveTo(44, y - 3).lineTo(44 + pageWidth, y - 3).strokeColor('#f1f3f5').stroke();
      if (y > 700) {
        doc.addPage();
        // continuation header keeps every page identifiable (NABL requirement)
        doc.rect(0, 0, doc.page.width, 34).fill(BRAND);
        doc.fillColor('#ffffff').fontSize(8).font('Helvetica-Bold')
          .text(`LAPETOS HEALTHCARE · ${visit.patient.name} · ${visit.labNo} · continued`, 44, 12, {
            width: pageWidth,
            lineBreak: false,
          });
        doc.fillColor(BRAND).fontSize(8).font('Helvetica-Bold');
        y = 62;
      }
    });

    // ── Footer / signature ──
    y += 18;
    doc.fillColor(MUTED).font('Helvetica').fontSize(7.5);
    doc.text(
      'This is a digitally signed report. Results are validated by a qualified pathologist. Abnormal values are marked in colour.',
      44,
      y,
      { width: pageWidth },
    );
    y += 26;

    doc.moveTo(44 + pageWidth - 190, y + 24).lineTo(44 + pageWidth, y + 24).strokeColor('#9ca3af').stroke();
    doc.fillColor('#111827').font('Helvetica-Bold').fontSize(8.5);
    doc.text(process.env.PATHOLOGIST_NAME ?? 'Dr. A. Sharma, MD (Pathology)', 44 + pageWidth - 190, y + 28, { width: 190, align: 'center' });
    doc.font('Helvetica').fillColor(MUTED).fontSize(7.5).text('Digitally verified · NABL e-signature', 44 + pageWidth - 190, y + 40, { width: 190, align: 'center' });

    // Draw the footer with the bottom margin neutralised. pdfkit paginates
    // any text whose box touches the margin, which otherwise produced a
    // blank trailing page.
    const generated = `Generated ${new Date().toLocaleString('en-IN')} · SanDose LIMS · Lab ${visit.labNo}`;
    const savedBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.fontSize(7).fillColor('#9ca3af').text(generated, 44, doc.page.height - 34, {
      width: pageWidth,
      align: 'center',
      lineBreak: false,
    });
    doc.page.margins.bottom = savedBottom;

    doc.end();
    return doc;
  }
}
