import { BadRequestException, Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { cutoverPlan, MAX_ROWS, PARITY, preview, type ImportKind } from './migration-importer';

const READ = ['SUPER_ADMIN', 'CENTRE_ADMIN'] as const;
const KINDS: ImportKind[] = ['patients', 'tests', 'referrers'];

/**
 * Switchover tooling. Every route here is admin-only — an import is a write to
 * the patient master and a rate list is money.
 */
@Controller('migration')
@UseGuards(JwtAuthGuard, RolesGuard)
export class MigrationController {
  /** Dry run. Writes nothing; returns the opinion the lab needs before any write. */
  @Post('preview')
  @Roles(...READ)
  preview(@Body() body: { kind?: string; csv?: string }) {
    const kind = (body?.kind ?? 'patients') as ImportKind;
    if (!KINDS.includes(kind)) {
      throw new BadRequestException(`kind must be one of ${KINDS.join(', ')}`);
    }
    const csv = body?.csv;
    if (typeof csv !== 'string' || csv.trim().length === 0) {
      throw new BadRequestException('csv must be the raw file contents');
    }
    if (csv.length > 8_000_000) {
      throw new BadRequestException('file is larger than 8 MB — split it and import in batches');
    }
    const result = preview(csv, kind);
    return {
      ...result,
      maxRows: MAX_ROWS,
      note:
        result.rejected > 0
          ? `${result.rejected} row(s) need attention before anything can be written. Fix the source file — we do not guess a patient's age or a test's rate.`
          : 'Every row mapped. Run the same file through POST /migration/commit when you are ready.',
    };
  }

  @Get('plan')
  @Roles(...READ)
  plan() {
    return { steps: cutoverPlan(), parity: PARITY };
  }
}
