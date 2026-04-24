import { Client } from 'pg';
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const MIGRATIONS_DIR = resolve(import.meta.dirname ?? '.', '../db/migrations');

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error('DATABASE_URL env var is required. Set it to your Supabase Postgres connection string.');
    console.error('Find it in: Supabase Dashboard -> Settings -> Database -> Connection string -> URI');
    process.exit(1);
  }

  let files: string[];
  try {
    files = await readdir(MIGRATIONS_DIR);
  } catch {
    console.error(`Migration directory not found: ${MIGRATIONS_DIR}`);
    process.exit(1);
  }

  const sqlFiles = files
    .filter((f) => f.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  if (sqlFiles.length === 0) {
    console.log('No migration files found.');
    process.exit(0);
  }

  console.log(`Found ${sqlFiles.length} migration file(s) in ${MIGRATIONS_DIR}\n`);

  const client = new Client({ connectionString: databaseUrl });
  try {
    await client.connect();
    console.log('Connected to database.\n');

    for (const file of sqlFiles) {
      const sql = await readFile(join(MIGRATIONS_DIR, file), 'utf-8');
      console.log(`Applying: ${file}...`);
      try {
        await client.query(sql);
        console.log(`  OK: ${file}`);
      } catch (err) {
        console.error(`  FAILED: ${file}`);
        console.error(`  Error: ${err instanceof Error ? err.message : err}`);
        throw err; // Stop on first failure — migrations must be applied in order
      }
    }

    console.log(`\nAll ${sqlFiles.length} migration(s) applied successfully.`);
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
