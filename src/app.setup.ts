import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AllExceptionsFilter } from './common/filters/http-exception.filter.js';
import { TransformInterceptor } from './common/interceptors/transform.interceptor.js';
import { allowedOrigins, trustedProxy } from './common/utils/http-config.js';

/** Everything between "app created" and "app listening". The e2e tests use it too. */
export function configureApp(app: NestExpressApplication): void {
  app.setGlobalPrefix('api/v1');
  app.enableCors({ origin: allowedOrigins(process.env.FRONTEND_URL) });
  // Rate limits count per client address, which a proxy hides unless it is trusted.
  app.set('trust proxy', trustedProxy(process.env.TRUST_PROXY));

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(new TransformInterceptor());
}
