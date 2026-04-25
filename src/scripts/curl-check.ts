import { CORPUS } from '../ingest/corpus.js';

const TIMEOUT_MS = 10_000;

async function main(): Promise<void> {
  let failures = 0;
  console.log(`Checking ${CORPUS.length} URLs...\n`);

  for (const entry of CORPUS) {
    try {
      const res = await fetch(entry.url, {
        method: 'HEAD',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) {
        console.log(`[OK   ${res.status}] ${entry.specId} Rel-${entry.release}`);
      } else {
        console.error(`[FAIL ${res.status}] ${entry.specId} Rel-${entry.release} -- ${entry.url}`);
        failures++;
      }
    } catch (err) {
      console.error(`[ERR ] ${entry.specId} Rel-${entry.release} -- ${err instanceof Error ? err.message : err}`);
      failures++;
    }
  }

  console.log('');
  if (failures > 0) {
    console.error(`${failures} URL(s) failed. Fix before running npm run ingest.`);
    process.exit(1);
  }
  console.log(`All ${CORPUS.length} URLs OK. Safe to run npm run ingest.`);
}

main();
