import type { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { migrations } from './migrations/index.js';

/** Call it after .env is loaded. */
export const databaseOptions = (): TypeOrmModuleOptions => ({
  type: 'postgres',
  host: process.env.DB_HOST ?? 'localhost',
  port: Number(process.env.DB_PORT ?? 5432),
  username: process.env.DB_USERNAME ?? 'postgres',
  password: process.env.DB_PASSWORD ?? '',
  database: process.env.DB_NAME ?? 'internly',
  autoLoadEntities: true,
  // Tables change only through migrations, which run when the app starts.
  synchronize: false,
  migrations,
  migrationsRun: true,
  invalidWhereValuesBehavior: { undefined: 'ignore' },
});
