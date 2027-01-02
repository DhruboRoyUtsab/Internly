import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import type { Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';

const PASSWORD = 'Str0ngPass1';

interface Mail {
  to: string;
  subject: string;
  html: string;
}

interface Options {
  token?: string;
  body?: object;
  /** Sent as a multipart form together with `body`, in the field `document` by default. */
  file?: { name: string; data: Buffer; field?: string };
  /** Client address. By default every call has its own, so rate limits stay out of the way. */
  from?: string;
}

export interface Account {
  id: string;
  email: string;
  password: string;
  accessToken: string;
  refreshToken: string;
}

export type TestApp = Awaited<ReturnType<typeof startApp>>;

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

/** An empty Postgres that runs in memory and is gone after `stop()`. */
export async function startDatabase() {
  const db = await PGlite.create({ extensions: { uuid_ossp } });
  const port = await freePort();
  const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1', maxConnections: 20 });
  await server.start();
  return {
    connection: {
      host: '127.0.0.1',
      port,
      username: 'postgres',
      password: 'postgres',
      database: 'postgres',
    },
    stop: async () => {
      await server.stop();
      await db.close();
    },
  };
}

/**
 * The real application on its own Postgres, which runs in memory and is gone afterwards.
 * Mail is collected in `mails` and Stripe stays in demo mode.
 */
export async function startApp() {
  const { connection, stop } = await startDatabase();

  // AppModule reads these when it is imported, so the import comes after them. Values set
  // here win over .env. That keeps the tests away from the developer's own database.
  Object.assign(process.env, {
    DB_HOST: connection.host,
    DB_PORT: String(connection.port),
    DB_USERNAME: connection.username,
    DB_PASSWORD: connection.password,
    DB_NAME: connection.database,
    JWT_ACCESS_SECRET: 'e2e-access',
    JWT_REFRESH_SECRET: 'e2e-refresh',
    JWT_ACCESS_EXPIRES: '15m',
    JWT_REFRESH_EXPIRES: '7d',
    SMTP_HOST: '',
    STRIPE_SECRET_KEY: 'sk_test_demo_mode',
    TRUST_PROXY: 'loopback',
  });
  // A second startApp() in one file must not get the module of the first.
  vi.resetModules();
  const [{ AppModule }, { configureApp }, { MailService }, { Users }] = await Promise.all([
    import('../../src/app.module.js'),
    import('../../src/app.setup.js'),
    import('../../src/mail/mail.service.js'),
    import('../../src/users/entity/user.entity.js'),
  ]);

  const mails: Mail[] = [];
  const testing = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailService)
    .useValue({
      send: async (to: string, subject: string, html: string) => {
        mails.push({ to, subject, html });
      },
    })
    .compile();
  const app = testing.createNestApplication<NestExpressApplication>({
    rawBody: true,
    logger: false,
  });
  configureApp(app);
  await app.init();
  const dataSource = app.get(DataSource);
  const users = dataSource.getRepository(Users);

  let address = 0;
  const call = async (
    method: 'get' | 'post' | 'patch' | 'put' | 'delete',
    path: string,
    { token, body, file, from = `10.0.${address >> 8}.${address++ & 255}` }: Options = {},
  ) => {
    let req = request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('x-forwarded-for', from);
    if (token) req = req.set('authorization', `Bearer ${token}`);
    const res = file
      ? await req
          .field({ ...body })
          .attach(file.field ?? 'document', file.data, file.name)
      : await req.send(body);
    return {
      status: res.status,
      data: res.body?.data,
      meta: res.body?.meta,
      message: res.body?.message,
      body: res.body,
      headers: res.headers,
    };
  };

  /** The token in the newest mail to this address. */
  const mailedToken = (to: string) =>
    />([0-9a-f]{64})</.exec(mails.findLast((mail) => mail.to === to)?.html ?? '')?.[1];

  const login = async (email: string, password = PASSWORD) =>
    call('post', '/auth/login', { body: { email, password } });

  let count = 0;
  /** Signs up through the API. Only the admin role is set directly, as the seed script does. */
  const createAccount = async (role: 'student' | 'recruiter' | 'admin'): Promise<Account> => {
    const email = `${role}${++count}@example.test`;
    const signUp = role === 'recruiter' ? 'recruiter' : 'student';
    const registered = await call('post', `/auth/register/${signUp}`, {
      body: { fullName: `${role} ${count}`, email, password: PASSWORD },
    });
    await call('post', '/auth/verify-email', { body: { token: mailedToken(email) } });
    const { id } = registered.data;
    if (role === 'admin') await users.update({ id }, { role: 'ADMIN' });
    const { data } = await login(email);
    return { id, email, password: PASSWORD, ...data };
  };

  /** A service of the app. Import its class after startApp(), which loads the modules anew. */
  const get = <T>(service: Type<T>): T => app.get(service, { strict: false });

  const close = async () => {
    await app.close();
    await stop();
  };

  return { call, close, createAccount, dataSource, get, login, mailedToken, mails };
}
