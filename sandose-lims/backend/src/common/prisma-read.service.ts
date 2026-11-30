import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaService } from './prisma.service';

/**
 * Read-path routing for reporting queries.
 *
 * MIS/TAT aggregates scan tens of thousands of visits and results; running them
 * on the transactional primary makes result entry feel slow at peak collection
 * hours. When `DATABASE_REPLICA_URL` is set, reporting reads go to the replica
 * and everything else stays on the primary.
 *
 * Design notes:
 *  - Prisma has no cross-client transaction, so this is deliberately read-only:
 *    no writes are ever issued through `client`.
 *  - If the replica is unset (dev, small deployments) the primary is used, and
 *    `source` reports "primary" so the UI can say which is in play.
 *  - Replica lag can make a just-entered result invisible to MIS for a few
 *    hundred milliseconds. That is the accepted trade: MIS is not a live feed,
 *    and a stale-by-a-second aggregate is far better than a slow result entry.
 */
export type ReadSource = 'replica' | 'primary';

/** Pure: which source would be used for the given environment. */
export function resolveReadSource(env: Record<string, string | undefined> = process.env): ReadSource {
  const url = env.DATABASE_REPLICA_URL?.trim();
  if (!url) return 'primary';
  // A replica URL that points at the primary would double connections for nothing.
  if (env.DATABASE_URL && url === env.DATABASE_URL.trim()) return 'primary';
  if (env.READ_REPLICA_ENABLED === 'false') return 'primary';
  return 'replica';
}

@Injectable()
export class PrismaReadService implements OnModuleDestroy {
  private readonly logger = new Logger(PrismaReadService.name);
  private replica: PrismaClient | null = null;
  readonly source: ReadSource;
  readonly replicaUrl: string | null;

  constructor(private primary: PrismaService) {
    this.source = resolveReadSource();
    this.replicaUrl = this.source === 'replica' ? (process.env.DATABASE_REPLICA_URL as string) : null;

    if (this.replicaUrl) {
      this.replica = new PrismaClient({ datasources: { db: { url: this.replicaUrl } } });
      this.logger.log('Reporting reads routed to the read replica');
      void this.replica
        .$connect()
        .then(() => this.logger.log('Replica connected'))
        .catch((e: Error) => {
          this.logger.warn(`Replica unreachable (${e.message}) — falling back to the primary`);
          this.replica = null;
        });
    } else {
      this.logger.log('No read replica configured — reporting reads use the primary');
    }
  }

  /** The client reporting code should query. Falls back to primary. */
  get client(): PrismaClient {
    return this.replica ?? this.primary;
  }

  get resolvedSource(): ReadSource {
    return this.replica ? 'replica' : 'primary';
  }

  /** Cheap liveness probe for the health endpoint. */
  async ping(): Promise<{ source: ReadSource; ok: boolean; latencyMs: number | null }> {
    const started = Date.now();
    try {
      await this.client.$queryRaw`SELECT 1`;
      return { source: this.resolvedSource, ok: true, latencyMs: Date.now() - started };
    } catch {
      return { source: this.resolvedSource, ok: false, latencyMs: null };
    }
  }

  async onModuleDestroy() {
    if (this.replica) await this.replica.$disconnect().catch(() => undefined);
  }
}
