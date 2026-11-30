import { Injectable, NestInterceptor, ExecutionContext, CallHandler } from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { PrismaService } from '../prisma.service';

/**
 * Writes an AuditLog row for every mutating request (POST/PATCH/DELETE).
 * NABL auditors require this — never disable in production.
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(private prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest();
    const method = req.method;
    if (!['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) return next.handle();

    return next.handle().pipe(
      tap(async (response) => {
        try {
          await this.prisma.auditLog.create({
            data: {
              userId: req.user?.sub ?? null,
              action: `${method} ${req.route?.path ?? req.url}`,
              entity: req.route?.path ?? 'unknown',
              entityId: req.params?.id ?? req.body?.labNo ?? 'n/a',
              newValue: JSON.stringify(req.body ?? {}).slice(0, 4000),
              ipAddress: req.ip,
            },
          });
        } catch {
          // never block the request on audit failure — log to console in prod
        }
      }),
    );
  }
}
