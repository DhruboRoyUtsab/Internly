// Writes a migration for the difference between the entities and the existing migrations.
// Usage: npm run migration:generate -- AddPhoneToUsers
//
// It works on a Postgres in memory, so it needs no database and changes none.
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';

const name = process.argv[2];
if (!/^[A-Z][A-Za-z0-9]+$/.test(name ?? '')) {
  console.error('Give the migration a name: npm run migration:generate -- AddPhoneToUsers');
  process.exit(1);
}

const db = await PGlite.create({ extensions: { uuid_ossp } });
const port = await new Promise((resolve) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const free = probe.address().port;
    probe.close(() => resolve(free));
  });
});
const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1', maxConnections: 20 });
await server.start();
// Set before the app is imported, so these win over .env.
Object.assign(process.env, {
  DB_HOST: '127.0.0.1',
  DB_PORT: String(port),
  DB_USERNAME: 'postgres',
  DB_PASSWORD: 'postgres',
  DB_NAME: 'postgres',
});

const { AppModule } = await import('../dist/app.module.js');
// compile() connects and runs the existing migrations, but starts nothing else.
const app = await Test.createTestingModule({ imports: [AppModule] }).compile();
const { upQueries, downQueries } = await app
  .get(DataSource)
  .driver.createSchemaBuilder()
  .log();

if (upQueries.length === 0) {
  console.log('The migrations already match the entities. Nothing to do.');
} else {
  const quote = (sql) => `\`${sql.replace(/[\\`]|\$\{/g, (match) => `\\${match}`)}\``;
  const lines = (queries) =>
    queries
      .map(({ query, parameters }) => {
        const args = parameters?.length ? `, ${JSON.stringify(parameters)}` : '';
        return `    await queryRunner.query(${quote(query)}${args});`;
      })
      .join('\n');
  const className = `${name}${Date.now()}`;
  const folder = new URL('../src/database/migrations/', import.meta.url);
  const file = `${className.slice(name.length)}-${name}`;

  writeFileSync(
    new URL(`${file}.ts`, folder),
    `import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ${className} implements MigrationInterface {
  // TypeORM reads the name from here.
  name = '${className}';

  async up(queryRunner: QueryRunner): Promise<void> {
${lines(upQueries)}
  }

  async down(queryRunner: QueryRunner): Promise<void> {
${lines(downQueries.toReversed())}
  }
}
`,
  );
  const index = new URL('index.ts', folder);
  const source = readFileSync(index, 'utf8');
  writeFileSync(
    index,
    `import { ${className} } from './${file}.js';\n${source.replace(
      /\[([^\]]*)\]/,
      (_all, list) => `[${[list.trim().replace(/,$/, ''), className].filter(Boolean).join(', ')}]`,
    )}`,
  );
  console.log(`Wrote src/database/migrations/${file}.ts (${upQueries.length} statements).`);
  console.log('Read it before you commit: a renamed column shows up as "drop" and "add",');
  console.log('which loses its data. Change that to RENAME COLUMN by hand.');
}

await app.close();
await server.stop();
await db.close();
