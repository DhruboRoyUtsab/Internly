import { DataSource } from 'typeorm';
import { migrations } from '../src/database/migrations/index.js';
import { startApp, startDatabase } from './support/app.js';

describe('Migrations (e2e)', () => {
  it('match the entities, and run once', async () => {
    const app = await startApp();
    try {
      const { upQueries } = await app.dataSource.driver.createSchemaBuilder().log();
      // Not empty? An entity changed: run `npm run migration:generate -- NameOfTheChange`.
      expect(upQueries.map(({ query }) => query)).toEqual([]);
      expect(await app.dataSource.runMigrations()).toEqual([]);
    } finally {
      await app.close();
    }
  });
});

describe('Migrations on a database made by `synchronize` (e2e)', () => {
  let database: Awaited<ReturnType<typeof startDatabase>>;
  let old: DataSource;

  /** The first migration alone, without its record: what `synchronize` left behind. */
  beforeEach(async () => {
    database = await startDatabase();
    const { connection } = database;
    old = new DataSource({ type: 'postgres', ...connection, migrations: [migrations[0]] });
    await old.initialize();
    await old.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"');
    await old.runMigrations();
    await old.query('DROP TABLE "migrations"');
  });
  afterEach(async () => {
    if (old.isInitialized) await old.destroy();
    await database.stop();
  });

  it('add what is missing and keep the rows', async () => {
    // How it looked before document upload and sessions.
    await old.query('DROP TABLE "verification_documents", "sessions"');
    await old.query(
      'ALTER TABLE "student_verifications" ALTER COLUMN "document_url" SET NOT NULL',
    );
    await old.query(`INSERT INTO "users" ("email", "full_name") VALUES ('old@example.test', 'Old')`);
    await old.destroy();

    const { connection } = database;
    const now = new DataSource({ type: 'postgres', ...connection, migrations });
    await now.initialize();
    try {
      expect(await now.runMigrations()).toHaveLength(migrations.length);
      expect(await now.query('SELECT "email" FROM "users"')).toEqual([
        { email: 'old@example.test' },
      ]);
      expect(
        await now.query(`
          SELECT table_name, column_name, is_nullable FROM information_schema.columns
          WHERE (table_name, column_name) IN
            (('sessions', 'user_id'), ('verification_documents', 'data'),
             ('student_verifications', 'document_url'))
          ORDER BY table_name`),
      ).toEqual([
        { table_name: 'sessions', column_name: 'user_id', is_nullable: 'NO' },
        { table_name: 'student_verifications', column_name: 'document_url', is_nullable: 'YES' },
        { table_name: 'verification_documents', column_name: 'data', is_nullable: 'NO' },
      ]);
    } finally {
      await now.destroy();
    }
  });

  it('stop with an explanation when a table is too old', async () => {
    await old.query('ALTER TABLE "users" DROP COLUMN "password_reset_token_hash"');
    await expect(old.runMigrations()).rejects.toThrow(
      /too old to upgrade\. Missing: users\.password_reset_token_hash\./,
    );
  });
});
