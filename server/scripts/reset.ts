import { rmSync } from 'node:fs';

import { loadConfig } from '../src/config.ts';

/**
 * Deletes the database and the uploaded photos (DATA_DIR, `server/data` by default). The next
 * start creates a fresh database with the test cafés. Needed after a table changes: there are
 * no migrations yet.
 *
 *   npm run reset -w @shoot/server
 *
 * Plain Node instead of `rm -rf data`: npm runs scripts with cmd.exe on Windows, which has no `rm`.
 */
const { dataDir } = loadConfig(process.env);
rmSync(dataDir, { recursive: true, force: true });
console.log(`Deleted ${dataDir}. The next start creates a fresh database with the test cafés.`);
