import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/filters/http-exception.filter.js';
import { NoNullCharactersPipe } from './common/pipes/no-null-characters.pipe.js';
import { TransformInterceptor } from './common/interceptors/transform.interceptor.js';
import { allowedOrigins, trustedProxy } from './common/utils/http-config.js';

/** Everything between "app created" and "app listening". The e2e tests use it too. */
export function configureApp(app: NestExpressApplication): void {
  // Security headers. Without "upgrade-insecure-requests", which would break Swagger UI
  // over plain http.
  app.use(
    helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }),
  );
  app.setGlobalPrefix('api/v1');
  app.enableCors({ origin: allowedOrigins(process.env.FRONTEND_URL) });
  // Rate limits count per client address, which a proxy hides unless it is trusted.
  app.set('trust proxy', trustedProxy(process.env.TRUST_PROXY));

  app.useGlobalPipes(
    new NoNullCharactersPipe(),
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(new TransformInterceptor());
}
