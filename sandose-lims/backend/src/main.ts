import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
// compression ships as CommonJS `export =`. With esModuleInterop off a default
// import compiles to `.default` and is undefined at runtime — keep the require form.
import compression = require('compression');
import { AppModule } from './app.module';

async function bootstrap() {
  // rawBody keeps the exact bytes for Razorpay webhook HMAC verification
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });

  // Behind exactly one proxy (ALB, Nginx or Caddy). Without this every request
  // carries the proxy's IP and the global throttle buckets the whole lab together.
  app.set('trust proxy', 1);

  // Security headers + gzip. The SPA is served from S3/CloudFront, not from here,
  // so this only decorates API responses — but they are the ones a browser keeps.
  app.use(helmet());
  app.use(compression());

  // Let in-flight bills/PDFs finish before the container exits.
  app.enableShutdownHooks();

  app.setGlobalPrefix('api/v1');
  app.enableCors({ origin: process.env.FRONTEND_URL ?? 'http://localhost:5173', credentials: true });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  const port = process.env.PORT ?? 3001;
  await app.listen(port);
  console.log(`SanDose LIMS API running on http://localhost:${port}/api/v1`);
}
bootstrap();
