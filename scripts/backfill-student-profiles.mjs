import pg from 'pg';

const { Client } = pg;

const client = new Client({
  host: process.env.DB_HOST ?? 'localhost',
  port: Number(process.env.DB_PORT ?? 5432),
  user: process.env.DB_USERNAME ?? 'postgres',
  password: process.env.DB_PASSWORD ?? '',
  database: process.env.DB_NAME ?? 'internly',
});

await client.connect();

// Students registered before profiles were provisioned at signup are missing a
// row in student_profiles, which makes every apply/save/alert action 403.
// Create an empty profile for each active student that does not have one.
const result = await client.query(
  `INSERT INTO student_profiles (user_id, created_at, updated_at)
   SELECT u.id, NOW(), NOW()
   FROM users u
   LEFT JOIN student_profiles p ON p.user_id = u.id
   WHERE u.role = 'STUDENT'
     AND u.deleted_at IS NULL
     AND p.id IS NULL
   RETURNING user_id`,
);

console.log(`student profiles created: ${result.rowCount}`);
for (const row of result.rows) {
  console.log(`  - ${row.user_id}`);
}

await client.end();
